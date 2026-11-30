import * as THREE from 'three';
import { MaterialLib, canvasTex } from './materials';
import { ClsKey, FACTION, rand, Side, V } from './types';
import { ballGeo, cylGeo, unitGeo } from './world';

export const SL = 0.1;

export interface Bot {
  side: Side;
  name: string;
  g: THREE.Group;
  body: THREE.Group;
  hips: THREE.Group;
  legs: THREE.Group[];
  knees: THREE.Group[];
  upper: THREE.Group;
  head: THREE.Group;
  arms: THREE.Group;
  pos: THREE.Vector3;
  hp: number;
  dead: boolean;
  deadT?: number;
  fallDir?: number;
  fallSide?: number;
  respawn: number;
  target: { pos: THREE.Vector3; dead: boolean; crouch?: boolean } | null;
  think: number;
  react: number;
  cool: number;
  burst: number;
  goal: { x: number; z: number } | null;
  off: THREE.Vector3;
  stuck: number;
  swerve: number;
  swerveDir?: number;
  walk: number;
  yaw: number;
  crouch: boolean;
  role?: number;
  rec?: number;
  flinch?: number;
  breath?: number;
  sup?: number;
  alert?: number;
  bleed?: number;
  marked?: { bot: Bot; s: THREE.Sprite; t: number } | null;
}

