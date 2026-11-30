import * as THREE from 'three';
import { boom } from './audioFx';
import { canvasTex, MaterialLib } from './materials';
import { BASES, clamp, HALF, POINTS, Side, V, Vehicle, VehicleType, WheelData } from './types';
import { WorldHandle } from './world';

export function makeDashGaugeTex(anisotropy = 4) {
  return canvasTex(
    512,
    (g) => {
      g.fillStyle = '#141614';
      g.fillRect(0, 0, 512, 512);
      const drawDial = (cx: number, cy: number, r: number, label: string, maxVal: number) => {
        g.fillStyle = '#0c0e0c';
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = '#4a5248';
        g.lineWidth = 4;
        g.stroke();
        g.strokeStyle = '#b8c4a8';
        g.lineWidth = 2;
        for (let i = 0; i <= 8; i++) {
          const a = Math.PI * 0.75 + (i / 8) * Math.PI * 1.5;
          g.beginPath();
          g.moveTo(cx + Math.cos(a) * (r - 14), cy + Math.sin(a) * (r - 14));
          g.lineTo(cx + Math.cos(a) * (r - 4), cy + Math.sin(a) * (r - 4));
          g.stroke();
        }
        g.fillStyle = '#9eb88a';
        g.font = 'bold 18px monospace';
        g.textAlign = 'center';
        g.fillText(label, cx, cy + r * 0.55);
        g.fillStyle = '#d8e0c8';
        g.font = '12px monospace';
        g.fillText('0', cx - r * 0.55, cy + r * 0.35);
        g.fillText(String(maxVal), cx + r * 0.55, cy + r * 0.35);
      };
      drawDial(115, 256, 82, 'RPM', 6);
      drawDial(285, 256, 96, 'KM/H', 120);
      drawDial(430, 200, 46, 'FUEL', 100);
      drawDial(430, 312, 46, 'TEMP', 90);
      g.fillStyle = '#4cd964';
      g.beginPath();
      g.arc(250, 390, 7, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ffd040';
      g.beginPath();
      g.arc(285, 390, 7, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#e04838';
      g.beginPath();
      g.arc(320, 390, 7, 0, Math.PI * 2);
      g.fill();
    },
    anisotropy
  );
}

export function createVehicleManager(
  scene: THREE.Scene,
  world: WorldHandle,
  mats: MaterialLib,
  smokeFn: (p: THREE.Vector3, c: number, s: number, life: number, vel: THREE.Vector3 | null, glowing?: boolean) => void
) {
  const DASH_TEX = makeDashGaugeTex(mats.maxAniso);

  let wheelView: THREE.Group | null = null;
  let wheelViewType: VehicleType | null = null;
  let wheelPivot: THREE.Group | null = null;
  let interiorDoorPivot: THREE.Group | null = null;
  let gasPedalPivot: THREE.Group | null = null;
  let brakePedalPivot: THREE.Group | null = null;
  let handbrakePivot: THREE.Group | null = null;
  let domeLight: THREE.PointLight | null = null;
  let speedNeedle: THREE.Mesh | null = null;
  let rpmNeedle: THREE.Mesh | null = null;
  let vehThirdPerson = false;

  const headLight = new THREE.SpotLight(0xffeebb, 0, 82, 0.54, 0.5, 1.35);
  scene.add(headLight);
  scene.add(headLight.target);

  function makeVehicle(type: VehicleType, side: Side): Vehicle {
    const g = new THREE.Group();
    const ext = new THREE.Group();
    g.add(ext);
    const cabinMount = new THREE.Group();
    g.add(cabinMount);

    const col = side === 'ua' ? 0x5a6b42 : 0x4e5843;
    const body = mats.mat(col, 'noise', { roughness: 0.34, metalness: 0.5, envMapIntensity: 1.25, bumpScale: 0.024 });
    const bodyDark = mats.mat(side === 'ua' ? 0x3b472c : 0x33392b, 'noise', { roughness: 0.48, metalness: 0.38, envMapIntensity: 0.9, bumpScale: 0.025 });
    const dark = mats.mat(0x1a1c19, 'noise', { roughness: 0.55, metalness: 0.35 });
    const chassis = mats.mat(0x141513, null, { roughness: 0.8, metalness: 0.4 });
    const glass = mats.mat(0x8fc0e0, null, { roughness: 0.04, metalness: 0.92, transparent: true, opacity: 0.46, envMapIntensity: 1.6 });
    const tire = mats.mat(0x121312, 'rubber', { roughness: 0.92, metalness: 0.06, bumpScale: 0.04 });
    const metal = mats.mat(0x4a504a, 'metal', { roughness: 0.3, metalness: 0.8, envMapIntensity: 1.2 });
    const chrome = mats.mat(0xd0d8d8, null, { roughness: 0.08, metalness: 1, envMapIntensity: 1.6 });
    const headL = mats.mat(0xfff3c0, null, { roughness: 0.1, metalness: 0.2, emissive: 0xffe9a0, emissiveIntensity: 1.5 });
    const tailLBase = new THREE.MeshStandardMaterial({
      color: 0xc82218,
      roughness: 0.24,
      metalness: 0.2,
      emissive: 0xb81408,
      emissiveIntensity: 0.45,
    });
    const turnL = mats.mat(0xd88218, null, { roughness: 0.25, metalness: 0.2, emissive: 0x884400, emissiveIntensity: 0.3 });
    const canvasM = mats.mat(side === 'ua' ? 0x5a6244 : 0x4c523c, 'noise', { roughness: 0.92, metalness: 0.02, bumpScale: 0.045 });
    const seatM = mats.mat(0x2b241d, 'noise', { roughness: 0.85, metalness: 0.05 });
    const woodM = mats.mat(0x6b5338, 'wood', { roughness: 0.82, metalness: 0.04, bumpScale: 0.03 });

    const wheels: WheelData[] = [];
    const tailLightRefs: THREE.Mesh[] = [];
    let driverDoor: THREE.Group | undefined;
    let turret: THREE.Group | undefined;
    let barrel: THREE.Group | undefined;

    const box = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, parent?: THREE.Object3D) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      o.position.set(x, y, z);
      (parent || ext).add(o);
      return o;
    };
    const cyl = (m: THREE.Material, rt: number, rb: number, h: number, seg: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, parent?: THREE.Object3D) => {
      const o = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
      o.position.set(x, y, z);
      if (rx) o.rotation.x = rx;
      if (ry) o.rotation.y = ry;
      if (rz) o.rotation.z = rz;
      (parent || ext).add(o);
      return o;
    };

    const wheel = (x: number, y: number, z: number, r: number, isFront: boolean, isRear: boolean) => {
      // Wheels live directly on `g` so they remain visible when looking out side windows
      const pivot = new THREE.Group();
      pivot.position.set(x, y, z);
      g.add(pivot);

      const spin = new THREE.Group();
      pivot.add(spin);
      const w = r * 0.58;
      cyl(tire, r, r, w, 20, 0, 0, 0, 0, 0, Math.PI / 2, spin);
      cyl(tire, r * 0.94, r * 0.98, w + 0.03, 18, 0, 0, 0, 0, 0, Math.PI / 2, spin);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const lug = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, r * 0.07, r * 0.12), chassis);
        lug.position.set(0, Math.cos(a) * (r - 0.01), Math.sin(a) * (r - 0.01));
        lug.rotation.x = -a;
        spin.add(lug);
      }
      const outSide = x < 0 ? -1 : 1;
      cyl(metal, r * 0.58, r * 0.58, w + 0.02, 16, 0, 0, 0, 0, 0, Math.PI / 2, spin);
      cyl(bodyDark, r * 0.48, r * 0.48, w + 0.035, 14, 0, 0, 0, 0, 0, Math.PI / 2, spin);
      cyl(dark, r * 0.18, r * 0.2, w + 0.06, 10, 0, 0, 0, 0, 0, Math.PI / 2, spin);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        cyl(chrome, 0.022, 0.022, 0.04, 6, outSide * (w * 0.5 + 0.025), Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3, 0, 0, Math.PI / 2, spin);
      }
      wheels.push({ pivot, spin, lx: x, lz: z, restY: y, r, contactR: r * 1.015, isFront, isRear });
    };

    const tailLights = (xOff: number, y: number, z: number) => {
      for (const s of [-1, 1]) {
        box(dark, 0.22, 0.12, 0.06, s * xOff, y, z);
        const tl = box(tailLBase.clone(), 0.12, 0.08, 0.07, s * xOff - s * 0.03, y, z + 0.01);
        tailLightRefs.push(tl);
        box(turnL, 0.06, 0.08, 0.07, s * xOff + s * 0.05, y, z + 0.01);
      }
    };

    let frontZ = -1.25;
    let rearZ = 1.2;
    let halfTrack = 0.94;
    let driverOffset = V(-0.13, 1.50, -0.22);
    let halfW = 0.98;
    let halfL = 2.02;
    let hullH = 1.90;

    if (type === 'uaz') {
      frontZ = -1.25;
      rearZ = 1.2;
      halfTrack = 0.94;
      driverOffset = V(-0.13, 1.50, -0.22);
      halfW = 0.98;
      halfL = 2.02;
      hullH = 1.90;

      box(chassis, 1.5, 0.16, 3.55, 0, 0.42, 0);
      cyl(chassis, 0.06, 0.06, 1.85, 8, 0, 0.42, -1.25, 0, 0, Math.PI / 2);
      cyl(chassis, 0.06, 0.06, 1.85, 8, 0, 0.42, 1.2, 0, 0, Math.PI / 2);
      cyl(chassis, 0.14, 0.14, 0.22, 10, 0, 0.42, -1.25, 0, 0, Math.PI / 2);
      cyl(chassis, 0.14, 0.14, 0.22, 10, 0, 0.42, 1.2, 0, 0, Math.PI / 2);
      box(body, 1.86, 0.42, 2.65, 0, 0.76, 0.42);
      box(bodyDark, 1.96, 0.12, 1.65, 0, 0.56, -0.02);
      box(body, 1.38, 0.44, 1.18, 0, 0.96, -1.38);
      box(body, 1.32, 0.07, 1.12, 0, 1.19, -1.36);
      for (const s of [-1, 1]) {
        box(body, 0.3, 0.28, 1.18, s * 0.82, 0.98, -1.38);
        box(dark, 0.34, 0.08, 0.92, s * 0.84, 0.90, -1.25);
        box(dark, 0.34, 0.08, 0.92, s * 0.84, 0.90, 1.2);
      }
      box(bodyDark, 1.28, 0.44, 0.08, 0, 0.94, -1.97);
      for (let i = -4; i <= 4; i++) box(chassis, 0.06, 0.34, 0.1, i * 0.12, 0.94, -1.98);
      for (const s of [-1, 1]) {
        cyl(dark, 0.14, 0.15, 0.1, 14, s * 0.72, 0.98, -1.97, Math.PI / 2, 0, 0);
        cyl(headL, 0.11, 0.11, 0.05, 14, s * 0.72, 0.98, -2.01, Math.PI / 2, 0, 0);
        box(turnL, 0.1, 0.06, 0.06, s * 0.82, 0.80, -1.99);
      }
      box(metal, 1.98, 0.16, 0.2, 0, 0.56, -2.08);
      box(dark, 0.45, 0.14, 0.22, 0, 0.60, -2.06);
      for (const s of [-1, 1]) box(metal, 0.06, 0.1, 0.14, s * 0.55, 0.56, -2.2);
      box(metal, 1.9, 0.14, 0.14, 0, 0.56, 1.82);
      cyl(metal, 0.035, 0.035, 0.45, 8, -0.65, 0.46, 1.72, Math.PI / 2, 0, 0);
      tailLights(0.78, 0.86, 1.76);

      box(chassis, 1.7, 0.06, 2.2, 0, 0.59, 0.25);
      for (const s of [-1, 1]) {
        box(seatM, 0.46, 0.12, 0.48, s * 0.44, 0.82, -0.18);
        box(seatM, 0.44, 0.52, 0.1, s * 0.44, 1.12, 0.04);
      }
      box(seatM, 1.5, 0.12, 0.48, 0, 0.82, 0.95);
      box(seatM, 1.5, 0.45, 0.1, 0, 1.09, 1.18);
      box(dark, 1.72, 0.26, 0.32, 0, 1.12, -0.72);
      const extWheel = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.02, 8, 18), dark);
      extWheel.position.set(-0.44, 1.19, -0.52);
      extWheel.rotation.x = 0.55;
      ext.add(extWheel);

      // Hinged exterior driver door (left front, opens during enter/exit animation)
      driverDoor = new THREE.Group();
      driverDoor.position.set(-0.92, 1.0, -0.76);
      ext.add(driverDoor);
      box(body, 0.08, 0.56, 0.84, 0, -0.06, 0.42, driverDoor);
      box(chrome, 0.04, 0.04, 0.16, -0.05, 0.09, 0.72, driverDoor);
      box(body, 0.06, 0.5, 0.06, 0.01, 0.44, 0.82, driverDoor);
      box(glass, 0.03, 0.42, 0.74, 0, 0.46, 0.42, driverDoor);
      box(dark, 0.16, 0.025, 0.025, -0.1, 0.38, 0.02, driverDoor);
      box(dark, 0.06, 0.16, 0.1, -0.2, 0.42, 0.02, driverDoor);

      // Rear-left + right doors & body
      box(body, 0.08, 0.55, 0.84, -0.92, 0.92, 0.58);
      box(chrome, 0.04, 0.04, 0.16, -0.97, 1.08, 0.82);
      box(body, 0.08, 0.55, 1.7, 0.92, 0.92, 0.18);
      box(chrome, 0.04, 0.04, 0.16, 0.97, 1.08, -0.05);
      box(chrome, 0.04, 0.04, 0.16, 0.97, 1.08, 0.82);
      box(glass, 0.03, 0.42, 0.74, 0.91, 1.46, -0.36);
      box(dark, 0.16, 0.025, 0.025, 1.02, 1.38, -0.82);
      box(dark, 0.06, 0.16, 0.1, 1.12, 1.42, -0.82);

      for (const s of [-1, 1]) {
        box(body, 0.08, 0.48, 0.78, s * 0.92, 0.94, 1.35);
        const pA = box(body, 0.07, 0.62, 0.07, s * 0.88, 1.46, -0.82);
        pA.rotation.x = -0.22;
        box(body, 0.07, 0.58, 0.08, s * 0.88, 1.48, 0.08);
        box(body, 0.07, 0.58, 0.08, s * 0.88, 1.48, 1.62);
        box(glass, 0.03, 0.42, 1.38, s * 0.91, 1.46, 0.85);
      }
      box(body, 1.82, 0.08, 0.07, 0, 1.74, -0.76);
      const wind = box(glass, 1.68, 0.48, 0.04, 0, 1.48, -0.84);
      wind.rotation.x = -0.22;
      for (const s of [-0.35, 0.32]) {
        const wip = box(dark, 0.02, 0.28, 0.02, s, 1.36, -0.89);
        wip.rotation.z = 0.45;
        wip.rotation.x = -0.22;
      }
      box(canvasM, 1.84, 0.12, 2.46, 0, 1.80, 0.44);
      box(bodyDark, 1.8, 0.05, 2.42, 0, 1.75, 0.44);
      cyl(tire, 0.38, 0.38, 0.2, 16, 0.2, 1.09, 1.86, Math.PI / 2, 0, 0);
      cyl(metal, 0.2, 0.2, 0.22, 12, 0.2, 1.09, 1.86, Math.PI / 2, 0, 0);
      box(bodyDark, 0.36, 0.46, 0.16, -0.55, 1.06, 1.82);
      cyl(metal, 0.01, 0.015, 1.35, 6, 0.88, 2.19, 0.9);

      wheel(-0.94, 0.42, -1.25, 0.42, true, false);
      wheel(0.94, 0.42, -1.25, 0.42, true, false);
      wheel(-0.94, 0.42, 1.2, 0.42, false, true);
      wheel(0.94, 0.42, 1.2, 0.42, false, true);
    } else if (type === 'truck') {
      frontZ = -1.95;
      rearZ = 1.75;
      halfTrack = 1.1;
      driverOffset = V(-0.15, 1.92, -1.12);
      halfW = 1.15;
      halfL = 2.95;
      hullH = 2.55;

      box(chassis, 1.75, 0.24, 5.5, 0, 0.56, 0.15);
      for (const z of [-1.95, 0.35, 1.75]) cyl(chassis, 0.08, 0.08, 2.1, 8, 0, 0.48, z, 0, 0, Math.PI / 2);
      for (const s of [-1, 1]) {
        box(dark, 0.36, 0.38, 1.0, s * 0.98, 0.76, -0.6);
        box(metal, 0.24, 0.06, 0.72, s * 1.05, 0.66, -1.45);
      }
      box(body, 1.42, 0.68, 1.38, 0, 1.2, -2.15);
      for (const s of [-1, 1]) {
        box(body, 0.42, 0.22, 1.35, s * 0.88, 1.12, -2.05);
        cyl(dark, 0.15, 0.16, 0.1, 14, s * 0.86, 0.98, -2.78, Math.PI / 2, 0, 0);
        cyl(headL, 0.12, 0.12, 0.05, 14, s * 0.86, 0.98, -2.82, Math.PI / 2, 0, 0);
        box(turnL, 0.1, 0.06, 0.06, s * 0.96, 0.82, -2.78);
      }
      box(bodyDark, 1.32, 0.62, 0.08, 0, 1.18, -2.84);
      for (let i = -4; i <= 4; i++) box(chassis, 0.06, 0.52, 0.1, i * 0.13, 1.18, -2.86);
      box(metal, 2.26, 0.22, 0.28, 0, 0.66, -2.92);
      box(body, 2.08, 0.52, 1.45, 0, 1.16, -1.05);
      box(body, 2.08, 0.74, 0.1, 0, 1.78, -0.36);
      box(body, 2.08, 0.12, 1.48, 0, 2.18, -1.05);
      for (const s of [-1, 1]) {
        box(seatM, 0.48, 0.14, 0.48, s * 0.52, 1.24, -1.0);
        box(seatM, 0.46, 0.56, 0.1, s * 0.52, 1.56, -0.78);
      }
      box(dark, 1.9, 0.28, 0.36, 0, 1.46, -1.58);

      // Hinged exterior driver door (left)
      driverDoor = new THREE.Group();
      driverDoor.position.set(-1.02, 1.26, -1.70);
      ext.add(driverDoor);
      box(body, 0.08, 0.68, 1.3, 0, -0.04, 0.65, driverDoor);
      box(chrome, 0.04, 0.04, 0.18, -0.06, 0.1, 0.92, driverDoor);
      box(glass, 0.03, 0.54, 1.15, 0, 0.56, 0.65, driverDoor);
      box(dark, 0.22, 0.03, 0.03, -0.14, 0.66, 0.05, driverDoor);
      box(dark, 0.22, 0.03, 0.03, -0.14, 0.36, 0.05, driverDoor);
      box(dark, 0.06, 0.34, 0.14, -0.26, 0.51, 0.05, driverDoor);

      // Right passenger door & mirror
      box(body, 0.08, 0.68, 1.38, 1.02, 1.2, -1.05);
      box(chrome, 0.04, 0.04, 0.18, 1.08, 1.36, -0.82);
      box(glass, 0.03, 0.54, 1.15, 1.02, 1.82, -1.05);
      box(dark, 0.22, 0.03, 0.03, 1.16, 1.92, -1.68);
      box(dark, 0.22, 0.03, 0.03, 1.16, 1.62, -1.68);
      box(dark, 0.06, 0.34, 0.14, 1.28, 1.77, -1.68);

      for (const s of [-1, 1]) {
        const pA = box(body, 0.08, 0.7, 0.08, s * 0.98, 1.8, -1.72);
        pA.rotation.x = -0.18;
      }
      const wind = box(glass, 1.86, 0.56, 0.04, 0, 1.82, -1.75);
      wind.rotation.x = -0.18;
      box(woodM, 2.22, 0.14, 3.15, 0, 0.96, 1.32);
      box(body, 2.24, 0.68, 0.1, 0, 1.36, -0.22);
      box(body, 2.24, 0.68, 0.1, 0, 1.36, 2.86);
      for (const s of [-1, 1]) {
        box(body, 0.1, 0.68, 3.12, s * 1.08, 1.36, 1.32);
        for (let z = 0; z < 4; z++) box(bodyDark, 0.12, 0.68, 0.06, s * 1.1, 1.36, 0.1 + z * 0.82);
      }
      box(canvasM, 2.2, 0.82, 3.06, 0, 2.08, 1.32);
      box(canvasM, 2.06, 0.16, 3.02, 0, 2.52, 1.32);
      tailLights(0.88, 0.86, 2.92);
      cyl(metal, 0.045, 0.045, 1.2, 8, -1.06, 1.39, -0.28);

      wheel(-1.1, 0.48, -1.95, 0.48, true, false);
      wheel(1.1, 0.48, -1.95, 0.48, true, false);
      wheel(-1.1, 0.48, 0.35, 0.48, false, false);
      wheel(1.1, 0.48, 0.35, 0.48, false, false);
      wheel(-1.1, 0.48, 1.75, 0.48, false, true);
      wheel(1.1, 0.48, 1.75, 0.48, false, true);
    } else if (type === 'btr') {
      frontZ = -2.05;
      rearZ = 2.02;
      halfTrack = 1.22;
      driverOffset = V(-0.32, 1.54, -1.55);
      halfW = 1.24;
      halfL = 2.85;
      hullH = 2.15;

      const armor = mats.mat(side === 'ua' ? 0x434d3a : 0x3a4035, 'noise', { roughness: 0.56, metalness: 0.32, envMapIntensity: 1.05, bumpScale: 0.028 });
      const armorDark = mats.mat(0x2c3228, 'noise', { roughness: 0.64, metalness: 0.34 });
      const hatchWell = mats.mat(0x070907, null, { roughness: 0.95, metalness: 0.1 });
      box(armor, 2.32, 0.62, 5.3, 0, 0.84, 0);
      box(armor, 2.14, 0.48, 4.7, 0, 1.38, 0.15);
      const noseUp = box(armor, 2.14, 0.14, 1.25, 0, 1.32, -2.48);
      noseUp.rotation.x = 0.42;
      const noseLo = box(armor, 2.14, 0.14, 0.95, 0, 0.80, -2.65);
      noseLo.rotation.x = -0.48;
      for (const s of [-1, 1]) {
        box(armorDark, 0.14, 0.42, 4.4, s * 1.18, 1.24, 0.1);
        for (const z of [-0.9, 0.2, 1.25]) box(dark, 0.08, 0.12, 0.22, s * 1.22, 1.34, z);
        box(dark, 0.58, 0.24, 0.08, s * 0.38, 1.40, -2.15);
        box(glass, 0.46, 0.16, 0.09, s * 0.38, 1.40, -2.16);
        cyl(dark, 0.12, 0.13, 0.12, 12, s * 0.82, 1.08, -2.88, Math.PI / 2, 0, 0);
        cyl(headL, 0.09, 0.09, 0.06, 12, s * 0.82, 1.08, -2.93, Math.PI / 2, 0, 0);
      }
      cyl(armor, 0.56, 0.78, 0.46, 12, 0, 1.84, -0.65);
      cyl(armorDark, 0.28, 0.32, 0.12, 10, -0.16, 2.10, -0.55);
      cyl(metal, 0.055, 0.07, 2.1, 10, 0, 1.88, -2.15, Math.PI / 2, 0, 0);
      cyl(dark, 0.075, 0.075, 0.28, 10, 0, 1.88, -3.18, Math.PI / 2, 0, 0);
      box(armorDark, 0.28, 0.22, 0.45, 0, 1.88, -1.18);
      for (const s of [-1, 1]) {
        for (let i = 0; i < 3; i++) cyl(dark, 0.04, 0.04, 0.22, 8, s * (0.52 + i * 0.08), 1.88, -0.3 + i * 0.12, 0.5, 0, s * 0.25);
      }
      // Driver roof hatch coaming + recessed dark well + front-hinged armored hatch lid
      box(hatchWell, 0.52, 0.025, 0.50, -0.32, 1.622, -1.55);
      box(armorDark, 0.60, 0.05, 0.05, -0.32, 1.64, -1.82);
      box(armorDark, 0.60, 0.05, 0.05, -0.32, 1.64, -1.28);
      box(armorDark, 0.05, 0.05, 0.54, -0.60, 1.64, -1.55);
      box(armorDark, 0.05, 0.05, 0.54, -0.04, 1.64, -1.55);
      driverDoor = new THREE.Group();
      driverDoor.position.set(-0.32, 1.66, -1.82);
      ext.add(driverDoor);
      box(armor, 0.54, 0.05, 0.54, 0, 0.015, 0.27, driverDoor);
      box(armorDark, 0.44, 0.02, 0.44, 0, -0.015, 0.27, driverDoor);
      box(metal, 0.20, 0.025, 0.025, 0, 0.048, 0.45, driverDoor); // Grab handle
      box(dark, 0.16, 0.06, 0.10, 0, 0.055, 0.16, driverDoor); // Roof periscope hood

      // Commander & rear troop roof hatches
      box(armorDark, 0.50, 0.06, 0.50, 0.46, 1.64, -1.55);
      box(armorDark, 0.48, 0.06, 0.52, -0.48, 1.64, 0.75);
      box(armorDark, 0.48, 0.06, 0.52, 0.48, 1.64, 0.75);
      box(chassis, 1.5, 0.06, 0.9, 0, 1.64, 1.85);
      cyl(metal, 0.012, 0.018, 1.6, 6, 0.85, 2.41, 1.2);
      tailLights(0.85, 1.11, 2.66);

      for (const [z, front, rear] of [
        [-2.05, true, false],
        [-0.72, true, false],
        [0.72, false, false],
        [2.02, false, true],
      ] as const) {
        wheel(-1.22, 0.48, z, 0.48, front, rear);
        wheel(1.22, 0.48, z, 0.48, front, rear);
      }
    } else {
      // Realistic Main Battle Tank (T-64/T-72/T-80 style with ERA bricks, continuous tracks, rotatable turret & 125mm gun)
      frontZ = -2.35;
      rearZ = 2.35;
      halfTrack = 1.50;
      driverOffset = V(0, 1.46, -1.78);
      halfW = 1.72;
      halfL = 3.25;
      hullH = 2.40;

      const armor = mats.mat(side === 'ua' ? 0x45513b : 0x3b4234, 'noise', { roughness: 0.52, metalness: 0.36, envMapIntensity: 1.1, bumpScale: 0.028 });
      const armorDark = mats.mat(0x282e24, 'noise', { roughness: 0.62, metalness: 0.38, bumpScale: 0.026 });
      const eraMat = mats.mat(side === 'ua' ? 0x3a4632 : 0x30362b, 'noise', { roughness: 0.58, metalness: 0.28, bumpScale: 0.025 });
      const rubberSkirt = mats.mat(0x181918, 'rubber', { roughness: 0.88, metalness: 0.08, bumpScale: 0.035 });
      const hatchWell = mats.mat(0x070907, null, { roughness: 0.95, metalness: 0.1 });

      // Main armored hull tub & upper deck
      box(armorDark, 2.32, 0.68, 5.75, 0, 0.72, 0.05);
      box(armor, 2.52, 0.48, 5.38, 0, 1.28, 0.14);

      // Sloped upper & lower front glacis plates + Kontakt-5 ERA bricks
      const glacisUp = box(armor, 2.46, 0.14, 1.58, 0, 1.18, -2.56);
      glacisUp.rotation.x = 0.40;
      const glacisLo = box(armorDark, 2.42, 0.14, 0.92, 0, 0.68, -2.92);
      glacisLo.rotation.x = -0.52;
      const splashGuard = box(armorDark, 2.44, 0.10, 0.10, 0, 1.06, -2.86);
      splashGuard.rotation.x = 0.36;

      // Two staggered rows of glacis ERA bricks + mudguards & caged headlights
      for (let row = 0; row < 2; row++) {
        const rz = -2.42 - row * 0.34;
        const ry = 1.29 - row * 0.135;
        for (let ix = -3; ix <= 3; ix++) {
          const brick = box(eraMat, 0.31, 0.08, 0.28, ix * 0.34, ry, rz);
          brick.rotation.x = 0.40;
        }
      }
      for (const s of [-1, 1]) {
        box(armor, 0.48, 0.08, 0.72, s * 1.44, 1.10, -2.82).rotation.x = -0.25;
        box(armor, 0.48, 0.08, 5.45, s * 1.44, 1.24, -0.05);
        box(rubberSkirt, 0.08, 0.56, 5.65, s * 1.66, 0.86, 0.02);
        // Side ERA modules along forward skirt
        for (let k = 0; k < 5; k++) {
          box(eraMat, 0.09, 0.42, 0.46, s * 1.69, 0.94, -2.18 + k * 0.52);
        }
        // Caged headlights
        cyl(dark, 0.10, 0.11, 0.12, 10, s * 1.24, 1.38, -2.72, Math.PI / 2, 0, 0);
        cyl(headL, 0.075, 0.075, 0.05, 10, s * 1.24, 1.38, -2.77, Math.PI / 2, 0, 0);
        box(metal, 0.24, 0.02, 0.16, s * 1.24, 1.50, -2.72);
        // Tow hooks front & rear
        box(metal, 0.10, 0.10, 0.18, s * 0.78, 0.62, -3.14);
        box(metal, 0.10, 0.10, 0.18, s * 0.78, 0.68, 3.06);
      }

      // Engine deck louvers, exhaust port, rear fuel drums & unditching log
      box(armorDark, 2.08, 0.06, 1.62, 0, 1.54, 1.92);
      for (let i = 0; i < 6; i++) {
        box(chassis, 1.82, 0.03, 0.14, 0, 1.57, 1.32 + i * 0.22);
      }
      box(dark, 0.52, 0.14, 0.24, -1.26, 1.32, 1.88);
      for (const s of [-0.62, 0.62]) {
        cyl(armorDark, 0.26, 0.26, 0.86, 14, s, 1.22, 3.04, 0, 0, Math.PI / 2);
        box(metal, 0.06, 0.46, 0.34, s, 1.12, 2.86);
      }
      cyl(woodM, 0.13, 0.14, 2.48, 10, 0, 0.82, 3.02, 0, 0, Math.PI / 2);
      tailLights(1.18, 1.28, 2.86);

      // Track assemblies (continuous top/bottom tread runs + front idler + rear sprocket + 6 roadwheel pairs)
      for (const s of [-1, 1]) {
        const tx = s * 1.44;
        box(chassis, 0.46, 0.09, 4.72, tx, 0.08, 0);
        box(chassis, 0.46, 0.09, 5.20, tx, 1.04, 0);
        const frontTrack = box(chassis, 0.46, 0.09, 0.92, tx, 0.48, -2.56);
        frontTrack.rotation.x = 0.86;
        const rearTrack = box(chassis, 0.46, 0.09, 0.92, tx, 0.48, 2.56);
        rearTrack.rotation.x = -0.86;
        // Front idler wheel & toothed rear drive sprocket
        cyl(metal, 0.35, 0.35, 0.34, 14, tx, 0.76, -2.84, 0, 0, Math.PI / 2);
        cyl(armorDark, 0.22, 0.22, 0.38, 12, tx, 0.76, -2.84, 0, 0, Math.PI / 2);
        cyl(metal, 0.37, 0.37, 0.36, 14, tx, 0.78, 2.84, 0, 0, Math.PI / 2);
        cyl(chassis, 0.24, 0.24, 0.42, 12, tx, 0.78, 2.84, 0, 0, Math.PI / 2);
      }
      const roadZ = [-2.25, -1.35, -0.45, 0.45, 1.35, 2.25];
      for (let idx = 0; idx < roadZ.length; idx++) {
        const z = roadZ[idx];
        wheel(-1.44, 0.44, z, 0.44, idx === 0, idx === roadZ.length - 1);
        wheel(1.44, 0.44, z, 0.44, idx === 0, idx === roadZ.length - 1);
      }

      // Front-center driver hatch well, 3 periscopes & front-hinged top hatch
      box(hatchWell, 0.56, 0.025, 0.52, 0, 1.525, -1.78);
      box(armorDark, 0.64, 0.05, 0.05, 0, 1.54, -2.06);
      box(armorDark, 0.64, 0.05, 0.05, 0, 1.54, -1.50);
      box(armorDark, 0.05, 0.05, 0.56, -0.30, 1.54, -1.78);
      box(armorDark, 0.05, 0.05, 0.56, 0.30, 1.54, -1.78);
      for (const px of [-0.17, 0, 0.17]) {
        box(dark, 0.12, 0.07, 0.10, px, 1.56, -2.14);
        box(glass, 0.09, 0.04, 0.02, px, 1.56, -2.19);
      }
      driverDoor = new THREE.Group();
      driverDoor.position.set(0, 1.56, -2.06);
      ext.add(driverDoor);
      box(armor, 0.56, 0.055, 0.56, 0, 0.015, 0.28, driverDoor);
      box(armorDark, 0.46, 0.02, 0.46, 0, -0.015, 0.28, driverDoor);
      box(metal, 0.22, 0.025, 0.025, 0, 0.052, 0.46, driverDoor);

      // Rotatable armored turret + angled ERA cheeks + 125mm smoothbore cannon
      turret = new THREE.Group();
      turret.position.set(0, 1.56, -0.10);
      ext.add(turret);

      cyl(armor, 1.16, 1.38, 0.54, 16, 0, 0.26, 0, 0, 0, 0, turret);
      box(armor, 1.92, 0.46, 1.92, 0, 0.28, 0.08, turret);
      box(armorDark, 1.52, 0.12, 1.48, 0, 0.54, 0.12, turret);
      for (const s of [-1, 1]) {
        // Angled turret front cheeks + Kontakt-5 ERA wedges
        const cheek = box(armor, 0.86, 0.44, 0.72, s * 0.62, 0.28, -0.92, turret);
        cheek.rotation.y = s * -0.42;
        const eraCheek = box(eraMat, 0.78, 0.36, 0.20, s * 0.66, 0.28, -1.24, turret);
        eraCheek.rotation.y = s * -0.42;
        // Side turret stowage baskets + 4 smoke grenade launchers
        box(armorDark, 0.14, 0.30, 1.28, s * 1.26, 0.28, 0.24, turret);
        for (let i = 0; i < 4; i++) {
          const tube = cyl(dark, 0.042, 0.042, 0.24, 8, s * 1.18, 0.32, -0.35 + i * 0.16, 0.45, 0, s * 0.32, turret);
          tube.castShadow = false;
        }
      }
      // Rear turret bustle & deep-wading snorkel tube
      box(armorDark, 1.44, 0.32, 0.62, 0, 0.30, 1.22, turret);
      cyl(armor, 0.13, 0.13, 1.42, 10, 0, 0.50, 1.38, 0, 0, Math.PI / 2, turret);

      // Gunner thermal sight + Commander cupola + 12.7mm anti-aircraft HMG
      box(dark, 0.30, 0.24, 0.34, -0.48, 0.66, -0.45, turret);
      box(glass, 0.18, 0.12, 0.04, -0.48, 0.68, -0.62, turret);
      cyl(armorDark, 0.34, 0.38, 0.16, 12, 0.46, 0.64, 0.12, 0, 0, 0, turret);
      box(dark, 0.26, 0.22, 0.44, 0.48, 0.84, -0.05, turret);
      cyl(metal, 0.025, 0.032, 1.25, 8, 0.48, 0.86, -0.82, Math.PI / 2, 0, 0, turret);
      box(eraMat, 0.22, 0.16, 0.28, 0.70, 0.82, -0.05, turret);
      cyl(metal, 0.012, 0.018, 1.85, 6, -0.84, 1.38, 0.92, 0, 0, 0, turret);

      // Recoiling 125mm smoothbore main gun
      barrel = new THREE.Group();
      barrel.position.set(0, 0.24, -1.08);
      turret.add(barrel);
      box(armorDark, 0.46, 0.36, 0.42, 0, 0, 0.05, barrel); // Mantlet
      cyl(armor, 0.072, 0.084, 4.15, 14, 0, 0, -2.05, Math.PI / 2, 0, 0, barrel); // Main tube
      cyl(armorDark, 0.115, 0.115, 0.72, 14, 0, 0, -1.85, Math.PI / 2, 0, 0, barrel); // Bore evacuator
      cyl(metal, 0.095, 0.095, 0.12, 12, 0, 0, -4.08, Math.PI / 2, 0, 0, barrel); // Muzzle collar
      box(metal, 0.03, 0.10, 0.04, 0, 0.11, -4.06, barrel); // Muzzle reference sensor
    }

    cabinMount.position.copy(driverOffset);
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });

    return {
      g,
      ext,
      cabinMount,
      type,
      side,
      wheels,
      steerAngle: 0,
      driveSpeed: 0,
      pos: V(0, 0, 0),
      vel: V(0, 0, 0),
      yaw: 0,
      pitch: 0,
      roll: 0,
      terrainPitch: 0,
      prevFwd: 0,
      grounded: true,
      hp: type === 'tank' ? 580 : type === 'btr' ? 280 : type === 'truck' ? 180 : 120,
      driver: null,
      maxSpeed: type === 'tank' ? 18 : type === 'btr' ? 23 : type === 'uaz' ? 27 : 21,
      wheelBase: rearZ - frontZ,
      trackWidth: halfTrack * 2,
      frontZ,
      rearZ,
      halfTrack,
      driverOffset,
      brakeIntensity: 0,
      driverDoor,
      tailLightRefs,
      halfW,
      halfL,
      hullH,
      turret,
      barrel,
      turretYaw: 0,
      cannonCool: 0,
      recoilOff: 0,
    };
  }

  function ensureWheelView(type: VehicleType) {
    if (wheelView && wheelViewType === type) return wheelView;
    if (wheelView && wheelView.parent) wheelView.parent.remove(wheelView);
    wheelViewType = type;
    wheelView = new THREE.Group();
    interiorDoorPivot = null;
    gasPedalPivot = null;
    brakePedalPivot = null;
    handbrakePivot = null;

    const isBtr = type === 'btr';
    const isTruck = type === 'truck';
    const isTank = type === 'tank';

    const dashM = mats.mat(isBtr || isTank ? 0x2a332a : 0x20241f, 'noise', { roughness: 0.46, metalness: 0.35, envMapIntensity: 0.9, bumpScale: 0.025 });
    const trimM = mats.mat(isBtr || isTank ? 0x3d463a : 0x33382f, 'noise', { roughness: 0.36, metalness: 0.55, envMapIntensity: 1.0, bumpScale: 0.02 });
    const pillarM = mats.mat(isBtr || isTank ? 0x3a4436 : 0x46523d, 'noise', { roughness: 0.52, metalness: 0.3, envMapIntensity: 0.75, bumpScale: 0.025 });
    const hoodM = mats.mat(isBtr || isTank ? 0x44523e : 0x5a6b42, 'noise', { roughness: 0.34, metalness: 0.5, envMapIntensity: 1.25, bumpScale: 0.022 });
    const floorM = mats.mat(isBtr || isTank ? 0x2b322a : 0x2a3026, 'metal', { roughness: 0.65, metalness: 0.45, bumpScale: 0.03 });
    const matM = mats.mat(0x161816, 'rubber', { roughness: 0.92, metalness: 0.06, bumpScale: 0.045 });
    const seatFabric = mats.mat(0x282620, 'noise', { roughness: 0.88, metalness: 0.04, bumpScale: 0.03 });
    const leather = mats.mat(0x161616, 'noise', { roughness: 0.58, metalness: 0.15 });
    const dark = mats.mat(0x1a1c19, 'noise', { roughness: 0.55, metalness: 0.35 });
    const metal = mats.mat(0x525852, 'metal', { roughness: 0.3, metalness: 0.8 });
    const glove = mats.mat(0x282b23, 'noise', { roughness: 0.82 });
    const sleeve = mats.mat(0x465236, 'noise', { roughness: 0.85 });
    const woodM = mats.mat(0x6b5338, 'wood', { roughness: 0.82, metalness: 0.04, bumpScale: 0.03 });
    const canvasM = mats.mat(0x545c40, 'noise', { roughness: 0.92, metalness: 0.02 });
    const redProp = mats.mat(0xb02820, 'metal', { roughness: 0.35, metalness: 0.4 });
    const ammoCrateM = mats.mat(0x434d32, 'wood', { roughness: 0.84, metalness: 0.05 });
    const gaugeM = new THREE.MeshStandardMaterial({ map: DASH_TEX, roughness: 0.25, metalness: 0.2, emissive: 0x2a4a30, emissiveIntensity: 0.9 });
    const needleM = mats.mat(0xff4422, null, { roughness: 0.2, emissive: 0xff3311, emissiveIntensity: 1.3 });
    const glowM = mats.mat(0x66ff99, null, { roughness: 0.4, emissive: 0x2aff66, emissiveIntensity: 0.9 });
    const glassM = new THREE.MeshStandardMaterial({ color: 0xa8c8e0, roughness: 0.03, metalness: 0.94, transparent: true, opacity: 0.18, envMapIntensity: 1.6 });
    const mirrorGlassM = mats.mat(0x9ab8cc, null, { roughness: 0.05, metalness: 0.92, envMapIntensity: 1.5 });

    const addBox = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, p?: THREE.Object3D) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      o.position.set(x, y, z);
      if (rx) o.rotation.x = rx;
      if (ry) o.rotation.y = ry;
      if (rz) o.rotation.z = rz;
      (p || wheelView!).add(o);
      return o;
    };

    // Subtle interior dome light so floor, pedals, seats, and rear compartment read crisply
    domeLight = new THREE.PointLight(0xffe8c4, 0.55, 3.8, 1.5);
    domeLight.position.set(isTank ? 0 : 0.13, 0.34, 0.05);
    wheelView.add(domeLight);

    if (isTank) {
      // =========================================================================
      // TANK DRIVER COMPARTMENT (CENTRAL CRAMPED ARMORED BAY + 3 TRIPLEX PERISCOPES)
      // =========================================================================
      const floorY = -0.84;
      addBox(floorM, 1.10, 0.06, 1.45, 0, floorY, 0.05);
      addBox(floorM, 1.10, 0.58, 0.08, 0, -0.56, -0.68); // Front glacis inner firewall
      addBox(dark, 0.98, 0.14, 0.24, 0, -0.76, -0.60, 0.35, 0, 0);
      addBox(matM, 0.62, 0.02, 0.72, 0, floorY + 0.03, -0.25);

      const makePedal = (px: number, padW: number, padH: number) => {
        const piv = new THREE.Group();
        piv.position.set(px, -0.58, -0.58);
        wheelView!.add(piv);
        addBox(metal, 0.016, 0.16, 0.016, 0, -0.08, 0.02, 0.32, 0, 0, piv);
        addBox(matM, padW, padH, 0.018, 0, -0.16, 0.06, -0.38, 0, 0, piv);
        return piv;
      };
      makePedal(-0.14, 0.065, 0.065);
      brakePedalPivot = makePedal(0.0, 0.08, 0.065);
      gasPedalPivot = makePedal(0.14, 0.055, 0.10);

      // Driver seat & backrest centered
      addBox(metal, 0.42, 0.20, 0.44, 0, floorY + 0.11, 0.04);
      addBox(seatFabric, 0.48, 0.12, 0.48, 0, -0.61, 0.02);
      addBox(seatFabric, 0.46, 0.50, 0.12, 0, -0.32, 0.24, -0.10, 0, 0);
      addBox(seatFabric, 0.22, 0.14, 0.09, 0, 0.0, 0.28);

      // Instrument panel & gauges
      addBox(dashM, 0.96, 0.22, 0.32, 0, -0.28, -0.52);
      addBox(glowM, 0.72, 0.01, 0.01, 0, -0.18, -0.38);
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.12), gaugeM);
      panel.position.set(0, -0.21, -0.36);
      panel.rotation.x = -0.22;
      wheelView.add(panel);
      speedNeedle = addBox(needleM, 0.005, 0.032, 0.004, 0.02, -0.215, -0.355, 0, 0, 1.2);
      rpmNeedle = addBox(needleM, 0.005, 0.028, 0.004, -0.095, -0.215, -0.355, 0, 0, 1.2);

      // Twin tank steering tillers / levers mounted on wheelPivot
      wheelPivot = new THREE.Group();
      wheelPivot.position.set(0, -0.24, -0.34);
      wheelView.add(wheelPivot);
      addBox(trimM, 0.36, 0.035, 0.04, 0, -0.06, 0, 0, 0, 0, wheelPivot);
      for (const s of [-1, 1]) {
        addBox(metal, 0.022, 0.18, 0.022, s * 0.16, 0.02, 0, 0.22, 0, 0, wheelPivot);
        addBox(leather, 0.034, 0.09, 0.034, s * 0.16, 0.10, 0.02, 0.22, 0, 0, wheelPivot);
        addBox(glove, 0.045, 0.06, 0.045, s * 0.16, 0.11, 0.03, 0, 0, 0, wheelPivot);
        addBox(sleeve, 0.056, 0.058, 0.24, s * 0.17, 0.04, 0.15, 0.28, s * -0.14, 0, wheelPivot);
      }

      // Armored hull cheeks, sloped brow & 3 wide triplex vision periscope slots
      addBox(pillarM, 0.14, 1.32, 1.48, -0.52, -0.20, 0.04); // Left bay bulkhead
      addBox(pillarM, 0.14, 1.32, 1.48, 0.52, -0.20, 0.04); // Right bay bulkhead (fuel/ammo rack side)
      addBox(redProp, 0.09, 0.28, 0.09, -0.41, -0.32, -0.10); // Fire extinguisher
      addBox(ammoCrateM, 0.12, 0.38, 0.42, 0.41, -0.44, -0.08); // Spare shell canister
      addBox(pillarM, 1.12, 0.26, 0.22, 0, 0.32, -0.58); // Upper armored brow
      addBox(pillarM, 0.18, 0.44, 0.20, -0.44, 0.04, -0.58);
      addBox(pillarM, 0.18, 0.44, 0.20, 0.44, 0.04, -0.58);
      for (const px of [-0.17, 0.17]) addBox(dark, 0.05, 0.24, 0.16, px, 0.05, -0.56);
      addBox(trimM, 0.72, 0.04, 0.16, 0, 0.16, -0.55);
      addBox(trimM, 0.72, 0.04, 0.16, 0, -0.06, -0.55);
      addBox(glassM, 0.66, 0.19, 0.04, 0, 0.05, -0.58); // Triplex armored glass blocks
      addBox(leather, 0.42, 0.06, 0.08, 0, 0.24, -0.48); // Forehead crash pad

      // Visible sloped front glacis & ERA bricks outside periscopes
      addBox(hoodM, 1.85, 0.10, 1.20, 0, -0.26, -1.16, 0.24, 0, 0);
      for (let ix = -2; ix <= 2; ix++) addBox(trimM, 0.28, 0.07, 0.24, ix * 0.33, -0.18, -1.04, 0.24, 0, 0);

      // Rear turret basket / gun breach bulkhead behind driver
      addBox(pillarM, 1.10, 1.32, 0.16, 0, -0.20, 0.68);
      addBox(trimM, 0.56, 0.48, 0.08, 0, -0.18, 0.60);

      // Segmented roof around real overhead hatch cutout directly above (0, 0.46, 0)
      addBox(pillarM, 1.12, 0.08, 0.38, 0, 0.46, -0.46);
      addBox(pillarM, 1.12, 0.08, 0.50, 0, 0.46, 0.52);
      addBox(pillarM, 0.30, 0.08, 0.56, -0.43, 0.46, 0);
      addBox(pillarM, 0.30, 0.08, 0.56, 0.43, 0.46, 0);
      addBox(dark, 0.58, 0.08, 0.04, 0, 0.46, -0.27);
      addBox(dark, 0.58, 0.08, 0.04, 0, 0.46, 0.27);
      addBox(dark, 0.04, 0.08, 0.54, -0.28, 0.46, 0);
      addBox(dark, 0.04, 0.08, 0.54, 0.28, 0.46, 0);

      interiorDoorPivot = new THREE.Group();
      interiorDoorPivot.position.set(0, 0.49, -0.27);
      wheelView.add(interiorDoorPivot);
      addBox(pillarM, 0.56, 0.055, 0.54, 0, 0.01, 0.27, 0, 0, 0, interiorDoorPivot);
      addBox(leather, 0.42, 0.03, 0.40, 0, -0.02, 0.27, 0, 0, 0, interiorDoorPivot);
      addBox(metal, 0.20, 0.025, 0.025, 0, -0.05, 0.42, 0, 0, 0, interiorDoorPivot);
      addBox(redProp, 0.08, 0.03, 0.03, 0.16, -0.045, 0.46, 0, 0, 0, interiorDoorPivot);
    } else {
      // =========================================================================
      // 1. FULL CABIN FLOOR PAN, FOOTWELL, FIREWALL, TUNNEL, PEDALS & HANDBRAKE
      // =========================================================================
      const floorLen = isBtr ? 3.15 : isTruck ? 1.55 : 2.38;
      const floorCenterZ = isBtr ? 0.65 : isTruck ? -0.10 : 0.34;
      const floorY = -0.87;

      // Steel floor pan + lower firewall closing the entire bottom & front void
      addBox(floorM, 1.64, 0.05, floorLen, 0.13, floorY, floorCenterZ);
      addBox(floorM, 1.64, 0.58, 0.08, 0.13, -0.58, -0.78); // Firewall under dash
      addBox(dark, 1.52, 0.14, 0.24, 0.13, -0.80, -0.70, 0.35, 0, 0); // Toe board

      // Side floor sills closing gap between floor and doors
      addBox(floorM, 0.12, 0.28, floorLen, -0.60, -0.74, floorCenterZ);
      addBox(floorM, 0.12, 0.28, floorLen, 0.86, -0.74, floorCenterZ);

      // Textured rubber floor mats (driver + passenger)
      addBox(matM, 0.54, 0.02, 0.72, -0.04, floorY + 0.03, -0.36);
      addBox(matM, 0.54, 0.02, 0.72, 0.54, floorY + 0.03, -0.36);

      // Center transmission tunnel / gearbox hump
      addBox(trimM, 0.26, 0.18, isBtr ? 2.8 : isTruck ? 1.35 : 2.15, 0.28, floorY + 0.10, floorCenterZ + 0.05);
      addBox(leather, 0.16, 0.06, 0.36, 0.28, floorY + 0.21, -0.25);

      // Animated foot pedals (Clutch, Brake, Gas) in driver footwell
      const makePedal = (px: number, padW: number, padH: number) => {
        const piv = new THREE.Group();
        piv.position.set(px, -0.62, -0.66);
        wheelView!.add(piv);
        addBox(metal, 0.016, 0.16, 0.016, 0, -0.08, 0.02, 0.32, 0, 0, piv);
        addBox(matM, padW, padH, 0.018, 0, -0.16, 0.06, -0.38, 0, 0, piv);
        return piv;
      };
      makePedal(-0.15, 0.065, 0.065); // Clutch
      brakePedalPivot = makePedal(-0.02, 0.075, 0.065); // Brake
      gasPedalPivot = makePedal(0.11, 0.055, 0.10); // Accelerator

      // Interactive handbrake lever on center tunnel
      handbrakePivot = new THREE.Group();
      handbrakePivot.position.set(0.22, floorY + 0.22, -0.02);
      wheelView.add(handbrakePivot);
      addBox(metal, 0.022, 0.028, 0.28, 0, 0.02, -0.12, -0.12, 0, 0, handbrakePivot);
      addBox(leather, 0.032, 0.038, 0.10, 0, 0.035, -0.23, -0.12, 0, 0, handbrakePivot);

      // =========================================================================
      // 2. DRIVER & PASSENGER SEATS (VISIBLE WHEN LOOKING DOWN / BACK)
      // =========================================================================
      for (const sx of [0.0, 0.50]) {
        addBox(metal, 0.42, 0.22, 0.44, sx, floorY + 0.12, 0.04); // Seat frame & rails
        addBox(seatFabric, 0.48, 0.12, 0.50, sx, -0.64, 0.02); // Seat cushion
        addBox(glove, 0.08, 0.15, 0.48, sx - 0.21, -0.59, 0.02); // Left bolster
        addBox(glove, 0.08, 0.15, 0.48, sx + 0.21, -0.59, 0.02); // Right bolster
        addBox(seatFabric, 0.46, 0.54, 0.12, sx, -0.34, 0.26, -0.12, 0, 0); // Backrest
        addBox(seatFabric, 0.22, 0.16, 0.09, sx, -0.01, 0.30); // Headrest
      }

      // =========================================================================
      // 3. DASHBOARD, GAUGES, GEARSTICK, STEERING WHEEL & HANDS
      // =========================================================================
      addBox(dashM, 1.56, 0.18, 0.44, 0.18, -0.32, -0.56);
      addBox(dashM, 1.56, 0.16, 0.30, 0.18, -0.46, -0.62); // Lower dash knee panel
      addBox(glowM, 1.2, 0.012, 0.012, 0.18, -0.245, -0.36);
      addBox(trimM, 1.56, 0.04, 0.46, 0.18, -0.22, -0.57);
      addBox(dashM, 0.42, 0.12, 0.22, 0, -0.18, -0.58);

      const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.12), gaugeM);
      panel.position.set(0, -0.21, -0.48);
      panel.rotation.x = -0.15;
      wheelView.add(panel);

      speedNeedle = addBox(needleM, 0.005, 0.032, 0.004, 0.02, -0.215, -0.475, 0, 0, 1.2);
      rpmNeedle = addBox(needleM, 0.005, 0.028, 0.004, -0.095, -0.215, -0.475, 0, 0, 1.2);

      // Console & gearstick
      addBox(trimM, 0.26, 0.14, 0.14, 0.38, -0.28, -0.54);
      for (let i = 0; i < 4; i++) addBox(metal, 0.014, 0.022, 0.02, 0.31 + i * 0.045, -0.27, -0.47);
      addBox(metal, 0.28, 0.018, 0.018, 0.68, -0.24, -0.48); // Passenger dash grab bar
      addBox(leather, 0.10, 0.08, 0.12, 0.29, -0.64, -0.42);
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.012, 0.38, 8), metal);
      stick.position.set(0.29, -0.44, -0.41);
      stick.rotation.x = 0.16;
      wheelView.add(stick);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8), leather);
      knob.position.set(0.29, -0.25, -0.38);
      wheelView.add(knob);

      // Steering column
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.24, 12), trimM);
      col.position.set(0, -0.22, -0.46);
      col.rotation.x = Math.PI / 2 - 0.32;
      wheelView.add(col);

      // Steering wheel + driver hands
      wheelPivot = new THREE.Group();
      wheelPivot.position.set(0, -0.17, -0.36);
      wheelPivot.rotation.x = -0.35;
      wheelView.add(wheelPivot);
      const rimR = isTruck ? 0.175 : isBtr ? 0.15 : 0.16;
      wheelPivot.add(new THREE.Mesh(new THREE.TorusGeometry(rimR, 0.017, 10, 32), leather));
      wheelPivot.add(new THREE.Mesh(new THREE.TorusGeometry(rimR, 0.004, 8, 32), trimM));
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.048, 0.032, 14), trimM);
      hub.rotation.x = Math.PI / 2;
      wheelPivot.add(hub);
      addBox(trimM, rimR * 1.85, 0.022, 0.016, 0, 0, 0, 0, 0, 0, wheelPivot);
      addBox(trimM, 0.024, rimR * 0.92, 0.016, 0, -rimR * 0.46, 0, 0, 0, 0, wheelPivot);
      for (const s of [-1, 1]) {
        addBox(glove, 0.046, 0.065, 0.046, s * rimR, 0, 0.012, 0, 0, 0, wheelPivot);
        addBox(sleeve, 0.056, 0.058, 0.24, s * (rimR * 0.95), -0.06, 0.13, 0.32, s * -0.18, 0, wheelPivot);
      }

      // =========================================================================
      // 4. WINDSHIELD, HINGED DRIVER DOOR, PASSENGER DOOR & COMPLETE REAR CAB
      // =========================================================================
      if (isBtr) {
        // Heavy sloped armored front bulkhead & triplex vision blocks (driver + commander)
        addBox(pillarM, 1.72, 0.20, 0.18, 0.13, 0.34, -0.62); // Upper armored brow
        addBox(pillarM, 0.24, 0.72, 0.18, -0.58, -0.06, -0.62); // Left hull armor cheek
        addBox(pillarM, 0.20, 0.44, 0.18, 0.28, 0.04, -0.62); // Center armor pillar
        addBox(pillarM, 0.24, 0.72, 0.18, 0.86, -0.06, -0.62); // Right hull armor cheek
        // Triplex periscope bezel frames + armored glass blocks
        addBox(dark, 0.06, 0.30, 0.14, -0.22, 0.04, -0.60);
        addBox(dark, 0.06, 0.30, 0.14, 0.08, 0.04, -0.60);
        addBox(trimM, 0.74, 0.04, 0.16, -0.08, 0.18, -0.59);
        addBox(trimM, 0.74, 0.05, 0.16, -0.08, -0.10, -0.59);
        addBox(glassM, 0.64, 0.24, 0.04, -0.08, 0.04, -0.61); // Driver triplex glass
        addBox(glassM, 0.42, 0.22, 0.04, 0.56, 0.04, -0.61); // Commander triplex glass
        addBox(leather, 0.38, 0.06, 0.08, 0, 0.26, -0.54); // Padded forehead cushion
        addBox(hoodM, 1.65, 0.10, 1.1, 0.14, -0.32, -1.15, 0.18, 0, 0);

        // Full armored troop compartment hull extending all the way back
        addBox(pillarM, 0.10, 0.56, 2.95, -0.68, -0.56, 0.65);
        addBox(pillarM, 0.10, 0.56, 2.95, 0.92, -0.56, 0.65);
        addBox(pillarM, 0.10, 0.24, 2.95, -0.68, 0.34, 0.65);
        addBox(pillarM, 0.10, 0.24, 2.95, 0.92, 0.34, 0.65);
        addBox(glassM, 0.02, 0.22, 1.8, -0.68, 0.08, 0.35);
        addBox(glassM, 0.02, 0.22, 1.8, 0.92, 0.08, 0.35);

        // Segmented armored roof with real overhead driver hatch cutout directly over (0, 0.44, 0)
        addBox(pillarM, 1.70, 0.08, 0.42, 0.13, 0.44, -0.48); // Front roof strip
        addBox(pillarM, 1.70, 0.08, 1.88, 0.13, 0.44, 1.21); // Rear roof slab
        addBox(pillarM, 0.44, 0.08, 0.54, -0.50, 0.44, 0.0); // Left of hatch
        addBox(pillarM, 0.70, 0.08, 0.54, 0.63, 0.44, 0.0); // Right of hatch (over commander)
        // Armored hatch coaming & rubber seal ring
        addBox(dark, 0.60, 0.08, 0.04, 0, 0.45, -0.27);
        addBox(dark, 0.60, 0.08, 0.04, 0, 0.45, 0.27);
        addBox(dark, 0.04, 0.08, 0.54, -0.28, 0.45, 0);
        addBox(dark, 0.04, 0.08, 0.54, 0.28, 0.45, 0);
        addBox(trimM, 0.36, 0.04, 0.36, 0.62, 0.40, 0.0); // Commander closed hatch ring

        // Hinged interior armored overhead driver hatch (swings upward during entry/exit)
        interiorDoorPivot = new THREE.Group();
        interiorDoorPivot.position.set(0, 0.48, -0.27);
        wheelView.add(interiorDoorPivot);
        addBox(pillarM, 0.56, 0.05, 0.54, 0, 0.01, 0.27, 0, 0, 0, interiorDoorPivot);
        addBox(leather, 0.42, 0.03, 0.40, 0, -0.02, 0.27, 0, 0, 0, interiorDoorPivot); // Padded liner
        addBox(metal, 0.20, 0.025, 0.025, 0, -0.05, 0.42, 0, 0, 0, interiorDoorPivot); // Pull-down handle
        addBox(redProp, 0.08, 0.03, 0.03, 0.16, -0.045, 0.46, 0, 0, 0, interiorDoorPivot); // Latch lever

        // Turret ring / optic housing behind seats
        const turretRing = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.48, 0.22, 16, 1, true), trimM);
        turretRing.position.set(0.24, 0.36, 0.85);
        wheelView.add(turretRing);
        addBox(dark, 0.34, 0.24, 0.26, 0.24, 0.26, 0.78); // Gunner sight box
        // Left & right inward-facing troop benches in the rear compartment
        for (const s of [-1, 1]) {
          const bx = s < 0 ? -0.44 : 0.68;
          addBox(seatFabric, 0.38, 0.10, 1.25, bx, -0.56, 1.28);
          addBox(seatFabric, 0.08, 0.44, 1.25, bx + s * 0.16, -0.28, 1.28);
        }
        // Rear armored bulkhead & hatch
        addBox(pillarM, 1.62, 1.32, 0.14, 0.13, -0.20, 2.15);
        addBox(trimM, 0.75, 0.68, 0.06, 0.13, -0.24, 2.08);
        addBox(ammoCrateM, 0.46, 0.24, 0.34, 0.13, floorY + 0.15, 1.55);
      } else {
      // A-pillars & windshield
      addBox(pillarM, 0.055, 0.76, 0.06, -0.52, 0.04, -0.6, 0, 0, -0.12);
      addBox(pillarM, 0.055, 0.76, 0.06, 0.78, 0.04, -0.6, 0, 0, 0.1);
      addBox(pillarM, 1.45, 0.09, 0.18, 0.13, 0.38, -0.58);
      addBox(trimM, 0.32, 0.07, 0.015, 0, 0.32, -0.54, 0.35, 0, 0);
      addBox(trimM, 0.32, 0.07, 0.015, 0.45, 0.32, -0.54, 0.35, 0, 0); // Passenger sun visor
      // Rearview mirror
      addBox(metal, 0.016, 0.07, 0.016, 0.24, 0.31, -0.55);
      addBox(dark, 0.18, 0.055, 0.02, 0.24, 0.26, -0.54);
      addBox(mirrorGlassM, 0.165, 0.045, 0.005, 0.24, 0.26, -0.528);
      // Wipers
      addBox(dark, 0.012, 0.22, 0.01, -0.18, -0.14, -0.66, 0, 0, -0.55);
      addBox(dark, 0.012, 0.22, 0.01, 0.28, -0.14, -0.66, 0, 0, -0.55);
      // Hood & front fenders visible through windshield and side windows
      addBox(hoodM, 1.24, 0.08, 0.95, 0.13, -0.35, -1.15, 0.04, 0, 0);
      addBox(hoodM, 0.22, 0.1, 0.9, -0.54, -0.38, -1.12, 0.04, 0, 0);
      addBox(hoodM, 0.22, 0.1, 0.9, 0.80, -0.38, -1.12, 0.04, 0, 0);

      // Hinged interior driver door (pivots from front left A-pillar at x=-0.56, z=-0.54)
      interiorDoorPivot = new THREE.Group();
      interiorDoorPivot.position.set(-0.56, -0.32, -0.54);
      wheelView.add(interiorDoorPivot);
      addBox(trimM, 0.06, 0.62, 0.88, 0, -0.14, 0.44, 0, 0, 0, interiorDoorPivot);
      addBox(dark, 0.08, 0.07, 0.42, 0.03, -0.02, 0.46, 0, 0, 0, interiorDoorPivot); // Armrest
      addBox(metal, 0.04, 0.03, 0.12, 0.04, 0.09, 0.68, 0, 0, 0, interiorDoorPivot); // Door handle
      addBox(pillarM, 0.05, 0.56, 0.06, 0, 0.42, 0.85, 0, 0, 0, interiorDoorPivot); // Door B-post
      addBox(pillarM, 0.05, 0.06, 0.88, 0, 0.68, 0.44, 0, 0, 0, interiorDoorPivot); // Door top frame
      addBox(glassM, 0.02, 0.38, 0.78, 0, 0.44, 0.44, 0, 0, 0, interiorDoorPivot);

      // Passenger side front door (right)
      addBox(trimM, 0.06, 0.66, 0.92, 0.82, -0.44, -0.08);
      addBox(dark, 0.08, 0.07, 0.42, 0.79, -0.34, -0.06);
      addBox(metal, 0.04, 0.03, 0.12, 0.78, -0.23, 0.16);
      addBox(glassM, 0.02, 0.38, 0.82, 0.82, 0.16, -0.08);

      // Side-view mirrors outside the A-pillars
      for (const s of [-1, 1]) {
        const mx = s < 0 ? -0.72 : 0.98;
        addBox(dark, 0.18, 0.022, 0.022, mx - s * 0.08, -0.02, -0.56);
        addBox(dark, 0.04, 0.15, 0.11, mx, 0.02, -0.56, 0, s * -0.25, 0);
        addBox(mirrorGlassM, 0.01, 0.13, 0.09, mx, 0.02, -0.54, 0, s * -0.25, 0);
      }

      // B-pillars at z = +0.38
      addBox(pillarM, 0.07, 1.24, 0.09, -0.56, -0.20, 0.38);
      addBox(pillarM, 0.07, 1.24, 0.09, 0.82, -0.20, 0.38);

      if (isTruck) {
        // Closed truck cab rear wall with window, fire extinguisher & field radio
        addBox(pillarM, 1.48, 0.62, 0.10, 0.13, 0.44, -0.06); // Roof front
        addBox(pillarM, 1.48, 0.10, 1.18, 0.13, 0.44, -0.06);
        addBox(dashM, 1.44, 0.72, 0.10, 0.13, -0.50, 0.56); // Lower steel cab back
        addBox(pillarM, 0.34, 0.56, 0.10, -0.42, 0.14, 0.56); // Left rear corner wall
        addBox(pillarM, 0.34, 0.56, 0.10, 0.68, 0.14, 0.56); // Right rear corner wall
        addBox(pillarM, 1.44, 0.12, 0.10, 0.13, 0.38, 0.56); // Top rear header
        addBox(glassM, 0.78, 0.42, 0.03, 0.13, 0.12, 0.56); // Framed rear cab window
        addBox(redProp, 0.09, 0.28, 0.09, -0.34, -0.34, 0.46); // Fire extinguisher on back wall
        addBox(dark, 0.26, 0.18, 0.12, 0.54, -0.30, 0.46); // Field radio unit
        // Cargo bed & canvas tarp silhouette visible through rear cab window!
        addBox(woodM, 1.72, 0.10, 2.2, 0.13, -0.82, 1.75);
        addBox(pillarM, 0.10, 0.58, 2.2, -0.70, -0.48, 1.75);
        addBox(pillarM, 0.10, 0.58, 2.2, 0.96, -0.48, 1.75);
        addBox(canvasM, 1.66, 0.12, 2.18, 0.13, 0.52, 1.75);
        addBox(canvasM, 0.08, 0.72, 2.18, -0.68, 0.14, 1.75);
        addBox(canvasM, 0.08, 0.72, 2.18, 0.94, 0.14, 1.75);
      } else {
        // UAZ full rear cabin: rear doors, C-pillars, rear bench seat, cargo shelf, rear window
        addBox(pillarM, 1.54, 0.08, 2.08, 0.13, 0.44, 0.44); // Full roof headliner
        // Rear left & right lower panels + side windows
        addBox(trimM, 0.06, 0.72, 1.06, -0.56, -0.46, 0.90);
        addBox(trimM, 0.06, 0.72, 1.06, 0.82, -0.46, 0.90);
        addBox(glassM, 0.02, 0.42, 0.92, -0.56, 0.14, 0.90);
        addBox(glassM, 0.02, 0.42, 0.92, 0.82, 0.14, 0.90);
        addBox(pillarM, 0.08, 1.24, 0.10, -0.56, -0.20, 1.42); // Left C-pillar
        addBox(pillarM, 0.08, 1.24, 0.10, 0.82, -0.20, 1.42); // Right C-pillar

        // Rear floor mat + tactical ammo box & canister behind front seats
        addBox(matM, 1.26, 0.02, 0.92, 0.13, floorY + 0.03, 0.86);
        addBox(ammoCrateM, 0.40, 0.20, 0.26, -0.22, floorY + 0.13, 0.54, 0, 0.18, 0);
        addBox(redProp, 0.16, 0.28, 0.22, 0.56, floorY + 0.16, 0.54, 0, -0.1, 0);

        // Rear bench seat (visible immediately when looking back!)
        addBox(floorM, 1.24, 0.20, 0.42, 0.13, floorY + 0.12, 0.90); // Bench base
        addBox(seatFabric, 1.26, 0.13, 0.48, 0.13, -0.62, 0.88); // Bench cushion
        addBox(seatFabric, 1.26, 0.48, 0.12, 0.13, -0.34, 1.12, -0.1, 0, 0); // Bench backrest
        addBox(seatFabric, 0.22, 0.14, 0.09, -0.24, -0.05, 1.16); // Left rear headrest
        addBox(seatFabric, 0.22, 0.14, 0.09, 0.50, -0.05, 1.16); // Right rear headrest

        // Rear tailgate & framed rear window + spare tire silhouette outside
        addBox(dashM, 1.46, 0.72, 0.10, 0.13, -0.52, 1.44);
        addBox(pillarM, 1.46, 0.12, 0.10, 0.13, 0.38, 1.44);
        addBox(pillarM, 0.22, 0.56, 0.10, -0.48, 0.14, 1.44);
        addBox(pillarM, 0.22, 0.56, 0.10, 0.74, 0.14, 1.44);
        addBox(glassM, 1.02, 0.44, 0.03, 0.13, 0.12, 1.44);
        const spare = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.10, 10, 18), dark);
        spare.position.set(0.32, -0.28, 1.60);
        wheelView.add(spare);
      }
      }
    }

    wheelView.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = false;
        o.receiveShadow = true;
      }
    });
    wheelView.visible = false;
    return wheelView;
  }

  function setDoorOpen(v: Vehicle, open01: number) {
    const k = clamp(open01, 0, 1);
    if (v.type === 'btr' || v.type === 'tank') {
      if (v.driverDoor) v.driverDoor.rotation.x = -k * 1.95;
      if (interiorDoorPivot && wheelViewType === v.type) interiorDoorPivot.rotation.x = -k * 1.95;
    } else {
      if (v.driverDoor) v.driverDoor.rotation.y = -k * 1.05;
      if (interiorDoorPivot && wheelViewType === v.type) interiorDoorPivot.rotation.y = -k * 1.05;
    }
  }

  function triggerSeatBounce(v: Vehicle, strength = 1) {
    v.roll -= 0.032 * strength;
    v.pitch += 0.014 * strength;
  }

  function seatWheels(v: Vehicle, vFwd: number, dt: number) {
    const sinR = Math.sin(v.roll);
    const sinP = Math.sin(v.pitch);
    const cosY = Math.cos(v.yaw);
    const sinY = Math.sin(v.yaw);
    for (const w of v.wheels) {
      // Exact world (x, z) of this wheel
      const wx = v.pos.x + w.lx * cosY + w.lz * sinY;
      const wz = v.pos.z - w.lx * sinY + w.lz * cosY;
      const groundY = world.terrainY(wx, wz);

      // World Y of the chassis attachment point above this wheel
      const chassisYAtWheel = v.pos.y + w.lx * sinR - w.lz * sinP;
      // Local hub Y needed for the tire bottom to sit flush on groundY
      const desiredLocalY = groundY + w.contactR - chassisYAtWheel;
      w.pivot.position.y = clamp(desiredLocalY, w.r - 0.36, w.r + 0.40);

      if (w.isFront && v.type !== 'tank') w.pivot.rotation.y = v.steerAngle;
      if (dt > 0) w.spin.rotation.x -= (vFwd * dt) / w.r;
    }
  }

  function seatVehicleOnTerrain(v: Vehicle) {
    const cosY = Math.cos(v.yaw);
    const sinY = Math.sin(v.yaw);
    const sampleCorner = (lx: number, lz: number) => world.terrainY(v.pos.x + lx * cosY + lz * sinY, v.pos.z - lx * sinY + lz * cosY);
    const gFL = sampleCorner(-v.halfTrack, v.frontZ);
    const gFR = sampleCorner(v.halfTrack, v.frontZ);
    const gRL = sampleCorner(-v.halfTrack, v.rearZ);
    const gRR = sampleCorner(v.halfTrack, v.rearZ);

    const avgGroundY = (gFL + gFR + gRL + gRR) * 0.25;
    const frontY = (gFL + gFR) * 0.5;
    const rearY = (gRL + gRR) * 0.5;
    const leftY = (gFL + gRL) * 0.5;
    const rightY = (gFR + gRR) * 0.5;

    v.pos.y = avgGroundY;
    v.vel.set(0, 0, 0);
    v.pitch = clamp(Math.atan2(frontY - rearY, v.wheelBase), -0.55, 0.55);
    v.roll = clamp(Math.atan2(rightY - leftY, v.trackWidth), -0.45, 0.45);
    v.terrainPitch = v.pitch;
    v.grounded = true;
    v.g.position.set(v.pos.x, v.pos.y, v.pos.z);
    v.g.rotation.order = 'YXZ';
    v.g.rotation.set(v.pitch, v.yaw, v.roll);
    seatWheels(v, 0, 0);
    v.g.updateMatrixWorld(true);
  }

  function clearVehicles() {
    world.vehicles.forEach((v) => scene.remove(v.g));
    world.vehicles.length = 0;
  }

  function isSpawnClear(x: number, z: number, clearR: number, spawned: Array<{ x: number; z: number }>) {
    if (Math.abs(x) > HALF - 16 || Math.abs(z) > HALF - 16) return false;
    if (world.MAP.river && Math.abs(z - world.riverZ(x)) < 8.5) return false;
    const gy = world.terrainY(x, z);
    for (const b of world.boxes) {
      if (b.y1 - b.y0 < 0.25 || b.y1 <= gy + 0.14) continue;
      if (x > b.x0 - clearR && x < b.x1 + clearR && z > b.z0 - clearR && z < b.z1 + clearR) return false;
    }
    for (const t of world.trunks) {
      const m = t.r + clearR;
      const dx = x - t.x;
      const dz = z - t.z;
      if (dx * dx + dz * dz < m * m) return false;
    }
    for (const o of spawned) {
      const dx = x - o.x;
      const dz = z - o.z;
      if (dx * dx + dz * dz < 64) return false;
    }
    return true;
  }

  function spawnVehicles() {
    clearVehicles();
    const types: VehicleType[] = ['uaz', 'uaz', 'truck', 'btr', 'tank'];
    const vehSpots: Array<{ x: number; z: number; side: Side; type: VehicleType; yaw: number }> = [];
    const pickClearSpot = (cx: number, cz: number, minR: number, maxR: number, clearR: number) => {
      for (let attempt = 0; attempt < 48; attempt++) {
        const a = Math.random() * Math.PI * 2;
        const r = minR + Math.random() * (maxR - minR) + Math.floor(attempt / 12) * 8;
        const x = cx + Math.cos(a) * r;
        const z = cz + Math.sin(a) * r;
        if (isSpawnClear(x, z, clearR, vehSpots)) return { x, z };
      }
      return null;
    };

    for (const side of ['ua', 'ru'] as Side[]) {
      const b = BASES[side];
      const count = 4 + Math.floor(Math.random() * 2);
      for (let i = 0; i < count; i++) {
        const type: VehicleType = i === 0 ? 'tank' : i === 1 ? 'btr' : types[Math.floor(Math.random() * types.length)];
        const clearR = type === 'tank' ? 4.4 : 3.9;
        const pt = pickClearSpot(b.x, b.z, 14, 34, clearR);
        if (!pt) continue;
        const faceYaw = Math.atan2(pt.x, pt.z) + (Math.random() - 0.5) * 0.6;
        vehSpots.push({ x: pt.x, z: pt.z, side, type, yaw: faceYaw });
      }
    }
    for (const p of POINTS) {
      if (Math.random() < 0.85) {
        const type = types[Math.floor(Math.random() * types.length)];
        const clearR = type === 'tank' ? 4.4 : 3.9;
        const pt = pickClearSpot(p.x, p.z, 14, 28, clearR);
        if (!pt) continue;
        vehSpots.push({ x: pt.x, z: pt.z, side: 'ua', type, yaw: Math.random() * Math.PI * 2 });
      }
    }
    for (const s of vehSpots) {
      const v = makeVehicle(s.type, s.side);
      v.pos.set(s.x, 0, s.z);
      v.yaw = s.yaw;
      seatVehicleOnTerrain(v);
      scene.add(v.g);
      world.vehicles.push(v);
    }
  }

  function stepVehiclePhysics(v: Vehicle, dt: number, throttleInput: number, steerInput: number, handbrake: boolean, boost: boolean) {
    const fx = -Math.sin(v.yaw);
    const fz = -Math.cos(v.yaw);
    const rx = Math.cos(v.yaw);
    const rz = -Math.sin(v.yaw);

    let vFwd = v.vel.x * fx + v.vel.z * fz;
    let vLat = v.vel.x * rx + v.vel.z * rz;

    const isTank = v.type === 'tank';
    const onRoad = world.isRoad(v.pos.x, v.pos.z);
    const inWater = world.MAP.river && Math.abs(v.pos.z - world.riverZ(v.pos.x)) < 4.5;
    const surfaceDrag = inWater ? 2.6 : onRoad ? 0.35 : 0.78;
    const lateralGrip = handbrake ? (isTank ? 5.0 : 3.2) : onRoad ? (isTank ? 14.0 : 10.0) : isTank ? 12.0 : 7.0;

    const maxFwd = v.maxSpeed * (boost ? 1.15 : 1.0) * (inWater ? 0.55 : 1.0) * (onRoad ? 1.0 : 0.84);
    const maxRev = v.maxSpeed * (isTank ? 0.44 : 0.38);
    const engineAccel = (v.type === 'uaz' ? 14.5 : v.type === 'btr' ? 11.5 : 10.5) * (boost ? 1.25 : 1.0);
    const brakeDecel = 26.0;

    let braking = false;
    if (handbrake) {
      braking = true;
      const drop = 26.0 * dt;
      if (Math.abs(vFwd) <= drop) vFwd = 0;
      else vFwd -= Math.sign(vFwd) * drop;
    } else if (throttleInput > 0.05) {
      if (vFwd < -0.5) {
        braking = true;
        vFwd += brakeDecel * dt;
      } else {
        const torqueFalloff = 1 - clamp(vFwd / maxFwd, 0, 1) * 0.72;
        vFwd = Math.min(maxFwd, vFwd + engineAccel * throttleInput * torqueFalloff * dt);
      }
    } else if (throttleInput < -0.05) {
      if (vFwd > 0.5) {
        braking = true;
        vFwd -= brakeDecel * dt;
      } else {
        const torqueFalloff = 1 - clamp(-vFwd / maxRev, 0, 1) * 0.72;
        vFwd = Math.max(-maxRev, vFwd + engineAccel * 0.65 * throttleInput * torqueFalloff * dt);
      }
    } else {
      // Natural rolling drag + gentle slope pull (with hill-hold when almost stopped)
      vFwd -= vFwd * surfaceDrag * dt;
      if (Math.abs(vFwd) > 0.45 || Math.abs(v.terrainPitch) > 0.16) {
        vFwd -= Math.sin(v.terrainPitch) * 9.8 * dt;
      } else {
        vFwd *= Math.max(0, 1 - dt * 10);
      }
      if (Math.abs(vFwd) < 0.05 && Math.abs(v.terrainPitch) <= 0.16) vFwd = 0;
    }

    v.brakeIntensity = braking ? 1 : 0;
    if (v.tailLightRefs) {
      const targetEmissive = braking ? 2.6 : v.driver === 'player' ? 0.85 : 0.35;
      for (const tl of v.tailLightRefs) {
        (tl.material as THREE.MeshStandardMaterial).emissiveIntensity = targetEmissive;
      }
    }

    // Tracked differential/pivot steering for tank vs Ackermann steering for wheeled vehicles
    let turnRate = 0;
    if (isTank) {
      const targetSteerAngle = -steerInput * 0.45;
      v.steerAngle += (targetSteerAngle - v.steerAngle) * Math.min(1, dt * 8.5);
      const pivotDir = vFwd >= -0.3 ? 1 : -1;
      const speedRatio = clamp(Math.abs(vFwd) / v.maxSpeed, 0, 1);
      turnRate = -steerInput * 0.92 * pivotDir * (1 - speedRatio * 0.35);
      v.yaw += turnRate * dt;
    } else {
      const maxSteer = v.type === 'btr' ? 0.44 : 0.52;
      const speedRatio = clamp(Math.abs(vFwd) / v.maxSpeed, 0, 1);
      const effectiveMaxSteer = maxSteer * (1 - speedRatio * 0.44);
      const targetSteerAngle = -steerInput * effectiveMaxSteer;
      v.steerAngle += (targetSteerAngle - v.steerAngle) * Math.min(1, dt * 8.5);
      turnRate = (vFwd / v.wheelBase) * Math.tan(v.steerAngle);
      v.yaw += turnRate * dt;
    }

    // Lateral tire/track grip eliminates icy sliding while keeping weight feel
    vLat -= vLat * Math.min(1, lateralGrip * dt);

    const nfx = -Math.sin(v.yaw);
    const nfz = -Math.cos(v.yaw);
    const nrx = Math.cos(v.yaw);
    const nrz = -Math.sin(v.yaw);

    v.vel.x = nfx * vFwd + nrx * vLat;
    v.vel.z = nfz * vFwd + nrz * vLat;
    v.driveSpeed = vFwd;

    v.pos.x += v.vel.x * dt;
    v.pos.z += v.vel.z * dt;

    // 2-pass exact 2D OBB collision solver (buildings, ruins, sandbags, trees, other vehicles)
    const hw = v.halfW;
    const hl = v.halfL;
    const broadR = hw + hl;

    for (let pass = 0; pass < 2; pass++) {
      const ux = Math.cos(v.yaw);
      const uz = -Math.sin(v.yaw);
      const vxAxis = Math.sin(v.yaw);
      const vzAxis = Math.cos(v.yaw);

      // 1. OBB vs AABB world obstacles (skip only floor trim and overhead roofs above hullH)
      for (const b of world.boxes) {
        const bh = (b.y1 || 0) - (b.y0 || 0);
        if (bh < 0.25) continue;
        if (b.y1 <= v.pos.y + 0.14) continue;
        if (b.y0 >= v.pos.y + v.hullH - 0.12) continue;

        const bcx = (b.x0 + b.x1) * 0.5;
        const bcz = (b.z0 + b.z1) * 0.5;
        const bhw = (b.x1 - b.x0) * 0.5;
        const bhd = (b.z1 - b.z0) * 0.5;
        const dx = v.pos.x - bcx;
        const dz = v.pos.z - bcz;
        if (Math.abs(dx) > bhw + broadR || Math.abs(dz) > bhd + broadR) continue;

        // Axis 1: World X
        const rVehX = hw * Math.abs(ux) + hl * Math.abs(vxAxis);
        const penX = rVehX + bhw - Math.abs(dx);
        if (penX <= 0) continue;

        // Axis 2: World Z
        const rVehZ = hw * Math.abs(uz) + hl * Math.abs(vzAxis);
        const penZ = rVehZ + bhd - Math.abs(dz);
        if (penZ <= 0) continue;

        // Axis 3: Vehicle local Right (ux, uz)
        const projU = dx * ux + dz * uz;
        const rBoxU = bhw * Math.abs(ux) + bhd * Math.abs(uz);
        const penU = hw + rBoxU - Math.abs(projU);
        if (penU <= 0) continue;

        // Axis 4: Vehicle local Back (vxAxis, vzAxis)
        const projV = dx * vxAxis + dz * vzAxis;
        const rBoxV = bhw * Math.abs(vxAxis) + bhd * Math.abs(vzAxis);
        const penV = hl + rBoxV - Math.abs(projV);
        if (penV <= 0) continue;

        let minPen = penX;
        let nx = dx >= 0 ? 1 : -1;
        let nz = 0;
        if (penZ < minPen) {
          minPen = penZ;
          nx = 0;
          nz = dz >= 0 ? 1 : -1;
        }
        if (penU < minPen) {
          minPen = penU;
          const s = projU >= 0 ? 1 : -1;
          nx = ux * s;
          nz = uz * s;
        }
        if (penV < minPen) {
          minPen = penV;
          const s = projV >= 0 ? 1 : -1;
          nx = vxAxis * s;
          nz = vzAxis * s;
        }

        v.pos.x += nx * minPen;
        v.pos.z += nz * minPen;
        const vn = v.vel.x * nx + v.vel.z * nz;
        if (vn < 0) {
          v.vel.x -= 1.15 * vn * nx;
          v.vel.z -= 1.15 * vn * nz;
        }
      }

      // 2. OBB vs Tree trunks
      for (const t of world.trunks) {
        const dx = t.x - v.pos.x;
        const dz = t.z - v.pos.z;
        const maxD = broadR + t.r;
        if (dx * dx + dz * dz > maxD * maxD) continue;

        const lx = dx * ux + dz * uz;
        const lz = dx * vxAxis + dz * vzAxis;
        const cx = clamp(lx, -hw, hw);
        const cz = clamp(lz, -hl, hl);
        const dlx = lx - cx;
        const dlz = lz - cz;
        const d2 = dlx * dlx + dlz * dlz;
        if (d2 >= t.r * t.r) continue;

        let lnx = 0;
        let lnz = 0;
        let pen = 0;
        if (d2 > 1e-6) {
          const d = Math.sqrt(d2);
          lnx = -dlx / d;
          lnz = -dlz / d;
          pen = t.r - d;
        } else {
          const px = hw - Math.abs(lx);
          const pz = hl - Math.abs(lz);
          if (px < pz) {
            lnx = lx >= 0 ? -1 : 1;
            pen = px + t.r;
          } else {
            lnz = lz >= 0 ? -1 : 1;
            pen = pz + t.r;
          }
        }
        const nx = lnx * ux + lnz * vxAxis;
        const nz = lnx * uz + lnz * vzAxis;
        v.pos.x += nx * pen;
        v.pos.z += nz * pen;
        const vn = v.vel.x * nx + v.vel.z * nz;
        if (vn < 0) {
          v.vel.x -= 1.15 * vn * nx;
          v.vel.z -= 1.15 * vn * nz;
        }
      }

      // 3. OBB vs other vehicles (4-axis SAT separation)
      for (const other of world.vehicles) {
        if (other === v || other.hp <= 0) continue;
        const ohw = other.halfW;
        const ohl = other.halfL;
        const maxD = broadR + ohw + ohl;
        const dx = v.pos.x - other.pos.x;
        const dz = v.pos.z - other.pos.z;
        if (dx * dx + dz * dz > maxD * maxD) continue;

        const oux = Math.cos(other.yaw);
        const ouz = -Math.sin(other.yaw);
        const ovx = Math.sin(other.yaw);
        const ovz = Math.cos(other.yaw);

        const axes: Array<[number, number, number, number]> = [
          [ux, uz, hw, ohw * Math.abs(ux * oux + uz * ouz) + ohl * Math.abs(ux * ovx + uz * ovz)],
          [vxAxis, vzAxis, hl, ohw * Math.abs(vxAxis * oux + vzAxis * ouz) + ohl * Math.abs(vxAxis * ovx + vzAxis * ovz)],
          [oux, ouz, ohw, hw * Math.abs(oux * ux + ouz * uz) + hl * Math.abs(oux * vxAxis + ouz * vzAxis)],
          [ovx, ovz, ohl, hw * Math.abs(ovx * ux + ovz * uz) + hl * Math.abs(ovx * vxAxis + ovz * vzAxis)],
        ];

        let minPen = 1e9;
        let nx = 0;
        let nz = 0;
        let separated = false;
        for (const [ax, az, rA, rB] of axes) {
          const dist = dx * ax + dz * az;
          const pen = rA + rB - Math.abs(dist);
          if (pen <= 0) {
            separated = true;
            break;
          }
          if (pen < minPen) {
            minPen = pen;
            const s = dist >= 0 ? 1 : -1;
            nx = ax * s;
            nz = az * s;
          }
        }
        if (separated) continue;

        const push = minPen * 0.5;
        v.pos.x += nx * push;
        v.pos.z += nz * push;
        other.pos.x -= nx * push;
        other.pos.z -= nz * push;
        const rvx = v.vel.x - other.vel.x;
        const rvz = v.vel.z - other.vel.z;
        const vn = rvx * nx + rvz * nz;
        if (vn < 0) {
          v.vel.x -= 0.75 * vn * nx;
          v.vel.z -= 0.75 * vn * nz;
        }
      }

      v.pos.x = clamp(v.pos.x, -HALF + 3, HALF - 3);
      v.pos.z = clamp(v.pos.z, -HALF + 3, HALF - 3);
    }

    // 4-corner terrain plane sampling from exact rendered triangles
    const cosY = Math.cos(v.yaw);
    const sinY = Math.sin(v.yaw);
    const sampleCorner = (lx: number, lz: number) => world.terrainY(v.pos.x + lx * cosY + lz * sinY, v.pos.z - lx * sinY + lz * cosY);
    const gFL = sampleCorner(-v.halfTrack, v.frontZ);
    const gFR = sampleCorner(v.halfTrack, v.frontZ);
    const gRL = sampleCorner(-v.halfTrack, v.rearZ);
    const gRR = sampleCorner(v.halfTrack, v.rearZ);

    const avgGroundY = (gFL + gFR + gRL + gRR) * 0.25;
    const frontY = (gFL + gFR) * 0.5;
    const rearY = (gRL + gRR) * 0.5;
    const leftY = (gFL + gRL) * 0.5;
    const rightY = (gFR + gRR) * 0.5;

    const terrainPitch = Math.atan2(frontY - rearY, v.wheelBase);
    const terrainRoll = Math.atan2(rightY - leftY, v.trackWidth);
    v.terrainPitch = terrainPitch;

    // Anti-flying vertical suspension & gravity
    v.vel.y -= 24.0 * dt;
    const nextY = v.pos.y + v.vel.y * dt;

    if (nextY <= avgGroundY + 0.32 && v.pos.y <= avgGroundY + 0.40) {
      v.grounded = true;
      const followRate = Math.min(1, dt * 20);
      v.pos.y += (avgGroundY - v.pos.y) * followRate;
      v.pos.y = Math.max(v.pos.y, avgGroundY - 0.14);
      v.vel.y = 0;
    } else {
      v.grounded = false;
      v.pos.y = nextY;
      if (v.pos.y <= avgGroundY) {
        v.pos.y = avgGroundY;
        v.vel.y = 0;
        v.grounded = true;
      }
    }

    // Weight transfer (squat on acceleration, dive on braking, roll in corners)
    const longAccel = (vFwd - v.prevFwd) / Math.max(dt, 0.001);
    v.prevFwd = vFwd;
    const squatPitch = clamp(longAccel * 0.004, -0.055, 0.055);
    const latAccel = vFwd * turnRate;
    const bodyRoll = clamp(-latAccel * 0.008, -0.09, 0.09);

    const targetPitch = clamp(terrainPitch + squatPitch, -0.55, 0.55);
    const targetRoll = clamp(terrainRoll + bodyRoll, -0.45, 0.45);
    v.pitch += (targetPitch - v.pitch) * Math.min(1, dt * 12);
    v.roll += (targetRoll - v.roll) * Math.min(1, dt * 12);

    v.g.position.set(v.pos.x, v.pos.y, v.pos.z);
    v.g.rotation.order = 'YXZ';
    v.g.rotation.set(v.pitch, v.yaw, v.roll);

    seatWheels(v, vFwd, dt);
    v.g.updateMatrixWorld(true);
  }

  function updateVehicles(
    dt: number,
    throttleInput: number,
    steerInput: number,
    handbrake: boolean,
    boost: boolean,
    headYaw = 0,
    headPitch = 0
  ) {
    const steps = Math.max(1, Math.min(4, Math.ceil(dt / (1 / 120))));
    const subDt = dt / steps;

    for (const v of world.vehicles) {
      if (v.hp <= 0) {
        v.g.visible = false;
        continue;
      }
      if (v.cannonCool && v.cannonCool > 0) v.cannonCool = Math.max(0, v.cannonCool - dt);
      if (v.recoilOff && v.recoilOff > 0) v.recoilOff = Math.max(0, v.recoilOff - dt * 1.45);

      if (v.driver === 'player') {
        for (let s = 0; s < steps; s++) {
          stepVehiclePhysics(v, subDt, throttleInput, steerInput, handbrake, boost);
        }
        if (v.type === 'tank' && v.turret) {
          const cur = v.turretYaw || 0;
          let diff = headYaw - cur;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          v.turretYaw = cur + clamp(diff, -1.55 * dt, 1.55 * dt);
          v.turret.rotation.y = v.turretYaw;
          if (v.barrel) {
            v.barrel.position.z = -1.08 + (v.recoilOff || 0);
            const targetElev = clamp(headPitch * 0.45, -0.07, 0.28);
            v.barrel.rotation.x += (targetElev - v.barrel.rotation.x) * Math.min(1, dt * 6);
          }
        }
        const spd = Math.abs(v.driveSpeed);
        if (spd > 1 && Math.random() < dt * 8) {
          boom(0.02 + spd * 0.004, 0.04, 80 + spd * 8);
        }
        if (spd > 3 && Math.random() < dt * 16) {
          const inWater = world.MAP.river && Math.abs(v.pos.z - world.riverZ(v.pos.x)) < 4.5;
          const offRoad = !world.isRoad(v.pos.x, v.pos.z);
          if (inWater || offRoad || handbrake || v.type === 'tank') {
            for (const w of v.wheels) {
              if (!w.isRear) continue;
              const cosY = Math.cos(v.yaw);
              const sinY = Math.sin(v.yaw);
              const wx = v.pos.x + w.lx * cosY + w.lz * sinY;
              const wz = v.pos.z - w.lx * sinY + w.lz * cosY;
              smokeFn(
                V(wx, world.terrainY(wx, wz) + 0.15, wz),
                inWater ? 0xc0d8e0 : 0x7b7258,
                inWater ? 0.55 : v.type === 'tank' ? 0.65 : 0.45,
                0.45,
                V(0, 0.7, 0)
              );
            }
          }
        }
      } else if (Math.hypot(v.vel.x, v.vel.z) > 0.08 || !v.grounded) {
        for (let s = 0; s < steps; s++) {
          stepVehiclePhysics(v, subDt, 0, 0, false, false);
        }
        if (v.type === 'tank' && v.turret && v.barrel) {
          v.barrel.position.z = -1.08 + (v.recoilOff || 0);
        }
      } else if (v.type === 'tank' && v.turret && v.barrel) {
        v.turret.rotation.y = v.turretYaw || 0;
        v.barrel.position.z = -1.08 + (v.recoilOff || 0);
      }
    }
  }

  function animateCabinControls(
    v: Vehicle,
    throttleInput: number,
    steerInput: number,
    handbrake: boolean,
    timeNow: number,
    timeOfDay: string,
    dt: number
  ) {
    const wv = ensureWheelView(v.type);
    if (wv.parent !== v.cabinMount) {
      v.cabinMount.add(wv);
      wv.position.set(0, 0, 0);
      wv.rotation.set(0, 0, 0);
    }

    const spd = Math.abs(v.driveSpeed);
    const vib = Math.sin(timeNow * (18 + spd * 2)) * (0.0012 + spd * 0.00025);
    wv.position.set(0, vib, 0);

    // Steering wheel & hands (or tank steering tillers)
    const targetWheelRot = clamp(-steerInput * 1.45, -1.6, 1.6);
    if (wheelPivot) {
      if (v.type === 'tank') {
        wheelPivot.rotation.y += (clamp(-steerInput * 0.35, -0.4, 0.4) - wheelPivot.rotation.y) * Math.min(1, dt * 10);
      } else {
        wheelPivot.rotation.z += (targetWheelRot - wheelPivot.rotation.z) * Math.min(1, dt * 10);
      }
    }

    // Live gas/brake pedals + handbrake lever
    if (gasPedalPivot) {
      const targetGas = throttleInput > 0.05 ? 0.28 : 0;
      gasPedalPivot.rotation.x += (targetGas - gasPedalPivot.rotation.x) * Math.min(1, dt * 14);
    }
    if (brakePedalPivot) {
      const targetBrake = v.brakeIntensity > 0 || throttleInput < -0.05 ? 0.26 : 0;
      brakePedalPivot.rotation.x += (targetBrake - brakePedalPivot.rotation.x) * Math.min(1, dt * 14);
    }
    if (handbrakePivot) {
      const targetHb = handbrake ? 0.42 : 0;
      handbrakePivot.rotation.x += (targetHb - handbrakePivot.rotation.x) * Math.min(1, dt * 14);
    }

    if (domeLight) {
      domeLight.intensity = timeOfDay === 'day' ? 0.45 : 0.95;
    }

    // Live gauges
    if (speedNeedle) speedNeedle.rotation.z = 1.2 - clamp(spd / v.maxSpeed, 0, 1.15) * 2.2;
    if (rpmNeedle) rpmNeedle.rotation.z = 1.1 - clamp((spd / v.maxSpeed) * 0.85 + (throttleInput > 0 ? 0.25 : 0), 0, 1.1) * 2.0;

    return wv;
  }

  function updateVehicleCamera(
    v: Vehicle,
    camera: THREE.PerspectiveCamera,
    headYaw: number,
    headPitch: number,
    throttleInput: number,
    steerInput: number,
    handbrake: boolean,
    timeNow: number,
    timeOfDay: string,
    dt: number
  ) {
    v.g.visible = true;
    const wv = animateCabinControls(v, throttleInput, steerInput, handbrake, timeNow, timeOfDay, dt);

    if (vehThirdPerson) {
      v.ext.visible = true;
      wv.visible = false;
      const dist = v.type === 'uaz' ? 6.2 : v.type === 'tank' ? 9.2 : 8.2;
      const h = v.type === 'uaz' ? 2.4 : v.type === 'tank' ? 3.25 : 3.0;
      const orbitYaw = v.yaw + headYaw;
      const pitch = clamp(0.18 - headPitch * 0.6, 0.02, 0.85);
      const camX = v.pos.x + Math.sin(orbitYaw) * Math.cos(pitch) * dist;
      const camZ = v.pos.z + Math.cos(orbitYaw) * Math.cos(pitch) * dist;
      const camY = Math.max(world.terrainY(camX, camZ) + 0.6, v.pos.y + h + Math.sin(pitch) * dist);
      camera.position.set(camX, camY, camZ);
      camera.lookAt(v.pos.x, v.pos.y + (v.type === 'tank' ? 1.85 : 1.2), v.pos.z);
    } else {
      v.ext.visible = false;
      wv.visible = true;

      const eyeWorld = v.cabinMount.getWorldPosition(new THREE.Vector3());
      camera.position.copy(eyeWorld);

      const headEuler = new THREE.Euler(headPitch, headYaw, 0, 'YXZ');
      const headQuat = new THREE.Quaternion().setFromEuler(headEuler);
      const vehQuat = new THREE.Quaternion();
      v.g.getWorldQuaternion(vehQuat);
      camera.quaternion.copy(vehQuat).multiply(headQuat);
    }

    // Headlights
    const fwX = -Math.sin(v.yaw);
    const fwZ = -Math.cos(v.yaw);
    headLight.position.set(v.pos.x + fwX * 2.1, v.pos.y + 1.45, v.pos.z + fwZ * 2.1);
    headLight.target.position.set(v.pos.x + fwX * 32, world.terrainY(v.pos.x + fwX * 32, v.pos.z + fwZ * 32), v.pos.z + fwZ * 32);
    headLight.intensity = timeOfDay === 'day' ? 10 : 42;

    const spdRatio = clamp(Math.abs(v.driveSpeed) / v.maxSpeed, 0, 1);
    const targetFov = vehThirdPerson ? 72 : 74 + spdRatio * 5.5;
    if (Math.abs(camera.fov - targetFov) > 0.1) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 8);
      camera.updateProjectionMatrix();
    }
  }

  function getSeatPose(v: Vehicle) {
    v.g.updateMatrixWorld(true);
    const seatPos = v.cabinMount.getWorldPosition(new THREE.Vector3());
    const seatQuat = new THREE.Quaternion();
    v.g.getWorldQuaternion(seatQuat);
    const forwardLook = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.04, 0, 0, 'YXZ'));
    seatQuat.multiply(forwardLook);
    return { seatPos, seatQuat };
  }

  function getEntryPoses(v: Vehicle) {
    v.g.updateMatrixWorld(true);
    const vehQuat = new THREE.Quaternion();
    v.g.getWorldQuaternion(vehQuat);
    const seatPos = v.cabinMount.getWorldPosition(new THREE.Vector3());
    const seatQuat = vehQuat.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.04, 0, 0, 'YXZ')));
    const hullPos =
      v.type === 'tank'
        ? v.g.localToWorld(new THREE.Vector3(-1.24, 1.92, -1.78))
        : v.g.localToWorld(new THREE.Vector3(-1.05, 1.96, -1.35));
    const hatchPos = v.g.localToWorld(new THREE.Vector3(v.driverOffset.x, v.type === 'tank' ? 2.30 : 2.38, v.driverOffset.z));
    const doorZ = v.type === 'truck' ? -1.1 : v.type === 'btr' ? -1.4 : v.type === 'tank' ? -1.78 : -0.25;
    const doorPos = v.g.localToWorld(new THREE.Vector3(v.type === 'tank' ? -2.25 : -1.55, 1.48, doorZ));
    return { vehQuat, seatPos, seatQuat, hullPos, hatchPos, doorPos };
  }

  function showInteriorForEntry(v: Vehicle, showInterior: boolean) {
    const wv = ensureWheelView(v.type);
    if (wv.parent !== v.cabinMount) {
      v.cabinMount.add(wv);
      wv.position.set(0, 0, 0);
      wv.rotation.set(0, 0, 0);
    }
    v.g.visible = true;
    v.ext.visible = !showInterior;
    wv.visible = showInterior;
  }

  function hideVehicleCockpit() {
    if (wheelView) wheelView.visible = false;
    headLight.intensity = 0;
    for (const v of world.vehicles) {
      if (v.hp > 0) {
        v.g.visible = true;
        v.ext.visible = true;
        setDoorOpen(v, 0);
      }
    }
  }

  function toggleThirdPerson() {
    vehThirdPerson = !vehThirdPerson;
    return vehThirdPerson;
  }

  function resetThirdPerson() {
    vehThirdPerson = false;
  }

  return {
    spawnVehicles,
    clearVehicles,
    seatVehicleOnTerrain,
    updateVehicles,
    updateVehicleCamera,
    hideVehicleCockpit,
    toggleThirdPerson,
    resetThirdPerson,
    setDoorOpen,
    triggerSeatBounce,
    getSeatPose,
    getEntryPoses,
    showInteriorForEntry,
  };
}
