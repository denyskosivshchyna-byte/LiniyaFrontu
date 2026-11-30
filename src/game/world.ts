import * as THREE from 'three';
import { MaterialLib } from './materials';
import { BASES, BoxObstacle, clamp, DirKey, GROUND_SIZE, HALF, MapDef, MAPS, POINTS, rand, Side, Vehicle } from './types';

export interface Trench {
  x: number;
  z: number;
  len: number;
  dir: number;
  w: number;
}

export interface Mine {
  m: THREE.Mesh;
  x: number;
  z: number;
  side: Side;
  arm: number;
}

export const unitGeo = new THREE.BoxGeometry(1, 1, 1);
export const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 16);
export const ballGeo = new THREE.SphereGeometry(1, 16, 12);
export const domeGeo = new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);

export function createWorld(scene: THREE.Scene, mats: MaterialLib, isTouch: boolean) {
  let MAP: MapDef = MAPS.bakhmut;
  let craters: Array<{ x: number; z: number; r: number }> = [];
  const trenches: Trench[] = [];
  const boxes: BoxObstacle[] = [];
  const trunks: Array<{ x: number; z: number; r: number }> = [];
  const bags: number[][] = [];
  const rocks: number[][] = [];
  const mines: Mine[] = [];
  const vehicles: Vehicle[] = [];

  let world: THREE.Group | null = null;
  let buildRoot: THREE.Group | null = null;
  let builtKey = '';
  let waterNormTex: THREE.CanvasTexture | null = null;
  const grassTimeU = { value: 0 };
  const grassCamU = { value: new THREE.Vector2(0, 0) };
  const grassActorU = { value: new THREE.Vector4(0, 0, 0, 0) };
  let grassUpdater: ((camX: number, camZ: number) => void) | null = null;

  let terrainArr: Float32Array | null = null;
  let terrainSegs = 0;

  const riverZ = (x: number) => 55 + Math.sin(x * 0.03) * 9;

  function distSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
    const dx = bx - ax;
    const dz = bz - az;
    const L2 = dx * dx + dz * dz || 1;
    const t = clamp(((px - ax) * dx + (pz - az) * dz) / L2, 0, 1);
    return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
  }

  function rawH(x: number, z: number) {
    let h =
      (Math.sin(x * 0.022) * 3.0 + Math.cos(z * 0.019) * 2.6 + Math.sin((x + z) * 0.05) * 0.95 + Math.cos((x - z * 1.3) * 0.035) * 1.2) * MAP.relief +
      MAP.hill * Math.exp(-((x - 140) ** 2 + (z - 25) ** 2) / 2200);
    const t = MAP.terykon;
    if (t) h += t.h * Math.max(0, 1 - Math.hypot(x - t.x, z - t.z) / t.r);
    if (MAP.river) h -= 1.15 * Math.exp(-(((z - riverZ(x)) / 5) ** 2));
    return h;
  }

  function isRoad(x: number, z: number) {
    if (Math.abs(x - Math.sin(z * 0.02) * 10) < 5.5) return true;
    if (Math.abs(z - Math.sin(x * 0.025) * 8) < 4.2 && Math.abs(x) < 200) return true;
    if (Math.abs(z - 80 - Math.sin(x * 0.02) * 6) < 3.8 && Math.abs(x) < 180) return true;
    if (Math.abs(z + 80 - Math.sin(x * 0.02) * 6) < 3.8 && Math.abs(x) < 180) return true;
    if (Math.abs(z - 155 - Math.sin(x * 0.018) * 8) < 4.5 && Math.abs(x) < 230) return true;
    if (Math.abs(z + 155 - Math.sin(x * 0.018) * 8) < 4.5 && Math.abs(x) < 230) return true;
    const ring = Math.max(Math.abs(x), Math.abs(z));
    if (Math.abs(ring - 225) < 5.5 && Math.abs(x) < 250 && Math.abs(z) < 250) return true;
    if (distSeg(x, z, -230, 180, 230, -180) < 5) return true;
    if (distSeg(x, z, -230, -180, 230, 180) < 5) return true;
    if (distSeg(x, z, BASES.ua.x, BASES.ua.z, 0, 40) < 6) return true;
    if (distSeg(x, z, BASES.ru.x, BASES.ru.z, 0, -40) < 6) return true;
    if (Math.abs(x - BASES.ua.x) < 6 && z > 40 && z < BASES.ua.z) return true;
    if (Math.abs(x - BASES.ru.x) < 6 && z < -40 && z > BASES.ru.z) return true;
    for (const p of POINTS) {
      const t = clamp(z / (p.z || 1), 0, 1);
      const rx = p.x * t;
      const rz = p.z * t;
      if (Math.hypot(x - rx, z - rz) < 5.5 && Math.hypot(x, z) < Math.hypot(p.x, p.z) + 10) return true;
      const d = Math.hypot(x - p.x, z - p.z);
      if (d > 10 && d < 16) return true;
    }
    return false;
  }

  function isTrench(x: number, z: number) {
    for (const t of trenches) {
      const ca = Math.cos(t.dir);
      const sa = Math.sin(t.dir);
      const lx = (x - t.x) * ca + (z - t.z) * sa;
      const lz = -(x - t.x) * sa + (z - t.z) * ca;
      if (Math.abs(lx) < t.len / 2 && Math.abs(lz) < t.w / 2) return true;
    }
    return false;
  }

  function trenchDepth(x: number, z: number) {
    let depth = 0;
    for (const t of trenches) {
      const ca = Math.cos(t.dir);
      const sa = Math.sin(t.dir);
      const lx = (x - t.x) * ca + (z - t.z) * sa;
      const lz = -(x - t.x) * sa + (z - t.z) * ca;
      const hw = t.w / 2;
      const hl = t.len / 2;
      if (Math.abs(lx) < hl + 0.8 && Math.abs(lz) < hw + 0.8) {
        const ex = clamp(1 - Math.max(0, Math.abs(lx) - hl) / 0.8, 0, 1);
        const ez = clamp(1 - Math.max(0, Math.abs(lz) - hw) / 0.8, 0, 1);
        depth = Math.max(depth, 2.1 * ex * ez);
      }
    }
    return depth;
  }

  function H(x: number, z: number) {
    let h = rawH(x, z);
    for (const p of POINTS) {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < 38) {
        const k = clamp((38 - d) / 18, 0, 1);
        h += (rawH(p.x, p.z) - h) * k;
      }
    }
    for (const b of Object.values(BASES)) {
      const d = Math.hypot(x - b.x, z - b.z);
      if (d < 34) {
        const k = clamp((34 - d) / 16, 0, 1);
        h += (rawH(b.x, b.z) - h) * k;
      }
    }
    for (const c of craters) {
      const dx = x - c.x;
      const dz = z - c.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < c.r * c.r) {
        const q = 1 - d2 / (c.r * c.r);
        h -= c.r * 0.28 * q * q;
      }
    }
    h -= trenchDepth(x, z);
    if (isRoad(x, z)) {
      const flat = (rawH(x, z) + rawH(x + 1, z) + rawH(x - 1, z) + rawH(x, z + 1) + rawH(x, z - 1)) / 5;
      h = h * 0.35 + flat * 0.65;
    }
    return h;
  }

  // Exact barycentric height directly on the rendered terrain triangles so wheels match the visible ground 1:1
  function terrainY(x: number, z: number) {
    if (!terrainArr || terrainSegs <= 0) return H(x, z);
    const half = GROUND_SIZE * 0.5;
    const cx = clamp(x, -half + 0.01, half - 0.01);
    const cz = clamp(z, -half + 0.01, half - 0.01);
    const u = ((cx + half) / GROUND_SIZE) * terrainSegs;
    const v = ((cz + half) / GROUND_SIZE) * terrainSegs;
    const ix = Math.min(terrainSegs - 1, Math.max(0, Math.floor(u)));
    const iz = Math.min(terrainSegs - 1, Math.max(0, Math.floor(v)));
    const fx = u - ix;
    const fz = v - iz;
    const stride = terrainSegs + 1;
    const ya = terrainArr[(iz * stride + ix) * 3 + 1];
    const yb = terrainArr[((iz + 1) * stride + ix) * 3 + 1];
    const yc = terrainArr[((iz + 1) * stride + (ix + 1)) * 3 + 1];
    const yd = terrainArr[(iz * stride + (ix + 1)) * 3 + 1];
    if (fx + fz <= 1) {
      return ya + fx * (yd - ya) + fz * (yb - ya);
    }
    return yc + (1 - fx) * (yb - yc) + (1 - fz) * (yd - yc);
  }

  function groundH(x: number, z: number) {
    const s = 0.25;
    return Math.max(terrainY(x, z), terrainY(x + s, z), terrainY(x - s, z), terrainY(x, z + s), terrainY(x, z - s));
  }

  function place<T extends THREE.Object3D>(m: T, x: number, y: number, z: number, parent?: THREE.Object3D | null) {
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    (parent || buildRoot || scene).add(m);
    return m;
  }

  function mesh(c: number, w: number, h: number, d: number, x: number, y: number, z: number, parent?: THREE.Object3D | null) {
    const m = new THREE.Mesh(unitGeo, mats.mat(c));
    m.scale.set(w, h, d);
    return place(m, x, y, z, parent);
  }

  function shape(geo: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, parent?: THREE.Object3D | null) {
    return place(new THREE.Mesh(geo, material), x, y, z, parent);
  }

  function tiledBox(w: number, h: number, d: number) {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.attributes.uv;
    const dim = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < uv.count; i++) {
      const f = dim[(i / 4) | 0];
      uv.setXY(i, (uv.getX(i) * f[0]) / 3, (uv.getY(i) * f[1]) / 3);
    }
    return g;
  }

  function tube(material: THREE.Material, r: number, len: number, x: number, y: number, z: number, parent?: THREE.Object3D | null, axis?: 'x' | 'z') {
    const m = shape(cylGeo, material, x, y, z, parent);
    m.scale.set(r, len, r);
    if (axis === 'z') m.rotation.x = Math.PI / 2;
    if (axis === 'x') m.rotation.z = Math.PI / 2;
    return m;
  }

  function instanced(geo: THREE.BufferGeometry, material: THREE.Material, list: number[][], cast: boolean) {
    const im = new THREE.InstancedMesh(geo, material, list.length);
    const o = new THREE.Object3D();
    list.forEach((a, i) => {
      o.position.set(a[0], a[1], a[2]);
      o.rotation.set(0, a[6] || 0, 0);
      o.scale.set(a[3], a[4], a[5]);
      o.updateMatrix();
      im.setMatrixAt(i, o.matrix);
    });
    im.castShadow = !!cast;
    im.receiveShadow = true;
    im.frustumCulled = false;
    (buildRoot || scene).add(im);
    return im;
  }

  function buildWorld(key: DirKey) {
    const same = key === builtKey;
    if (same) return;
    builtKey = key;
    MAP = MAPS[key];
    if (world) {
      const shared = new Set<THREE.BufferGeometry>([unitGeo, cylGeo, ballGeo, domeGeo]);
      world.traverse((o) => {
        if (o instanceof THREE.Mesh && o.geometry && !shared.has(o.geometry)) o.geometry.dispose();
      });
      scene.remove(world);
    }
    world = new THREE.Group();
    scene.add(world);
    buildRoot = world;
    boxes.length = trunks.length = bags.length = rocks.length = 0;
    POINTS.forEach((p, i) => (p.name = MAP.names[i]));
    craters = [];
    trenches.length = 0;
    mines.length = 0;

    for (let i = 0; i < MAP.craters; i++) {
      const x = rand(-160, 160);
      const z = rand(-140, 140);
      if (POINTS.some((p) => Math.hypot(x - p.x, z - p.z) < 8)) continue;
      craters.push({ x, z, r: rand(1.8, 4.2) });
    }

    const addTrench = (x: number, z: number, len: number, dir: number, w?: number) => {
      trenches.push({ x, z, len, dir, w: w || 2.6 });
    };
    const addZigzag = (x: number, z: number, dir: number, segs: number, segLen: number, w: number) => {
      let cx = x;
      let cz = z;
      let d = dir;
      for (let i = 0; i < segs; i++) {
        addTrench(cx, cz, segLen, d, w);
        d += (i % 2 ? 1 : -1) * (0.95 + rand(0, 0.3));
        cx += Math.cos(d) * (segLen * 0.9);
        cz += Math.sin(d) * (segLen * 0.9);
        if (i % 2 === 1) {
          const bay = d + (i % 4 === 1 ? 1.15 : -1.15);
          addTrench(cx + Math.cos(bay) * 2.5, cz + Math.sin(bay) * 2.5, 5.5, bay, 3.0);
        }
      }
    };

    for (const p of POINTS) {
      addZigzag(p.x - 30, p.z + 18, 0.02, 5, 11, 2.9);
      addZigzag(p.x - 28, p.z - 18, 0.02, 5, 11, 2.9);
      addZigzag(p.x + 22, p.z - 6, 1.55, 3, 9, 2.6);
      addTrench(p.x, p.z, 16, 1.55, 2.4);
      for (let k = 0; k < 4; k++) {
        const a = k * 1.5 - 0.2;
        addTrench(p.x + Math.cos(a) * 14, p.z + Math.sin(a) * 14, 6, a + Math.PI / 2, 2.8);
      }
    }
    for (let i = 0; i < POINTS.length - 1; i++) {
      const a = POINTS[i];
      const b = POINTS[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dist = Math.hypot(dx, dz);
      const dir = Math.atan2(dz, dx);
      const n = Math.max(2, Math.floor(dist / 16));
      for (let s = 1; s < n; s++) {
        const t = s / n;
        addZigzag(a.x + dx * t, a.z + dz * t, dir + (s % 2 ? 0.3 : -0.3), 2, 10, 2.5);
      }
    }
    for (const b of Object.values(BASES)) {
      const face = b.z > 0 ? -1 : 1;
      addZigzag(b.x - 36, b.z + face * 40, 0.02, 6, 12, 3.0);
      addZigzag(b.x - 32, b.z + face * 55, 0.04, 5, 11, 2.8);
      for (let k = 0; k < 3; k++) addTrench(b.x - 20 + k * 18, b.z + face * 48, 16, Math.PI / 2, 2.5);
    }
    for (let i = 0; i < 8; i++) {
      const x = rand(-160, 160);
      const z = rand(-100, 100);
      if (POINTS.some((p) => Math.hypot(x - p.x, z - p.z) < 30)) continue;
      addZigzag(x, z, rand(-0.2, 0.2), 3, 10, 2.6);
    }

    terrainSegs = isTouch ? 140 : 220;
    const ground = new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE, terrainSegs, terrainSegs);
    ground.rotateX(-Math.PI / 2);
    {
      const p = ground.attributes.position;
      const col: number[] = [];
      const c = new THREE.Color();
      const cField = new THREE.Color(MAP.field);
      const cBase = new THREE.Color(MAP.base);
      const cRoad = new THREE.Color(MAP.road);
      const cDirt = new THREE.Color(0x63553e);
      const grassBareCut = MAP.bare > 0.5 ? -0.84 : -0.92;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const z = p.getZ(i);
        p.setY(i, H(x, z));
        const road = isRoad(x, z);
        const fieldFactor = clamp((Math.sin(x * 0.021 + 1) * Math.cos(z * 0.024) - 0.15) * 1.8, 0, 1);
        if (road) {
          c.copy(cRoad);
        } else {
          c.copy(cBase).lerp(cField, fieldFactor);
          const patch = Math.sin(x * 0.044 + Math.cos(z * 0.036)) * 0.54 + Math.cos(z * 0.051 - x * 0.029) * 0.46;
          if (patch < grassBareCut) {
            c.lerp(cDirt, clamp((grassBareCut - patch) * 2.5, 0.35, 0.85));
          }
        }
        const tDepth = trenchDepth(x, z);
        if (tDepth > 0.25) c.lerp(new THREE.Color(0x4a4030), clamp(tDepth / 1.5, 0, 1));
        if (MAP.chalk && !road && Math.hypot(x - 105, z - 20) < 45 && Math.sin(x * 0.4) + Math.sin(z * 0.33 + x * 0.1) > 0.2) c.set(0xcfcab4);
        if (MAP.terykon && Math.hypot(x - MAP.terykon.x, z - MAP.terykon.z) < MAP.terykon.r) {
          const td = clamp(1 - Math.hypot(x - MAP.terykon.x, z - MAP.terykon.z) / MAP.terykon.r, 0, 1);
          c.lerp(new THREE.Color(0x3b3532), clamp(td * 1.6, 0, 1));
        }
        for (const k of craters) {
          const d2 = (x - k.x) ** 2 + (z - k.z) ** 2;
          const r2 = k.r * k.r * 0.85;
          if (d2 < r2) {
            const q = 1 - d2 / r2;
            c.lerp(new THREE.Color(0x3d3124), clamp(q * 1.2, 0, 1));
          }
        }
        c.offsetHSL(0, 0, rand(-0.024, 0.024));
        col.push(c.r, c.g, c.b);
      }
      ground.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      ground.computeVertexNormals();
      const uv = ground.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 240, uv.getY(i) * 240);
      terrainArr = p.array as Float32Array;
    }

    const gMesh = new THREE.Mesh(
      ground,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: mats.TEX.noise,
        roughness: 0.94,
        metalness: 0.0,
        bumpMap: mats.TEX.noiseBump,
        bumpScale: 0.13,
        envMapIntensity: 0.16,
      })
    );
    gMesh.receiveShadow = true;
    buildRoot.add(gMesh);

    const solid = (c: number, w: number, h: number, d: number, x: number, z: number, lift?: number) => {
      const y = H(x, z) + (lift || 0);
      const top = y + h - 0.25;
      if (c === 0x8d8460) {
        const along = w >= d;
        const L = Math.max(w, d);
        const n = Math.max(2, Math.round(L / 0.62));
        const rows = Math.round(h / 0.24);
        for (let r = 0; r < rows; r++) {
          for (let i = 0; i < n; i++) {
            const q = -L / 2 + ((i + 0.5) * L) / n + (r % 2 ? 0.14 : -0.14);
            for (const side of Math.min(w, d) > 1.5 ? [-1, 0, 1] : [0]) {
              const off = side * Math.min(w, d) * 0.33;
              bags.push([x + (along ? q : off), y - 0.2 + ((r + 0.5) * h) / rows, z + (along ? off : q), (L / n) * 0.6, (h / rows) * 0.64, 0.36, along ? 0 : Math.PI / 2]);
            }
          }
        }
      } else if (c === 0x6d6f68) {
        rocks.push([x, y + h * 0.28, z, w * 0.62, h * 0.82, d * 0.62, rand(0, 6)]);
      } else if (c === 0xb89b48) {
        tube(mats.mat(c, 'noise'), h * 0.55, w, x, y + h * 0.4, z, null, 'x');
      } else {
        const tex = c === 0x6b5a3e || c === 0x5c4d34 ? 'noise' : c === 0x9a6a52 ? 'brick' : c === 0x2f3128 || c === 0x4f5a3c ? 'metal' : 'plaster';
        shape(tiledBox(w, h, d), mats.mat(c, tex, { roughness: tex === 'noise' ? 0.92 : 0.8 }), x, y + h / 2 - 0.25, z);
      }
      boxes.push({ x0: x - w / 2, x1: x + w / 2, y0: y - 0.25, y1: top, z0: z - d / 2, z1: z + d / 2 });
    };

    for (const t of trenches) {
      const ca = Math.cos(t.dir);
      const sa = Math.sin(t.dir);
      {
        const ox = -sa * (t.w / 2 + 0.9);
        const oz = ca * (t.w / 2 + 0.9);
        const along = Math.abs(ca) >= Math.abs(sa);
        if (along) {
          solid(0x5c4d34, t.len * 0.95, 1.35, 1.4, t.x + ox, t.z + oz);
          solid(0x6b5a3e, t.len * 0.8, 0.7, 0.9, t.x + ox * 1.2, t.z + oz * 1.2, 0.9);
        } else {
          solid(0x5c4d34, 1.4, 1.35, t.len * 0.95, t.x + ox, t.z + oz);
          solid(0x6b5a3e, 0.9, 0.7, t.len * 0.8, t.x + ox * 1.2, t.z + oz * 1.2, 0.9);
        }
      }
      {
        const ox = sa * (t.w / 2 + 0.75);
        const oz = -ca * (t.w / 2 + 0.75);
        const along = Math.abs(ca) >= Math.abs(sa);
        if (along) solid(0x6b5a3e, t.len * 0.9, 0.85, 1.1, t.x + ox, t.z + oz);
        else solid(0x6b5a3e, 1.1, 0.85, t.len * 0.9, t.x + ox, t.z + oz);
      }
      for (let i = 0; i < 2; i++) {
        const lx = -t.len * 0.35 + t.len * 0.7 * i;
        solid(0x8d8460, 1.4, 0.75, 0.9, t.x + lx * ca - sa * (t.w / 2 + 1.3), t.z + lx * sa + ca * (t.w / 2 + 1.3), 0.3);
      }
    }

    const solidBoxNoOverlap = (c: number, tex: string, w: number, h: number, d: number, x: number, y: number, z: number, col = true) => {
      shape(tiledBox(w, h, d), mats.mat(c, tex, { roughness: tex === 'brick' ? 0.9 : 0.84 }), x, y, z);
      if (col) boxes.push({ x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2, z0: z - d / 2, z1: z + d / 2 });
    };

    const house = (x: number, z: number, w: number, d: number, c: number) => {
      const h = 3.4;
      const t = 0.4;
      const door = 1.8;
      const side = (w - door) / 2;
      const y = H(x, z);
      // Foundation & interior wood floor
      solidBoxNoOverlap(0x6e6c64, 'plaster', w + 0.3, 0.34, d + 0.3, x, y - 0.04, z, false);
      mesh(0x4b3b2a, w - 0.5, 0.1, d - 0.5, x, y + 0.14, z);
      solid(c, side, h, t, x - (door + side) / 2, z + d / 2);
      solid(c, side, h, t, x + (door + side) / 2, z + d / 2);
      solid(c, w, 1.1, t, x, z - d / 2);
      solid(c, w * 0.28, h, t, x - w * 0.36, z - d / 2);
      solid(c, w * 0.28, h, t, x + w * 0.36, z - d / 2);
      solid(c, t, h, d * 0.34, x - w / 2, z - d * 0.33);
      solid(c, t, h, d * 0.34, x - w / 2, z + d * 0.33);
      solid(c, t, 1.1, d * 0.32, x - w / 2, z);
      solid(c, t, h, d, x + w / 2, z);

      if (Math.random() < MAP.roofs) {
        // Proper gabled pitched roof with corrugated slate or terracotta slopes
        const ridgeH = 1.85;
        const slopeLen = Math.hypot(d * 0.5 + 0.55, ridgeH);
        const pitchAng = Math.atan2(ridgeH, d * 0.5 + 0.55);
        const roofCol = Math.random() < 0.45 ? 0x824436 : 0x737778;
        const roofMat = mats.mat(roofCol, 'roofSlate', { roughness: 0.78, bumpScale: 0.045, side: THREE.DoubleSide });
        for (const s of [-1, 1]) {
          const panel = shape(tiledBox(w + 0.8, 0.14, slopeLen), roofMat, x, y + h - 0.25 + ridgeH * 0.5, z + s * (d * 0.25 + 0.25));
          panel.rotation.x = s * pitchAng;
        }
        // Gable brick/plaster triangles & ridge cap
        for (const gx of [-w * 0.5 + 0.2, w * 0.5 - 0.2]) {
          for (let tier = 0; tier < 3; tier++) {
            const tw = d * (1 - tier * 0.31);
            mesh(c, 0.32, ridgeH / 3, tw, x + gx, y + h - 0.15 + (tier + 0.5) * (ridgeH / 3), z);
          }
        }
        mesh(0x4b4e50, w + 0.85, 0.18, 0.26, x, y + h - 0.22 + ridgeH, z);
        boxes.push({ x0: x - w / 2, x1: x + w / 2, y0: y + h - 0.25, y1: y + h + 0.2, z0: z - d / 2, z1: z + d / 2 });
        shape(tiledBox(0.65, 1.8, 0.65), mats.mat(0x8c5540, 'brick', { roughness: 0.9 }), x + w * 0.24, y + h + 1.4, z - d * 0.14);
        mesh(0x23201d, 0.72, 0.14, 0.72, x + w * 0.24, y + h + 2.32, z - d * 0.14);
      } else {
        for (let i = 0; i < 6; i++) {
          const m = shape(tiledBox(0.16, 0.16, d + rand(-1, 0.6)), mats.mat(0x36281b, 'wood'), x - w / 2 + 0.7 + (i * (w - 1.4)) / 5, y + h - 0.25 + rand(-0.15, 0.1), z);
          m.rotation.x = rand(-0.08, 0.08);
        }
      }
      for (const fx0 of [-w * 0.36, w * 0.36]) {
        mesh(0x4a3a28, 1.15, 0.12, t + 0.18, x + fx0, y + 1.9, z + d / 2);
        mesh(0x524230, 1.15, 0.1, t + 0.2, x + fx0, y + 0.82, z + d / 2);
        mesh(0x15181a, 0.9, 1.0, 0.04, x + fx0, y + 1.35, z + d / 2 + t / 2 + 0.02);
        mesh(0x4a3a28, 0.06, 1.0, 0.06, x + fx0, y + 1.35, z + d / 2 + t / 2 + 0.05);
      }
      for (let i = 0; i < 14; i++) {
        const px = x + rand(-w / 2 - 2, w / 2 + 2);
        const pz = z + (Math.random() < 0.5 ? -1 : 1) * (d / 2 + rand(0.4, 2));
        const m = shape(tiledBox(rand(0.18, 0.55), rand(0.08, 0.24), rand(0.18, 0.55)), mats.mat(i % 2 ? 0x8a5d48 : 0x7a766d, 'brick'), px, H(px, pz) + 0.08, pz);
        m.rotation.set(rand(-0.2, 0.2), rand(0, 3), rand(-0.2, 0.2));
      }
    };

    const ruinedHouse = (x: number, z: number, w: number, d: number, c: number, style = 0) => {
      const y = H(x, z);
      const t = 0.42;
      const hMax = 3.3;
      const texMain = c === 0x9a6a52 ? 'brick' : 'plaster';
      const wallCol = c;
      const brickCol = 0x8f523f;
      const woodMat = mats.mat(0x2d2218, 'wood', { roughness: 0.92 });
      const sootMat = mats.mat(0x1f1c1a, 'plaster', { roughness: 0.95 });
      const ironMat = mats.mat(0x3a322c, 'metal', { roughness: 0.72, metalness: 0.65 });
      const slateMat = mats.mat(0x6d7172, 'roofSlate', { roughness: 0.82, side: THREE.DoubleSide });

      // Cracked concrete plinth & scorched wooden interior floor
      solidBoxNoOverlap(0x69675f, 'plaster', w + 0.4, 0.36, d + 0.4, x, y - 0.05, z, false);
      shape(tiledBox(w - 0.6, 0.1, d - 0.6), mats.mat(0x362a1e, 'wood', { roughness: 0.95 }), x, y + 0.14, z);

      // Helper for jagged stepped broken wall segments (with exposed brick cap on top)
      const brokenSeg = (segW: number, segH: number, segD: number, sx: number, sz: number) => {
        solid(wallCol, segW, segH, segD, sx, sz);
        if (texMain !== 'brick' && segH < hMax - 0.3) {
          mesh(brickCol, segW * 0.96, 0.18, segD * 0.92, sx, H(sx, sz) + segH - 0.22, sz);
        }
      };

      const flipDoor = style % 2 === 0;
      const doorZ = flipDoor ? z + d / 2 : z - d / 2;
      const breachZ = flipDoor ? z - d / 2 : z + d / 2;
      const doorW = 1.65;
      const sideW = (w - doorW) / 2;

      // Doorway wall: left intact pier + window opening, right stepped broken pier
      brokenSeg(sideW * 0.42, hMax, t, x - w / 2 + sideW * 0.21, doorZ);
      brokenSeg(sideW * 0.58, 0.95, t, x - doorW / 2 - sideW * 0.29, doorZ); // window sill
      mesh(0x3b2c1e, 0.95, 0.08, t + 0.12, x - doorW / 2 - sideW * 0.29, y + 0.92, doorZ);
      solidBoxNoOverlap(wallCol, texMain, sideW * 0.58, 0.65, t, x - doorW / 2 - sideW * 0.29, y + hMax - 0.48, doorZ, true);
      // Right side of door wall: stepped collapse
      brokenSeg(sideW * 0.45, 2.45, t, x + doorW / 2 + sideW * 0.225, doorZ);
      brokenSeg(sideW * 0.55, 1.35, t, x + w / 2 - sideW * 0.275, doorZ);
      // Wooden door jambs & fallen door slab
      mesh(0x3a2a1c, 0.1, 2.25, t + 0.08, x - doorW / 2 + 0.05, y + 1.12, doorZ);
      const fallenDoor = shape(tiledBox(0.95, 0.07, 1.95), woodMat, x + 0.2, y + 0.22, doorZ + (flipDoor ? 1.1 : -1.1));
      fallenDoor.rotation.set(rand(-0.12, 0.12), rand(-0.4, 0.5), rand(-0.08, 0.08));

      // Opposite wall: wide artillery breach in the middle + stepped jagged wings
      const wingW = w * 0.28;
      brokenSeg(wingW, 2.95, t, x - w / 2 + wingW * 0.5, breachZ);
      brokenSeg(wingW * 0.65, 1.55, t, x - w * 0.18, breachZ);
      brokenSeg(w * 0.26, 0.62, t, x + 0.1, breachZ); // low crumbled sill in breach
      brokenSeg(wingW * 0.85, 2.25, t, x + w / 2 - wingW * 0.425, breachZ);

      // Left wall: intact corner + blown window opening + soot scorch
      brokenSeg(t, hMax, d * 0.34, x - w / 2, z - d * 0.33);
      brokenSeg(t, 1.05, d * 0.32, x - w / 2, z); // window bottom
      solidBoxNoOverlap(wallCol, texMain, t, 0.72, d * 0.32, x - w / 2, y + hMax - 0.5, z, true);
      brokenSeg(t, 2.6, d * 0.34, x - w / 2, z + d * 0.33);
      // Broken shutter hanging crooked
      const shutter = shape(tiledBox(0.06, 0.95, 0.48), woodMat, x - w / 2 - 0.24, y + 1.45, z - 0.35);
      shutter.rotation.set(0.22, 0.4, 0.18);

      // Right wall: heavily shelled stepped ruin + rebar
      brokenSeg(t, 3.1, d * 0.28, x + w / 2, z - d * 0.36);
      brokenSeg(t, 1.7, d * 0.36, x + w / 2, z - d * 0.04);
      brokenSeg(t, 0.95, d * 0.36, x + w / 2, z + d * 0.32);

      // Exposed bent steel rebar rods jutting out of shattered concrete/brick
      for (let r = 0; r < 6; r++) {
        const rx = x + (r < 3 ? -w * 0.15 + r * 0.22 : w * 0.5);
        const rz = r < 3 ? breachZ : z + rand(-d * 0.2, d * 0.2);
        const ry = y + (r < 3 ? 1.55 : 1.75) + rand(-0.25, 0.3);
        const rod = shape(cylGeo, ironMat, rx, ry, rz);
        rod.scale.set(0.018, rand(0.45, 0.85), 0.018);
        rod.rotation.set(rand(-1.2, 1.2), 0, rand(-1.2, 1.2));
      }

      // Surviving brick chimney stack with soot cap
      const chX = x - w * 0.28;
      const chZ = z - d * 0.28;
      solidBoxNoOverlap(brickCol, 'brick', 0.72, 4.5, 0.72, chX, y + 2.1, chZ, true);
      shape(tiledBox(0.78, 0.22, 0.78), sootMat, chX, y + 4.35, chZ);

      // Partially collapsed roof rafters + half-surviving crooked slate roof + fallen roof section
      const ridgeH = 1.65;
      const halfSpan = d * 0.5 + 0.35;
      const slopeLen = Math.hypot(halfSpan, ridgeH);
      const pitchAng = Math.atan2(ridgeH, halfSpan);
      for (let i = 0; i < 6; i++) {
        const rx = x - w * 0.44 + (i / 5) * (w * 0.88);
        const collapsed = i >= 3 || Math.random() < 0.35;
        if (!collapsed) {
          for (const s of [-1, 1]) {
            const beam = shape(tiledBox(0.13, 0.15, slopeLen), woodMat, rx, y + hMax - 0.2 + ridgeH * 0.48, z + s * halfSpan * 0.5);
            beam.rotation.x = s * pitchAng;
          }
        } else {
          // Fallen charred timber beam leaning into the ruined interior
          const fallen = shape(tiledBox(0.14, 0.14, slopeLen * 0.9), woodMat, rx, y + 1.45, z + rand(-0.5, 0.5));
          fallen.rotation.set(rand(0.42, 0.85) * (i % 2 ? 1 : -1), rand(-0.2, 0.2), rand(-0.18, 0.18));
        }
      }
      // Surviving corrugated slate sheet covering part of the left side of the roof
      for (const s of [-1, 1]) {
        const intactRoof = shape(tiledBox(w * 0.48, 0.08, slopeLen), slateMat, x - w * 0.24, y + hMax - 0.12 + ridgeH * 0.5, z + s * halfSpan * 0.5);
        intactRoof.rotation.x = s * pitchAng;
      }
      // Fallen roof slate panel collapsed inside / against wall
      const slumpedRoof = shape(tiledBox(w * 0.38, 0.07, d * 0.45), slateMat, x + w * 0.14, y + 0.92, z + 0.2);
      slumpedRoof.rotation.set(0.55, 0.22, -0.36);

      // Exterior + interior rubble mounds (bricks, broken concrete slabs, plaster)
      for (let k = 0; k < 28; k++) {
        const inside = k < 14;
        const px = x + rand(inside ? -w * 0.42 : -w * 0.65, inside ? w * 0.42 : w * 0.65);
        const pz = z + rand(inside ? -d * 0.42 : -d * 0.65, inside ? d * 0.42 : d * 0.65);
        const py = H(px, pz) + (inside ? 0.18 : 0.08);
        const col = k % 3 === 0 ? brickCol : k % 3 === 1 ? wallCol : 0x5c5850;
        const tex = k % 3 === 0 ? 'brick' : 'plaster';
        const m = shape(tiledBox(rand(0.22, 0.78), rand(0.10, 0.34), rand(0.20, 0.72)), mats.mat(col, tex), px, py, pz);
        m.rotation.set(rand(-0.35, 0.35), rand(0, Math.PI), rand(-0.35, 0.35));
      }
    };

    const ruinedWall = (x: number, z: number, len: number, alongX: boolean) => {
      const y = H(x, z);
      const col = Math.random() < 0.5 ? 0x8d5240 : 0xa8a296;
      const tex = col === 0x8d5240 ? 'brick' : 'plaster';
      const s1 = len * 0.44;
      const s2 = len * 0.36;
      if (alongX) {
        solid(col, s1, rand(1.3, 2.5), 0.38, x - len * 0.26, z);
        solid(col, s2, rand(0.75, 1.4), 0.38, x + len * 0.24, z);
      } else {
        solid(col, 0.38, rand(1.3, 2.5), s1, x, z - len * 0.26);
        solid(col, 0.38, rand(0.75, 1.4), s2, x, z + len * 0.24);
      }
      // Corner return or fallen concrete panel + rebar
      const slab = shape(tiledBox(alongX ? 1.4 : 0.16, 0.14, alongX ? 0.16 : 1.4), mats.mat(0x7c7b74, 'plaster'), x + rand(-0.6, 0.6), y + 0.15, z + rand(-0.6, 0.6));
      slab.rotation.set(rand(-0.22, 0.22), rand(-0.5, 0.5), rand(-0.22, 0.22));
      for (let k = 0; k < 10; k++) {
        const px = x + rand(-2.8, 2.8);
        const pz = z + rand(-2.8, 2.8);
        const m = shape(tiledBox(rand(0.2, 0.65), rand(0.08, 0.25), rand(0.2, 0.65)), mats.mat(k % 2 ? 0x8d5240 : 0x77756c, tex), px, H(px, pz) + 0.08, pz);
        m.rotation.set(rand(-0.35, 0.35), rand(0, 3), rand(-0.35, 0.35));
      }
    };

    // Center village: authentic mix of standing & shelled ruined houses
    [
      [-12, -18, 8, 6, true],
      [16, -20, 7.5, 6.5, false],
      [-15, 10, 7.5, 6, false],
      [18, 8, 9, 6, true],
      [4, -34, 8, 6, false],
    ].forEach(([hx, hz, hw, hd, ruin], i) => {
      const col = [0xc9c0a8, 0x9a6a52, 0xb7b9ae][i % 3];
      if (ruin || Math.random() > MAP.roofs + 0.2) ruinedHouse(hx as number, hz as number, hw as number, hd as number, col, i);
      else house(hx as number, hz as number, hw as number, hd as number, col);
    });
    house(-80, 2, 12, 8, 0x9a6a52);
    ruinedHouse(-60, 24, 8, 6.5, 0xc9c0a8, 1);
    for (let i = 0; i < 7; i++) solid(0xb89b48, 2.4, 1.4, 1.4, -74 + rand(-14, 18), 12 + rand(-16, 6));
    for (let a = 0; a < 12; a++) {
      if (a % 3 === 0) continue;
      const q = (a / 12) * Math.PI * 2;
      solid(0x8d8460, 3, 1.1, 3, 75 + Math.cos(q) * 13, 15 + Math.sin(q) * 13);
    }
    house(75, 12, 7, 6, 0x77806c);

    // Additional realistic ruined houses scattered along outskirts, roadsides & approach sectors
    const targetRuinedHouses = MAP.ruins > 30 ? 14 : MAP.ruins > 18 ? 10 : 7;
    for (let i = 0, rh = 0; i < 500 && rh < targetRuinedHouses; i++) {
      const rx = rand(-220, 220);
      const rz = rand(-200, 200);
      if (
        isRoad(rx, rz) ||
        isTrench(rx, rz) ||
        (MAP.river && Math.abs(rz - riverZ(rx)) < 11) ||
        (MAP.terykon && Math.hypot(rx - MAP.terykon.x, rz - MAP.terykon.z) < MAP.terykon.r + 6) ||
        POINTS.some((p) => Math.hypot(rx - p.x, rz - p.z) < 16) ||
        Object.values(BASES).some((b) => Math.hypot(rx - b.x, rz - b.z) < 32) ||
        boxes.some((b) => rx > b.x0 - 9 && rx < b.x1 + 9 && rz > b.z0 - 9 && rz < b.z1 + 9)
      ) continue;
      rh++;
      const col = [0xc9c0a8, 0x9a6a52, 0xb7b9ae, 0xa89f8c][rh % 4];
      ruinedHouse(rx, rz, rand(6.5, 9.5), rand(5.5, 7.5), col, rh);
    }

    for (let i = 0, n = 0; i < 400 && n < MAP.ruins; i++) {
      const x = rand(-115, 115);
      const z = rand(-115, 115);
      if (
        isRoad(x, z) ||
        isTrench(x, z) ||
        (MAP.river && Math.abs(z - riverZ(x)) < 8) ||
        POINTS.some((p) => Math.hypot(x - p.x, z - p.z) < 11) ||
        boxes.some((b) => x > b.x0 - 6 && x < b.x1 + 6 && z > b.z0 - 6 && z < b.z1 + 6)
      ) continue;
      n++;
      ruinedWall(x, z, rand(3.5, 7.2), n % 2 === 0);
    }

    for (const p of POINTS) {
      for (let i = 0; i < 7; i++) {
        const x = p.x + rand(-18, 18);
        const z = p.z + rand(-18, 18);
        if (Math.hypot(x - p.x, z - p.z) < 4) continue;
        Math.random() < 0.5 ? solid(0x8d8460, 3.2, 1.05, 0.9, x, z) : solid(0x8d8460, 0.9, 1.05, 3.2, x, z);
      }
    }

    const wreck = (x: number, z: number) => {
      solid(0x2f3128, 3.2, 1.5, 6, x, z);
      const y = H(x, z);
      mesh(0x24261f, 2.2, 0.8, 2.4, x, y + 1.65, z);
      const g = tube(mats.mat(0x1b1c17), 0.13, 3.6, x + 0.5, y + 1.8, z + 2.4, null, 'z');
      g.rotation.z = 0.3;
      for (const sx of [-1.7, 1.7]) {
        for (let i = 0; i < 5; i++) tube(mats.mat(0x141512), 0.48, 0.35, x + sx, y + 0.35, z - 2.2 + i * 1.1, null, 'x');
      }
    };
    [[-6, 38], [8, -62], [-38, -4], [42, 22], [3, 78], [-48, -48], [50, -44]].forEach((a) => wreck(a[0], a[1]));

    for (const side of ['ua', 'ru'] as Side[]) {
      const b = BASES[side];
      const face = b.z > 0 ? -1 : 1;
      b.arsenal = { x: b.x - 14, z: b.z + face * 2 };
      b.locker = { x: b.x + 8, z: b.z + face * 12 };
      b.med = { x: b.x - 8, z: b.z + face * 12 };
      b.ammo = { x: b.x + 14, z: b.z + face * 2 };
      solid(0x4f5a3c, 10, 3.0, 6, b.x, b.z - face * 2);
      solid(0x5a5240, 8, 2.6, 5, b.arsenal.x, b.arsenal.z);
      solid(0x3a3830, 1.5, 1.2, 1.2, b.arsenal.x + 3, b.arsenal.z);
      solid(0x5a5240, 7, 2.4, 4.5, b.ammo.x, b.ammo.z);
      for (let i = 0; i < 4; i++) solid(0x6d5a3a, 1.1, 0.7, 0.8, b.ammo.x - 2 + i * 1.3, b.ammo.z + 1.5);
      solid(0xc9c0a8, 6, 2.5, 5, b.med.x, b.med.z);
      mesh(0xcc2222, 0.15, 1.2, 0.08, b.med.x, H(b.med.x, b.med.z) + 2.8, b.med.z);
      mesh(0xcc2222, 0.08, 1.2, 0.15, b.med.x, H(b.med.x, b.med.z) + 2.8, b.med.z);
      solid(0x9a6a52, 9, 2.8, 5.5, b.locker.x, b.locker.z);
      solid(0x4a4538, 12, 3.2, 7, b.x, b.z + face * 22);
      for (let a = 0; a < 16; a++) {
        const q = (a / 16) * Math.PI * 2;
        solid(0x8d8460, 2.2, 1.05, 1.1, b.x + Math.cos(q) * 20, b.z + Math.sin(q) * 16);
      }
      for (const sx of [-6, 6]) solid(0x8d8460, 2.5, 1.2, 1.2, b.x + sx, b.z + face * 18);
      for (const [pt, col] of [[b.arsenal, 0x886622], [b.locker, 0x446688], [b.med, 0xaa3333], [b.ammo, 0x668844]] as const) {
        mesh(col, 0.2, 1.8, 0.2, pt.x, H(pt.x, pt.z) + 0.9, pt.z);
      }
      mesh(0xcccccc, 0.12, 8, 0.12, b.x, H(b.x, b.z) + 4, b.z - face * 2);
    }

    for (let i = 0; i < 18; i++) {
      const x = rand(-180, 180);
      const z = rand(-160, 160);
      if (Math.abs(x) < 12 || POINTS.some((p) => Math.hypot(x - p.x, z - p.z) < 28)) continue;
      solid(0x6d6f68, rand(1.2, 2.2), rand(0.6, 1.1), rand(1.2, 2.2), x, z);
    }
    if (bags.length) instanced(new THREE.BoxGeometry(1, 1, 1), mats.mat(0x9b8e68, 'noise', { roughness: 0.9 }), bags, true);
    if (rocks.length) instanced(new THREE.DodecahedronGeometry(1, 0), mats.mat(0x77786f, 'noise'), rocks, true);

    {
      const mergeGeos = (geos: THREE.BufferGeometry[]) => {
        const parts = geos.map((g) => (g.index ? g.toNonIndexed() : g));
        let totalVerts = 0;
        for (const p of parts) totalVerts += p.attributes.position.count;
        const pos = new Float32Array(totalVerts * 3);
        const norm = new Float32Array(totalVerts * 3);
        const uv = new Float32Array(totalVerts * 2);
        let vOff = 0;
        for (const p of parts) {
          const pa = p.attributes.position;
          const na = p.attributes.normal;
          const ua = p.attributes.uv;
          const cnt = pa.count;
          for (let i = 0; i < cnt; i++) {
            const idx3 = (vOff + i) * 3;
            const idx2 = (vOff + i) * 2;
            pos[idx3] = pa.getX(i);
            pos[idx3 + 1] = pa.getY(i);
            pos[idx3 + 2] = pa.getZ(i);
            if (na) {
              norm[idx3] = na.getX(i);
              norm[idx3 + 1] = na.getY(i);
              norm[idx3 + 2] = na.getZ(i);
            }
            if (ua) {
              uv[idx2] = ua.getX(i);
              uv[idx2 + 1] = ua.getY(i);
            }
          }
          vOff += cnt;
          p.dispose();
        }
        const out = new THREE.BufferGeometry();
        out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
        out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        return out;
      };

      const spots: Array<[number, number, number]> = [];
      for (let i = 0; i < 2400 && spots.length < MAP.trees; i++) {
        const x = rand(-HALF - 30, HALF + 30);
        const z = rand(-HALF - 30, HALF + 30);
        if (
          (MAP.river && Math.abs(z - riverZ(x)) < 7) ||
          (MAP.terykon && Math.hypot(x - MAP.terykon.x, z - MAP.terykon.z) < MAP.terykon.r) ||
          Math.abs(x - Math.sin(z * 0.03) * 7) < 8 ||
          POINTS.some((p) => Math.hypot(x - p.x, z - p.z) < 25) ||
          Object.values(BASES).some((b) => Math.hypot(x - b.x, z - b.z) < 20)
        ) continue;
        if (Math.sin(x * 0.05) + Math.cos(z * 0.043) < 0.1 && Math.random() < 0.8) continue;
        spots.push([x, z, rand(0.78, 1.38)]);
      }

      const pineTrunkList: number[][] = [];
      const birchTrunkList: number[][] = [];
      const oakTrunkList: number[][] = [];
      const pineCrownList: number[][] = [];
      const birchCrownList: number[][] = [];
      const oakCrownList: number[][] = [];
      const stumpList: number[][] = [];

      spots.forEach(([x, z, s], i) => {
        const y = H(x, z) - 0.10;
        trunks.push({ x, z, r: 0.28 * s });
        const rotY = rand(0, Math.PI * 2);
        if (Math.random() < MAP.bare) {
          const h = rand(0.65, 1.35) * s;
          stumpList.push([x, y, z, s, h, s, rotY]);
        } else if (i % 5 === 0) {
          const hs = s * rand(0.92, 1.15);
          const ws = s * rand(0.92, 1.18);
          oakTrunkList.push([x, y, z, s, hs, s, rotY]);
          oakCrownList.push([x, y, z, ws, hs, ws, rotY]);
        } else if (i % 3) {
          const hs = s * rand(0.94, 1.18);
          pineTrunkList.push([x, y, z, s, hs, s, rotY]);
          pineCrownList.push([x, y, z, s * rand(0.90, 1.12), hs, s * rand(0.90, 1.12), rotY]);
        } else {
          const hs = s * rand(0.95, 1.20);
          const ws = s * rand(0.88, 1.14);
          birchTrunkList.push([x, y, z, s * 0.88, hs, s * 0.88, rotY]);
          birchCrownList.push([x, y, z, ws, hs, ws, rotY]);
        }
      });

      const makeFlaredTrunk = (rTop: number, rBot: number, height: number, flareHeight: number, swayAmp: number, uvTilesY: number) => {
        const g = new THREE.CylinderGeometry(rTop, rBot, height, 11, 7);
        g.translate(0, height * 0.5, 0);
        const p = g.attributes.position;
        const u = g.attributes.uv;
        for (let i = 0; i < p.count; i++) {
          let vx = p.getX(i);
          const vy = p.getY(i);
          let vz = p.getZ(i);
          if (vy < flareHeight) {
            const f = 1 + ((flareHeight - vy) / flareHeight) * 0.82;
            const rootLobe = 1 + 0.20 * Math.sin(Math.atan2(vz, vx) * 4 + 0.6) * (1 - vy / flareHeight);
            vx *= f * rootLobe;
            vz *= f * rootLobe;
          }
          const t = clamp(vy / height, 0, 1);
          vx += Math.sin(t * Math.PI * 1.4) * swayAmp;
          vz += Math.cos(t * Math.PI * 1.0) * swayAmp * 0.65;
          p.setXYZ(i, vx, vy, vz);
          u.setY(i, u.getY(i) * uvTilesY);
        }
        g.computeVertexNormals();
        return g;
      };

      const makeBranch = (rTop: number, rBot: number, len: number, ox: number, oy: number, oz: number, rx: number, ry: number, rz: number) => {
        const b = new THREE.CylinderGeometry(rTop, rBot, len, 6, 1);
        b.translate(0, len * 0.5, 0);
        b.rotateX(rx);
        b.rotateZ(rz);
        b.rotateY(ry);
        b.translate(ox, oy, oz);
        const u = b.attributes.uv;
        for (let i = 0; i < u.count; i++) u.setY(i, u.getY(i) * 1.5);
        return b;
      };

      const addTreeWind = (mat: THREE.Material, minY: number, maxY: number, amp: number, midY: number, crownRad: number, isDepth = false) => {
        mat.customProgramCacheKey = () => `treeWindV2_${minY}_${maxY}_${amp}_${midY}_${crownRad}_${isDepth ? 1 : 0}`;
        mat.onBeforeCompile = (shader) => {
          shader.uniforms.uGrassTime = grassTimeU;
          shader.vertexShader =
            'uniform float uGrassTime;\nvarying float vCrownAO;\n' +
            shader.vertexShader.replace(
              '#include <project_vertex>',
              `vec4 mvPosition = vec4( transformed, 1.0 );
              vCrownAO = 1.0;
              #ifdef USE_INSTANCING
                mvPosition = instanceMatrix * mvPosition;
                float treeH = clamp((position.y - ${minY.toFixed(2)}) / ${(maxY - minY).toFixed(2)}, 0.0, 1.0);
                float treeBend = treeH * treeH;
                vCrownAO = clamp(length(position - vec3(0.0, ${midY.toFixed(2)}, 0.0)) / ${crownRad.toFixed(2)}, 0.0, 1.0);
                vec3 tBase = instanceMatrix[3].xyz;
                float tGust = 0.5 + 0.5 * sin(tBase.x * 0.08 + tBase.z * 0.06 + uGrassTime * 1.35);
                float tFlutter = sin(position.x * 2.1 + position.z * 1.8 + uGrassTime * 3.6) * 0.5;
                mvPosition.x -= (${amp.toFixed(3)} * 0.45 + ${amp.toFixed(3)} * tGust + 0.03 * tFlutter) * treeBend;
                mvPosition.z -= (${amp.toFixed(3)} * 0.22 * tGust) * treeBend;
              #endif
              mvPosition = modelViewMatrix * mvPosition;
              gl_Position = projectionMatrix * mvPosition;`
            );
          if (!isDepth) {
            shader.fragmentShader =
              'varying float vCrownAO;\n' +
              shader.fragmentShader.replace(
                '#include <color_fragment>',
                `#include <color_fragment>
                diffuseColor.rgb *= mix(0.46, 1.14, vCrownAO);`
              );
          }
        };
      };

      // Stump geometry (snapped dead tree with jagged branches)
      const stumpGeo = mergeGeos([
        makeFlaredTrunk(0.13, 0.31, 2.75, 0.6, 0.08, 2.3),
        makeBranch(0.025, 0.08, 1.25, 0.05, 1.65, 0, 0.55, 0.4, 0.72),
        makeBranch(0.02, 0.065, 1.05, -0.04, 2.02, 0.04, -0.45, 2.5, -0.68),
        makeBranch(0.025, 0.05, 0.72, 0.02, 2.45, -0.02, 0.35, 4.4, 0.48),
      ]);

      // Pine trunk (tall tapering trunk + lower dead branch stubs)
      const pineTrunkGeo = mergeGeos([
        makeFlaredTrunk(0.04, 0.30, 6.8, 0.72, 0.06, 4.2),
        makeBranch(0.015, 0.04, 0.55, 0.08, 1.75, 0.04, 0.3, 0.8, 1.25),
        makeBranch(0.015, 0.038, 0.50, -0.06, 2.15, -0.05, -0.2, 3.1, -1.2),
        makeBranch(0.014, 0.035, 0.45, 0.04, 2.55, -0.06, 0.4, 4.9, 1.15),
      ]);

      // Birch trunk (slender graceful trunk + multi-forked upper branches)
      const birchTrunkGeo = mergeGeos([
        makeFlaredTrunk(0.05, 0.25, 5.2, 0.62, 0.11, 3.8),
        makeBranch(0.024, 0.068, 2.05, 0.04, 2.85, 0.02, 0.38, 0.2, 0.48),
        makeBranch(0.022, 0.062, 1.95, -0.04, 3.15, -0.02, -0.42, 2.1, -0.45),
        makeBranch(0.020, 0.055, 1.85, 0.02, 3.55, 0.04, 0.45, 4.0, 0.40),
        makeBranch(0.018, 0.045, 1.65, -0.02, 4.05, -0.03, -0.35, 5.3, -0.34),
        makeBranch(0.015, 0.035, 1.35, 0.03, 4.45, 0.01, 0.25, 1.2, 0.30),
      ]);

      // Oak / broadleaf trunk (thick rugged trunk + spreading heavy boughs)
      const oakTrunkGeo = mergeGeos([
        makeFlaredTrunk(0.09, 0.36, 4.3, 0.78, 0.09, 3.0),
        makeBranch(0.04, 0.11, 2.2, 0.04, 2.55, 0.02, 0.55, 0.3, 0.62),
        makeBranch(0.036, 0.10, 2.1, -0.04, 2.75, -0.03, -0.52, 1.9, -0.60),
        makeBranch(0.034, 0.09, 1.95, 0.02, 3.10, 0.04, 0.58, 3.6, 0.52),
        makeBranch(0.030, 0.08, 1.85, -0.03, 3.35, -0.02, -0.48, 5.1, -0.45),
        makeBranch(0.025, 0.065, 1.55, 0.01, 3.85, 0.01, 0.22, 0.9, 0.28),
      ]);

      // Pine bough crown geometry (7 layered radial tiers of 3D V-shaped + vertical crossed needle sprays)
      const pineBoughs: THREE.BufferGeometry[] = [];
      const addPineBough = (y: number, yaw: number, len: number, width: number, droop: number) => {
        for (const roll of [-0.46, 0.46]) {
          const p = new THREE.PlaneGeometry(width, len, 1, 2);
          p.translate(0, len * 0.5, 0);
          const pa = p.attributes.position;
          for (let i = 0; i < pa.count; i++) {
            const dist = pa.getY(i);
            const t = dist / len;
            pa.setZ(i, pa.getZ(i) + t * t * len * 0.26);
          }
          p.computeVertexNormals();
          p.rotateZ(roll);
          p.rotateX(Math.PI * 0.5 + droop);
          p.rotateY(yaw);
          p.translate(Math.sin(yaw) * 0.06, y, Math.cos(yaw) * 0.06);
          pineBoughs.push(p);
        }
      };

      const pineTiers = [
        { y: 2.35, count: 6, len: 2.25, w: 1.32, droop: 0.28, off: 0.0 },
        { y: 3.10, count: 6, len: 2.02, w: 1.20, droop: 0.24, off: 0.52 },
        { y: 3.82, count: 6, len: 1.78, w: 1.08, droop: 0.19, off: 0.22 },
        { y: 4.50, count: 5, len: 1.50, w: 0.96, droop: 0.14, off: 0.85 },
        { y: 5.15, count: 5, len: 1.22, w: 0.82, droop: 0.08, off: 0.38 },
        { y: 5.75, count: 4, len: 0.92, w: 0.68, droop: 0.02, off: 0.95 },
        { y: 6.28, count: 4, len: 0.65, w: 0.54, droop: -0.08, off: 0.15 },
      ];
      for (const tier of pineTiers) {
        for (let k = 0; k < tier.count; k++) {
          const a = tier.off + (k / tier.count) * Math.PI * 2 + (k % 2 ? 0.12 : -0.12);
          addPineBough(tier.y + (k % 2) * 0.12, a, tier.len * (k % 2 ? 0.93 : 1.05), tier.w, tier.droop);
        }
      }
      // Crown leader spire + inner crossed needle clusters (no ConeGeometry shell)
      for (let k = 0; k < 3; k++) {
        const topCard = new THREE.PlaneGeometry(0.72, 1.25);
        topCard.translate(0, 6.75, 0);
        topCard.rotateY((k / 3) * Math.PI);
        pineBoughs.push(topCard);
      }
      for (let k = 0; k < 4; k++) {
        const core = new THREE.PlaneGeometry(1.15, 2.4);
        core.translate(0, 4.3, 0);
        core.rotateY((k / 4) * Math.PI + 0.2);
        pineBoughs.push(core);
      }
      const pineCrownGeo = mergeGeos(pineBoughs);

      // Birch airy layered leaf-spray canopy
      const leafCards: THREE.BufferGeometry[] = [];
      const addLeafCluster = (cx: number, cy: number, cz: number, rad: number, count: number, outList: THREE.BufferGeometry[]) => {
        for (let k = 0; k < count; k++) {
          const p = new THREE.PlaneGeometry(rad * 1.75, rad * 1.65);
          p.rotateX(((k % 2) * 2 - 1) * 0.42 + (k % 3 - 1) * 0.15);
          p.rotateZ(((k >> 1) * 2 - 1) * 0.28);
          p.rotateY((k / count) * Math.PI + cx * 0.8 + cz * 0.4);
          p.translate(cx, cy, cz);
          outList.push(p);
        }
      };
      addLeafCluster(0, 5.15, 0, 1.18, 5, leafCards);
      addLeafCluster(0.95, 4.25, 0.42, 0.98, 4, leafCards);
      addLeafCluster(-0.90, 4.42, -0.38, 0.96, 4, leafCards);
      addLeafCluster(0.28, 3.88, -0.92, 0.92, 4, leafCards);
      addLeafCluster(-0.34, 4.02, 0.90, 0.94, 4, leafCards);
      addLeafCluster(0.12, 6.08, 0.06, 0.84, 4, leafCards);
      addLeafCluster(-0.55, 5.45, 0.58, 0.86, 3, leafCards);
      addLeafCluster(0.58, 5.35, -0.52, 0.86, 3, leafCards);
      const birchCrownGeo = mergeGeos(leafCards);

      // Broadleaf oak full spreading canopy
      const oakCards: THREE.BufferGeometry[] = [];
      addLeafCluster(0, 4.65, 0, 1.48, 5, oakCards);
      addLeafCluster(1.28, 3.85, 0.48, 1.24, 5, oakCards);
      addLeafCluster(-1.22, 3.95, -0.44, 1.22, 5, oakCards);
      addLeafCluster(0.36, 3.72, -1.24, 1.18, 4, oakCards);
      addLeafCluster(-0.42, 3.80, 1.20, 1.18, 4, oakCards);
      addLeafCluster(0.85, 5.15, -0.78, 1.05, 4, oakCards);
      addLeafCluster(-0.82, 5.20, 0.72, 1.05, 4, oakCards);
      addLeafCluster(0.0, 5.82, 0.0, 1.02, 4, oakCards);
      const oakCrownGeo = mergeGeos(oakCards);

      mats.TEX.pineNeedles.wrapS = mats.TEX.pineNeedles.wrapT = THREE.ClampToEdgeWrapping;
      mats.TEX.foliage.wrapS = mats.TEX.foliage.wrapT = THREE.ClampToEdgeWrapping;

      const stumpMat = mats.mat(0x6b6052, 'bark', { roughness: 0.95, metalness: 0.0, bumpTex: 'bark', bumpScale: 0.07 });
      const pineTrunkMat = mats.mat(0xd8cfc2, 'bark', { roughness: 0.93, metalness: 0.0, bumpTex: 'bark', bumpScale: 0.065 });
      const oakTrunkMat = mats.mat(0xb8aa98, 'bark', { roughness: 0.95, metalness: 0.0, bumpTex: 'bark', bumpScale: 0.075 });
      const birchTrunkMat = mats.mat(0xf2efe8, 'birch', { roughness: 0.80, metalness: 0.0, bumpTex: 'birch', bumpScale: 0.04 });

      const pineLeafMat = new THREE.MeshStandardMaterial({
        map: mats.TEX.pineNeedles,
        color: 0xe2eed6,
        alphaTest: 0.34,
        side: THREE.DoubleSide,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.24,
      });
      addTreeWind(pineLeafMat, 2.1, 7.2, 0.16, 4.5, 2.5, false);

      const birchLeafMat = new THREE.MeshStandardMaterial({
        map: mats.TEX.foliage,
        color: 0xe8f2cf,
        alphaTest: 0.36,
        side: THREE.DoubleSide,
        roughness: 0.82,
        metalness: 0.0,
        envMapIntensity: 0.28,
      });
      addTreeWind(birchLeafMat, 2.6, 6.9, 0.22, 4.8, 2.2, false);

      const oakLeafMat = new THREE.MeshStandardMaterial({
        map: mats.TEX.foliage,
        color: 0xc2d89f,
        alphaTest: 0.36,
        side: THREE.DoubleSide,
        roughness: 0.84,
        metalness: 0.0,
        envMapIntensity: 0.26,
      });
      addTreeWind(oakLeafMat, 2.4, 6.7, 0.15, 4.5, 2.7, false);

      if (stumpList.length) instanced(stumpGeo, stumpMat, stumpList, true);
      if (pineTrunkList.length) instanced(pineTrunkGeo, pineTrunkMat, pineTrunkList, true);
      if (birchTrunkList.length) instanced(birchTrunkGeo, birchTrunkMat, birchTrunkList, true);
      if (oakTrunkList.length) instanced(oakTrunkGeo, oakTrunkMat, oakTrunkList, true);

      if (pineCrownList.length) {
        const im = instanced(pineCrownGeo, pineLeafMat, pineCrownList, !isTouch);
        const pineDepthMat = new THREE.MeshDepthMaterial({
          depthPacking: THREE.RGBADepthPacking,
          map: mats.TEX.pineNeedles,
          alphaTest: 0.34,
          side: THREE.DoubleSide,
        });
        addTreeWind(pineDepthMat, 2.1, 7.2, 0.16, 4.5, 2.5, true);
        im.customDepthMaterial = pineDepthMat;
        const tint = new THREE.Color();
        for (let i = 0; i < pineCrownList.length; i++) {
          const v = rand(0.84, 1.15);
          tint.setRGB(v * rand(0.92, 1.03), v * rand(0.96, 1.06), v * rand(0.88, 1.0));
          im.setColorAt(i, tint);
        }
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }

      if (birchCrownList.length) {
        const im = instanced(birchCrownGeo, birchLeafMat, birchCrownList, !isTouch);
        const birchDepthMat = new THREE.MeshDepthMaterial({
          depthPacking: THREE.RGBADepthPacking,
          map: mats.TEX.foliage,
          alphaTest: 0.36,
          side: THREE.DoubleSide,
        });
        addTreeWind(birchDepthMat, 2.6, 6.9, 0.22, 4.8, 2.2, true);
        im.customDepthMaterial = birchDepthMat;
        const tint = new THREE.Color();
        for (let i = 0; i < birchCrownList.length; i++) {
          const v = rand(0.88, 1.18);
          tint.setRGB(v * rand(0.96, 1.10), v * rand(0.96, 1.06), v * rand(0.76, 0.94));
          im.setColorAt(i, tint);
        }
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }

      if (oakCrownList.length) {
        const im = instanced(oakCrownGeo, oakLeafMat, oakCrownList, !isTouch);
        const oakDepthMat = new THREE.MeshDepthMaterial({
          depthPacking: THREE.RGBADepthPacking,
          map: mats.TEX.foliage,
          alphaTest: 0.36,
          side: THREE.DoubleSide,
        });
        addTreeWind(oakDepthMat, 2.4, 6.7, 0.15, 4.5, 2.7, true);
        im.customDepthMaterial = oakDepthMat;
        const tint = new THREE.Color();
        for (let i = 0; i < oakCrownList.length; i++) {
          const v = rand(0.82, 1.14);
          tint.setRGB(v * rand(0.92, 1.06), v * rand(0.96, 1.05), v * rand(0.80, 0.94));
          im.setColorAt(i, tint);
        }
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
    }

    {
      const blade = (() => {
        const c = document.createElement('canvas');
        c.width = c.height = 512;
        const g = c.getContext('2d')!;
        // Low undergrowth clover & turf herbs near roots
        for (let i = 0; i < 36; i++) {
          const x = rand(34, 478);
          const y = rand(410, 504);
          const v = rand(120, 210) | 0;
          g.fillStyle = `rgb(${(v * 0.24) | 0},${(v * 0.56) | 0},${(v * 0.14) | 0})`;
          for (let l = 0; l < 3; l++) {
            const ang = (l / 3) * Math.PI * 2 + rand(-0.3, 0.3);
            g.beginPath();
            g.ellipse(x + Math.cos(ang) * 7, y + Math.sin(ang) * 5, 7.5, 5, ang, 0, Math.PI * 2);
            g.fill();
          }
        }
        // Main curving meadow blades with subtle central rib highlight
        for (let i = 0; i < 145; i++) {
          const x = rand(24, 488);
          const h = rand(165, 488);
          const bw = rand(5.2, 10.6);
          const curve = rand(-46, 14);
          const tipX = x + curve * 1.45;
          const tipY = 512 - h;
          const v = rand(145, 252) | 0;
          const gr = g.createLinearGradient(x, 512, tipX, tipY);
          gr.addColorStop(0, `rgb(${(v * 0.20) | 0},${(v * 0.54) | 0},${(v * 0.12) | 0})`);
          gr.addColorStop(0.45, `rgb(${(v * 0.40) | 0},${(v * 0.80) | 0},${(v * 0.22) | 0})`);
          gr.addColorStop(0.85, `rgb(${(v * 0.62) | 0},${(v * 0.94) | 0},${(v * 0.30) | 0})`);
          gr.addColorStop(1, `rgb(${(v * 0.74) | 0},${v | 0},${(v * 0.40) | 0})`);
          g.fillStyle = gr;
          g.beginPath();
          g.moveTo(x - bw, 512);
          g.quadraticCurveTo(x + curve * 0.35 - bw * 0.42, 512 - h * 0.54, tipX, tipY);
          g.quadraticCurveTo(x + curve * 0.35 + bw * 0.42, 512 - h * 0.54, x + bw, 512);
          g.closePath();
          g.fill();
          if (bw > 7.4) {
            g.strokeStyle = `rgba(${(v * 0.76) | 0},${v | 0},${(v * 0.44) | 0},0.35)`;
            g.lineWidth = 1.4;
            g.beginPath();
            g.moveTo(x, 512);
            g.quadraticCurveTo(x + curve * 0.35, 512 - h * 0.54, tipX, tipY + 12);
            g.stroke();
          }
        }
        // Subtle wild field seed-head stalks
        for (let i = 0; i < 6; i++) {
          const x = rand(65, 447);
          const h = rand(380, 495);
          const curve = rand(-38, -8);
          const tipX = x + curve * 1.3;
          const tipY = 512 - h;
          g.strokeStyle = 'rgb(112,158,52)';
          g.lineWidth = 2.4;
          g.beginPath();
          g.moveTo(x, 512);
          g.quadraticCurveTo(x + curve * 0.35, 512 - h * 0.55, tipX, tipY);
          g.stroke();
          for (let k = 0; k < 10; k++) {
            const t = k / 10;
            const sy = tipY + t * 58;
            const sx = tipX - curve * 0.2 * t;
            g.fillStyle = k % 2 ? 'rgb(168,186,84)' : 'rgb(142,166,68)';
            g.beginPath();
            g.ellipse(sx + (k % 2 ? 4 : -4), sy, 5, 2.6, k % 2 ? 0.4 : -0.4, 0, Math.PI * 2);
            g.fill();
          }
        }
        const t = new THREE.CanvasTexture(c);
        t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
        t.anisotropy = mats.maxAniso;
        t.colorSpace = THREE.SRGBColorSpace;
        return t;
      })();

      const geo = new THREE.PlaneGeometry(1, 1, 1, 3);
      geo.translate(0, 0.5, 0);
      geo.rotateX(0.08);
      const nr = geo.attributes.normal;
      for (let i = 0; i < nr.count; i++) nr.setXYZ(i, 0, 1, 0);

      const G = isTouch ? 86 : 136;
      const STEP = isTouch ? 1.22 : 1.08;
      const halfG = G >> 1;
      const outerRadius = halfG * STEP;
      const fadeStart = outerRadius - 20;
      const fadeSpan = 18;

      const gm = new THREE.MeshStandardMaterial({
        map: blade,
        color: MAP.grass,
        alphaTest: 0.25,
        side: THREE.DoubleSide,
        roughness: 0.84,
        metalness: 0,
        envMapIntensity: 0.26,
        depthWrite: true,
      });
      gm.customProgramCacheKey = () => `grassRealistic_v4_${G}`;
      gm.onBeforeCompile = (shader) => {
        shader.uniforms.uGrassTime = grassTimeU;
        shader.uniforms.uGrassCam = grassCamU;
        shader.uniforms.uGrassActor = grassActorU;
        shader.vertexShader =
          'uniform float uGrassTime;\nuniform vec2 uGrassCam;\nuniform vec4 uGrassActor;\nvarying float vGrassTip;\nvarying float vGrassSun;\n' +
          shader.vertexShader.replace(
            '#include <project_vertex>',
            `vec4 mvPosition = vec4( transformed, 1.0 );
            vGrassTip = 0.0;
            vGrassSun = 0.0;
            #ifdef USE_INSTANCING
              mvPosition = instanceMatrix * mvPosition;
              vec3 wBase = instanceMatrix[3].xyz;
              float vis = step(0.01, length(instanceMatrix[1].xyz));
              float camDist = length(wBase.xz - uGrassCam);
              float edgeFade = vis * clamp(1.0 - max(0.0, camDist - ${fadeStart.toFixed(1)}) / ${fadeSpan.toFixed(1)}, 0.0, 1.0);
              float hTip = clamp(position.y, 0.0, 1.0);
              vGrassTip = hTip;
              vec3 viewDirW = normalize(cameraPosition - wBase + vec3(0.0001));
              float sunCos = clamp(dot(-viewDirW, normalize(vec3(0.55, 0.72, 0.35))), 0.0, 1.0);
              vGrassSun = sunCos * sunCos;
              float hBend = hTip * hTip * (0.55 + 0.45 * hTip) * edgeFade;
              float gustWave = 0.5 + 0.5 * (
                sin(wBase.x * 0.11 + wBase.z * 0.07 + uGrassTime * 1.85) * 0.62
                + sin(wBase.x * 0.27 - wBase.z * 0.19 + uGrassTime * 3.15) * 0.38
              );
              float flutter = 0.5 + 0.5 * sin(wBase.x * 1.7 + wBase.z * 1.3 + uGrassTime * 6.4);
              float leanLeft = 0.16 + 0.27 * gustWave + 0.05 * flutter;
              mvPosition.x -= leanLeft * hBend;
              mvPosition.z -= (0.04 + 0.09 * gustWave + (flutter - 0.5) * 0.03) * hBend;
              float yDrop = leanLeft * leanLeft * 0.35 * hBend;
              if (uGrassActor.z > 0.1) {
                vec2 toTuft = wBase.xz - uGrassActor.xy;
                float aDist = length(toTuft);
                float push = clamp(1.0 - aDist / uGrassActor.z, 0.0, 1.0);
                if (push > 0.0) {
                  vec2 pushDir = aDist > 0.01 ? toTuft / aDist : vec2(-1.0, 0.0);
                  float pAmt = push * push * hTip * uGrassActor.w;
                  mvPosition.x += pushDir.x * pAmt * 0.65;
                  mvPosition.z += pushDir.y * pAmt * 0.65;
                  yDrop += pAmt * 0.45;
                }
              }
              mvPosition.y = wBase.y + (mvPosition.y - wBase.y) * edgeFade - yDrop;
            #endif
            mvPosition = modelViewMatrix * mvPosition;
            gl_Position = projectionMatrix * mvPosition;`
          );
        shader.fragmentShader =
          'varying float vGrassTip;\nvarying float vGrassSun;\n' +
          shader.fragmentShader.replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            diffuseColor.rgb *= mix(0.60, 1.08, vGrassTip);
            diffuseColor.rgb += vec3(0.13, 0.20, 0.03) * (vGrassTip * vGrassTip) * (0.28 + 0.72 * vGrassSun);`
          );
      };

      const totalInstances = G * G * 3;
      const im = new THREE.InstancedMesh(geo, gm, totalInstances);
      im.castShadow = false;
      im.receiveShadow = true;
      im.frustumCulled = false;
      buildRoot!.add(im);

      const slotGx = new Int32Array(G * G).fill(0x7fffffff);
      const slotGz = new Int32Array(G * G).fill(0x7fffffff);
      const dummy = new THREE.Object3D();
      const tint = new THREE.Color();
      const bareCut = MAP.bare > 0.5 ? -0.84 : -0.92;
      let lastBaseGx = 0x7fffffff;
      let lastBaseGz = 0x7fffffff;

      const hash = (ix: number, iz: number, salt: number) => {
        let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(salt, 1442695041);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
      };
      const mod = (n: number, m: number) => ((n % m) + m) % m;

      grassUpdater = (camX: number, camZ: number) => {
        const baseGx = Math.round(camX / STEP);
        const baseGz = Math.round(camZ / STEP);
        if (baseGx === lastBaseGx && baseGz === lastBaseGz) return;
        lastBaseGx = baseGx;
        lastBaseGz = baseGz;
        const minGx = baseGx - halfG;
        const minGz = baseGz - halfG;
        let dirty = false;

        for (let sz = 0; sz < G; sz++) {
          const gz = minGz + mod(sz - minGz, G);
          for (let sx = 0; sx < G; sx++) {
            const slot = sz * G + sx;
            const gx = minGx + mod(sx - minGx, G);
            if (gx === slotGx[slot] && gz === slotGz[slot]) continue;
            slotGx[slot] = gx;
            slotGz[slot] = gz;
            dirty = true;

            const idx = slot * 3;
            const wx = (gx + (hash(gx, gz, 1) - 0.5) * 0.88) * STEP;
            const wz = (gz + (hash(gx, gz, 2) - 0.5) * 0.88) * STEP;

            let hide =
              Math.abs(wx) > HALF + 60 ||
              Math.abs(wz) > HALF + 60 ||
              (MAP.river && Math.abs(wz - riverZ(wx)) < 4.2) ||
              isRoad(wx, wz) ||
              isTrench(wx, wz);

            if (!hide) {
              for (let bi = 0; bi < boxes.length; bi++) {
                const b = boxes[bi];
                if (wx > b.x0 - 0.25 && wx < b.x1 + 0.25 && wz > b.z0 - 0.25 && wz < b.z1 + 0.25) {
                  hide = true;
                  break;
                }
              }
            }
            if (!hide) {
              for (let ci = 0; ci < craters.length; ci++) {
                const c = craters[ci];
                const dx = wx - c.x;
                const dz = wz - c.z;
                if (dx * dx + dz * dz < c.r * c.r * 0.42) {
                  hide = true;
                  break;
                }
              }
            }
            if (!hide && MAP.chalk && Math.hypot(wx - 105, wz - 20) < 38 && Math.sin(wx * 0.4) + Math.sin(wz * 0.33 + wx * 0.1) > 0.35) {
              hide = true;
            }
            if (!hide && MAP.terykon && Math.hypot(wx - MAP.terykon.x, wz - MAP.terykon.z) < MAP.terykon.r * 0.82) {
              hide = true;
            }

            const patch =
              Math.sin(wx * 0.044 + Math.cos(wz * 0.036)) * 0.54 +
              Math.cos(wz * 0.051 - wx * 0.029) * 0.46 +
              (hash(gx, gz, 3) - 0.5) * 0.22;
            if (!hide && patch < bareCut) hide = true;

            if (hide) {
              dummy.position.set(wx, -500, wz);
              dummy.rotation.set(0, 0, 0);
              dummy.scale.set(0, 0, 0);
              dummy.updateMatrix();
              im.setMatrixAt(idx, dummy.matrix);
              im.setMatrixAt(idx + 1, dummy.matrix);
              im.setMatrixAt(idx + 2, dummy.matrix);
              tint.setRGB(1, 1, 1);
              im.setColorAt(idx, tint);
              im.setColorAt(idx + 1, tint);
              im.setColorAt(idx + 2, tint);
              continue;
            }

            const wy = terrainY(wx, wz) - 0.04;
            const edgeScale = clamp((patch - bareCut) / 0.22, 0.58, 1.0);
            const s = (1.32 + hash(gx, gz, 4) * 0.86) * (0.88 + 0.12 * edgeScale);
            const h = (0.38 + hash(gx, gz, 5) * 0.48) * edgeScale;
            const a = hash(gx, gz, 6) * Math.PI;

            dummy.position.set(wx, wy, wz);
            dummy.rotation.set(0, a, 0);
            dummy.scale.set(s, h, 1);
            dummy.updateMatrix();
            im.setMatrixAt(idx, dummy.matrix);

            dummy.rotation.set(0, a + 1.047, 0);
            dummy.scale.set(s * 0.94, h * 1.04, 1);
            dummy.updateMatrix();
            im.setMatrixAt(idx + 1, dummy.matrix);

            dummy.rotation.set(0, a + 2.094, 0);
            dummy.scale.set(s * 0.9, h * 0.92, 1);
            dummy.updateMatrix();
            im.setMatrixAt(idx + 2, dummy.matrix);

            const shade = 0.85 + hash(gx, gz, 7) * 0.30;
            tint.setRGB(
              shade * (0.88 + hash(gx, gz, 8) * 0.14),
              shade * (0.95 + hash(gx, gz, 9) * 0.12),
              shade * (0.84 + hash(gx, gz, 10) * 0.12)
            );
            im.setColorAt(idx, tint);
            im.setColorAt(idx + 1, tint);
            im.setColorAt(idx + 2, tint);
          }
        }

        if (dirty) {
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;
        }
      };

      grassUpdater(0, 0);
    }

    if (MAP.river) {
      const g = new THREE.PlaneGeometry(HALF * 2 + 80, 8.5, 120, 2);
      g.rotateX(-Math.PI / 2);
      const q = g.attributes.position;
      for (let i = 0; i < q.count; i++) {
        const x = q.getX(i);
        const zr = riverZ(x);
        q.setXYZ(i, x, H(x, zr) + 0.38, q.getZ(i) + zr);
      }
      g.computeVertexNormals();
      waterNormTex = mats.TEX.waterNorm.clone();
      waterNormTex.wrapS = waterNormTex.wrapT = THREE.RepeatWrapping;
      waterNormTex.repeat.set(42, 2);
      waterNormTex.needsUpdate = true;
      buildRoot.add(
        new THREE.Mesh(
          g,
          new THREE.MeshStandardMaterial({
            color: 0x234452,
            transparent: true,
            opacity: 0.84,
            roughness: 0.06,
            metalness: 0.35,
            bumpMap: waterNormTex,
            bumpScale: 0.18,
            envMapIntensity: 1.5,
          })
        )
      );
    } else {
      waterNormTex = null;
    }

    if (MAP.terykon) {
      const x = 92;
      const z = 2;
      const y = H(x, z);
      for (const [a, b] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
        const m = tube(mats.mat(0x4a3428, 'metal'), 0.18, 16, x + a * 0.65, y + 7.6, z + b * 0.65);
        m.rotation.set(-b * 0.08, 0, a * 0.08);
        trunks.push({ x: x + a, z: z + b, r: 0.25 });
      }
      for (let k = 1; k < 5; k++) mesh(0x4a3428, 3.6 - k * 0.4, 0.18, 3.6 - k * 0.4, x, y + k * 3, z);
      tube(mats.mat(0x222222, 'metal'), 1.5, 0.25, x, y + 15.6, z, null, 'x');
    }

    POINTS.forEach((p) => {
      const y = H(p.x, p.z);
      mesh(0xcccccc, 0.14, 7, 0.14, p.x, y + 3.5, p.z);
      const geo = new THREE.PlaneGeometry(2.4, 1.6, 14, 4);
      geo.translate(1.2, 0, 0);
      p.base = Float32Array.from(geo.attributes.position.array);
      p.ground = y;
      p.cloth = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.7, metalness: 0 }));
      p.cloth.castShadow = true;
      p.cloth.frustumCulled = false;
      p.cloth.position.set(p.x + 0.08, y + 6, p.z);
      p.cloth.visible = false;
      buildRoot!.add(p.cloth);
      p.flag = null;
      p.raise = 0;
    });

    buildRoot = null;
  }

  function collide(pos: THREE.Vector3, r: number, feet: number, skipVehicles = false) {
    const head = feet + 1.7;
    for (const b of boxes) {
      if (head < b.y0 || feet > b.y1 + 0.15) continue;
      const cx = clamp(pos.x, b.x0, b.x1);
      const cz = clamp(pos.z, b.z0, b.z1);
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      const rr = r * r;
      if (d2 >= rr) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        pos.x = cx + (dx / d) * r;
        pos.z = cz + (dz / d) * r;
      } else {
        const e = [pos.x - b.x0, b.x1 - pos.x, pos.z - b.z0, b.z1 - pos.z];
        const i = e.indexOf(Math.min(...e));
        if (i === 0) pos.x = b.x0 - r;
        else if (i === 1) pos.x = b.x1 + r;
        else if (i === 2) pos.z = b.z0 - r;
        else pos.z = b.z1 + r;
      }
    }
    for (const t of trunks) {
      const dx = pos.x - t.x;
      const dz = pos.z - t.z;
      const m = r + t.r;
      const d2 = dx * dx + dz * dz;
      if (d2 < m * m && d2 > 1e-8) {
        const d = Math.sqrt(d2);
        pos.x = t.x + (dx / d) * m;
        pos.z = t.z + (dz / d) * m;
      }
    }
    if (!skipVehicles) {
      for (const v of vehicles) {
        if (v.hp <= 0 || !v.g || !v.g.visible || v.driver === 'player') continue;
        const hw = v.type === 'tank' ? 1.85 : v.type === 'btr' ? 1.5 : v.type === 'truck' ? 1.35 : 1.15;
        const hd = v.type === 'tank' ? 3.55 : v.type === 'btr' ? 3.05 : v.type === 'truck' ? 3.1 : 2.2;
        const dx = pos.x - v.pos.x;
        const dz = pos.z - v.pos.z;
        const ca = Math.cos(v.yaw);
        const sa = Math.sin(v.yaw);
        const lx = dx * ca - dz * sa;
        const lz = dx * sa + dz * ca;
        const clx = clamp(lx, -hw, hw);
        const clz = clamp(lz, -hd, hd);
        const ex = lx - clx;
        const ez = lz - clz;
        const d2 = ex * ex + ez * ez;
        if (d2 < r * r) {
          let nlx = lx;
          let nlz = lz;
          if (d2 > 1e-6) {
            const d = Math.sqrt(d2);
            nlx = clx + (ex / d) * (r + 0.04);
            nlz = clz + (ez / d) * (r + 0.04);
          } else {
            nlx = hw + r;
          }
          pos.x = v.pos.x + nlx * ca + nlz * sa;
          pos.z = v.pos.z - nlx * sa + nlz * ca;
        }
      }
    }
    pos.x = clamp(pos.x, -HALF, HALF);
    pos.z = clamp(pos.z, -HALF, HALF);
  }

  function rayBox(o: THREE.Vector3, d: THREE.Vector3, b: BoxObstacle) {
    let t0 = 0;
    let t1 = 1e9;
    for (const [k, lo, hi] of [['x', 'x0', 'x1'], ['y', 'y0', 'y1'], ['z', 'z0', 'z1']] as const) {
      const inv = 1 / (d[k] || 1e-9);
      let a = (b[lo] - o[k]) * inv;
      let c = (b[hi] - o[k]) * inv;
      if (a > c) {
        const s = a;
        a = c;
        c = s;
      }
      if (a > t0) t0 = a;
      if (c < t1) t1 = c;
      if (t0 > t1) return null;
    }
    return t0;
  }

  function rayWorld(o: THREE.Vector3, d: THREE.Vector3, max: number) {
    let best = max;
    for (const b of boxes) {
      const t = rayBox(o, d, b);
      if (t !== null && t < best) best = t;
    }
    const hx = d.x;
    const hz = d.z;
    const hl = hx * hx + hz * hz;
    if (hl > 1e-6) {
      for (const t of trunks) {
        const s = ((t.x - o.x) * hx + (t.z - o.z) * hz) / hl;
        if (s < 0 || s >= best) continue;
        const px = o.x + hx * s - t.x;
        const pz = o.z + hz * s - t.z;
        if (px * px + pz * pz < t.r * t.r && o.y + d.y * s < H(t.x, t.z) + 3) best = s;
      }
    }
    for (let s = 1.5; s < best; s += 1.5) {
      if (o.y + d.y * s < terrainY(o.x + d.x * s, o.z + d.z * s)) {
        best = s;
        break;
      }
    }
    return best;
  }

  function canSee(a: THREE.Vector3, b: THREE.Vector3) {
    const d = b.clone().sub(a);
    const len = d.length();
    if (len < 1e-4) return true;
    d.divideScalar(len);
    return rayWorld(a, d, len) >= len - 0.3;
  }

  function raySphere(o: THREE.Vector3, d: THREE.Vector3, c: THREE.Vector3, r: number) {
    const ox = c.x - o.x;
    const oy = c.y - o.y;
    const oz = c.z - o.z;
    const t = ox * d.x + oy * d.y + oz * d.z;
    if (t < 0) return null;
    return ox * ox + oy * oy + oz * oz - t * t < r * r ? t : null;
  }

  function hitsWorld(p: THREE.Vector3) {
    if (p.y < terrainY(p.x, p.z) + 0.2) return true;
    if (boxes.some((b) => p.x > b.x0 - 0.2 && p.x < b.x1 + 0.2 && p.z > b.z0 - 0.2 && p.z < b.z1 + 0.2 && p.y > b.y0 && p.y < b.y1 + 0.2)) return true;
    return trunks.some((t) => (p.x - t.x) ** 2 + (p.z - t.z) ** 2 < (t.r + 0.2) ** 2 && p.y < H(t.x, t.z) + 4);
  }

  function updateWorld(dt: number, camX = 0, camZ = 0, actorX = 0, actorZ = 0, actorR = 0, actorPush = 1) {
    grassTimeU.value += dt;
    grassCamU.value.set(camX, camZ);
    grassActorU.value.set(actorX, actorZ, actorR, actorPush);
    if (grassUpdater) grassUpdater(camX, camZ);
    if (waterNormTex) {
      waterNormTex.offset.x = (waterNormTex.offset.x + dt * 0.14) % 1;
      waterNormTex.offset.y = (waterNormTex.offset.y + dt * 0.03) % 1;
    }
  }

  return {
    get MAP() {
      return MAP;
    },
    boxes,
    trunks,
    mines,
    vehicles,
    riverZ,
    isRoad,
    isTrench,
    H,
    terrainY,
    groundH,
    buildWorld,
    updateWorld,
    collide,
    rayBox,
    rayWorld,
    canSee,
    raySphere,
    hitsWorld,
    place,
    mesh,
    shape,
    tube,
  };
}

export type WorldHandle = ReturnType<typeof createWorld>;