export function createEntityBuilders(mats: MaterialLib) {
  let modelN = 0;
  const modelCache: Record<string, Record<string, Array<[THREE.BufferGeometry, THREE.Material]>>> = {};

  function shape(geo: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D) {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  function tube(material: THREE.Material, r: number, len: number, x: number, y: number, z: number, parent: THREE.Object3D, axis?: 'x' | 'z') {
    const m = shape(cylGeo, material, x, y, z, parent);
    m.scale.set(r, len, r);
    if (axis === 'z') m.rotation.x = Math.PI / 2;
    if (axis === 'x') m.rotation.z = Math.PI / 2;
    return m;
  }

  function ball(material: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number, parent: THREE.Object3D) {
    const m = shape(ballGeo, material, x, y, z, parent);
    m.scale.set(sx, sy, sz);
    return m;
  }

  function mergeParts(src: THREE.Group) {
    const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
    for (const child of src.children) {
      if (!(child instanceof THREE.Mesh)) continue;
      child.updateMatrix();
      const g = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
      g.applyMatrix4(child.matrix);
      const m = child.material as THREE.Material;
      if (!by.has(m)) by.set(m, []);
      by.get(m)!.push(g);
    }
    const out: Array<[THREE.BufferGeometry, THREE.Material]> = [];
    by.forEach((list, material) => {
      const merged = new THREE.BufferGeometry();
      for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]] as const) {
        let n = 0;
        for (const g of list) n += g.attributes[name].array.length;
        const arr = new Float32Array(n);
        let o = 0;
        for (const g of list) {
          arr.set(g.attributes[name].array, o);
          o += g.attributes[name].array.length;
        }
        merged.setAttribute(name, new THREE.BufferAttribute(arr, size));
      }
      list.forEach((g) => g.dispose());
      out.push([merged, material]);
    });
    return out;
  }

  function buildParts(side: Side, variant: number) {
    const f = FACTION[side];
    const uni = mats.mat(0xffffff, 'camo_' + side, { roughness: 0.74 });
    const vest = mats.mat(side === 'ua' ? 0x4a5234 : 0x384230, 'noise', { roughness: 0.8 });
    const gear = mats.mat(0x2a2d26, 'noise', { roughness: 0.65 });
    const pad = mats.mat(0x1e201a, 'noise', { roughness: 0.7 });
    const boot = mats.mat(variant ? 0x5a4630 : 0x1a1612, 'noise', { roughness: 0.86 });
    const sole = mats.mat(0x0a0908, null, { roughness: 0.95 });
    const skin = mats.mat([0xe0b090, 0xc49878, 0xe8c0a0][variant], null, { roughness: 0.42, metalness: 0.02 });
    const lip = mats.mat(0xb06058, null, { roughness: 0.35 });
    const hair = mats.mat([0x1f1610, 0x0e0c0a, 0x5a4030][variant], null, { roughness: 0.62 });
    const eyeW = mats.mat(0xf5f0e8, null, { roughness: 0.08 });
    const iris = mats.mat([0x2a4a7a, 0x3a5a32, 0x4a3228][variant % 3], null, { roughness: 0.12 });
    const metal = mats.mat(0x12141a, 'noise', { roughness: 0.22, metalness: 0.82 });
    const poly = mats.mat(0x1a1c18, 'noise', { roughness: 0.58 });
    const wood = mats.mat(0x5a381c, 'noise', { roughness: 0.76 });
    const tape = mats.mat(f.tape, null, { roughness: 0.5 });

    const parts: Record<string, Array<[THREE.BufferGeometry, THREE.Material]>> = {};

    const make = (
      name: string,
      py: number,
      fill: (a: {
        seg: (m: THREE.Material, p: number[], q: number[], r0: number, r1: number) => THREE.Mesh;
        el: (m: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number) => THREE.Mesh;
        box: (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, rx?: number) => THREE.Mesh;
        lathe: (m: THREE.Material, pts: number[][], y: number, depth: number) => THREE.Mesh;
      }) => void,
      px = 0
    ) => {
      const src = new THREE.Group();
      const a = {
        seg(m: THREE.Material, p: number[], q: number[], r0: number, r1: number) {
          const A = V(p[0] - px, p[1] - py, p[2]);
          const B = V(q[0] - px, q[1] - py, q[2]);
          const d = B.clone().sub(A);
          const len = d.length();
          const o = shape(new THREE.CylinderGeometry(r1, r0, len, 18, 1, true), m, (A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2, src);
          o.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
          return o;
        },
        el(m: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number) {
          const o = shape(new THREE.SphereGeometry(1, 18, 14), m, x - px, y - py, z, src);
          o.scale.set(sx, sy, sz);
          return o;
        },
        box(m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, rx?: number) {
          const o = shape(new THREE.BoxGeometry(w, h, d), m, x - px, y - py, z, src);
          if (rx) o.rotation.x = rx;
          return o;
        },
        lathe(m: THREE.Material, pts: number[][], y: number, depth: number) {
          const o = shape(new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), 28), m, -px, y - py, 0, src);
          o.scale.z = depth;
          return o;
        },
      };
      fill(a);
      parts[name] = mergeParts(src);
    };

    make('pelvis', 0.95, (a) => {
      a.lathe(uni, [[0.001, -0.13], [0.11, -0.11], [0.17, -0.03], [0.168, 0.06], [0.155, 0.12]], 0.95, 0.72);
      a.lathe(gear, [[0.172, 0], [0.176, 0.03], [0.17, 0.065]], 0.97, 0.74);
      for (const x of [-0.15, 0.15]) {
        a.box(gear, 0.1, 0.14, 0.07, x, 0.95, 0.1);
        a.box(pad, 0.1, 0.03, 0.075, x, 1.02, 0.102);
      }
      a.box(gear, 0.17, 0.13, 0.08, 0, 0.93, -0.15);
    });

    [-1, 1].forEach((sx, i) => {
      const x = sx * 0.105;
      make(
        'thigh' + i,
        0.93,
        (a) => {
          a.el(uni, 0.1, 0.1, 0.105, x, 0.91, 0);
          a.seg(uni, [x, 0.93, 0], [x * 1.08, 0.72, 0.012], 0.098, 0.089);
          a.seg(uni, [x * 1.08, 0.72, 0.012], [x * 1.1, 0.5, 0.01], 0.089, 0.066);
          a.el(uni, 0.066, 0.066, 0.07, x * 1.1, 0.5, 0.01);
          a.box(uni, 0.04, 0.17, 0.13, x + sx * 0.095, 0.7, 0);
          a.box(gear, 0.015, 0.035, 0.135, x + sx * 0.115, 0.775, 0);
        },
        x
      );
      make(
        'shin' + i,
        0.5,
        (a) => {
          a.el(uni, 0.068, 0.07, 0.07, x * 1.1, 0.5, 0.01);
          a.seg(uni, [x * 1.1, 0.5, 0.01], [x * 1.12, 0.36, -0.012], 0.066, 0.073);
          a.seg(uni, [x * 1.12, 0.36, -0.012], [x * 1.14, 0.19, 0], 0.073, 0.058);
          a.el(pad, 0.067, 0.082, 0.045, x * 1.1, 0.49, 0.063);
          a.box(pad, 0.15, 0.02, 0.13, x * 1.1, 0.45, 0.005);
          a.seg(boot, [x * 1.14, 0.23, 0], [x * 1.14, 0.07, 0.005], 0.062, 0.058);
          a.el(boot, 0.067, 0.058, 0.135, x * 1.14, 0.07, 0.055);
          a.box(sole, 0.128, 0.032, 0.27, x * 1.14, 0.018, 0.045);
          for (let k = 0; k < 4; k++) a.box(sole, 0.06, 0.008, 0.012, x * 1.14, 0.11 + k * 0.028, 0.065 - k * 0.004);
        },
        x
      );
    });

    make('torso', 0.95, (a) => {
      a.lathe(uni, [[0.15, 0], [0.142, 0.1], [0.158, 0.2], [0.195, 0.34], [0.205, 0.43], [0.185, 0.51], [0.12, 0.565], [0.062, 0.59]], 1.04, 0.64);
      for (const x of [-0.19, 0.19]) a.el(uni, 0.105, 0.082, 0.1, x, 1.465, 0);
      a.lathe(vest, [[0.168, 0], [0.176, 0.1], [0.208, 0.22], [0.214, 0.31], [0.19, 0.38]], 1.1, 0.76);
      for (const x of [-0.105, 0.105]) {
        a.seg(vest, [x, 1.45, 0.14], [x * 1.15, 1.56, 0], 0.036, 0.036);
        a.seg(vest, [x * 1.15, 1.56, 0], [x, 1.45, -0.14], 0.036, 0.036);
      }
      for (const x of [-0.098, 0, 0.098]) {
        a.box(gear, 0.084, 0.15, 0.065, x, 1.2, 0.175);
        a.box(pad, 0.088, 0.035, 0.072, x, 1.275, 0.177);
        a.box(metal, 0.05, 0.04, 0.03, x, 1.3, 0.172);
      }
      for (let k = 0; k < 3; k++) a.box(pad, 0.27, 0.016, 0.015, 0, 1.345 + k * 0.032, 0.163 - k * 0.008);
      a.box(gear, 0.075, 0.12, 0.07, 0.19, 1.22, 0.09);
      a.box(metal, 0.045, 0.1, 0.04, -0.15, 1.4, 0.15);
      a.seg(metal, [-0.15, 1.45, 0.15], [-0.17, 1.62, 0.08], 0.005, 0.003);
      a.box(gear, 0.29, 0.34, 0.12, 0, 1.3, -0.205);
      a.el(gear, 0.145, 0.07, 0.08, 0, 1.47, -0.205);
      a.box(pad, 0.2, 0.15, 0.05, 0, 1.23, -0.285);
      for (const x of [-0.12, 0.12]) a.seg(gear, [x, 1.12, -0.25], [x, 1.1, -0.12], 0.025, 0.025);
    });

    make('head', 1.56, (a) => {
      a.seg(skin, [0, 1.54, -0.005], [0, 1.665, 0.004], 0.054, 0.048);
      a.lathe(uni, [[0.078, 0], [0.066, 0.03], [0.058, 0.04]], 1.545, 0.94);
      a.el(skin, 0.096, 0.125, 0.112, 0, 1.715, 0.004);
      a.el(skin, 0.082, 0.062, 0.085, 0, 1.66, 0.042);
      a.el(skin, 0.07, 0.05, 0.07, 0, 1.64, 0.055);
      a.el(skin, 0.026, 0.028, 0.032, 0, 1.632, 0.1);
      a.seg(skin, [0, 1.73, 0.118], [0, 1.695, 0.138], 0.01, 0.017);
      a.el(skin, 0.018, 0.012, 0.015, 0, 1.69, 0.13);
      for (const x of [-0.04, 0.04]) {
        a.el(eyeW, 0.02, 0.011, 0.009, x, 1.728, 0.11);
        a.el(iris, 0.008, 0.008, 0.0045, x, 1.728, 0.116);
        a.el(hair, 0.0045, 0.0045, 0.0025, x, 1.728, 0.1185);
        a.el(eyeW, 0.003, 0.003, 0.002, x + 0.003, 1.73, 0.119);
        a.box(hair, 0.046, 0.012, 0.014, x, 1.75, 0.112);
        a.el(skin, 0.028, 0.01, 0.015, x, 1.74, 0.108);
      }
      for (const x of [-0.102, 0.102]) a.el(skin, 0.015, 0.034, 0.026, x, 1.71, -0.004);
      a.el(lip, 0.034, 0.009, 0.011, 0, 1.664, 0.114);
      a.el(skin, 0.03, 0.006, 0.008, 0, 1.658, 0.11);
      if (variant === 1) a.el(hair, 0.08, 0.05, 0.07, 0, 1.648, 0.056);
      if (variant === 2) {
        a.el(pad, 0.094, 0.07, 0.1, 0, 1.658, 0.04);
        a.el(pad, 0.074, 0.086, 0.076, 0, 1.604, 0.016);
      }
      a.el(hair, 0.104, 0.096, 0.11, 0, 1.735, -0.02);
      const dome = (m: THREE.Material, r: number, h: number, d: number, y: number) => {
        const o = a.el(m, 1, 1, 1, 0, y, -0.004);
        o.geometry = new THREE.SphereGeometry(1, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.52);
        o.scale.set(r, h, d);
      };
      dome(uni, 0.134, 0.136, 0.15, 1.76);
      a.lathe(pad, [[0.134, 0], [0.139, 0.01], [0.133, 0.024]], 1.748, 1.14);
      a.lathe(tape, [[0.133, 0], [0.127, 0.034]], 1.78, 1.14);
      for (const x of [-0.114, 0.114]) {
        a.el(gear, 0.035, 0.052, 0.052, x, 1.714, -0.004);
        a.seg(pad, [x, 1.75, 0.032], [x * 0.36, 1.63, 0.082], 0.009, 0.009);
        a.box(pad, 0.024, 0.036, 0.105, x * 1.2, 1.78, 0);
      }
      a.box(metal, 0.052, 0.042, 0.02, 0, 1.822, 0.134);
      a.box(pad, 0.165, 0.038, 0.058, 0, 1.816, 0.112, -0.3);
    });

    make('arms', 1.44, (a) => {
      for (const [sh, el, wr, hand] of [
        [[0.218, 1.455, 0], [0.278, 1.218, 0.032], [0.172, 1.232, 0.205], [0.142, 1.248, 0.248]],
        [[-0.218, 1.455, 0], [-0.202, 1.228, 0.252], [0, 1.278, 0.475], [0.072, 1.29, 0.515]],
      ]) {
        const mid = (p: number[], q: number[]) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
        a.el(uni, 0.08, 0.08, 0.08, sh[0], sh[1], sh[2]);
        a.seg(uni, sh, mid(sh, el), 0.078, 0.07);
        a.seg(uni, mid(sh, el), el, 0.07, 0.055);
        a.el(uni, 0.057, 0.057, 0.057, el[0], el[1], el[2]);
        a.seg(uni, el, mid(el, wr), 0.057, 0.055);
        a.seg(uni, mid(el, wr), wr, 0.055, 0.039);
        a.el(pad, 0.054, 0.054, 0.054, el[0], el[1], el[2]);
        const m0 = mid(sh, el);
        const dir = V(el[0] - sh[0], el[1] - sh[1], el[2] - sh[2]).normalize();
        a.seg(tape, [m0[0] - dir.x * 0.03, m0[1] - dir.y * 0.03, m0[2] - dir.z * 0.03], [m0[0] + dir.x * 0.03, m0[1] + dir.y * 0.03, m0[2] + dir.z * 0.03], 0.081, 0.078);
        a.seg(pad, wr, hand, 0.038, 0.042);
        a.el(pad, 0.048, 0.045, 0.055, hand[0], hand[1], hand[2]);
        for (let k = 0; k < 4; k++) a.el(pad, 0.014, 0.013, 0.028, hand[0] + (k - 1.5) * 0.018, hand[1] - 0.022, hand[2] - 0.018 + k * 0.022);
        a.el(pad, 0.015, 0.014, 0.026, hand[0] + 0.04, hand[1] - 0.01, hand[2] + 0.01);
      }
      const gx = 0.12;
      const gy = 1.31;
      a.box(metal, 0.054, 0.088, 0.32, gx, gy, 0.34);
      a.box(metal, 0.036, 0.026, 0.28, gx, gy + 0.055, 0.35);
      a.box(side === 'ru' ? wood : poly, 0.058, 0.068, 0.22, gx, gy - 0.002, 0.58);
      a.seg(metal, [gx, gy + 0.014, 0.68], [gx, gy + 0.014, 0.96], 0.013, 0.013);
      a.seg(metal, [gx, gy + 0.014, 0.94], [gx, gy + 0.014, 1.02], 0.022, 0.022);
      a.box(metal, 0.012, 0.07, 0.012, gx, gy + 0.06, 0.82);
      a.box(metal, 0.015, 0.04, 0.035, gx, gy + 0.08, 0.26);
      a.box(poly, 0.04, 0.11, 0.07, gx, gy - 0.1, 0.42, -0.18);
      a.box(poly, 0.04, 0.09, 0.065, gx, gy - 0.175, 0.45, -0.45);
      a.box(poly, 0.038, 0.11, 0.05, gx + 0.01, gy - 0.09, 0.26, 0.32);
      a.box(side === 'ru' ? wood : poly, 0.05, 0.078, 0.22, gx, gy - 0.018, 0.1);
      a.box(poly, 0.055, 0.12, 0.045, gx, gy - 0.03, -0.02);
    });

    return parts;
  }

  function clearModelCache() {
    for (const k in modelCache) delete modelCache[k];
  }

  function makeModel(side: Side) {
    const variant = modelN++ % 3;
    const key = side + variant;
    const parts = modelCache[key] || (modelCache[key] = buildParts(side, variant));
    const add = (parent: THREE.Object3D, name: string | null, x: number, y: number, z: number) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      parent.add(g);
      if (name) {
        for (const [geo, m] of parts[name]) shape(geo, m, 0, 0, 0, g);
      }
      return g;
    };
    const g = new THREE.Group();
    const body = add(g, null, 0, 0, 0);
    const hips = add(body, 'pelvis', 0, 0.95, 0);
    const legs: THREE.Group[] = [];
    const knees: THREE.Group[] = [];
    [-0.105, 0.105].forEach((x, i) => {
      const t = add(hips, 'thigh' + i, x, -0.02, 0);
      legs.push(t);
      knees.push(add(t, 'shin' + i, 0, -0.43, 0));
    });
    const upper = add(hips, 'torso', 0, 0, 0);
    const head = add(upper, 'head', 0, 0.61, 0);
    const arms = add(upper, 'arms', 0, 0.49, 0);
    const k = rand(0.96, 1.04);
    g.scale.set(k, k, k);
    return { g, body, hips, legs, knees, upper, head, arms };
  }

  function buildGunGroup(side: Side, cls: ClsKey, flash: THREE.Sprite) {
    const gun = new THREE.Group();
    const m4 = side === 'ua' && cls === 'rifle';
    const steel = mats.mat(0x3a3e42, 'noise', { roughness: 0.22, metalness: 0.85 });
    const dark = mats.mat(0x141618, 'noise', { roughness: 0.28, metalness: 0.65 });
    const polymer = mats.mat(m4 ? 0x2c2e28 : 0x1c1e1a, 'noise', { roughness: 0.68 });
    const wood = mats.mat(0x6a4422, 'noise', { roughness: 0.72 });
    const furn = m4 || cls === 'mg' ? polymer : cls === 'rifle' || cls === 'ak' ? wood : polymer;
    const uni = mats.mat(0xffffff, 'camo_' + side, { roughness: 0.74 });
    const glove = mats.mat(0x1e201a, 'noise', { roughness: 0.8 });
    const bright = mats.mat(0xb0b4b0, 'noise', { roughness: 0.18, metalness: 0.9 });

    const bx = (mm: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0) => {
      const m = shape(unitGeo, mm, x, y, z, gun);
      m.scale.set(w, h, d);
      if (rx) m.rotation.x = rx;
      if (ry) m.rotation.y = ry;
      return m;
    };
    const tb = (mm: THREE.Material, r: number, l: number, x: number, y: number, z: number, ax: 'x' | 'z') => tube(mm, r, l, x, y, z, gun, ax);

    let boltM: THREE.Mesh;
    if (m4) {
      bx(steel, 0.062, 0.086, 0.32, 0, 0.01, -0.04);
      bx(dark, 0.058, 0.078, 0.28, 0, -0.01, -0.02);
      boltM = bx(bright, 0.02, 0.014, 0.055, 0.036, 0.028, -0.06);
      bx(dark, 0.048, 0.022, 0.3, 0, 0.055, -0.03);
      tb(polymer, 0.038, 0.28, 0, 0.008, -0.36, 'z');
      for (let i = 0; i < 6; i++) tb(dark, 0.041, 0.014, 0, 0.008, -0.26 - i * 0.04, 'z');
      tb(dark, 0.012, 0.34, 0, 0.018, -0.55, 'z');
      tb(steel, 0.02, 0.06, 0, 0.018, -0.74, 'z');
      bx(dark, 0.036, 0.17, 0.07, 0, -0.12, -0.1, 0.12);
      bx(polymer, 0.04, 0.12, 0.055, 0, -0.1, 0.06, -0.4);
      bx(polymer, 0.048, 0.07, 0.2, 0, -0.015, 0.22);
      bx(polymer, 0.052, 0.1, 0.045, 0, -0.03, 0.34);
      tb(dark, 0.022, 0.12, 0, 0.02, 0.12, 'z');
    } else if (cls === 'rifle' || cls === 'ak') {
      const classic = cls === 'ak';
      bx(steel, 0.062, 0.084, 0.31, 0, 0.005, -0.05);
      boltM = bx(bright, 0.019, 0.015, 0.055, 0.035, 0.026, -0.07);
      bx(dark, 0.044, 0.02, 0.27, 0, 0.052, -0.04);
      tb(dark, 0.014, 0.24, 0, 0.058, -0.3, 'z');
      tb(classic ? wood : furn, 0.042, 0.24, 0, 0.004, -0.34, 'z');
      for (let i = 0; i < 4; i++) tb(dark, 0.045, 0.012, 0, 0.004, -0.26 - i * 0.04, 'z');
      tb(dark, 0.013, classic ? 0.34 : 0.32, 0, 0.016, -0.54, 'z');
      tb(steel, 0.022, 0.06, 0, 0.016, classic ? -0.74 : -0.7, 'z');
      for (let i = 0; i < 5; i++) bx(dark, 0.038, 0.06, 0.07, 0, -0.065 - i * 0.048, -0.11 - i * 0.014, 0.2 + i * 0.14);
      bx(classic ? wood : furn, 0.042, 0.12, 0.052, 0, -0.095, 0.05, -0.35);
      if (classic) {
        bx(wood, 0.05, 0.078, 0.26, 0, -0.015, 0.18);
        bx(wood, 0.048, 0.09, 0.04, 0, -0.02, 0.34);
      } else {
        bx(furn, 0.046, 0.07, 0.22, 0, -0.02, 0.2);
        bx(furn, 0.05, 0.1, 0.04, 0, -0.03, 0.33);
      }
    } else if (cls === 'mg') {
      bx(steel, 0.07, 0.09, 0.36, 0, 0.01, -0.06);
      boltM = bx(bright, 0.022, 0.016, 0.06, 0.04, 0.03, -0.08);
      bx(dark, 0.05, 0.024, 0.34, 0, 0.06, -0.04);
      tb(dark, 0.016, 0.48, 0, 0.02, -0.58, 'z');
      tb(steel, 0.026, 0.08, 0, 0.02, -0.84, 'z');
      for (const x of [-0.055, 0.055]) tb(dark, 0.008, 0.28, x, -0.04, -0.55, 'z');
      bx(mats.mat(0x3a4228, 'noise', { roughness: 0.7 }), 0.14, 0.12, 0.16, -0.05, -0.13, -0.1);
      bx(polymer, 0.042, 0.12, 0.055, 0, -0.1, 0.05, -0.35);
      bx(polymer, 0.055, 0.08, 0.24, 0, -0.02, 0.22);
      bx(polymer, 0.058, 0.11, 0.05, 0, -0.035, 0.36);
    } else if (cls === 'sniper') {
      bx(steel, 0.058, 0.078, 0.34, 0, 0.008, -0.05);
      boltM = bx(bright, 0.018, 0.014, 0.08, 0.032, 0.03, -0.02);
      bx(dark, 0.04, 0.018, 0.3, 0, 0.05, -0.03);
      tb(dark, 0.011, 0.55, 0, 0.016, -0.62, 'z');
      tb(steel, 0.018, 0.05, 0, 0.016, -0.91, 'z');
      tb(wood, 0.038, 0.3, 0, 0.004, -0.38, 'z');
      bx(dark, 0.034, 0.12, 0.06, 0, -0.1, -0.08, 0.1);
      bx(wood, 0.038, 0.11, 0.05, 0, -0.09, 0.04, -0.3);
      bx(wood, 0.048, 0.075, 0.28, 0, -0.015, 0.2);
      bx(wood, 0.052, 0.1, 0.05, 0, -0.03, 0.36);
    } else if (cls === 'barrett') {
      bx(steel, 0.07, 0.09, 0.42, 0, 0.01, -0.08);
      boltM = bx(bright, 0.022, 0.016, 0.09, 0.04, 0.035, -0.04);
      bx(dark, 0.05, 0.022, 0.38, 0, 0.06, -0.05);
      tb(dark, 0.016, 0.7, 0, 0.02, -0.72, 'z');
      tb(steel, 0.028, 0.1, 0, 0.02, -1.1, 'z');
      bx(steel, 0.05, 0.04, 0.08, 0, 0.02, -1.18);
      bx(dark, 0.04, 0.14, 0.07, 0, -0.12, -0.12, 0.08);
      bx(polymer, 0.045, 0.13, 0.06, 0, -0.11, 0.04, -0.3);
      bx(polymer, 0.06, 0.09, 0.32, 0, -0.02, 0.18);
      bx(polymer, 0.055, 0.11, 0.06, 0, -0.04, 0.38);
      for (const x of [-0.08, 0.08]) tube(dark, 0.01, 0.18, x, -0.12, -0.55, gun);
    } else if (cls === 'smg') {
      bx(steel, 0.048, 0.07, 0.24, 0, 0.005, -0.04);
      boltM = bx(bright, 0.014, 0.012, 0.04, 0.028, 0.022, -0.05);
      bx(dark, 0.04, 0.016, 0.2, 0, 0.045, -0.03);
      tb(dark, 0.012, 0.18, 0, 0.01, -0.28, 'z');
      tb(steel, 0.016, 0.04, 0, 0.01, -0.4, 'z');
      bx(dark, 0.03, 0.12, 0.05, 0, -0.08, -0.08, 0.1);
      bx(polymer, 0.035, 0.1, 0.045, 0, -0.08, 0.04, -0.35);
      bx(polymer, 0.04, 0.06, 0.16, 0, -0.01, 0.16);
      bx(polymer, 0.042, 0.08, 0.035, 0, -0.02, 0.26);
    } else if (cls === 'shotgun') {
      bx(steel, 0.055, 0.075, 0.28, 0, 0.005, -0.04);
      boltM = bx(bright, 0.016, 0.012, 0.05, 0.03, 0.022, -0.04);
      tb(dark, 0.016, 0.35, 0, 0.015, -0.4, 'z');
      tb(steel, 0.022, 0.06, 0, 0.015, -0.6, 'z');
      bx(dark, 0.04, 0.05, 0.1, 0, -0.05, -0.08);
      bx(polymer, 0.04, 0.11, 0.05, 0, -0.09, 0.04, -0.3);
      bx(wood, 0.05, 0.07, 0.22, 0, -0.015, 0.18);
      bx(wood, 0.048, 0.09, 0.04, 0, -0.025, 0.32);
    } else {
      tb(dark, 0.055, 0.7, 0, 0.02, -0.15, 'z');
      tb(steel, 0.06, 0.08, 0, 0.02, -0.52, 'z');
      tb(steel, 0.06, 0.06, 0, 0.02, 0.22, 'z');
      boltM = bx(bright, 0.01, 0.01, 0.01, 0, 0.05, 0);
      bx(dark, 0.08, 0.06, 0.12, 0, -0.02, -0.05);
      bx(polymer, 0.04, 0.1, 0.05, 0, -0.08, 0.02, -0.2);
      tb(mats.mat(0x3a4a30, 'noise', { roughness: 0.7 }), 0.045, 0.18, 0, 0.02, -0.62, 'z');
      bx(mats.mat(0x4a5535, 'noise'), 0.07, 0.07, 0.08, 0, 0.02, -0.72);
    }

    const front = cls === 'barrett' ? -1.05 : cls === 'rpg' ? -0.7 : cls === 'sniper' ? -0.88 : cls === 'mg' ? -0.78 : cls === 'shotgun' ? -0.55 : cls === 'smg' ? -0.4 : -0.68;

    if (cls === 'sniper' || cls === 'barrett') {
      const sc = cls === 'barrett' ? 1.15 : 1;
      tb(dark, 0.034 * sc, 0.3 * sc, 0, SL + 0.01, -0.1, 'z');
      tb(dark, 0.044 * sc, 0.055 * sc, 0, SL + 0.01, -0.28, 'z');
      tb(dark, 0.044 * sc, 0.055 * sc, 0, SL + 0.01, 0.08, 'z');
      bx(dark, 0.024, 0.042, 0.032, 0, 0.075, -0.02);
      bx(dark, 0.024, 0.042, 0.032, 0, 0.075, -0.2);
    } else if (m4) {
      bx(dark, 0.042, 0.028, 0.09, 0, 0.068, -0.07);
      shape(new THREE.TorusGeometry(0.028, 0.005, 10, 28), dark, 0, SL, -0.09, gun);
      const dot = new THREE.Mesh(ballGeo, new THREE.MeshBasicMaterial({ color: 0xff2218, fog: false, toneMapped: false }));
      dot.scale.setScalar(0.0015);
      dot.position.set(0, SL, -0.09);
      gun.add(dot);
    } else {
      for (const x of [-0.015, 0.015]) bx(dark, 0.015, 0.038, 0.022, x, SL - 0.018, -0.08);
      bx(dark, 0.042, 0.022, 0.028, 0, SL - 0.045, -0.08);
      bx(dark, 0.005, 0.065, 0.007, 0, SL - 0.03, front + 0.05);
      for (const x of [-0.02, 0.02]) bx(dark, 0.005, 0.055, 0.01, x, SL - 0.038, front + 0.05);
      bx(dark, 0.038, 0.028, 0.022, 0, 0.032, front + 0.05);
    }

    const arm = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
      const d = b.clone().sub(a);
      const l = d.length();
      const m = shape(cylGeo, uni, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, gun);
      m.scale.set(r, l, r);
      m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
    };
    arm(V(0.17, -0.28, 0.42), V(0.03, -0.12, 0.1), 0.05);
    arm(V(-0.32, -0.28, 0.12), V(-0.07, -0.06, -0.3), 0.046);
    ball(glove, 0.044, 0.052, 0.058, 0.015, -0.095, 0.075, gun);
    ball(glove, 0.052, 0.04, 0.065, -0.03, -0.035, -0.32, gun);
    for (let i = 0; i < 4; i++) tb(glove, 0.012, 0.07, 0, -0.04, -0.29 - i * 0.022, 'x');
    tb(glove, 0.013, 0.055, 0.04, -0.02, -0.3, 'x');

    flash.material.map = mats.dotTex;
    flash.position.set(0, 0.015, front - 0.08);
    gun.add(flash);
    gun.traverse((o) => {
      o.castShadow = false;
      o.receiveShadow = false;
    });
    gun.position.set(0.16, -0.18, -0.4);
    return { gun, boltM };
  }

  function makeDrone(side: Side, type: string) {
    const g = new THREE.Group();
    const rotors: THREE.Group[] = [];
    const box = (c: number, w: number, h: number, d: number, x: number, y: number, z: number, p: THREE.Object3D = g) => {
      const m = new THREE.Mesh(unitGeo, mats.mat(c));
      m.scale.set(w, h, d);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      p.add(m);
      return m;
    };
    if (type === 'fpv') {
      tube(mats.mat(0x4a5230, 'metal'), 0.07, 0.42, 0, -0.1, 0.03, g, 'z');
      const tip = shape(new THREE.ConeGeometry(0.07, 0.16, 10), mats.mat(0x5f6a3c), 0, -0.1, 0.32, g);
      tip.rotation.x = Math.PI / 2;
    }
    box(0x23261f, 0.34, 0.1, 0.44, 0, 0, 0);
    box(0x4a4f3a, 0.2, 0.07, 0.24, 0, 0.08, -0.02);
    box(0x101112, 0.12, 0.1, 0.1, 0, -0.08, 0.2);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const arm = box(0x181a16, 0.06, 0.04, 0.46, x * 0.2, 0, z * 0.2);
      arm.rotation.y = (x * z * Math.PI) / 4;
      box(0x0d0e0d, 0.09, 0.09, 0.09, x * 0.36, 0.04, z * 0.36);
      const r = new THREE.Group();
      r.position.set(x * 0.36, 0.11, z * 0.36);
      g.add(r);
      box(0x2c2e2a, 0.42, 0.008, 0.04, 0, 0, 0, r);
      box(0x2c2e2a, 0.04, 0.008, 0.42, 0, 0, 0, r);
      rotors.push(r);
      box(0x181a16, 0.03, 0.16, 0.03, x * 0.16, -0.12, z * 0.18);
    }
    box(FACTION[side].tape, 0.12, 0.015, 0.12, 0, 0.125, -0.02);
    return { g, rotors };
  }

  function makeRemote() {
    const g = new THREE.Group();
    const box = (c: number, w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(unitGeo, mats.mat(c));
      m.scale.set(w, h, d);
      m.position.set(x, y, z);
      g.add(m);
      return m;
    };
    box(0x2b2e27, 0.2, 0.11, 0.035, 0, 0, 0);
    box(0x16181a, 0.15, 0.09, 0.012, 0, 0.11, -0.01);
    const scr = new THREE.Mesh(unitGeo, new THREE.MeshBasicMaterial({ color: 0x2f5d46 }));
    scr.scale.set(0.135, 0.076, 0.004);
    scr.position.set(0, 0.11, -0.002);
    g.add(scr);
    for (const x of [-0.062, 0.062]) {
      box(0x0c0d0c, 0.012, 0.012, 0.035, x, 0.005, 0.03);
      box(0x777a70, 0.022, 0.022, 0.012, x, 0.005, 0.05);
      box(0x0c0d0c, 0.008, 0.09, 0.008, x * 1.25, 0.12, -0.02);
      box(0xc09374, 0.05, 0.07, 0.06, x * 1.9, -0.03, 0.01);
      box(0x4b5531, 0.07, 0.07, 0.22, x * 2.4, -0.09, 0.11).rotation.x = -0.45;
    }
    g.position.set(0, -0.17, -0.5);
    g.rotation.x = -0.25;
    return g;
  }

  function stripes(cols: string[]) {
    return canvasTex(96, (g, S) => {
      cols.forEach((c, i) => {
        g.fillStyle = c;
        g.fillRect(0, (i * S) / cols.length, S, S / cols.length + 1);
      });
    }, mats.maxAniso);
  }

  function animateBot(b: Bot, dt: number, moved: boolean, speed: number) {
    const k = Math.min(1, dt * 11);
    const ease = (o: THREE.Euler | THREE.Vector3, p: 'x' | 'y' | 'z', v: number) => {
      o[p] += (v - o[p]) * k;
    };
    b.rec = Math.max(0, (b.rec || 0) - dt * 9);
    b.flinch = Math.max(0, (b.flinch || 0) - dt * 4);
    b.breath = (b.breath || rand(0, 6)) + dt * 1.7;
    const run = moved && speed > 2;
    const swing = moved ? (run ? 0.78 : 0.42) : 0;
    const ph = b.walk;
    const breathY = Math.sin(b.breath) * 0.012;
    const breathX = Math.sin(b.breath * 0.7) * 0.006;
    let hy = 0.95 + (moved ? Math.abs(Math.cos(ph)) * (run ? 0.055 : 0.025) - 0.022 : breathY);
    const th = [Math.sin(ph) * swing, -Math.sin(ph) * swing];
    const kn = [0, 1].map((i) => (moved ? 0.09 + Math.max(0, -Math.cos(ph + i * Math.PI)) * (run ? 1.4 : 0.8) : 0.05 + breathY * 0.3));
    if (!moved) {
      th[0] = -0.08 + breathX;
      th[1] = 0.08 - breathX;
      kn[0] = 0.11;
      kn[1] = 0.07;
    }
    if (b.crouch) {
      hy = 0.56;
      th[0] = -1.52;
      kn[0] = 1.54;
      th[1] = 0.14;
      kn[1] = 1.56;
    }
    for (let i = 0; i < 2; i++) {
      ease(b.legs[i].rotation, 'x', th[i]);
      ease(b.knees[i].rotation, 'x', kn[i]);
    }
    ease(b.hips.position, 'y', hy);
    let pitch = 0;
    const aim = !!b.target;
    if (aim && b.target) {
      const tp = b.target.pos;
      pitch = -Math.atan2(tp.y - b.pos.y, Math.max(2, Math.hypot(tp.x - b.pos.x, tp.z - b.pos.z)));
    }
    ease(b.upper.rotation, 'x', (b.crouch ? 0.18 : run ? 0.26 : aim ? 0.12 : 0.05) + Math.sin(b.breath) * 0.01 - b.rec * 0.048 - b.flinch * 0.32);
    ease(b.upper.rotation, 'y', moved ? Math.sin(ph) * 0.1 : breathX * 0.8);
    ease(b.arms.rotation, 'x', aim ? pitch - 0.08 : run ? 0.45 + Math.sin(ph * 2) * 0.06 : 0.32 + Math.sin(b.breath) * 0.015);
    ease(b.arms.rotation, 'y', aim ? 0 : -0.15);
    b.arms.position.z = -b.rec * 0.06;
    b.arms.position.y = 0.49 + b.rec * 0.014 + Math.sin(b.breath) * 0.006;
    ease(b.head.rotation, 'x', aim ? 0.05 : run ? -0.18 : Math.sin(b.breath * 0.5) * 0.02);
    ease(b.head.rotation, 'z', aim ? -0.13 : 0);
    ease(b.head.rotation, 'y', aim || moved ? 0 : Math.sin(b.breath * 0.21) * 0.55);
  }

  function animateDeath(b: Bot, dt: number) {
    b.deadT = (b.deadT || 0) + dt;
    const t = b.deadT;
    const buckle = Math.min(1, t / 0.35);
    const q = Math.min(1, Math.max(0, (t - 0.15) / 0.55));
    const fall = q * q;
    const fallDir = b.fallDir ?? -1;
    const fallSide = b.fallSide ?? 0;
    b.hips.position.y = 0.95 - 0.35 * buckle * (1 - fall) - 0.02 * fall;
    for (let i = 0; i < 2; i++) {
      const bend = buckle * (1 - fall * 0.75);
      b.legs[i].rotation.x = -bend * (i ? 0.5 : 0.8) + fall * (i ? 0.1 : -0.15);
      b.knees[i].rotation.x = bend * (i ? 1.1 : 1.4) + fall * (i ? 0.15 : 0.5);
      b.legs[i].rotation.z = (i ? 1 : -1) * fall * 0.12;
    }
    b.body.rotation.x = fallDir * 1.5 * fall;
    b.body.rotation.z = fallSide * fall;
    b.body.position.y = 0.15 * fall;
    b.upper.rotation.x = buckle * 0.3 * (1 - fall) - fallDir * 0.1 * fall;
    b.arms.rotation.x = 0.9 * buckle;
    b.arms.rotation.y = -0.5 * fall;
    b.head.rotation.x = -fallDir * 0.3 * fall;
    b.head.rotation.z = fallSide * 2 * fall;
  }

  function makeJetPlane(side: Side) {
    const g = new THREE.Group();
    const fuselageMat = new THREE.MeshStandardMaterial({
      color: side === 'ua' ? 0x5d6b75 : 0x535c56,
      map: mats.TEX.noise,
      roughness: 0.36,
      metalness: 0.62,
      fog: false,
    });
    const wingMat = new THREE.MeshStandardMaterial({
      color: side === 'ua' ? 0x6a7882 : 0x48504a,
      map: mats.TEX.noise,
      roughness: 0.42,
      metalness: 0.54,
      fog: false,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x1c2024,
      roughness: 0.38,
      metalness: 0.72,
      fog: false,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: side === 'ua' ? 0x2d68b8 : 0xb8342c,
      roughness: 0.45,
      metalness: 0.25,
      fog: false,
    });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0x8cc8e8,
      roughness: 0.06,
      metalness: 0.88,
      transparent: true,
      opacity: 0.68,
      fog: false,
    });
    const burnerMat = new THREE.MeshStandardMaterial({
      color: 0xffb84a,
      emissive: 0xff6a14,
      emissiveIntensity: 2.6,
      roughness: 0.2,
      fog: false,
    });
    const navRed = new THREE.MeshBasicMaterial({ color: 0xff2820, fog: false, toneMapped: false });
    const navGreen = new THREE.MeshBasicMaterial({ color: 0x28ee66, fog: false, toneMapped: false });

    // Central fuselage spine + forward LERX body
    const fus = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.56, 7.6, 14), fuselageMat);
    fus.rotation.x = Math.PI / 2;
    fus.scale.set(1.15, 1.0, 0.78);
    fus.position.set(0, 0.04, 0.3);
    g.add(fus);

    // Radome nose cone + pitot probe (-Z forward)
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.42, 2.3, 14), darkMat);
    nose.rotation.x = -Math.PI / 2;
    nose.scale.set(1.05, 1.0, 0.82);
    nose.position.set(0, -0.02, -4.6);
    g.add(nose);

    const pitot = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.03, 0.9, 6), darkMat);
    pitot.rotation.x = -Math.PI / 2;
    pitot.position.set(0, -0.02, -6.1);
    g.add(pitot);

    // Twin engine nacelles + side air intakes
    for (const s of [-1, 1]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 4.8, 12), fuselageMat);
      pod.rotation.x = Math.PI / 2;
      pod.position.set(s * 0.48, -0.08, 1.9);
      g.add(pod);

      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.38, 1.6), darkMat);
      intake.position.set(s * 0.52, -0.14, -1.2);
      g.add(intake);

      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.33, 0.65, 12), darkMat);
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.set(s * 0.48, -0.08, 4.55);
      g.add(nozzle);

      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.95, 10), burnerMat);
      flame.rotation.x = Math.PI / 2;
      flame.position.set(s * 0.48, -0.08, 5.15);
      g.add(flame);
    }

    // Swept main wings (ExtrudeGeometry)
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0.45, -2.0);
    wingShape.lineTo(5.5, 1.55);
    wingShape.lineTo(5.5, 2.55);
    wingShape.lineTo(0.55, 2.25);
    wingShape.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.09, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.04, bevelSegments: 1 });
    wingGeo.rotateX(Math.PI / 2);
    for (const s of [-1, 1]) {
      const wMesh = new THREE.Mesh(wingGeo, wingMat);
      if (s < 0) wMesh.scale.x = -1;
      wMesh.position.set(0, 0.04, 0);
      g.add(wMesh);

      // Underwing pylons & missiles
      for (const mx of [2.4, 3.9]) {
        const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.95), darkMat);
        pylon.position.set(s * mx, -0.12, 1.15);
        g.add(pylon);
        const missile = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.9, 8), accentMat);
        missile.rotation.x = Math.PI / 2;
        missile.position.set(s * mx, -0.24, 0.95);
        g.add(missile);
      }

      // Wingtip missile rail + navigation strobe
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.5), darkMat);
      rail.position.set(s * 5.55, 0.0, 2.05);
      g.add(rail);
      const nav = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 6), s < 0 ? navRed : navGreen);
      nav.position.set(s * 5.6, 0.02, 1.55);
      g.add(nav);
    }

    // Swept horizontal tailplanes
    const tailShape = new THREE.Shape();
    tailShape.moveTo(0.45, 2.75);
    tailShape.lineTo(2.65, 4.15);
    tailShape.lineTo(2.65, 4.65);
    tailShape.lineTo(0.5, 4.35);
    tailShape.closePath();
    const tailGeo = new THREE.ExtrudeGeometry(tailShape, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.03, bevelSegments: 1 });
    tailGeo.rotateX(Math.PI / 2);
    for (const s of [-1, 1]) {
      const tMesh = new THREE.Mesh(tailGeo, wingMat);
      if (s < 0) tMesh.scale.x = -1;
      tMesh.position.set(0, 0.02, 0);
      g.add(tMesh);
    }

    // Twin canted vertical stabilizers (Su-27 / MiG-29 profile)
    const finShape = new THREE.Shape();
    finShape.moveTo(2.55, 0);
    finShape.lineTo(3.85, 1.65);
    finShape.lineTo(4.45, 1.65);
    finShape.lineTo(4.15, 0);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.02, bevelSegments: 1 });
    finGeo.rotateY(-Math.PI / 2);
    for (const s of [-1, 1]) {
      const fin = new THREE.Mesh(finGeo, wingMat);
      fin.position.set(s * 0.72, 0.14, 0);
      fin.rotation.z = s * -0.18;
      g.add(fin);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.28, 0.72), accentMat);
      stripe.position.set(s * 0.94, 1.48, 4.05);
      stripe.rotation.z = s * -0.18;
      g.add(stripe);
    }

    // Bubble canopy & pilot seat inside
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.36), darkMat);
    seat.position.set(0, 0.34, -2.05);
    g.add(seat);
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.45, 14, 10), canopyMat);
    canopy.scale.set(0.86, 0.68, 2.65);
    canopy.position.set(0, 0.38, -2.15);
    g.add(canopy);

    g.scale.setScalar(1.45);
    const nozzles = [new THREE.Vector3(-0.48 * 1.45, -0.08 * 1.45, 5.2 * 1.45), new THREE.Vector3(0.48 * 1.45, -0.08 * 1.45, 5.2 * 1.45)];
    return { g, nozzles };
  }

  return { makeModel, clearModelCache, buildGunGroup, makeDrone, makeRemote, makeJetPlane, stripes, animateBot, animateDeath };
}
