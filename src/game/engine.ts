import * as THREE from 'three';
import { beep, boom, createEffects, endBuzz, getAudioContext, gunSound, initAudio, makeBuzz, thump } from './audioFx';
import { Bot, createEntityBuilders, SL } from './entities';
import { createMaterials } from './materials';
import {
  BASES,
  clamp,
  ClsKey,
  DirKey,
  FACTION,
  GameConfig,
  HALF,
  ModeKey,
  NAMES,
  POINTS,
  rand,
  RECOIL,
  Side,
  TimeKey,
  V,
  Vehicle,
  WEAPONS,
} from './types';
import { createVehicleManager } from './vehicles';
import { createWorld, unitGeo } from './world';

export function mountGame(root: HTMLElement) {
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>('#' + id)!;
  const isTouch = matchMedia('(pointer:coarse)').matches;

  const isSoftwareGl = (() => {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      return false;
    }
  })();

  const cfg: GameConfig = { dir: 'bakhmut', side: 'ua', mode: 'conflict', cls: 'rifle', diff: 1, time: 'day' };
  let state: 'menu' | 'play' | 'pause' | 'dead' | 'end' = 'menu';

  const canvas = $<HTMLCanvasElement>('view');
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !isSoftwareGl, powerPreference: 'high-performance' });
  } catch {
    const startBtn = $<HTMLButtonElement>('start');
    startBtn.textContent = 'Браузер не підтримує WebGL';
    startBtn.disabled = true;
    return () => {};
  }

  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(devicePixelRatio, isTouch ? 1.3 : 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.16;
  renderer.shadowMap.enabled = !isTouch && !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envTex: THREE.Texture | null = null;

  function rebuildEnvMap(topHex: number, horHex: number, groundHex: number, sunGlow: number) {
    if (envTex) envTex.dispose();
    const envScene = new THREE.Scene();
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(20, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: {
          top: { value: new THREE.Color(topHex) },
          hor: { value: new THREE.Color(horHex) },
          gnd: { value: new THREE.Color(groundHex) },
          sun: { value: new THREE.Vector3(0.55, 0.72, 0.35).normalize() },
          glow: { value: sunGlow },
        },
        vertexShader: 'varying vec3 vPos;void main(){vPos=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `uniform vec3 top,hor,gnd,sun;uniform float glow;varying vec3 vPos;
        void main(){
          vec3 d=normalize(vPos);
          vec3 c=d.y>=0.0 ? mix(hor,top,pow(d.y,0.55)) : mix(hor*0.75,gnd,pow(-d.y,0.45));
          float s=max(dot(d,sun),0.0);
          c+=vec3(1.0,0.88,0.65)*(pow(s,48.0)*1.6+pow(s,6.0)*0.3)*glow;
          gl_FragColor=vec4(c,1.0);
        }`,
      })
    );
    envScene.add(skyDome);
    envTex = pmrem.fromScene(envScene, 0.04).texture;
    scene.environment = envTex;
    skyDome.geometry.dispose();
    (skyDome.material as THREE.Material).dispose();
  }

  const camera = new THREE.PerspectiveCamera(68, 1, 0.07, 900);
  camera.rotation.order = 'YXZ';
  scene.add(camera);

  const hemi = new THREE.HemisphereLight(0xbed6f5, 0x344a24, 0.64);
  const sun = new THREE.DirectionalLight(0xfff0d4, 1.85);
  const SUN = V(95, 115, 50);
  sun.position.copy(SUN);
  sun.castShadow = true;
  sun.shadow.mapSize.set(isTouch ? 1024 : 4096, isTouch ? 1024 : 4096);
  Object.assign(sun.shadow.camera, { left: -108, right: 108, top: 108, bottom: -108, near: 2, far: 480 });
  sun.shadow.bias = -0.00018;
  sun.shadow.normalBias = 0.018;
  if (sun.shadow.radius !== undefined) sun.shadow.radius = isTouch ? 1 : 2.0;
  const amb = new THREE.AmbientLight(0x2d3f4d, 0.20);
  const fill = new THREE.DirectionalLight(0xd2e2f2, 0.36);
  fill.position.set(-60, 24, -40);
  const rim = new THREE.DirectionalLight(0x9fb8d8, 0.20);
  rim.position.set(40, 28, -80);
  scene.add(hemi, sun, sun.target, amb, fill, rim);

  const skyU = {
    top: { value: new THREE.Color() },
    hor: { value: new THREE.Color() },
    sunDir: { value: SUN.clone().normalize() },
    glow: { value: 1 },
    time: { value: 0 },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(700, 32, 18),
    new THREE.ShaderMaterial({
      uniforms: skyU,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `uniform vec3 top,hor,sunDir;uniform float glow,time;varying vec3 d;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      float fbm(vec2 p){float a=0.,amp=.5;for(int i=0;i<5;i++){a+=n(p)*amp;p=p*2.05+vec2(1.7,9.2);amp*=.5;}return a;}
      void main(){vec3 v=normalize(d);float y=max(v.y,0.);
      vec3 c=mix(hor,top,pow(y,.55));
      c=mix(c,hor*1.12,pow(1.-y,6.)*.48);
      vec2 q=v.xz/(v.y+.17)*1.85+time*.0065;
      float cl=fbm(q);
      float clDetail=fbm(q*2.3-vec2(time*.01,0.));
      float clMask=smoothstep(.44,.80,cl*0.82+clDetail*0.24)*smoothstep(.02,.30,y);
      float clRim=fbm(q+sunDir.xz*0.09);
      vec3 clCol=mix(vec3(.70,.76,.84),vec3(1.0,.97,.90),clamp((cl-clRim)*3.2+0.64,0.,1.));
      c=mix(c,clCol,clMask*.84*glow);
      float s=max(dot(v,sunDir),0.);
      c+=vec3(1.,.91,.70)*(pow(s,750.)*2.9+pow(s,14.)*.34)*glow;
      c+=vec3(1.,.74,.44)*pow(s,2.8)*.10*glow;
      c*=.94+.06*y;
      gl_FragColor=vec4(c,1.);}`,
    })
  );
  sky.frustumCulled = false;
  scene.add(sky);

  function setSky() {
    const s = {
      day: [0x2962ac, 0xbcd0de, 0x344a24, 0.64, 1.68, 0xfff0d4, 1],
      dusk: [0x1f2d56, 0xd47d4c, 0x28301e, 0.46, 1.22, 0xff863a, 0.88],
      fog: [0x6f7c7a, 0x97a19b, 0x3d4a36, 0.78, 0.30, 0xd4d8d6, 0.22],
    }[cfg.time];
    skyU.top.value.set(s[0]);
    skyU.hor.value.set(s[1]);
    skyU.glow.value = s[6];
    scene.fog = new THREE.FogExp2(s[1], cfg.time === 'fog' ? 0.0110 : cfg.time === 'dusk' ? 0.0031 : 0.0018);
    hemi.intensity = s[3];
    hemi.groundColor.set(s[2]);
    sun.intensity = s[4];
    sun.color.set(s[5]);
    amb.intensity = cfg.time === 'fog' ? 0.30 : 0.18;
    rebuildEnvMap(s[0], s[1], s[2], s[6]);
  }
  setSky();

  const mats = createMaterials(renderer);
  const world = createWorld(scene, mats, isTouch);
  const fx = createEffects(scene, mats.dotTex);
  const vehMgr = createVehicleManager(scene, world, mats, fx.smoke);
  const entities = createEntityBuilders(mats);

  const FLAGS: Record<Side, THREE.CanvasTexture> = {
    ua: entities.stripes(['#0057b7', '#ffd700']),
    ru: entities.stripes(['#ffffff', '#0039a6', '#d52b1e']),
  };

  interface JetPlane {
    g: THREE.Group;
    nozzles: THREE.Vector3[];
    side: Side;
    cx: number;
    cz: number;
    rx: number;
    rz: number;
    alt: number;
    speed: number;
    phase: number;
    yaw: number;
    roll: number;
    pitch: number;
    trailT: number;
    soundCd: number;
    hp: number;
    respawnT: number;
    dead: boolean;
  }
  const planes: JetPlane[] = [];

  function clearPlanes() {
    for (const p of planes) scene.remove(p.g);
    planes.length = 0;
  }

  function spawnPlanes() {
    clearPlanes();
    const routes: Array<{ side: Side; cx: number; cz: number; rx: number; rz: number; alt: number; speed: number; phase: number }> = [
      { side: 'ua', cx: -40, cz: 35, rx: 195, rz: 165, alt: 82, speed: 38, phase: 0.4 },
      { side: 'ua', cx: 20, cz: 10, rx: 230, rz: 145, alt: 104, speed: 44, phase: 3.1 },
      { side: 'ru', cx: 35, cz: -35, rx: 205, rz: 175, alt: 90, speed: 40, phase: 1.9 },
      { side: 'ru', cx: -15, cz: -15, rx: 245, rz: 155, alt: 112, speed: 46, phase: 4.8 },
    ];
    for (const r of routes) {
      const built = entities.makeJetPlane(r.side);
      scene.add(built.g);
      planes.push({
        g: built.g,
        nozzles: built.nozzles,
        side: r.side,
        cx: r.cx,
        cz: r.cz,
        rx: r.rx,
        rz: r.rz,
        alt: r.alt,
        speed: r.speed,
        phase: r.phase,
        yaw: 0,
        roll: 0,
        pitch: 0,
        trailT: 0.05,
        soundCd: 2,
        hp: 120,
        respawnT: 0,
        dead: false,
      });
    }
  }

  function buildAll(dir: DirKey) {
    world.buildWorld(dir);
    vehMgr.spawnVehicles();
    spawnPlanes();
  }
  buildAll(cfg.dir);

  /* ---------- state ---------- */
  interface MatchState {
    side: Side;
    foe: Side;
    def: boolean;
    tickets: Record<Side, number>;
    kills: number;
    deaths: number;
    tick: number;
    wave: number;
    waveLeft: number;
    waveWait: number;
    waiting?: boolean;
    spawnT?: number;
    lives: number;
    droneT: number;
    time: number;
    prepDone: boolean;
    matchStart: number;
    noise?: number;
  }

  let M: MatchState | null = null;
  let inVehicle: Vehicle | null = null;
  interface VehicleTransition {
    mode: 'enter' | 'exit';
    v: Vehicle;
    t: number;
    dur: number;
    startPos: THREE.Vector3;
    startQuat: THREE.Quaternion;
    doorPos: THREE.Vector3;
    hullPos?: THREE.Vector3;
    hatchPos?: THREE.Vector3;
    endPos: THREE.Vector3;
    endQuat: THREE.Quaternion;
    bounced: boolean;
    stepped?: boolean;
  }
  let vehTrans: VehicleTransition | null = null;
  let bots: Bot[] = [];
  let grenades: Array<{ m: THREE.Mesh; v: THREE.Vector3; t: number; impact?: boolean }> = [];
  let keys: Record<string, boolean> = {};
  let firing = false;
  let aiming = false;
  let triggerUsed = false;
  let bigMap = false;
  let actHeld = false;
  let upHeld = false;
  let downHeld = false;
  const joy = { x: 0, y: 0 };

  const P = {
    pos: V(0, 0, 0),
    vy: 0,
    yaw: 0,
    pitch: 0,
    hp: 100,
    st: 100,
    dead: true,
    mag: 0,
    res: 0,
    cool: 0,
    rel: 0,
    heal: 0,
    drones: 2,
    fpv: 3,
    bandages: 3,
    nades: 2,
    mines: 4,
    crouch: false,
    prone: false,
    eye: 1.65,
    hurtT: 0,
    bob: 0,
    px: 0,
    py: 0,
    pz: 0,
    gz: undefined as number | undefined,
    shake: 0,
    sup: 0,
    semi: false,
    semiNow: false,
    breath: 1,
    bleed: 0,
    pain: 0,
    fracture: false,
    ground: true,
    running: false,
    holding: false,
    tired: false,
    safe: 3,
  };

  interface DroneState {
    type: 'recon' | 'fpv';
    stage: 'deploy' | 'ready' | 'fly';
    t: number;
    air: number;
    dr: { g: THREE.Group; rotors: THREE.Group[] };
    remote: THREE.Group;
    pos: THREE.Vector3;
    vel: THREE.Vector3;
    yaw: number;
    pitch: number;
    batt: number;
    bombs: number;
    hp: number;
    cool: number;
    scan: number;
    aaT: number;
    body: THREE.Group | null;
    wasCrouch: boolean;
    wasProne: boolean;
  }

  let D: DroneState | null = null;
  const marks: Array<{ bot: Bot; s: THREE.Sprite; t: number }> = [];
  const foes: Array<{ g: THREE.Group; rotors: THREE.Group[]; target: { pos: THREE.Vector3; dead: boolean; crouch?: boolean; prone?: boolean }; vel: THREE.Vector3; t: number; aaT: number; buzz: { a: OscillatorNode; b: OscillatorNode; g: GainNode } | null }> = [];
  const falling: Array<{ g: THREE.Group; v: THREE.Vector3; t: number; s: number }> = [];
  let buzz: { a: OscillatorNode; b: OscillatorNode; g: GainNode } | null = null;

  const dropRing = new THREE.Mesh(
    new THREE.TorusGeometry(1, 0.07, 6, 28),
    new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.8, depthTest: false, fog: false })
  );
  dropRing.rotation.x = Math.PI / 2;
  dropRing.visible = false;
  scene.add(dropRing);

  /* ---------- gun & recoil ---------- */
  const spring = () => ({ x: 0, v: 0 });
  const R = { z: spring(), rx: spring(), ry: spring(), rz: spring(), vp: 0, vy: 0, climb: 0, heat: 0, since: 9, punch: spring() };
  const recoilType = () => (cfg.cls === 'ak' ? 'ak47' : cfg.cls !== 'rifle' ? cfg.cls : M && M.side === 'ua' ? 'm4' : 'ak');

  function resetRecoil() {
    for (const k of ['z', 'rx', 'ry', 'rz', 'punch'] as const) R[k].x = R[k].v = 0;
    R.vp = R.vy = R.climb = R.heat = 0;
    R.since = 9;
  }

  function stepSpring(s: { x: number; v: number }, k: number, c: number, dt: number) {
    for (let h = dt; h > 1e-6; h -= 0.008) {
      const d = Math.min(h, 0.008);
      s.v += (-k * s.x - c * s.v) * d;
      s.x += s.v * d;
    }
  }

  function fireRecoil() {
    const r = RECOIL[recoilType()];
    const n = R.heat;
    const stance = P.prone ? (cfg.cls === 'mg' ? 0.28 : 0.45) : P.crouch ? 0.7 : 1;
    const body = stance * (aiming ? 1 : 1.25) * (1 + (100 - P.st) / 250 + (P.hp < 50 ? 0.25 : 0));
    const up = r.up * body * (n < 1 ? 1.35 : n < 4 ? 1 : 0.85 + Math.min(n, 20) * 0.012) * rand(0.85, 1.15);
    const side = body * (r.drift * Math.min(1, n / 4) + Math.sin(n * 0.55) * r.side * 0.5 * Math.min(1, n / 3) + rand(-r.side, r.side) * (1 + Math.min(n, 12) * 0.06));
    R.vp += up * 22;
    R.vy += side * 22;
    R.heat++;
    R.since = 0;
    const g = 0.4 + 0.6 * stance;
    R.z.v += r.back * g * rand(0.9, 1.1);
    R.rx.v += r.rise * g * rand(0.85, 1.15);
    R.ry.v += rand(-0.45, 0.45) * g - side * 14;
    R.rz.v += rand(-1, 1) * r.roll * g;
    R.punch.v += r.back * 0.28 * g;
    P.shake = Math.min(1, P.shake + (cfg.cls === 'sniper' ? 0.8 : 0.16));
  }

  function updateRecoil(dt: number) {
    const r = RECOIL[recoilType()];
    R.since += dt;
    const dp = R.vp * dt;
    const dy = R.vy * dt;
    const damp = Math.exp(-22 * dt);
    P.pitch += dp;
    P.yaw += dy;
    R.climb += dp * r.rec;
    R.vp *= damp;
    R.vy *= damp;
    if (R.since > 0.13) {
      const back = R.climb * Math.min(1, dt * 7);
      P.pitch -= back;
      R.climb -= back;
      R.heat = Math.max(0, R.heat - dt * 22);
    }
    P.pitch = clamp(P.pitch, -1.45, 1.45);
    stepSpring(R.z, 240, 21, dt);
    stepSpring(R.rx, 190, 17, dt);
    stepSpring(R.ry, 170, 17, dt);
    stepSpring(R.rz, 210, 15, dt);
    stepSpring(R.punch, 320, 24, dt);
  }

  const flashLight = new THREE.PointLight(0xffb050, 0, 14, 2);
  flashLight.position.set(0.1, -0.1, -1.1);
  camera.add(flashLight);

  const flash = new THREE.Sprite(
    new THREE.SpriteMaterial({ color: 0xffc060, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  flash.visible = false;

  let gun: THREE.Group;
  let boltM: THREE.Mesh;

  function rebuildGun(side: Side, cls: ClsKey) {
    if (gun) camera.remove(gun);
    const built = entities.buildGunGroup(side, cls, flash);
    gun = built.gun;
    boltM = built.boltM;
    camera.add(gun);
  }
  rebuildGun('ua', 'rifle');

  /* ---------- UI helpers ---------- */
  function feed(html: string) {
    const d = document.createElement('div');
    d.innerHTML = html;
    const f = $('feed');
    f.prepend(d);
    while (f.children.length > 5) f.lastChild!.remove();
    setTimeout(() => d.remove(), 6000);
  }

  let msgT = 0;
  function say(s: string, t = 2.5) {
    $('msg').textContent = s;
    msgT = t;
  }

  const nameTag = (side: Side, n: string) => `<span style="color:${FACTION[side].css}">${n}</span>`;

  function show(id: string | null) {
    for (const s of ['menu', 'pause', 'dead', 'end']) $(s).hidden = s !== id;
  }

  function lockPointer() {
    if (isTouch) return;
    try {
      const r = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (r && typeof r.catch === 'function') r.catch(() => {});
    } catch {
      // ignore
    }
  }

  function release() {
    actHeld = upHeld = downHeld = false;
    firing = false;
    aiming = false;
    keys = {};
    if (document.pointerLockElement) document.exitPointerLock();
  }

  function toggleMap() {
    bigMap = !bigMap;
    $('mini').hidden = !bigMap;
    mapT = 0;
  }

  /* ---------- flags & bases ---------- */
  let waveT = 0;
  function setFlag(p: (typeof POINTS)[number], side: Side) {
    p.flag = side;
    if (p.cloth) {
      const mat = p.cloth.material as THREE.MeshStandardMaterial;
      mat.map = FLAGS[side];
      mat.needsUpdate = true;
      p.cloth.visible = true;
    }
  }
  const flagName = (side: Side) => (side === 'ua' ? 'прапор України' : 'прапор РФ');

  function updateFlags(dt: number) {
    waveT += dt;
    for (const p of POINTS) {
      if (!p.cloth || !p.cloth.visible || !p.base) continue;
      const pos = p.cloth.geometry.attributes.position;
      const arr = pos.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        const x = p.base[i];
        arr[i + 2] = Math.sin(x * 2.6 - waveT * 5 + p.base[i + 1]) * 0.14 * (x / 2.4);
        arr[i + 1] = p.base[i + 1] - x * x * 0.025;
      }
      pos.needsUpdate = true;
      p.cloth.geometry.computeVertexNormals();
      p.cloth.position.y = (p.ground || 0) + 1.2 + p.raise * 4.9;
    }
  }

  function flagLogic(p: (typeof POINTS)[number], dt: number) {
    if (!M) return;
    if (p.flag && p.owner !== p.flag) {
      p.raise -= dt * 0.35;
      if (p.raise <= 0) {
        p.raise = 0;
        p.flag = null;
        if (p.cloth) p.cloth.visible = false;
      }
    } else if (p.owner && p.owner !== M.side) {
      if (!p.flag) setFlag(p, p.owner);
      p.raise = Math.min(1, p.raise + dt * 0.2);
    }
  }

  function flagSpot() {
    if (P.dead || D || !M) return null;
    return (
      POINTS.find(
        (p, i) =>
          (!M!.def || i === 1) &&
          p.owner === M!.side &&
          (p.flag !== M!.side || p.raise < 1) &&
          (!p.flag || p.flag === M!.side) &&
          Math.hypot(P.pos.x - p.x, P.pos.z - p.z) < 6
      ) || null
    );
  }

  function atBase() {
    if (!M || P.dead) return false;
    const b = BASES[M.side];
    return Math.hypot(P.pos.x - b.x, P.pos.z - b.z) < 32;
  }

  function nearStation(name: 'arsenal' | 'locker' | 'ammo' | 'med', r = 5) {
    if (!M || P.dead) return false;
    const b = BASES[M.side];
    const st = b[name];
    if (!st) return false;
    return Math.hypot(P.pos.x - st.x, P.pos.z - st.z) < r;
  }

  function baseStation() {
    if (nearStation('arsenal', 5.5)) return 'arsenal';
    if (nearStation('locker', 5.5)) return 'locker';
    if (nearStation('ammo', 5)) return 'ammo';
    if (nearStation('med', 5)) return 'med';
    return null;
  }

  function restockAmmo() {
    if ((!nearStation('ammo', 5) && !nearStation('arsenal', 5.5)) || P.dead || inVehicle) return;
    const w = WEAPONS[cfg.cls];
    P.mag = w.mag;
    P.res = w.res;
    P.nades = cfg.cls === 'rifle' || cfg.cls === 'ak' ? 3 : 2;
    P.mines = 6;
    P.drones = 3;
    P.fpv = 4;
    say('Склад: набої, гранати, міни поповнено', 3);
    beep(520, 0, 0.12);
    beep(660, 0.12, 0.15);
  }

  function restockMed() {
    if (!nearStation('med', 5) || P.dead || inVehicle) return;
    P.hp = 100;
    P.st = 100;
    P.bleed = 0;
    P.pain = 0;
    P.fracture = false;
    P.bandages = 5;
    say("Медпункт: повністю відновили здоров'я, +бинти", 3);
    beep(480, 0, 0.12);
    beep(600, 0.12, 0.15);
  }

  function restockAtBase() {
    if (nearStation('med', 5)) return restockMed();
    if (nearStation('ammo', 5) || nearStation('arsenal', 5.5)) return restockAmmo();
    if (nearStation('locker', 5.5)) {
      say('Казарма: 1–8 змінити клас/зброю і переодягнутися', 3);
      return;
    }
    if (atBase()) say('Підійдіть до складу (зброя/набої), казарми (переодяг) або медпункту', 3);
  }

  function changeClassAtBase(cls: ClsKey) {
    if (P.dead || inVehicle || !M) return;
    if (!nearStation('arsenal', 5.5) && !nearStation('locker', 5.5)) {
      if (atBase()) say('Змінити зброю/клас можна лише біля арсеналу або казарми', 2.5);
      return;
    }
    cfg.cls = cls;
    root.querySelectorAll<HTMLButtonElement>('[data-g="cls"] button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === cls ? 'true' : 'false'));
    rebuildGun(M.side, cls);
    resetRecoil();
    const w = WEAPONS[cls];
    P.mag = w.mag;
    P.res = w.res;
    P.rel = 0;
    P.cool = 0;
    P.nades = cls === 'rifle' || cls === 'ak' ? 3 : 2;
    P.bandages = Math.max(P.bandages, 3);
    P.drones = Math.max(P.drones, 2);
    P.fpv = Math.max(P.fpv, 2);
    P.mines = Math.max(P.mines, 3);
    P.semi = cls === 'sniper' || cls === 'barrett' || cls === 'shotgun' || cls === 'rpg';
    $('wname').textContent = FACTION[M.side].guns[cls];
    const names: Record<ClsKey, string> = { rifle: 'Стрілець', ak: 'АК-47', smg: 'ПП', shotgun: 'Сайга', mg: 'ПКМ', sniper: 'СВД', barrett: 'Barrett', rpg: 'РПГ-7' };
    if (nearStation('locker', 5.5)) say(`Переодяглися: ${names[cls]} (${FACTION[M.side].guns[cls]})`, 3);
    else say(`Взяли зі складу: ${FACTION[M.side].guns[cls]}`, 3);
    beep(440, 0, 0.1);
    beep(660, 0.12, 0.15);
    beep(880, 0.24, 0.12);
  }

  /* ---------- vehicle interaction ---------- */
  function nearestVehicle() {
    if (P.dead || inVehicle) return null;
    let best: Vehicle | null = null;
    let bd = 4.5;
    for (const v of world.vehicles) {
      if (!v || v.hp <= 0 || v.driver || !v.g.visible) continue;
      const d = Math.hypot(P.pos.x - v.pos.x, P.pos.z - v.pos.z);
      if (d < bd) {
        bd = d;
        best = v;
      }
    }
    return best;
  }

  function enterVehicle(v: Vehicle) {
    if (!v || v.driver || P.dead || vehTrans) return;
    closeDrone();
    inVehicle = v;
    v.driver = 'player';
    vehMgr.resetThirdPerson();
    P.crouch = P.prone = false;
    aiming = false;
    firing = false;
    P.vy = 0;
    P.yaw = 0;
    P.pitch = -0.04;

    const startPos = camera.position.clone();
    const startQuat = camera.quaternion.clone();
    const poses = vehMgr.getEntryPoses(v);
    const isTopHatch = v.type === 'btr' || v.type === 'tank';

    vehTrans = {
      mode: 'enter',
      v,
      t: 0,
      dur: isTopHatch ? 1.02 : 0.68,
      startPos,
      startQuat,
      doorPos: poses.doorPos,
      hullPos: poses.hullPos,
      hatchPos: poses.hatchPos,
      endPos: poses.seatPos,
      endQuat: poses.seatQuat,
      bounced: false,
      stepped: false,
    };

    say(
      v.type === 'tank'
        ? 'Залазите в люк танка. W/S — хід · A/D — поворот · Миша — башта/огляд · ЛКМ — 125мм гармата · C — камера · E — вийти'
        : isTopHatch
          ? 'Залазите в люк БТР. W/S — газ/гальмо · A/D — кермо · Space — ручник · Миша — огляд · C — камера · E — вийти'
          : `Сідаєте в ${v.type === 'uaz' ? 'УАЗ' : 'вантажівку'}. W/S — газ/гальмо · A/D — кермо · Space — ручник · Миша — огляд голови · C — камера · E — вийти`,
      4.5
    );
    boom(isTopHatch ? 0.18 : 0.14, 0.08, isTopHatch ? 240 : 320); // Hatch unlatch / door latch click
    beep(isTopHatch ? 160 : 190, 0.04, 0.07);
  }

  function exitVehicle(instant = false) {
    if (!inVehicle) return;
    const v = inVehicle;
    const isTopHatch = v.type === 'btr' || v.type === 'tank';
    const cosY = Math.cos(v.yaw);
    const sinY = Math.sin(v.yaw);
    const lx = v.type === 'tank' ? -2.45 : -2.25;
    const lz = isTopHatch ? -1.45 : 0;
    const ox = lx * cosY + lz * sinY;
    const oz = -lx * sinY + lz * cosY;
    const exitPos = V(v.pos.x + ox, world.groundH(v.pos.x + ox, v.pos.z + oz), v.pos.z + oz);
    world.collide(exitPos, 0.4, exitPos.y, false);
    exitPos.y = world.groundH(exitPos.x, exitPos.z);

    if (instant) {
      P.pos.copy(exitPos);
      P.vy = 0;
      P.ground = true;
      P.yaw = v.yaw;
      P.pitch = 0;
      v.driver = null;
      inVehicle = null;
      vehTrans = null;
      vehMgr.hideVehicleCockpit();
      return;
    }

    const startPos = camera.position.clone();
    const startQuat = camera.quaternion.clone();
    const poses = vehMgr.getEntryPoses(v);
    const endPos = V(exitPos.x, exitPos.y + 1.65, exitPos.z);
    const endQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, v.yaw, 0, 'YXZ'));

    P.pos.copy(exitPos);
    P.vy = 0;
    P.ground = true;
    P.yaw = v.yaw;
    P.pitch = 0;
    v.driver = null;
    inVehicle = null;
    vehMgr.triggerSeatBounce(v, -0.6);
    boom(isTopHatch ? 0.2 : 0.16, 0.08, isTopHatch ? 220 : 280);

    vehTrans = {
      mode: 'exit',
      v,
      t: 0,
      dur: isTopHatch ? 0.88 : 0.46,
      startPos,
      startQuat,
      doorPos: poses.doorPos,
      hullPos: poses.hullPos,
      hatchPos: poses.hatchPos,
      endPos,
      endQuat,
      bounced: false,
      stepped: false,
    };
    say(v.type === 'tank' ? 'Вилазите з люка танка' : isTopHatch ? 'Вилазите з люка БТР' : 'Виходите з техніки', 2);
  }

  function tryEnterVehicle() {
    if (P.dead) return false;
    if (inVehicle) {
      exitVehicle();
      return true;
    }
    const v = nearestVehicle();
    if (v) {
      enterVehicle(v);
      return true;
    }
    if (world.vehicles.length === 0) say('Техніки немає на карті', 2);
    else {
      let min = 1e9;
      for (const veh of world.vehicles) {
        if (veh.hp > 0) min = Math.min(min, Math.hypot(P.pos.x - veh.pos.x, P.pos.z - veh.pos.z));
      }
      if (min < 40) say('Підійдіть ближче до машини (зараз ~' + Math.round(min) + ' м)', 2);
    }
    return false;
  }

  let raising: (typeof POINTS)[number] | null = null;
  function updateAction(dt: number) {
    if (!M) return;
    const spot = flagSpot();
    let text = '';
    let bar = 0;
    const nearV = nearestVehicle();
    const vehAccusative = (t: Vehicle['type']) => (t === 'uaz' ? 'УАЗ' : t === 'truck' ? 'вантажівку' : t === 'tank' ? 'танк' : 'БТР');
    if (inVehicle) {
      if (inVehicle.type === 'tank') {
        const cd = inVehicle.cannonCool || 0;
        text = `E: вийти · C: камера · ЛКМ: 125мм гармата (${cd > 0 ? 'перезарядка ' + cd.toFixed(1) + ' с' : 'ГОТОВИЙ'})`;
      } else {
        text = 'E: вийти · C: камера (салон/зовні) · Space: ручник';
      }
    } else if (baseStation() === 'arsenal') {
      text = 'Арсенал: 1–8 взяти зброю · H — набої';
    } else if (baseStation() === 'locker') {
      text = 'Казарма: 1–8 переодягнутися / змінити клас';
    } else if (baseStation() === 'ammo') {
      text = 'Склад набоїв: H — поповнити патрони, гранати, міни';
    } else if (baseStation() === 'med') {
      text = 'Медпункт: H — лікування і бинти';
    } else if (spot && nearV) {
      text = `Тримайте F: прапор · E: сісти в ${vehAccusative(nearV.type)}`;
      bar = spot.raise;
      if (keys.KeyF || actHeld) {
        if (!spot.flag) setFlag(spot, M.side);
        spot.raise = Math.min(1, spot.raise + dt / 4);
        P.heal = 0;
        if (raising !== spot) {
          raising = spot;
          boom(0.1, 0.2, 900);
        }
      } else raising = null;
    } else if (spot) {
      if (keys.KeyF || actHeld) {
        if (!spot.flag) setFlag(spot, M.side);
        spot.raise = Math.min(1, spot.raise + dt / 4);
        P.heal = 0;
        if (raising !== spot) {
          raising = spot;
          boom(0.1, 0.2, 900);
        }
        if (spot.raise >= 1) {
          say(`Піднято ${flagName(M.side)} на точці ${spot.n}!`, 4);
          feed(`🚩 ${nameTag(M.side, 'Ви')}: ${flagName(M.side)}, точка ${spot.n}`);
          if (!spot.rewarded) {
            spot.rewarded = true;
            if (!M.def) M.tickets[M.foe] -= 8;
          }
          [523, 659, 784].forEach((f, i) => beep(f, i * 0.18, 0.3));
          raising = null;
        }
      } else raising = null;
      text = `${isTouch ? 'Тримайте' : 'Тримайте F'}: підняти ${flagName(M.side)}`;
      bar = spot.raise;
      if (spot.raise >= 1) text = '';
    } else if (D && D.stage === 'deploy') {
      text = 'Встановлюєте дрон і пульт…';
      bar = D.t / 2.5;
    } else if (D && D.stage === 'ready') {
      text = isTouch ? 'ЗАПУСТИТИ ДРОН' : 'F: запустити дрон';
    } else if (nearV) {
      text = `E: сісти в ${vehAccusative(nearV.type)}`;
    } else if (atBase()) {
      text = 'База: підійдіть до техніки (E) або до арсеналу / казарми';
    }
    $('act').hidden = !text;
    $('actT').textContent = text;
    $('actBar').style.width = bar * 100 + '%';
  }

  /* ---------- drones & planes ---------- */
  function clearAir() {
    for (const f of foes) {
      scene.remove(f.g);
      endBuzz(f.buzz);
    }
    foes.length = 0;
    for (const f of falling) scene.remove(f.g);
    falling.length = 0;
    clearPlanes();
    $('warn').textContent = '';
  }

  function updatePlanes(dt: number) {
    for (const p of planes) {
      if (p.dead) {
        p.respawnT -= dt;
        if (p.respawnT <= 0) {
          p.dead = false;
          p.hp = 120;
          p.g.visible = true;
          scene.add(p.g);
        }
        continue;
      }
      const w = p.speed / Math.max(85, (p.rx + p.rz) * 0.5);
      p.phase += w * dt;
      const x = p.cx + Math.cos(p.phase) * p.rx;
      const z = p.cz + Math.sin(p.phase) * p.rz + Math.sin(p.phase * 2) * 28;
      const dx = -Math.sin(p.phase) * p.rx * w;
      const dz = (Math.cos(p.phase) * p.rz + Math.cos(p.phase * 2) * 56) * w;
      const y = world.H(x, z) * 0.2 + p.alt + Math.sin(p.phase * 2) * 5.5;

      const targetYaw = Math.atan2(-dx, -dz);
      let dYaw = targetYaw - p.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      const yawRate = dYaw / Math.max(dt, 0.001);
      const targetRoll = clamp(yawRate * 1.15, -0.62, 0.62);
      p.yaw = targetYaw;
      p.roll += (targetRoll - p.roll) * Math.min(1, dt * 3.5);
      p.pitch = clamp((y - p.g.position.y) * 0.04, -0.24, 0.24);

      p.g.position.set(x, y, z);
      p.g.rotation.order = 'YXZ';
      p.g.rotation.set(p.pitch, p.yaw, p.roll);

      p.trailT -= dt;
      if (p.trailT <= 0) {
        p.trailT = 0.065;
        p.g.updateMatrixWorld();
        for (const n of p.nozzles) {
          const wp = n.clone().applyMatrix4(p.g.matrixWorld);
          fx.smoke(wp, 0xd8e2ea, 0.62, 1.35, V(0, 0.15, 0));
        }
      }

      p.soundCd -= dt;
      if (state === 'play' && p.soundCd <= 0) {
        const dist = p.g.position.distanceTo(camera.position);
        if (dist < 175) {
          p.soundCd = 7.5;
          const vol = clamp(16 / (30 + dist), 0.05, 0.26);
          boom(vol, 1.35, 190);
          thump(92, vol * 0.55, 1.1, 0.03);
        }
      }
    }
  }

  function shootDown(g: THREE.Group, pos: THREE.Vector3, vel: THREE.Vector3) {
    for (let i = 0; i < 10; i++) fx.puff(pos, i < 4 ? 0xffb040 : 0x222420, 0.1, 0.8, V(rand(-5, 5), rand(-1, 5), rand(-5, 5)), 12);
    g.visible = true;
    if (g.parent !== scene) scene.add(g);
    g.position.copy(pos);
    falling.push({ g, v: V(vel.x * 0.5, 1.5, vel.z * 0.5), t: 6, s: 0 });
    boom(0.35, 0.15, 2500);
  }

  function closeDrone() {
    if (!D) return;
    scene.remove(D.dr.g);
    camera.remove(D.remote);
    if (D.body) scene.remove(D.body);
    if (D.stage === 'fly') {
      if (D.type === 'fpv') P.fpv--;
      else P.drones--;
      P.pitch = -0.1;
    }
    P.crouch = D.wasCrouch;
    P.prone = D.wasProne;
    D = null;
    firing = false;
    upHeld = downHeld = false;
    dropRing.visible = false;
    endBuzz(buzz);
    buzz = null;
    $('droneUI').hidden = true;
    $('hud').classList.remove('flying');
  }

  function loseOwnDrone() {
    if (!D) return;
    const g = D.dr.g;
    const pos = D.pos.clone();
    const vel = D.vel.clone();
    closeDrone();
    shootDown(g, pos, vel);
    say('Ваш дрон збито!', 3);
  }

  function killFoe(i: number, byPlayer: boolean) {
    if (!M) return;
    const f = foes[i];
    foes.splice(i, 1);
    endBuzz(f.buzz);
    shootDown(f.g, f.g.position.clone(), f.vel);
    if (byPlayer) {
      say('Ворожий дрон збито!', 3);
      feed(`${nameTag(M.side, 'Ви')} → ${nameTag(M.foe, 'FPV-дрон')}`);
    }
  }

  function droneKey(type: 'recon' | 'fpv' = 'recon') {
    if (state !== 'play' || P.dead || !M || inVehicle) return;
    if (D) {
      const flying = D.stage === 'fly';
      const fpv = D.type === 'fpv';
      closeDrone();
      say(flying ? (fpv ? 'FPV-дрон відключено' : 'Дрон повернуто та складено') : 'Дрон складено', 2);
      return;
    }
    if ((type === 'fpv' ? P.fpv : P.drones) <= 0) {
      say(type === 'fpv' ? 'FPV-дронів більше немає' : 'Дронів зі скидами більше немає', 2);
      return;
    }
    if (!P.ground || P.rel > 0) {
      say('Спочатку зупиніться й перезарядіться', 2);
      return;
    }
    const dx = -Math.sin(P.yaw);
    const dz = -Math.cos(P.yaw);
    const pos = V(P.pos.x + dx * 1.7, 0, P.pos.z + dz * 1.7);
    world.collide(pos, 0.5, P.pos.y);
    pos.y = world.H(pos.x, pos.z) + 0.22;
    const dr = entities.makeDrone(M.side, type);
    dr.g.position.copy(pos);
    dr.g.rotation.y = P.yaw + Math.PI;
    scene.add(dr.g);
    const remote = entities.makeRemote();
    camera.add(remote);
    D = {
      type,
      stage: 'deploy',
      t: 0,
      air: 0,
      dr,
      remote,
      pos,
      vel: V(0, 0, 0),
      yaw: P.yaw,
      pitch: type === 'fpv' ? -0.1 : -0.35,
      batt: type === 'fpv' ? 60 : 120,
      bombs: 3,
      hp: type === 'fpv' ? 1 : 2,
      cool: 0,
      scan: 0,
      aaT: 1.2,
      body: null,
      wasCrouch: P.crouch,
      wasProne: P.prone,
    };
    P.crouch = true;
    P.prone = false;
    aiming = false;
    firing = false;
    P.heal = 0;
    P.pitch = -0.5;
    say(`Не рухайтесь, поки ставите ${type === 'fpv' ? 'FPV-дрон' : 'дрон'}`, 2.5);
  }

  function launchDrone() {
    if (!D || D.stage !== 'ready' || !M) return;
    const fpv = D.type === 'fpv';
    D.stage = 'fly';
    D.vel.set(0, fpv ? 6 : 4.5, 0);
    camera.remove(D.remote);
    const op = entities.makeModel(M.side);
    op.g.position.copy(P.pos);
    op.g.rotation.y = P.yaw + Math.PI;
    scene.add(op.g);
    op.hips.position.y = 0.56;
    op.legs[0].rotation.x = -1.5;
    op.knees[0].rotation.x = 1.52;
    op.legs[1].rotation.x = 0.12;
    op.knees[1].rotation.x = 1.55;
    op.upper.rotation.x = 0.2;
    op.arms.rotation.x = 0.45;
    op.head.rotation.x = 0.3;
    D.body = op.g;
    $('droneUI').hidden = false;
    $('hud').classList.add('flying');
    $('droneHelp').textContent = isTouch
      ? fpv
        ? 'Джойстик: тяга · Вгору / Присісти: висота · ВОГОНЬ: підірвати · FPV: відключити'
        : 'Джойстик: рух · Вгору / Присісти: висота · ВОГОНЬ: скинути · Дрон: повернути'
      : fpv
        ? 'W тяга туди, куди дивитесь · Shift форсаж · Пробіл / C висота · вибух від удару або ЛКМ · V відключити'
        : 'WASD рух · Пробіл вгору · C вниз · миша камера · ЛКМ або G скинути · X повернути';
    say(fpv ? 'FPV у повітрі. Влітайте в ціль' : 'Дрон у повітрі. Ваш боєць залишається на місці', 4);
  }

  function dropBomb() {
    if (!D || D.stage !== 'fly' || D.cool > 0) return;
    if (D.type === 'fpv') {
      firing = true;
      return;
    }
    if (D.bombs <= 0) {
      say('Боєприпаси дрона закінчилися', 2);
      return;
    }
    D.bombs--;
    D.cool = 1.2;
    const m = new THREE.Mesh(unitGeo, mats.mat(0x2e3a22));
    m.scale.set(0.14, 0.26, 0.14);
    m.position.copy(D.pos);
    m.position.y -= 0.25;
    scene.add(m);
    grenades.push({ m, v: V(D.vel.x * 0.5, -0.5, D.vel.z * 0.5), t: 9, impact: true });
    boom(0.1, 0.06, 3000);
  }

  function sweep(pos: THREE.Vector3, vel: THREE.Vector3, dt: number, test: (p: THREE.Vector3) => boolean) {
    const n = Math.max(1, Math.ceil((vel.length() * dt) / 0.2));
    for (let i = 0; i < n; i++) {
      const old = pos.clone();
      pos.addScaledVector(vel, dt / n);
      if (test(pos)) {
        pos.copy(old);
        return true;
      }
    }
    return false;
  }

  function updateDrone(dt: number) {
    if (!M) return;
    for (let i = marks.length - 1; i >= 0; i--) {
      const k = marks[i];
      k.t -= dt;
      if (k.t <= 0 || k.bot.dead) {
        scene.remove(k.s);
        k.s.material.dispose();
        k.bot.marked = null;
        marks.splice(i, 1);
      } else {
        k.s.position.set(k.bot.pos.x, k.bot.pos.y + 2.5, k.bot.pos.z);
      }
    }
    if (!D) return;
    const moving = keys.KeyW || keys.KeyS || keys.KeyA || keys.KeyD || Math.hypot(joy.x, joy.y) > 0.3;
    if (D.stage !== 'fly') {
      if (moving) {
        closeDrone();
        say('Дрон складено', 1.5);
        return;
      }
      if (D.stage === 'deploy') {
        D.t += dt;
        if (D.t >= 2.5) D.stage = 'ready';
      }
      return;
    }
    const fpv = D.type === 'fpv';
    D.air += dt;
    D.cool -= dt;
    D.batt -= dt;
    D.dr.rotors.forEach((r, i) => (r.rotation.y += dt * (i % 2 ? 55 : -55)));
    const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) - joy.y;
    const r = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + joy.x;
    const up = (keys.Space || upHeld ? 1 : 0) - (keys.KeyC || keys.ControlLeft || downHeld ? 1 : 0);
    const sy = Math.sin(D.yaw);
    const cy = Math.cos(D.yaw);
    if (fpv) {
      const sp = keys.ShiftLeft ? 33 : 21;
      const cp = Math.cos(D.pitch);
      const k = Math.min(1, dt * (f ? 1.9 : 1.2));
      D.vel.x += (-sy * cp * f * sp + cy * r * 9 - D.vel.x) * k;
      D.vel.z += (-cy * cp * f * sp - sy * r * 9 - D.vel.z) * k;
      D.vel.y += (Math.sin(D.pitch) * f * sp + up * 9 + (D.air < 1 ? 4 : 0) - D.vel.y) * k;
    } else {
      const sp = keys.ShiftLeft ? 19 : 12;
      const k = Math.min(1, dt * 2.4);
      D.vel.x += ((-sy * f + cy * r) * sp - D.vel.x) * k;
      D.vel.z += ((-cy * f - sy * r) * sp - D.vel.z) * k;
      D.vel.y += (up * 7 - D.vel.y) * k;
    }
    if (fpv && D.air > 1) {
      let rammed = -1;
      const crashed = sweep(D.pos, D.vel, dt, (q) => {
        rammed = foes.findIndex((o) => o.g.position.distanceTo(q) < 1.4);
        return (
          rammed >= 0 ||
          world.hitsWorld(q) ||
          bots.some((b) => !b.dead && b.side !== M!.side && Math.hypot(q.x - b.pos.x, q.z - b.pos.z) < 0.9 && q.y > b.pos.y && q.y < b.pos.y + 2.3)
        );
      });
      if (crashed || firing) {
        const at = D.pos.clone();
        closeDrone();
        if (rammed >= 0) killFoe(rammed, true);
        explode(at, 9, 175, 'me');
        return;
      }
    } else {
      const old = D.pos.clone();
      D.pos.addScaledVector(D.vel, dt);
      const gh = world.H(D.pos.x, D.pos.z);
      D.pos.y = Math.max(D.pos.y, gh + 0.45);
      if (world.boxes.some((b) => D!.pos.x > b.x0 - 0.3 && D!.pos.x < b.x1 + 0.3 && D!.pos.z > b.z0 - 0.3 && D!.pos.z < b.z1 + 0.3 && D!.pos.y > b.y0 && D!.pos.y < b.y1 + 0.3)) {
        D.pos.copy(old);
        D.vel.set(0, 0, 0);
      }
      if (firing) {
        firing = false;
        dropBomb();
      }
    }
    D.pos.x = clamp(D.pos.x, -HALF, HALF);
    D.pos.z = clamp(D.pos.z, -HALF, HALF);
    D.pos.y = Math.min(D.pos.y, world.H(D.pos.x, D.pos.z) + 65);
    D.dr.g.position.copy(D.pos);
    D.dr.g.rotation.set(-f * 0.18, D.yaw + Math.PI, 0);

    D.scan -= dt;
    if (D.scan <= 0) {
      D.scan = 0.5;
      const fw = V(-Math.sin(D.yaw) * Math.cos(D.pitch), Math.sin(D.pitch), -Math.cos(D.yaw) * Math.cos(D.pitch));
      for (const b of bots) {
        if (b.dead || b.side === M.side) continue;
        const to = V(b.pos.x, b.pos.y + 1.3, b.pos.z).sub(D.pos);
        const d = to.length();
        to.divideScalar(d);
        if (d < 75 && to.x * fw.x + to.y * fw.y + to.z * fw.z > 0.86 && world.canSee(D.pos, V(b.pos.x, b.pos.y + 1.5, b.pos.z))) {
          if (b.marked) b.marked.t = 15;
          else {
            const s = new THREE.Sprite(
              new THREE.SpriteMaterial({ map: mats.dotTex, color: 0xff2a18, depthTest: false, transparent: true, fog: false, sizeAttenuation: false })
            );
            s.scale.set(0.022, 0.022, 1);
            scene.add(s);
            b.marked = { bot: b, s, t: 15 };
            s.position.set(b.pos.x, b.pos.y + 2.5, b.pos.z);
            marks.push(b.marked);
            beep(1400, 0, 0.07);
          }
        }
      }
    }

    D.aaT -= dt;
    if (D.aaT <= 0) {
      D.aaT = 0.5;
      let shots = 0;
      for (const b of bots) {
        if (b.dead || b.side === M.side || (b.target && Math.random() < 0.7)) continue;
        const eye = botEye(b);
        const d = eye.distanceTo(D.pos);
        if (d < 58 && Math.random() < 0.5 && world.canSee(eye, D.pos)) {
          const hit = Math.random() < [0.08, 0.14, 0.22][cfg.diff] * (1 - d / 80) * clamp(1.25 - D.vel.length() / 30, 0.25, 1);
          const to = D.pos.clone();
          if (!hit) to.add(V(rand(-2, 2), rand(-1, 2), rand(-2, 2)));
          fx.tracer(eye, to, 0xffa060);
          gunSound(Math.max(3, to.distanceTo(D.pos) + 4), 'rifle');
          b.rec = 1;
          if (hit) {
            D.hp--;
            boom(0.3, 0.1, 3000);
            if (D.hp <= 0) {
              loseOwnDrone();
              return;
            }
            say('Дрон пошкоджено!', 2);
          }
          if (++shots >= 2) break;
        }
      }
    }

    const range = Math.hypot(D.pos.x - P.pos.x, D.pos.z - P.pos.z);
    if (D.batt <= 0) {
      closeDrone();
      say('Батарея дрона розрядилася', 3);
      return;
    }
    if (range > 420) {
      closeDrone();
      say('Втрачено сигнал дрона — поверніться ближче', 3);
      return;
    }
    const alt = D.pos.y - world.H(D.pos.x, D.pos.z);
    const fall = (-0.5 + Math.sqrt(0.25 + 32 * Math.max(0, alt - 0.35))) / 16;
    const lx = D.pos.x + D.vel.x * 0.5 * fall;
    const lz = D.pos.z + D.vel.z * 0.5 * fall;
    dropRing.position.set(lx, world.H(lx, lz) + 0.15, lz);
    dropRing.visible = !fpv && D.bombs > 0;
    const sig = Math.max(5, Math.round(100 - range / 4.5));
    $('droneInfo').textContent = `${fpv ? 'FPV · ' : ''}АКБ ${Math.ceil(D.batt / (fpv ? 0.6 : 1.2))}% · Висота ${Math.round(alt)} м · Сигнал ${sig}% · ${
      fpv ? Math.round(D.vel.length() * 3.6) + ' км/год' : 'Скиди ' + D.bombs
    }${range > 320 ? ' · СЛАБКИЙ СИГНАЛ' : ''}`;
    $('droneUI').style.backgroundColor = `rgba(200,210,200,${range > 300 ? rand(0, (range - 300) / 400) : 0})`;
    if (buzz) {
      buzz.a.frequency.value = 178 + D.vel.length() * 4;
      buzz.b.frequency.value = 187 + D.vel.length() * 4.3;
    }
  }

  /* ---------- combat & match ---------- */
  const playerEye = () => V(P.pos.x, P.pos.y + P.eye, P.pos.z);
  const botEye = (b: Bot) => V(b.pos.x, b.pos.y + (b.crouch ? 1.3 : 1.69), b.pos.z);

  function spawnPos(side: Side) {
    const b = BASES[side];
    return V(b.x + rand(-12, 12), 0, b.z + rand(-5, 5));
  }

  function addBot(side: Side, i: number) {
    const m = entities.makeModel(side);
    scene.add(m.g);
    const b: Bot = {
      side,
      name: NAMES[side][i % 12],
      ...m,
      pos: V(0, 0, 0),
      hp: 100,
      dead: true,
      respawn: 0,
      target: null,
      think: rand(0, 0.4),
      react: 0,
      cool: 0,
      burst: 0,
      goal: null,
      off: V(rand(-7, 7), 0, rand(-7, 7)),
      stuck: 0,
      swerve: 0,
      walk: rand(0, 6),
      yaw: 0,
      crouch: false,
    };
    bots.push(b);
    return b;
  }

  function reviveBot(b: Bot, pos: THREE.Vector3) {
    b.pos.copy(pos);
    b.pos.y = world.terrainY(pos.x, pos.z);
    b.hp = 100;
    b.dead = false;
    b.target = null;
    b.goal = null;
    b.crouch = false;
    b.g.visible = true;
    b.body.rotation.set(0, 0, 0);
    b.body.position.y = 0;
    b.hips.position.y = 0.95;
    b.legs.forEach((l) => l.rotation.set(0, 0, 0));
    b.head.rotation.set(0, 0, 0);
    b.rec = 0;
    b.flinch = 0;
    b.g.position.copy(b.pos);
  }

  function endMatch(win: boolean, why: string) {
    closeDrone();
    clearAir();
    vehTrans = null;
    if (inVehicle) {
      inVehicle.driver = null;
      inVehicle = null;
      vehMgr.hideVehicleCockpit();
    }
    state = 'end';
    release();
    $('hud').hidden = true;
    show('end');
    $('endT').textContent = win ? 'Перемога' : 'Поразка';
    $('endS').textContent = `${why} Ваш рахунок: виведено з ладу ${M?.kills || 0}, ваші поранення ${M?.deaths || 0}.`;
  }

  function playerDown(by: string) {
    if (!M) return;
    vehTrans = null;
    if (inVehicle) exitVehicle(true);
    closeDrone();
    P.dead = true;
    P.hp = 0;
    M.deaths++;
    release();
    state = 'dead';
    if (!M.def) M.tickets[M.side]--;
    else M.lives--;
    feed(`${by} → ${nameTag(M.side, 'Ви')}`);
    if (M.def && M.lives <= 0) return endMatch(false, 'Резерви вичерпано.');
    if (!M.def && M.tickets[M.side] <= 0) return endMatch(false, 'У вашої сторони закінчилися резерви.');
    show('dead');
    $('deadT').textContent = M.def ? `Залишилось виходів у бій: ${M.lives}. Оберіть місце повернення.` : 'Оберіть місце повернення в бій.';
    const box = $('spawns');
    box.innerHTML = '';
    const add = (label: string, id: string) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = () => spawnPlayer(id);
      box.appendChild(b);
    };
    if (M.def) add('Б · ' + POINTS[1].name, 'point1');
    else {
      add('База', 'base');
      POINTS.forEach((p, i) => {
        if (p.owner === M!.side) add(p.n + ' · ' + p.name, 'point' + i);
      });
    }
  }

  function applyDamage(base: number, zone: string, pen: number, armor: number) {
    let mul = 1;
    let bleed = 0;
    let pain = 0;
    let fracture = false;
    let note = '';
    if (zone === 'head') {
      mul = 2.8;
      bleed = 0.25;
      pain = 0.35;
      note = 'голова';
    } else if (zone === 'torso') {
      const blocked = clamp(armor * (1 - pen * 0.55), 0.15, 0.75);
      mul = 1.0 * (1 - blocked);
      bleed = 0.12 + pen * 0.08;
      pain = 0.18;
      note = blocked > 0.4 ? 'броня' : 'корпус';
    } else if (zone === 'limb') {
      mul = 0.55;
      bleed = 0.22;
      pain = 0.28;
      if (Math.random() < 0.35) fracture = true;
      note = 'кінцівка';
    } else {
      mul = 0.85;
      bleed = 0.1;
      pain = 0.12;
    }
    const dmg = base * mul * rand(0.92, 1.08);
    return { dmg, bleed, pain, fracture, note };
  }

  function hurtPlayer(d: number, by: string, headshot?: boolean, zone?: string, pen?: number) {
    if (P.dead || P.safe > 0 || state !== 'play') return;
    if (D) {
      closeDrone();
      say('По вас стріляють! Дрон складено', 3);
    }
    const z = zone || (headshot ? 'head' : 'torso');
    const r = applyDamage(d, z, pen ?? 0.7, 0.55);
    P.hp -= r.dmg;
    P.hurtT = Math.min(1.6, P.hurtT + 0.5 + r.dmg / 70);
    P.heal = 0;
    P.shake = Math.min(2.2, 0.9 + r.dmg / 45);
    P.sup = 1;
    P.bleed = Math.min(1, P.bleed + r.bleed * (r.dmg / 40));
    P.pain = Math.min(1, P.pain + r.pain * (r.dmg / 50));
    if (r.fracture && !P.fracture) {
      P.fracture = true;
      say('Перелом / поранення ноги — кульгаєте', 3);
    } else if (r.dmg > 25 && z === 'head') say('Поранення голови!', 2);
    else if (r.note === 'броня' && r.dmg < 18) say('Куля в броню', 1.5);
    R.vp += rand(0.2, 0.65);
    R.vy += rand(-0.45, 0.45);
    R.rz.v += rand(-1.6, 1.6);
    boom(0.3, 0.12, 380);
    if (P.hp <= 0) playerDown(by);
  }

  function hurtBot(b: Bot, d: number, byPlayer: boolean, bySide: Side, byName: string, headshot?: boolean, zone?: string, pen?: number) {
    if (b.dead || !M) return;
    const z = zone || (headshot ? 'head' : 'torso');
    const armor = b.crouch ? 0.65 : 0.5;
    const r = applyDamage(d * (b.crouch ? 0.92 : 1), z, pen ?? 0.7, armor);
    b.hp -= r.dmg;
    b.bleed = (b.bleed || 0) + r.bleed * 0.5;
    if (b.hp <= 0) {
      b.dead = true;
      b.respawn = M.def ? 5 : 9;
      b.deadT = 0;
      b.fallDir = Math.random() < 0.65 ? -1 : 1;
      b.fallSide = rand(-0.3, 0.3);
      if (byPlayer) M.kills++;
      if (!M.def) M.tickets[b.side]--;
      const tag = z === 'head' ? ' (голова)' : z === 'limb' ? ' (кінцівка)' : '';
      feed(`${nameTag(bySide, byName)} → ${nameTag(b.side, b.name)}${tag}`);
    } else {
      b.flinch = 1.0 + (z === 'head' ? 0.4 : 0);
      b.sup = (b.sup || 0) + (z === 'head' ? 1.2 : 0.7);
      if (!b.target) {
        b.think = 0;
        b.alert = 5;
      }
      if ((b.sup || 0) > 1.0 && Math.random() < 0.45) b.crouch = true;
      if (b.bleed > 0.3) b.hp -= b.bleed * 2;
    }
  }

  function explode(at: THREE.Vector3, radius: number, dmg: number, owner: 'me' | 'foe' | null) {
    if (!M) return;
    const big = radius > 4;
    for (let k = 0; k < (big ? 7 : 2); k++) fx.smoke(at.clone(), 0xffa040, rand(0.8, 2), 0.22, V(rand(-4, 4), rand(0, 4), rand(-4, 4)), true);
    for (let k = 0; k < (big ? 14 : 4); k++)
      fx.smoke(at.clone().add(V(rand(-1, 1), rand(-0.3, 1), rand(-1, 1))), k % 2 ? 0x4e4a40 : 0x77705e, rand(0.8, 1.7), rand(1.2, 2.6), V(rand(-1.2, 1.2), rand(0.4, 2), rand(-1.2, 1.2)));
    for (let k = 0; k < (big ? 20 : 5); k++) fx.puff(at, 0x35291a, 0.07, 1, V(rand(-7, 7), rand(2, 9), rand(-7, 7)), 14);
    const gd = at.distanceTo(camera.position);
    const gl = Math.min(0.6, gd / 340);
    const power = big ? 1 : 0.35;
    P.shake = Math.max(P.shake, clamp(2 - gd / 14, 0, 2) * power);
    boom(clamp(18 / (8 + gd), 0, 1) * power, 1.1, 500, gl);
    boom(clamp(8 / (8 + gd), 0, 0.5) * power, 0.25, 2200, gl);
    if (owner) {
      const foeSide = owner === 'me';
      for (const b of bots) {
        if (b.dead || (b.side !== M.side) !== foeSide) continue;
        const c = b.pos.clone().add(V(0, 1, 0));
        const r = at.distanceTo(c);
        if (r < radius && world.canSee(at, c)) hurtBot(b, dmg * (1 - r / (radius + 1)), foeSide, foeSide ? M.side : M.foe, foeSide ? 'Ви' : 'FPV-дрон');
      }
      if (foeSide) for (let n = foes.length - 1; n >= 0; n--) if (foes[n].g.position.distanceTo(at) < 4) killFoe(n, true);
    }
    const r = at.distanceTo(playerEye());
    if (r < radius * 0.9 && world.canSee(at, playerEye())) hurtPlayer(dmg * 0.75 * (1 - r / radius), owner === 'foe' ? 'FPV-дрон' : 'Вибух');
  }

  function fireRay(o: THREE.Vector3, dir: THREE.Vector3, maxR: number, dmgMul: number) {
    if (!M) return { end: o.clone(), dist: maxR };
    const w = WEAPONS[cfg.cls];
    let dist = world.rayWorld(o, dir, maxR);
    let victim: Bot | null = null;
    let zone = 'torso';
    for (const b of bots) {
      if (b.dead || b.side === M.side) continue;
      const k = b.crouch ? 0.76 : 1;
      for (const [h, r, z] of [[1.72, 0.13, 'head'], [1.38, 0.28, 'torso'], [1.05, 0.26, 'torso'], [0.55, 0.22, 'limb'], [0.22, 0.2, 'limb']] as const) {
        const t = world.raySphere(o, dir, V(b.pos.x, b.pos.y + h * k, b.pos.z), r);
        if (t !== null && t < dist) {
          dist = t;
          victim = b;
          zone = z;
        }
      }
    }
    let air = -1;
    for (let n = 0; n < foes.length; n++) {
      const t = world.raySphere(o, dir, foes[n].g.position, 0.55);
      if (t !== null && t < dist) {
        dist = t;
        air = n;
        victim = null;
      }
    }
    if (air >= 0) killFoe(air, true);
    for (const p of planes) {
      if (p.dead || p.side === M.side) continue;
      const t = world.raySphere(o, dir, p.g.position, 6.0);
      if (t !== null && t < dist) {
        p.hp -= w.dmg * dmgMul;
        if (p.hp <= 0) {
          p.dead = true;
          p.respawnT = 30;
          scene.remove(p.g);
          M.kills++;
          say('Ворожий літак збито!', 3.5);
          feed(`${nameTag(M.side, 'Ви')} → ${nameTag(p.side, 'Винищувач')}`);
          boom(0.5, 0.3, 450);
        }
      }
    }
    const end = o.clone().addScaledVector(dir, dist);
    if (victim) {
      const rangeMul = clamp(1.05 - dist / 500, 0.5, 1.05);
      hurtBot(victim, w.dmg * rangeMul * dmgMul, true, M.side, 'Ви', zone === 'head', zone, w.pen);
      fx.smoke(end, zone === 'head' ? 0x8a1a14 : 0x6a1c14, 0.16 + w.dmg * 0.001, 0.2, V(0, 0.12, 0));
    } else if (dist < maxR) {
      fx.impact(end, 0xab9a74);
    }
    for (const v of world.vehicles) {
      if (v.hp <= 0) continue;
      const dx = end.x - v.pos.x;
      const dz = end.z - v.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 2.8 && Math.abs(end.y - v.pos.y) < 2.2) {
        let vd = w.explosive ? 140 : w.dmg * (w.pen || 0.7) * 0.55;
        if (w.pen < 0.5) vd *= 0.4;
        if (d > 1.8) vd *= 0.6;
        v.hp -= vd * dmgMul;
        if (v.hp <= 0) {
          say('Техніку знищено!', 3);
          if (v.driver === 'player') {
            exitVehicle(true);
            hurtPlayer(35, 'Вибух', false, 'torso', 1);
          }
        } else if (vd > 20) {
          fx.smoke(end, 0x333333, 0.25, 0.4, V(0, 0.3, 0));
        }
      }
    }
    return { end, dist };
  }

  function fireTankCannon(v: Vehicle) {
    if (!M || v.type !== 'tank' || (v.cannonCool || 0) > 0) return;
    v.g.updateMatrixWorld(true);
    let muzzle: THREE.Vector3;
    let dir: THREE.Vector3;
    if (v.barrel) {
      muzzle = v.barrel.localToWorld(V(0, 0, -4.18));
      const bq = new THREE.Quaternion();
      v.barrel.getWorldQuaternion(bq);
      dir = V(0, 0, -1).applyQuaternion(bq).normalize();
    } else {
      const ang = v.yaw + (v.turretYaw || 0);
      dir = V(-Math.sin(ang), 0, -Math.cos(ang)).normalize();
      muzzle = v.pos.clone().add(V(0, 1.8, 0)).addScaledVector(dir, 4.5);
    }

    v.cannonCool = 3.2;
    v.recoilOff = 0.44;
    v.pitch += 0.032;
    P.shake = Math.max(P.shake, 0.85);
    M.noise = 4;

    boom(0.85, 0.95, 160);
    boom(0.45, 0.3, 620);
    thump(52, 0.65, 0.35, 0);
    fx.smoke(muzzle, 0xffaa44, 1.35, 0.16, dir.clone().multiplyScalar(4), true);
    for (let k = 0; k < 5; k++) {
      fx.smoke(muzzle.clone().addScaledVector(dir, 0.4 + k * 0.25), 0x8c887e, 0.75 + k * 0.2, 0.9, dir.clone().multiplyScalar(2));
    }

    const maxR = 480;
    let dist = world.rayWorld(muzzle, dir, maxR);
    let directVeh: Vehicle | null = null;
    for (const ov of world.vehicles) {
      if (ov === v || ov.hp <= 0) continue;
      const t = world.raySphere(muzzle, dir, ov.pos.clone().add(V(0, 1.1, 0)), ov.type === 'tank' ? 2.6 : 2.1);
      if (t !== null && t < dist) {
        dist = t;
        directVeh = ov;
      }
    }
    for (const b of bots) {
      if (b.dead || b.side === M.side) continue;
      const t = world.raySphere(muzzle, dir, b.pos.clone().add(V(0, 1.0, 0)), 0.75);
      if (t !== null && t < dist) dist = t;
    }
    for (const p of planes) {
      if (p.dead || p.side === M.side) continue;
      const t = world.raySphere(muzzle, dir, p.g.position, 6.5);
      if (t !== null && t < dist) {
        dist = t;
        p.dead = true;
        p.respawnT = 30;
        scene.remove(p.g);
        M.kills++;
        say('Ворожий літак знищено з танка!', 3.5);
        feed(`${nameTag(M.side, 'Ви (Танк)')} → ${nameTag(p.side, 'Винищувач')}`);
        boom(0.55, 0.35, 420);
      }
    }

    const end = muzzle.clone().addScaledVector(dir, dist);
    fx.tracer(muzzle, end, 0xffd268);
    explode(end, 11.5, 260, 'me');

    for (const ov of world.vehicles) {
      if (ov === v || ov.hp <= 0) continue;
      const d = Math.hypot(ov.pos.x - end.x, ov.pos.z - end.z);
      if (ov === directVeh || d < 8.5) {
        ov.hp -= ov === directVeh ? 290 : 150 * (1 - d / 9.5);
        if (ov.hp <= 0) {
          say('Ворожу техніку знищено!', 3);
          fx.smoke(ov.pos.clone().add(V(0, 1.2, 0)), 0x22201e, 2.4, 2.5, V(0, 1.8, 0));
        }
      }
    }
  }

  function reload() {
    const w = WEAPONS[cfg.cls];
    if (P.rel > 0 || P.mag >= w.mag || P.res <= 0 || P.dead || D || inVehicle) return;
    P.rel = w.reload * (P.pain > 0.4 ? 1.25 : 1);
    P.heal = 0;
    boom(0.08, 0.08, 3000);
  }

  function shoot() {
    const w = WEAPONS[cfg.cls];
    if (P.cool > 0 || P.rel > 0 || P.dead || D || inVehicle || !M) return;
    if (P.mag <= 0) {
      reload();
      return;
    }
    P.mag--;
    P.cool = w.rate * (P.pain > 0.5 ? 1.15 : 1);
    P.heal = 0;
    P.safe = 0;
    const moving = keys.KeyW || keys.KeyS || keys.KeyA || keys.KeyD || joy.x || joy.y;
    let sp = w.spread;
    sp *= aiming ? 0.1 : 2.4;
    if (moving) sp *= P.running ? 2.8 : 1.9;
    sp *= P.prone ? 0.4 : P.crouch ? 0.62 : 1;
    sp *= 1 + (100 - P.st) / 180;
    sp *= 1 + P.pain * 0.9;
    sp *= 1 + Math.min(R.heat, 14) * 0.08;
    if (P.holding) sp *= 0.35;
    if ((cfg.cls === 'sniper' || cfg.cls === 'barrett') && !aiming) sp = 0.07;
    camera.updateMatrixWorld();
    const o = camera.position.clone();
    const base = V(0, 0, -1).applyQuaternion(camera.quaternion);
    const maxR = cfg.cls === 'rpg' ? 180 : cfg.cls === 'barrett' ? 650 : cfg.cls === 'sniper' ? 520 : cfg.cls === 'shotgun' ? 60 : 380;
    const muzzle = gun.localToWorld(flash.position.clone());
    if (cfg.cls === 'rpg') {
      const d = base.clone();
      d.x += rand(-sp, sp);
      d.y += rand(-sp, sp);
      d.normalize();
      const dist = world.rayWorld(o, d, maxR);
      const end = o.clone().addScaledVector(d, dist);
      fx.tracer(muzzle, end, 0xffaa40);
      explode(end, 8, 160, 'me');
      for (const v of world.vehicles) {
        if (v.hp > 0 && Math.hypot(v.pos.x - end.x, v.pos.z - end.z) < 8) {
          v.hp -= 150;
          if (v.hp <= 0 && v.driver === 'player') {
            exitVehicle(true);
            hurtPlayer(40, 'РПГ');
          }
        }
      }
    } else if (cfg.cls === 'shotgun') {
      const n = w.pellets || 8;
      for (let i = 0; i < n; i++) {
        const d = base.clone();
        d.x += rand(-sp, sp);
        d.y += rand(-sp, sp);
        d.z += rand(-sp, sp);
        d.normalize();
        fireRay(o, d, maxR, 1 / Math.sqrt(n));
      }
    } else {
      const d = base.clone();
      d.x += rand(-sp, sp);
      d.y += rand(-sp, sp);
      d.z += rand(-sp, sp);
      d.normalize();
      const res = fireRay(o, d, maxR, 1);
      if ((cfg.cls === 'mg' && P.mag % 5 === 0) || (cfg.cls !== 'mg' && P.mag % 6 === 0)) fx.tracer(muzzle, res.end, 0xffd080);
    }
    fx.smoke(muzzle.clone().addScaledVector(base, 0.2), 0x9a9a96, 0.07, 0.5, V(rand(-0.1, 0.1), 0.35, rand(-0.1, 0.1)));
    fx.puff(gun.localToWorld(V(0.05, 0.03, -0.08)), 0xc29a3c, 0.016, 0.65, V(Math.cos(P.yaw) * 1.8, 1.2, -Math.sin(P.yaw) * 1.8), 9);
    fireRecoil();
    flash.scale.setScalar(rand(0.12, 0.22) * (aiming ? 0.65 : 1) * (cfg.cls === 'rpg' ? 2 : 1));
    flash.material.rotation = rand(0, 6);
    flashLight.intensity = cfg.cls === 'rpg' ? 4 : 2;
    flash.visible = true;
    gunSound(0, cfg.cls);
    M.noise = cfg.cls === 'rpg' ? 3 : cfg.cls === 'barrett' ? 2.2 : cfg.cls === 'shotgun' ? 1.8 : 1.5;
  }

  function useBandage() {
    if (P.bandages <= 0 || P.heal > 0 || P.rel > 0 || P.dead || D || inVehicle) return;
    if (P.hp >= 100 && P.bleed <= 0 && !P.fracture) return;
    P.heal = 3.2;
    say("Накладаєте пов'язку… не рухайтесь", 3.2);
  }

  function throwNade() {
    if (D) {
      dropBomb();
      return;
    }
    if (P.nades <= 0 || P.dead || inVehicle) return;
    P.nades--;
    const d = V(0, 0, -1).applyQuaternion(camera.quaternion);
    const m = new THREE.Mesh(unitGeo, mats.mat(0x2e3a22));
    m.scale.set(0.16, 0.2, 0.16);
    m.position.copy(camera.position).addScaledVector(d, 0.6);
    scene.add(m);
    grenades.push({ m, v: d.multiplyScalar(19).add(V(0, 4, 0)), t: 2.8 });
  }

  function placeMine() {
    if (P.dead || D || inVehicle || P.mines <= 0 || !M) return;
    if (atBase()) {
      say('На базі міни ставити не можна', 2);
      return;
    }
    P.mines--;
    const dx = -Math.sin(P.yaw) * 1.4;
    const dz = -Math.cos(P.yaw) * 1.4;
    const x = P.pos.x + dx;
    const z = P.pos.z + dz;
    const y = world.terrainY(x, z) + 0.06;
    const m = new THREE.Mesh(unitGeo, mats.mat(0x2a2e22, 'noise', { roughness: 0.85 }));
    m.scale.set(0.28, 0.08, 0.28);
    m.position.set(x, y, z);
    scene.add(m);
    world.mines.push({ m, x, z, side: M.side, arm: 1.5 });
    say(`Міну встановлено (залишилось ${P.mines})`, 2);
    boom(0.08, 0.06, 2000);
  }

  function updateNades(dt: number) {
    for (let i = grenades.length - 1; i >= 0; i--) {
      const g = grenades[i];
      const p = g.m.position;
      g.t -= dt;
      g.v.y -= 16 * dt;
      const len = g.v.length() * dt;
      if (!g.impact && len > 1e-4) {
        const dir = g.v.clone().normalize();
        if (world.boxes.some((b) => { const t = world.rayBox(p, dir, b); return t !== null && t < len + 0.1; })) g.v.multiplyScalar(-0.3);
      }
      if (g.impact && len > 1e-4) {
        const dir = g.v.clone().normalize();
        if (world.boxes.some((b) => { const t = world.rayBox(p, dir, b); return t !== null && t < len + 0.15; })) g.t = 0;
      }
      p.addScaledVector(g.v, dt);
      if (g.impact && p.y < world.terrainY(p.x, p.z) + 0.15) g.t = 0;
      const gy = world.terrainY(p.x, p.z) + 0.1;
      if (p.y < gy) {
        p.y = gy;
        g.v.y *= -0.3;
        g.v.x *= 0.6;
        g.v.z *= 0.6;
      }
      if (g.t <= 0) {
        const at = p.clone().add(V(0, 0.5, 0));
        scene.remove(g.m);
        grenades.splice(i, 1);
        explode(at, 9, 150, 'me');
        if (state === 'end') return;
      }
    }
  }

  function updateMines(dt: number) {
    if (!M) return;
    for (let i = world.mines.length - 1; i >= 0; i--) {
      const mn = world.mines[i];
      if (mn.arm > 0) {
        mn.arm -= dt;
        continue;
      }
      if (mn.side !== M.side && !P.dead && !inVehicle) {
        if (Math.hypot(P.pos.x - mn.x, P.pos.z - mn.z) < 1.3) {
          scene.remove(mn.m);
          world.mines.splice(i, 1);
          explode(V(mn.x, world.terrainY(mn.x, mn.z) + 0.3, mn.z), 5.5, 90, 'foe');
          continue;
        }
      }
      let triggered = false;
      for (const b of bots) {
        if (b.dead || b.side === mn.side) continue;
        if (Math.hypot(b.pos.x - mn.x, b.pos.z - mn.z) < 1.4) {
          scene.remove(mn.m);
          world.mines.splice(i, 1);
          explode(V(mn.x, world.terrainY(mn.x, mn.z) + 0.3, mn.z), 5.5, 110, mn.side === M.side ? 'me' : 'foe');
          triggered = true;
          break;
        }
      }
      if (triggered) continue;
      for (const v of world.vehicles) {
        if (v.hp <= 0) continue;
        if (Math.hypot(v.pos.x - mn.x, v.pos.z - mn.z) < 2.2) {
          scene.remove(mn.m);
          world.mines.splice(i, 1);
          v.hp -= 90;
          explode(V(mn.x, world.terrainY(mn.x, mn.z) + 0.4, mn.z), 6.5, 80, mn.side === M.side ? 'me' : 'foe');
          if (v.hp <= 0) {
            say('Техніку підірвано міною!', 3);
            if (v.driver === 'player') {
              exitVehicle(true);
              hurtPlayer(40, 'Міна');
            }
          }
          break;
        }
      }
    }
  }

  /* ---------- AI & objectives ---------- */
  function pickGoal(b: Bot) {
    if (!M) return { x: 0, z: 0 };
    if (M.def) return b.side === M.side ? { x: POINTS[1].x + b.off.x * 1.6, z: POINTS[1].z + b.off.z * 1.6 } : { x: POINTS[1].x + b.off.x * 0.7, z: POINTS[1].z + b.off.z * 0.7 };
    const list = POINTS.filter((p) => p.owner !== b.side);
    const pool = list.length ? list : POINTS;
    const sorted = pool.slice().sort((a, c) => Math.hypot(a.x - b.pos.x, a.z - b.pos.z) - Math.hypot(c.x - b.pos.x, c.z - b.pos.z));
    const p = sorted[b.role === 2 ? Math.floor(Math.random() * sorted.length) : 0];
    return { x: p.x + b.off.x, z: p.z + b.off.z };
  }

  function updateBot(b: Bot, dt: number) {
    if (!M) return;
    if (b.dead) {
      entities.animateDeath(b, dt);
      const reinforce = !M.def || b.side === M.side;
      if (reinforce) {
        b.respawn -= dt * (M.def ? 0.2 : 1);
        if (b.respawn <= 0) reviveBot(b, M.def ? V(rand(-8, 8), 0, 38 + rand(-4, 4)) : spawnPos(b.side));
      } else if ((b.deadT || 0) > 6) {
        b.g.visible = false;
      }
      return;
    }
    const ally = b.side === M.side;
    b.think -= dt;
    b.cool -= dt;
    b.alert = Math.max(0, (b.alert || 0) - dt);
    if (b.think <= 0) {
      b.think = rand(0.3, 0.55);
      const eye = botEye(b);
      const sight = cfg.time === 'fog' ? 55 : cfg.time === 'dusk' ? 80 : 105;
      const cands: Array<{ e: Bot | typeof P; d: number }> = [];
      for (const e of bots) {
        if (!e.dead && e.side !== b.side) {
          const d = e.pos.distanceTo(b.pos);
          if (d < sight) cands.push({ e, d });
        }
      }
      if (!ally && !P.dead) {
        const d = P.pos.distanceTo(b.pos);
        let max = sight * (P.prone ? 0.4 : P.crouch ? 0.65 : 1);
        if ((M.noise || 0) > 0 || b.alert > 0) max = sight * 1.25;
        if (d < max) cands.push({ e: P, d: d * 0.9 });
      }
      cands.sort((a, c) => a.d - c.d);
      let found: Bot | typeof P | null = null;
      for (const c of cands.slice(0, 5)) {
        const te = c.e === P ? playerEye() : botEye(c.e as Bot);
        if (world.canSee(eye, te)) {
          found = c.e;
          break;
        }
      }
      if (found !== b.target) {
        b.target = found;
        b.react = [1.1, 0.7, 0.45][cfg.diff] + rand(0, 0.4);
        b.burst = 0;
        b.crouch = !!found && Math.random() < 0.45;
      }
      if (!b.goal || Math.hypot(b.goal.x - b.pos.x, b.goal.z - b.pos.z) < 3 || Math.random() < 0.03) b.goal = pickGoal(b);
    }

    let tx: number | null = null;
    let tz: number | null = null;
    let speed = 0;
    if (b.target && b.target.dead) b.target = null;
    if (b.target) {
      const tp = b.target.pos;
      const dx = tp.x - b.pos.x;
      const dz = tp.z - b.pos.z;
      const d = Math.hypot(dx, dz);
      b.yaw = Math.atan2(dx, dz);
      b.react -= dt;
      b.sup = Math.max(0, (b.sup || 0) - dt * 0.5);
      if ((b.sup || 0) > 1) {
        b.crouch = true;
        speed = 0;
      } else if (d > 55 && !b.crouch) {
        tx = tp.x;
        tz = tp.z;
        speed = 1.15;
      }
      if (b.react <= 0 && b.cool <= 0 && (b.sup || 0) < 1.8) {
        if (b.burst <= 0) b.burst = 1 + ((Math.random() * 3) | 0);
        b.rec = 1;
        b.burst--;
        b.cool = b.burst > 0 ? rand(0.11, 0.18) : rand(1.1, 2.2);
        const from = botEye(b);
        const isP = b.target === P;
        const to = isP ? playerEye() : botEye(b.target as Bot);
        to.y -= 0.35;
        if (world.canSee(from, to)) {
          const skill = ally ? 0.7 : [0.35, 0.55, 0.8][cfg.diff];
          let acc = clamp(0.28 - d / 260, 0.03, 0.28) * skill;
          if (isP) {
            acc *= 0.7;
            if (P.prone) acc *= 0.4;
            else if (P.crouch) acc *= 0.6;
            if (P.running) acc *= 0.55;
            if (P.sup > 0.5) acc *= 0.7;
          } else {
            acc *= 0.55;
            if ((b.target as Bot).crouch) acc *= 0.6;
          }
          if (b.crouch) acc *= 1.15;
          const hit = Math.random() < acc;
          if (!hit) to.add(V(rand(-2.2, 2.2), rand(-0.8, 1.2), rand(-2.2, 2.2)));
          const mz = from.add(V(Math.sin(b.yaw) * 0.9, -0.34, Math.cos(b.yaw) * 0.9));
          const dc = b.pos.distanceTo(camera.position);
          if (Math.random() < 0.28) fx.tracer(mz, to, ally ? 0xffe0a0 : 0xffa060);
          fx.smoke(mz, 0xffc060, 0.45, 0.05, null, true);
          gunSound(Math.max(3, dc), 'rifle');
          if (!hit) {
            if (isP) {
              boom(0.25, 0.04, 3200, 0, 'highpass');
              P.sup = Math.min(1, P.sup + 0.35);
              P.shake = Math.min(1, P.shake + 0.25);
              P.pain = Math.min(1, P.pain + 0.05);
            } else if (Math.random() < 0.45) {
              const dir = to.clone().sub(mz).normalize();
              const far = world.rayWorld(mz, dir, 160);
              if (far < 160) fx.impact(mz.clone().addScaledVector(dir, far), 0xab9a74);
            }
          }
          if (hit) {
            const roll = Math.random();
            const zone = roll < 0.12 ? 'head' : roll < 0.7 ? 'torso' : 'limb';
            if (isP) hurtPlayer(rand(18, 30), nameTag(b.side, b.name), zone === 'head', zone, 0.75);
            else hurtBot(b.target as Bot, rand(20, 36), false, b.side, b.name, zone === 'head', zone, 0.75);
          }
        } else {
          b.target = null;
          b.think = 0.3;
        }
      }
    } else if (b.goal) {
      b.crouch = false;
      tx = b.goal.x;
      tz = b.goal.z;
      speed = 2.6;
    }

    let moved = false;
    if (tx !== null && tz !== null) {
      const dx = tx - b.pos.x;
      const dz = tz - b.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 1.5) {
        let a = Math.atan2(dx, dz);
        if (b.swerve > 0) {
          b.swerve -= dt;
          a += (b.swerveDir || 1) * 1.5;
        }
        const ox = b.pos.x;
        const oz = b.pos.z;
        b.pos.x += Math.sin(a) * speed * dt;
        b.pos.z += Math.cos(a) * speed * dt;
        world.collide(b.pos, 0.4, world.terrainY(ox, oz));
        if (Math.hypot(b.pos.x - ox, b.pos.z - oz) < speed * dt * 0.5) {
          b.stuck += dt;
          if (b.stuck > 0.3) {
            b.stuck = 0;
            b.swerve = rand(0.5, 1.4);
            b.swerveDir = Math.random() < 0.5 ? -1 : 1;
          }
        } else {
          b.stuck = Math.max(0, b.stuck - dt);
        }
        if (!b.target) b.yaw = a;
        moved = true;
      }
    }
    b.pos.y = world.terrainY(b.pos.x, b.pos.z);
    b.walk += moved ? dt * speed * 2.3 : 0;
    entities.animateBot(b, dt, moved, speed);
    b.g.position.copy(b.pos);
    b.g.rotation.y = b.yaw;
  }

  function updateObjectives(dt: number) {
    if (!M) return;
    const ids = M.def ? [1] : [0, 1, 2];
    for (const i of ids) {
      const p = POINTS[i];
      let ua = 0;
      let ru = 0;
      const count = (s: Side, pos: THREE.Vector3) => {
        if (Math.hypot(pos.x - p.x, pos.z - p.z) < 15) s === 'ua' ? ua++ : ru++;
      };
      bots.forEach((b) => {
        if (!b.dead) count(b.side, b.pos);
      });
      if (!P.dead) count(M.side, P.pos);
      const diff = clamp(ua - ru, -3, 3);
      const before = p.owner;
      if (diff) p.prog = clamp(p.prog + diff * dt * (M.def ? 0.025 : 0.07), -1, 1);
      if (p.prog >= 1) p.owner = 'ua';
      else if (p.prog <= -1) p.owner = 'ru';
      else if ((p.owner === 'ua' && p.prog <= 0) || (p.owner === 'ru' && p.prog >= 0)) p.owner = null;
      if (p.owner !== before && p.owner) {
        say(p.owner === M.side ? `Точку ${p.n} захоплено! Підійдіть до флагштока й підніміть прапор` : `${FACTION[p.owner].label}: точка ${p.n} «${p.name}» захоплена`, 4);
      }
      if (p.owner !== before) p.rewarded = false;
      flagLogic(p, dt);
      if (p.el) {
        p.el.style.borderColor = p.owner ? FACTION[p.owner].css : '#aaa';
        const bar = p.el.lastChild as HTMLElement;
        bar.style.width = Math.abs(p.prog) * 100 + '%';
        bar.style.background = FACTION[p.prog > 0 ? 'ua' : 'ru'].css;
      }
    }
    if (M.def) {
      if (POINTS[1].owner === M.foe) return endMatch(false, 'Противник захопив точку Б.');
      const alive = bots.filter((b) => b.side === M!.foe && !b.dead).length;
      if (M.waveLeft === 0 && alive === 0) {
        if (M.wave > 0 && !M.waiting) {
          M.waiting = true;
          M.waveWait = 12;
          if (M.wave >= 5) return endMatch(true, "Усі п'ять хвиль відбито.");
          say('Хвилю відбито. Боєзапас поповнено', 4);
          const w = WEAPONS[cfg.cls];
          P.res = w.res;
          P.drones = 2;
          P.fpv = 3;
          P.bandages = 3;
          P.nades = cfg.cls === 'rifle' ? 2 : 1;
        }
        M.waveWait -= dt;
        if (M.waveWait <= 0) {
          M.wave++;
          M.waiting = false;
          M.waveLeft = 6 + M.wave * 3;
          M.spawnT = 0;
          say(`Хвиля ${M.wave} з 5`, 3);
          for (let k = bots.length - 1; k >= 0; k--) {
            if (bots[k].side === M.foe) {
              scene.remove(bots[k].g);
              bots.splice(k, 1);
            }
          }
        }
      }
      if (M.waveLeft > 0) {
        M.spawnT = (M.spawnT || 0) - dt;
        if (M.spawnT <= 0) {
          M.spawnT = 1.4;
          M.waveLeft--;
          const flank = [[0, -100], [-75, -70], [75, -65]][M.waveLeft % 3];
          const b = addBot(M.foe, M.waveLeft);
          b.role = 0;
          reviveBot(b, V(flank[0] + rand(-8, 8), 0, (M.side === 'ua' ? 1 : -1) * flank[1] + rand(-8, 8)));
        }
      }
      const left = alive + M.waveLeft;
      $('score').textContent = left ? `Хвиля ${M.wave}/5 · ворогів ${left} · виходів ${M.lives}` : `Підготовка: ${Math.ceil(Math.max(0, M.waveWait))} с`;
    } else {
      M.tick += dt;
      if (M.tick >= 8) {
        M.tick = 0;
        const u = POINTS.filter((p) => p.owner === 'ua').length;
        const r = POINTS.filter((p) => p.owner === 'ru').length;
        if (u > r) M.tickets.ru -= Math.max(1, u - r);
        else if (r > u) M.tickets.ua -= Math.max(1, r - u);
      }
      const mins = Math.floor((performance.now() - M.matchStart) / 60000);
      const secs = Math.floor(((performance.now() - M.matchStart) % 60000) / 1000);
      $('score').innerHTML = `${nameTag('ua', 'ЗСУ ' + Math.max(0, M.tickets.ua))} : ${nameTag('ru', Math.max(0, M.tickets.ru) + ' ЗС РФ')} · ${mins}:${String(secs).padStart(2, '0')}`;
      if (M.tickets[M.foe] <= 0) endMatch(true, 'У противника закінчилися резерви.');
      else if (M.tickets[M.side] <= 0) endMatch(false, 'У вашої сторони закінчилися резерви.');
    }
  }

  let ambientT = 8;
  function updateAmbient(dt: number) {
    if (!M || state === 'end') return;
    ambientT -= dt;
    if (ambientT > 0) return;
    ambientT = rand(5, 11);
    const x = rand(-HALF * 0.7, HALF * 0.7);
    const z = rand(-HALF * 0.7, HALF * 0.7);
    const d = Math.hypot(x - camera.position.x, z - camera.position.z);
    const vol = clamp(2.6 / (6 + d * 0.012), 0.1, 0.6);
    boom(vol, 0.35, 120 + rand(0, 80));
    boom(vol * 0.6, 0.8, 60, 0.05);
    thump(40 + rand(0, 30), vol * 0.5, 0.5, 0.02);
    if (d < 180) {
      const at = V(x, world.terrainY(x, z) + 0.5, z);
      fx.smoke(at, 0x555550, 2.5 + rand(0, 2), 2.5, V(0, 2, 0));
      for (let i = 0; i < 4; i++) fx.puff(at, 0x3a3020, 0.2, 1.2, V(rand(-3, 3), rand(2, 6), rand(-3, 3)), 8);
      if (d < 50) {
        P.shake = Math.min(1.5, P.shake + 0.25);
        P.sup = Math.min(1, P.sup + 0.15);
      }
    }
  }

  /* ---------- player update & camera ---------- */
  function updatePlayer(dt: number) {
    const w = WEAPONS[cfg.cls];
    P.cool -= dt;
    P.safe = Math.max(0, P.safe - dt);
    if (P.rel > 0) {
      P.rel -= dt;
      if (P.rel <= 0) {
        const n = Math.min(w.mag - P.mag, P.res);
        P.mag += n;
        P.res -= n;
      }
    }
    if (P.bleed > 0 && !P.dead) {
      P.hp -= P.bleed * 3.5 * dt;
      P.bleed = Math.max(0, P.bleed - dt * 0.02);
      P.hurtT = Math.max(P.hurtT, 0.3);
      if (P.hp <= 0) playerDown('Кровотеча');
    }
    P.pain = Math.max(0, P.pain - dt * 0.04);
    if (P.heal > 0) {
      P.heal -= dt;
      if (P.heal <= 0) {
        P.heal = 0;
        P.bandages--;
        P.hp = Math.min(100, P.hp + 45);
        P.bleed = Math.max(0, P.bleed - 0.7);
        P.pain = Math.max(0, P.pain - 0.4);
        if (P.fracture && Math.random() < 0.6) {
          P.fracture = false;
          say('Шину зафіксовано', 2);
        } else {
          say('Кровотечу зупинено', 2);
        }
      }
    }
    if (D) {
      P.running = false;
      P.holding = false;
      P.st = clamp(P.st + 9 * dt, 0, 100);
      P.eye += (1.1 - P.eye) * Math.min(1, dt * 7);
      return;
    }
    let f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) - joy.y;
    let s = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + joy.x;
    const len = Math.hypot(f, s);
    if (len > 1) {
      f /= len;
      s /= len;
    }
    const wantRun = (keys.ShiftLeft || keys.ShiftRight || joy.y < -0.92) && f > 0.5 && !aiming && !P.crouch && !P.prone && !P.fracture && P.heal <= 0;
    if (P.st <= 3) P.tired = true;
    if (P.st > 18) P.tired = false;
    P.running = wantRun && !P.tired;
    P.holding = aiming && (keys.ShiftLeft || keys.ShiftRight) && !P.tired && P.st > 5;
    P.st = clamp(P.st + (P.running ? -12 : P.holding ? -10 : len > 0.1 ? -1.2 : 16) * dt, 0, 100);
    let sp = P.running ? 5.4 : P.prone ? 0.75 : P.crouch ? 1.45 : 3.15;
    if (aiming) sp *= 0.5;
    if (P.heal > 0) sp *= 0.25;
    if (cfg.cls === 'mg') sp *= 0.82;
    if (P.fracture) sp *= 0.55;
    if (P.bleed > 0.4) sp *= 0.85;
    if (P.st < 15) sp *= 0.7;
    const sy = Math.sin(P.yaw);
    const cy = Math.cos(P.yaw);
    P.pos.x += (-sy * f + cy * s) * sp * dt;
    P.pos.z += (-cy * f - sy * s) * sp * dt;
    world.collide(P.pos, 0.4, P.pos.y);

    let floor = world.groundH(P.pos.x, P.pos.z);
    for (const b of world.boxes) {
      if (P.pos.x > b.x0 - 0.25 && P.pos.x < b.x1 + 0.25 && P.pos.z > b.z0 - 0.25 && P.pos.z < b.z1 + 0.25) {
        if (P.pos.y >= b.y1 - 0.45 && b.y1 > floor) floor = b.y1;
      }
    }
    P.vy -= 22 * dt;
    P.vy = Math.max(P.vy, -28);
    P.pos.y += P.vy * dt;
    const feet = P.pos.y;
    if (feet <= floor + 0.05 || (P.vy <= 0 && feet - floor < 0.55)) {
      P.pos.y = floor;
      P.vy = 0;
      P.ground = true;
    } else {
      P.ground = false;
    }
    if (P.pos.y < floor - 1.5) {
      P.pos.y = floor;
      P.vy = 0;
      P.ground = true;
    }
    P.eye += ((P.prone ? 0.5 : P.crouch ? 1.1 : 1.65) - P.eye) * Math.min(1, dt * 7);
    const stepWas = Math.floor(P.bob / Math.PI);
    if (len > 0.1 && P.ground) P.bob += dt * sp * 1.9;
    if (Math.floor(P.bob / Math.PI) !== stepWas) boom(P.running ? 0.16 : P.prone ? 0.04 : 0.08, 0.09, P.running ? 700 : 450);
    P.semiNow = P.semi || cfg.cls === 'sniper' || cfg.cls === 'barrett' || cfg.cls === 'shotgun' || cfg.cls === 'rpg';
    if (firing && !P.running && ((w.auto && !P.semi) || !triggerUsed)) {
      triggerUsed = true;
      shoot();
    }
    P.pitch = clamp(P.pitch, -1.45, 1.45);
  }

  let breathT = 0;
  function updateCamera(dt: number) {
    const w = WEAPONS[cfg.cls];
    breathT += dt;

    if (vehTrans) {
      vehTrans.t += dt;
      const u = clamp(vehTrans.t / vehTrans.dur, 0, 1);
      const tr = vehTrans;
      const v = tr.v;
      const smooth = (x: number) => x * x * (3 - 2 * x);
      gun.visible = false;
      $('scope').hidden = true;

      if (v.type === 'btr' || v.type === 'tank') {
        const poses = vehMgr.getEntryPoses(v);
        const hullPos = poses.hullPos;
        const hatchPos = poses.hatchPos;
        const vehQuat = poses.vehQuat;
        const hullLookQuat = vehQuat.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.24, -0.45, -0.04, 'YXZ')));
        const hatchDownQuat = vehQuat.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.62, 0, 0, 'YXZ')));
        const hatchUpQuat = vehQuat.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.42, 0.18, 0, 'YXZ')));

        if (tr.mode === 'enter') {
          tr.endPos.copy(poses.seatPos);
          tr.endQuat.copy(poses.seatQuat);

          // BTR overhead hatch flips open early (0..0.28), stays open while climbing over and dropping down, slams shut overhead (0.78..0.98)
          const hatchOpen = u < 0.28 ? u / 0.28 : u < 0.78 ? 1 : 1 - (u - 0.78) / 0.2;
          vehMgr.setDoorOpen(v, hatchOpen);
          const inside = u >= 0.56;
          vehMgr.showInteriorForEntry(v, inside);

          if (u < 0.34) {
            // Stage 1: Climb from ground onto front-left BTR armor deck
            const p = smooth(u / 0.34);
            camera.position.lerpVectors(tr.startPos, hullPos, p);
            camera.position.y += Math.sin(p * Math.PI) * 0.16;
            camera.quaternion.copy(tr.startQuat).slerp(hullLookQuat, p);
            if (u >= 0.24 && !tr.stepped) {
              tr.stepped = true;
              boom(0.18, 0.06, 210); // Boot clank on steel armor
            }
          } else if (u < 0.56) {
            // Stage 2: Step up onto roof over open driver hatch, looking down into hatch well
            const p = smooth((u - 0.34) / 0.22);
            camera.position.lerpVectors(hullPos, hatchPos, p);
            camera.position.y += Math.sin(p * Math.PI) * 0.08;
            camera.quaternion.copy(hullLookQuat).slerp(hatchDownQuat, p);
          } else if (u < 0.88) {
            // Stage 3: Drop vertically down through the open roof hatch into driver's seat
            const p = smooth((u - 0.56) / 0.32);
            camera.position.lerpVectors(hatchPos, tr.endPos, p);
            camera.quaternion.copy(hatchDownQuat).slerp(tr.endQuat, p);
          } else {
            // Stage 4: Seated inside while heavy armored hatch slams down overhead
            camera.position.copy(tr.endPos);
            camera.quaternion.copy(tr.endQuat);
          }

          if (u >= 0.88 && !tr.bounced) {
            tr.bounced = true;
            vehMgr.triggerSeatBounce(v, 1.15);
            boom(0.32, 0.12, 115); // Heavy steel hatch slam
            beep(145, 0.05, 0.07); // Hatch lock latch
            thump(56, 0.22, 0.2, 0.09); // Diesel engine crank
          }

          P.pos.set(v.pos.x, v.pos.y + 1.2, v.pos.z);
          P.ground = true;
          P.vy = 0;
          camera.updateMatrixWorld();

          if (u >= 1) {
            vehMgr.setDoorOpen(v, 0);
            vehTrans = null;
          }
          return;
        } else {
          // BTR Exit: unlatch & flip overhead hatch open -> climb UP out of hatch -> step across hull -> hop down to ground
          const hatchOpen = u < 0.24 ? u / 0.24 : u < 0.68 ? 1 : 1 - (u - 0.68) / 0.28;
          const showInt = u < 0.50;
          vehMgr.showInteriorForEntry(v, showInt);
          vehMgr.setDoorOpen(v, hatchOpen);

          if (u < 0.18) {
            const p = smooth(u / 0.18);
            camera.position.copy(tr.startPos);
            camera.position.y += p * 0.10;
            camera.quaternion.copy(tr.startQuat).slerp(hatchUpQuat, p);
          } else if (u < 0.50) {
            const p = smooth((u - 0.18) / 0.32);
            const risePos = tr.startPos.clone();
            risePos.y += 0.10;
            camera.position.lerpVectors(risePos, hatchPos, p);
            camera.quaternion.copy(hatchUpQuat).slerp(hullLookQuat, p);
          } else if (u < 0.74) {
            const p = smooth((u - 0.50) / 0.24);
            const midOutQuat = hullLookQuat.clone().slerp(tr.endQuat, 0.55);
            camera.position.lerpVectors(hatchPos, hullPos, p);
            camera.position.y += Math.sin(p * Math.PI) * 0.06;
            camera.quaternion.copy(hullLookQuat).slerp(midOutQuat, p);
          } else {
            const p = smooth((u - 0.74) / 0.26);
            const midOutQuat = hullLookQuat.clone().slerp(tr.endQuat, 0.55);
            camera.position.lerpVectors(hullPos, tr.endPos, p);
            camera.position.y += Math.sin(p * Math.PI) * 0.14;
            camera.quaternion.copy(midOutQuat).slerp(tr.endQuat, p);
          }

          if (u >= 0.90 && !tr.bounced) {
            tr.bounced = true;
            boom(0.24, 0.09, 150); // Boots hitting ground + hatch clank
          }

          camera.updateMatrixWorld();
          if (u >= 1) {
            vehMgr.setDoorOpen(v, 0);
            vehMgr.hideVehicleCockpit();
            vehTrans = null;
          }
          return;
        }
      }

      if (tr.mode === 'enter') {
        // Refresh seat pose in case vehicle suspension settled
        const poses = vehMgr.getEntryPoses(v);
        tr.endPos.copy(poses.seatPos);
        tr.endQuat.copy(poses.seatQuat);

        // Door opens fast (0..0.32), stays open while climbing in, then slams shut (0.58..0.92)
        const doorOpen = u < 0.32 ? u / 0.32 : u < 0.58 ? 1 : 1 - (u - 0.58) / 0.34;
        vehMgr.setDoorOpen(v, doorOpen);
        const inside = u >= 0.42;
        vehMgr.showInteriorForEntry(v, inside);

        // 2-stage smooth Bezier-like path: standing eye -> doorway duck -> driver seat
        const doorLook = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.12, v.yaw - 0.55, -0.06, 'YXZ'));
        if (u < 0.42) {
          const p = smooth(u / 0.42);
          camera.position.lerpVectors(tr.startPos, poses.doorPos, p);
          camera.position.y -= Math.sin(p * Math.PI) * 0.14;
          camera.quaternion.copy(tr.startQuat).slerp(doorLook, p);
        } else {
          const p = smooth((u - 0.42) / 0.58);
          camera.position.lerpVectors(poses.doorPos, tr.endPos, p);
          // Slight duck as head clears the roof frame, then settle into seat cushion
          camera.position.y -= Math.sin(p * Math.PI) * 0.18;
          camera.quaternion.copy(doorLook).slerp(tr.endQuat, p);
        }

        if (u >= 0.84 && !tr.bounced) {
          tr.bounced = true;
          vehMgr.triggerSeatBounce(v, 1);
          boom(0.26, 0.11, 145); // Heavy car door slam thud
          thump(72, 0.18, 0.16, 0.08); // Engine start crank rumble
        }

        P.pos.set(v.pos.x, v.pos.y + 1.2, v.pos.z);
        P.ground = true;
        P.vy = 0;
        camera.updateMatrixWorld();

        if (u >= 1) {
          vehMgr.setDoorOpen(v, 0);
          vehTrans = null;
        }
        return;
      } else {
        // Exit transition: open door, step out to side, stand up, shut door
        const poses = vehMgr.getEntryPoses(v);
        const doorOpen = u < 0.35 ? u / 0.35 : u < 0.65 ? 1 : 1 - (u - 0.65) / 0.35;
        const showInt = u < 0.46;
        vehMgr.showInteriorForEntry(v, showInt);
        vehMgr.setDoorOpen(v, doorOpen);
        if (u < 0.46) {
          const p = smooth(u / 0.46);
          camera.position.lerpVectors(tr.startPos, poses.doorPos, p);
          camera.position.y -= Math.sin(p * Math.PI) * 0.14;
          camera.quaternion.copy(tr.startQuat).slerp(tr.endQuat, p * 0.5);
        } else {
          const p = smooth((u - 0.46) / 0.54);
          camera.position.lerpVectors(poses.doorPos, tr.endPos, p);
          camera.quaternion.copy(tr.startQuat).slerp(tr.endQuat, 0.5 + p * 0.5);
        }
        camera.updateMatrixWorld();
        if (u >= 1) {
          vehMgr.setDoorOpen(v, 0);
          vehMgr.hideVehicleCockpit();
          vehTrans = null;
        }
        return;
      }
    }

    if (inVehicle) {
      gun.visible = false;
      $('scope').hidden = true;
      const throttle = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) - joy.y;
      const steer = clamp((keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + joy.x, -1, 1);
      const handbrake = Boolean(keys.Space);
      vehMgr.updateVehicleCamera(inVehicle, camera, P.yaw, P.pitch, throttle, steer, handbrake, breathT, cfg.time, dt);
      P.pos.set(inVehicle.pos.x, inVehicle.pos.y + 1.2, inVehicle.pos.z);
      P.ground = true;
      P.vy = 0;
      camera.updateMatrixWorld();
      return;
    }

    vehMgr.hideVehicleCockpit();

    const bob = Math.sin(P.bob * 2) * (aiming ? 0.008 : P.running ? 0.06 : 0.032);
    if (state === 'play') updateRecoil(dt);
    P.shake = Math.max(0, P.shake - dt * 3.5);
    P.sup = Math.max(0, P.sup - dt * 0.55);
    let sway = (aiming ? 0.0022 : 0.0012) * (P.prone ? 0.3 : P.crouch ? 0.65 : 1) * (1 + (100 - P.st) / 60 + P.sup * 2 + (P.hp < 50 ? 1 : 0));
    if (P.holding) sway *= 0.18;
    const sx = Math.sin(breathT * 0.9) * sway * 1.4;
    const sy = Math.sin(breathT * 1.8) * sway;
    const sh = P.shake * 0.006;
    camera.position.set(P.pos.x, P.pos.y + P.eye + bob, P.pos.z);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(
      P.pitch + sy + R.punch.x * 0.22 + rand(-sh, sh),
      P.yaw + sx + rand(-sh, sh),
      Math.sin(P.bob) * (P.running ? 0.012 : 0.004) + R.rz.x * 0.16
    );
    const fov = aiming ? w.zoom : P.running ? 78 : 72;
    if (Math.abs(camera.fov - fov) > 0.1) {
      camera.fov += (fov - camera.fov) * Math.min(1, dt * 12);
      camera.updateProjectionMatrix();
    }
    const scoped = aiming && (cfg.cls === 'sniper' || cfg.cls === 'barrett') && P.rel <= 0;
    $('scope').hidden = !scoped;
    gun.visible = !scoped && state === 'play';
    const k = Math.min(1, dt * 13);
    const ads = aiming && P.rel <= 0 && P.heal <= 0 && !P.running;
    const tx = ads ? 0 : 0.17;
    const ty = ads ? -SL : P.rel > 0 || P.heal > 0 ? -0.38 : -0.19;
    const tz = ads ? -0.36 : -0.42;
    gun.position.x += (tx + (ads ? 0 : Math.cos(P.bob) * 0.012) - gun.position.x) * k;
    gun.position.y += (ty + (ads ? 0 : Math.abs(Math.sin(P.bob)) * 0.012) - gun.position.y) * k;
    const am = ads ? 0.55 : 1;
    const zk = Math.min(0.085, Math.max(-0.02, R.z.x * 0.9));
    P.gz = P.gz === undefined ? tz : P.gz + (tz - P.gz) * k;
    gun.position.z = P.gz + zk * (ads ? 0.75 : 1);
    boltM.position.z = -0.07 + (WEAPONS[cfg.cls].rate - P.cool < 0.045 && P.cool > 0 ? 0.055 : 0);
    const rx = P.rel > 0 ? -0.55 : P.running ? -0.25 : 0;
    const ry = P.running ? 0.7 : 0;
    const rz = P.rel > 0 ? 0.5 : 0;
    P.px += (rx - P.px) * k;
    P.py += (ry - P.py) * k;
    P.pz += (rz - P.pz) * k;
    gun.rotation.set(P.px + R.rx.x * am, P.py + R.ry.x * am, P.pz + R.rz.x * am * 0.8);
    if (D && D.stage === 'fly') {
      camera.position.set(D.pos.x, D.pos.y - 0.18, D.pos.z);
      camera.rotation.set(
        D.pitch + rand(-0.0015, 0.0015),
        D.yaw,
        -D.vel.x * Math.cos(D.yaw) * 0.004 + D.vel.z * Math.sin(D.yaw) * 0.004
      );
      const dfov = D.type === 'fpv' ? 96 : 78;
      if (D.type === 'fpv') camera.rotation.z *= 3;
      if (camera.fov !== dfov) {
        camera.fov = dfov;
        camera.updateProjectionMatrix();
      }
      $('scope').hidden = true;
    }
    if (D) {
      gun.visible = false;
      D.dr.g.visible = D.stage !== 'fly';
    }
    camera.updateMatrixWorld();
  }

  /* ---------- HUD & minimap ---------- */
  const mini = $<HTMLCanvasElement>('mini').getContext('2d')!;
  function drawMap() {
    if (!M) return;
    const S = 560;
    const sc = S / (HALF * 2);
    const X = (x: number) => (x + HALF) * sc;
    mini.clearRect(0, 0, S, S);
    mini.fillStyle = '#2c351fdd';
    mini.fillRect(0, 0, S, S);
    mini.fillStyle = '#8a8a74';
    for (const b of world.boxes) mini.fillRect(X(b.x0), X(b.z0), Math.max(2, (b.x1 - b.x0) * sc), Math.max(2, (b.z1 - b.z0) * sc));
    mini.font = '600 30px sans-serif';
    mini.textAlign = 'center';
    mini.textBaseline = 'middle';
    POINTS.forEach((p, i) => {
      if (M!.def && i !== 1) return;
      mini.strokeStyle = p.owner ? FACTION[p.owner].css : '#ddd';
      mini.lineWidth = 5;
      mini.beginPath();
      mini.arc(X(p.x), X(p.z), 15 * sc, 0, 7);
      mini.stroke();
      mini.fillStyle = '#fff';
      mini.fillText(p.n, X(p.x), X(p.z));
    });
    for (const b of bots) {
      if (b.dead || (b.side !== M.side && !b.marked)) continue;
      mini.fillStyle = FACTION[b.side].css;
      mini.beginPath();
      mini.arc(X(b.pos.x), X(b.pos.z), 7, 0, 7);
      mini.fill();
    }
    for (const v of world.vehicles) {
      if (v.hp <= 0) continue;
      mini.fillStyle = '#d8b45a';
      mini.fillRect(X(v.pos.x) - 5, X(v.pos.z) - 5, 10, 10);
    }
    if (D) {
      mini.fillStyle = '#ffd24a';
      mini.fillRect(X(D.pos.x) - 6, X(D.pos.z) - 6, 12, 12);
    }
    const lookYaw = inVehicle ? inVehicle.yaw + P.yaw : P.yaw;
    mini.save();
    mini.translate(X(P.pos.x), X(P.pos.z));
    mini.rotate(-lookYaw);
    mini.fillStyle = '#fff';
    mini.beginPath();
    mini.moveTo(0, -16);
    mini.lineTo(10, 11);
    mini.lineTo(-10, 11);
    mini.fill();
    mini.restore();
  }

  let mapT = 0;
  function updateHud(dt: number) {
    $('hpT').textContent = String(Math.max(0, Math.ceil(P.hp)));
    $('hpB').style.width = clamp(P.hp, 0, 100) + '%';
    $('hpB').style.background = P.hp < 35 ? 'var(--ru)' : 'var(--ok)';
    $('stB').style.width = P.st + '%';
    $('items').textContent = `Бинти ${P.bandages} · Гранати ${P.nades} · Міни ${P.mines || 0}`;
    if (inVehicle) {
      const kmh = Math.round(Math.abs(inVehicle.driveSpeed) * 3.6);
      $('mag').textContent = `${kmh}`;
      $('res').textContent = 'км/год';
    } else {
      $('mag').textContent = P.rel > 0 ? '…' : String(P.mag);
      $('res').textContent = `магазинів: ${Math.ceil(P.res / WEAPONS[cfg.cls].mag)}`;
    }
    let stanceTxt = inVehicle
      ? inVehicle.type === 'tank'
        ? `Танк · 125мм: ${(inVehicle.cannonCool || 0) > 0 ? (inVehicle.cannonCool || 0).toFixed(1) + 'с' : 'ГОТОВИЙ'}`
        : `У техніці (${inVehicle.type.toUpperCase()})`
      : `${P.prone ? 'Лежачи' : P.crouch ? 'Присівши' : 'Стоячи'} · ${P.semiNow ? 'одиночний' : 'авто'}`;
    if (P.bleed > 0.15) stanceTxt += ' · КРОВОТЕЧА';
    if (P.fracture) stanceTxt += ' · ТРАВМА';
    if (P.pain > 0.5) stanceTxt += ' · БІЛЬ';
    $('stance').textContent = stanceTxt;
    const activeYaw = inVehicle ? inVehicle.yaw + P.yaw : P.yaw;
    const deg = Math.round((((-activeYaw * 180) / Math.PI) % 360 + 360) % 360);
    const dirs = ['Пн', 'Пн-Сх', 'Сх', 'Пд-Сх', 'Пд', 'Пд-Зх', 'Зх', 'Пн-Зх'];
    $('compass').textContent = `${dirs[Math.round(deg / 45) % 8]} ${String(deg).padStart(3, '0')}°`;
    P.hurtT = Math.max(0, P.hurtT - dt);
    $('hurt').style.opacity = String(Math.max(P.hurtT, P.hp < 35 ? 0.4 : 0));
    $('dim').style.opacity = String(P.sup * 0.75);
    msgT -= dt;
    if (msgT <= 0) $('msg').textContent = !inVehicle && P.mag === 0 && P.rel <= 0 ? (P.res ? 'Перезарядіть (R)' : 'Набої закінчилися') : '';
    mapT -= dt;
    if (bigMap && mapT <= 0) {
      mapT = 0.12;
      drawMap();
    }
  }

  /* ---------- start & spawn ---------- */
  function spawnPlayer(where: string) {
    if (!M) return;
    const side = M.side;
    const w = WEAPONS[cfg.cls];
    let x: number;
    let z: number;
    let lookTarget: { x: number; z: number };
    if (where === 'base') {
      const b = BASES[side];
      x = b.x + rand(-3, 3);
      z = b.z + (side === 'ua' ? -6 : 6);
      lookTarget = POINTS[1];
    } else {
      const p = POINTS[+where.slice(5)];
      x = p.x + rand(-4, 4);
      z = p.z + (side === 'ua' ? 9 : -9);
      lookTarget = M.def ? BASES[M.foe] : p;
    }
    P.pos.set(x, world.groundH(x, z), z);
    world.collide(P.pos, 0.4, P.pos.y);
    P.pos.y = world.groundH(P.pos.x, P.pos.z);
    P.yaw = Math.atan2(-(lookTarget.x - x), -(lookTarget.z - z));
    P.pitch = 0;
    Object.assign(P, {
      hp: 100,
      st: 100,
      dead: false,
      mag: w.mag,
      res: w.res,
      cool: 0,
      rel: 0,
      heal: 0,
      drones: 2,
      fpv: 3,
      bandages: 3,
      nades: cfg.cls === 'rifle' ? 2 : 1,
      mines: 4,
      crouch: false,
      prone: false,
      eye: 1.65,
      vy: 0,
      px: 0,
      py: 0,
      pz: 0,
      shake: 0,
      sup: 0,
      semi: false,
      breath: 1,
      safe: 3,
      bleed: 0,
      pain: 0,
      fracture: false,
      ground: true,
    });
    resetRecoil();
    $('wname').textContent = FACTION[side].guns[cfg.cls];
    state = 'play';
    show(null);
    lockPointer();
  }

  function startMatch() {
    initAudio();
    buildAll(cfg.dir);
    setSky();
    fx.clearFx();
    clearAir();
    spawnPlanes();
    ambientT = rand(4, 10);
    bots.forEach((b) => scene.remove(b.g));
    bots = [];
    grenades.forEach((g) => scene.remove(g.m));
    grenades = [];
    $('feed').innerHTML = '';
    entities.clearModelCache();
    world.mines.forEach((m) => scene.remove(m.m));
    world.mines.length = 0;
    inVehicle = null;
    vehMgr.hideVehicleCockpit();

    const side = cfg.side;
    const foe: Side = side === 'ua' ? 'ru' : 'ua';
    const def = cfg.mode === 'defense';
    M = {
      side,
      foe,
      def,
      tickets: { ua: 420, ru: 420 },
      kills: 0,
      deaths: 0,
      tick: 0,
      wave: 0,
      waveLeft: 0,
      waveWait: 18,
      lives: 8,
      droneT: [40, 28, 20][cfg.diff],
      time: 0,
      prepDone: true,
      matchStart: performance.now(),
    };
    POINTS.forEach((p) => {
      p.owner = null;
      p.prog = 0;
    });
    if (def) {
      POINTS[1].owner = side;
      POINTS[1].prog = side === 'ua' ? 1 : -1;
      for (let i = 0; i < 5; i++) {
        const b = addBot(side, i);
        reviveBot(b, V(POINTS[1].x + rand(-10, 10), 0, POINTS[1].z + rand(-10, 10)));
      }
    } else {
      for (let i = 0; i < 8; i++) reviveBot(addBot(side, i), spawnPos(side));
      for (let i = 0; i < 10; i++) reviveBot(addBot(foe, i), spawnPos(foe));
      bots.forEach((b, i) => (b.role = i % 3));
    }
    rebuildGun(side, cfg.cls);
    resetRecoil();
    bigMap = false;
    $('mini').hidden = true;
    $('hud').hidden = false;
    $('touch').hidden = !isTouch;
    $('flags').innerHTML = '';
    POINTS.forEach((p, i) => {
      p.el = null;
      if (def && i !== 1) return;
      const d = document.createElement('div');
      d.className = 'flag';
      d.innerHTML = p.n + '<i></i>';
      $('flags').appendChild(d);
      p.el = d;
    });
    closeDrone();
    marks.forEach((k) => scene.remove(k.s));
    marks.length = 0;
    POINTS.forEach((p) => {
      p.flag = null;
      p.raise = 0;
      p.rewarded = false;
      if (p.cloth) p.cloth.visible = false;
    });
    if (def) {
      setFlag(POINTS[1], side);
      POINTS[1].raise = 0.05;
    }
    spawnPlayer(def ? 'point1' : 'base');
    say(`${world.MAP.label}. Бій почався! База — арсенал, казарма, медпункт, техніка.`, 5);
  }

  /* ---------- input listeners ---------- */
  const look = (dx: number, dy: number, k: number) => {
    const z = camera.fov / 72;
    if (D && D.stage === 'fly') {
      D.yaw -= dx * k;
      D.pitch = clamp(D.pitch - dy * k, -1.5, 0.7);
      return;
    }
    if (dy > 0) R.climb = Math.max(0, R.climb - dy * k * z);
    if (vehTrans) return;
    if (inVehicle) {
      // Head/turret look inside cabin or tank: moving mouse left turns left (+P.yaw)
      P.yaw = inVehicle.type === 'tank' ? P.yaw - dx * k * z : clamp(P.yaw - dx * k * z, -2.85, 2.85);
      P.pitch = clamp(P.pitch - dy * k * z, -1.25, 0.95);
      return;
    }
    P.yaw -= dx * k * z;
    P.pitch = clamp(P.pitch - dy * k * z, -1.45, 1.45);
  };

  function pauseGame() {
    if (state !== 'play') return;
    const ac = getAudioContext();
    if (ac) ac.suspend();
    state = 'pause';
    release();
    show('pause');
  }

  root.querySelectorAll<HTMLElement>('[data-g]').forEach((g) =>
    g.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      [...g.children].forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
      const grp = g.dataset.g as keyof GameConfig;
      const val = b.dataset.v || '';
      if (grp === 'diff') cfg.diff = +val;
      else if (grp === 'dir') cfg.dir = val as DirKey;
      else if (grp === 'side') cfg.side = val as Side;
      else if (grp === 'mode') cfg.mode = val as ModeKey;
      else if (grp === 'cls') cfg.cls = val as ClsKey;
      else if (grp === 'time') cfg.time = val as TimeKey;
      if (grp === 'time' && state === 'menu') setSky();
      if (grp === 'dir' && state === 'menu') buildAll(cfg.dir);
    })
  );

  const onKeyDown = (e: KeyboardEvent) => {
    if (state === 'pause' && e.code === 'KeyP') {
      $('resume').click();
      return;
    }
    if (state !== 'play') return;
    if (['Space', 'ShiftLeft', 'KeyC', 'KeyZ', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) e.preventDefault();
    keys[e.code] = true;
    if (e.repeat) return;
    if (e.code === 'KeyX') droneKey('recon');
    if (e.code === 'KeyV') droneKey('fpv');
    if (e.code === 'KeyF' || e.code === 'KeyE') {
      if (inVehicle) {
        exitVehicle();
        return;
      }
      if (e.code === 'KeyE') {
        tryEnterVehicle();
        return;
      }
      if (e.code === 'KeyF') {
        launchDrone();
        return;
      }
    }
    if (e.code === 'KeyR') {
      if (inVehicle) {
        P.yaw = 0;
        P.pitch = -0.04;
      } else {
        reload();
      }
    }
    if (e.code === 'KeyH') {
      if (atBase()) restockAtBase();
      else useBandage();
    }
    if (e.code === 'KeyG') throwNade();
    if (e.code === 'KeyN') placeMine();
    if (e.code === 'Digit1' || e.code === 'Numpad1') changeClassAtBase('rifle');
    if (e.code === 'Digit2' || e.code === 'Numpad2') changeClassAtBase('ak');
    if (e.code === 'Digit3' || e.code === 'Numpad3') changeClassAtBase('smg');
    if (e.code === 'Digit4' || e.code === 'Numpad4') changeClassAtBase('shotgun');
    if (e.code === 'Digit5' || e.code === 'Numpad5') changeClassAtBase('mg');
    if (e.code === 'Digit6' || e.code === 'Numpad6') changeClassAtBase('sniper');
    if (e.code === 'Digit7' || e.code === 'Numpad7') changeClassAtBase('barrett');
    if (e.code === 'Digit8' || e.code === 'Numpad8') changeClassAtBase('rpg');
    if (e.code === 'KeyC' && !D) {
      if (inVehicle) {
        const tp = vehMgr.toggleThirdPerson();
        say(tp ? 'Камера: вид ззовні (миша обертає камеру)' : 'Камера: в кабіні (миша повертає голову)', 2);
      } else {
        P.crouch = !P.crouch;
        P.prone = false;
      }
    }
    if (e.code === 'KeyZ' && !D && !inVehicle) {
      P.prone = !P.prone;
      P.crouch = false;
    }
    if (e.code === 'KeyB') {
      if (atBase()) restockAtBase();
      else if (cfg.cls !== 'sniper' && cfg.cls !== 'barrett' && cfg.cls !== 'shotgun' && cfg.cls !== 'rpg') {
        P.semi = !P.semi;
        boom(0.1, 0.03, 4000);
      }
    }
    if (e.code === 'KeyM') toggleMap();
    if (e.code === 'Space' && !inVehicle && P.ground && !D) {
      if (P.crouch || P.prone) {
        P.crouch = P.prone = false;
      } else if (P.st > 10) {
        P.vy = 6.2;
        P.st -= 10;
        P.ground = false;
      }
    }
    if (e.code === 'KeyP' || e.code === 'Escape') pauseGame();
  };

  const onKeyUp = (e: KeyboardEvent) => {
    keys[e.code] = false;
  };

  const onMouseDown = (e: MouseEvent) => {
    if (state !== 'play' || isTouch) return;
    if (!document.pointerLockElement) lockPointer();
    if (e.button === 0) {
      firing = true;
      triggerUsed = false;
    }
    if (e.button === 2) aiming = true;
  };
  const onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) firing = false;
    if (e.button === 2) aiming = false;
  };
  const onMouseMove = (e: MouseEvent) => {
    if (state !== 'play' || isTouch) return;
    if (document.pointerLockElement || e.buttons) look(e.movementX, e.movementY, 0.0023);
  };
  const onContextMenu = (e: MouseEvent) => e.preventDefault();
  let wasLocked = false;
  const onPointerLockChange = () => {
    if (document.pointerLockElement) wasLocked = true;
    else if (wasLocked) {
      wasLocked = false;
      pauseGame();
    }
  };
  const onVisibility = () => {
    if (document.hidden) pauseGame();
  };

  addEventListener('keydown', onKeyDown);
  addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousedown', onMouseDown);
  addEventListener('mouseup', onMouseUp);
  addEventListener('mousemove', onMouseMove);
  addEventListener('contextmenu', onContextMenu);
  document.addEventListener('pointerlockchange', onPointerLockChange);
  addEventListener('blur', pauseGame);
  document.addEventListener('visibilitychange', onVisibility);

  // Touch controls
  let lookId: number | null = null;
  let lx = 0;
  let ly = 0;
  let stickId: number | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (!isTouch || lookId !== null) return;
    lookId = e.pointerId;
    lx = e.clientX;
    ly = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== lookId || state !== 'play') return;
    look(e.clientX - lx, e.clientY - ly, 0.006);
    lx = e.clientX;
    ly = e.clientY;
  });
  const endLook = (e: PointerEvent) => {
    if (e.pointerId === lookId) lookId = null;
  };
  canvas.addEventListener('pointerup', endLook);
  canvas.addEventListener('pointercancel', endLook);

  const stick = $('stick');
  const knob = $('knob');
  function moveStick(e: PointerEvent) {
    const r = stick.getBoundingClientRect();
    let x = (e.clientX - r.left - 60) / 50;
    let y = (e.clientY - r.top - 60) / 50;
    const l = Math.hypot(x, y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    joy.x = x;
    joy.y = y;
    knob.style.transform = `translate(${x * 35}px,${y * 35}px)`;
  }
  function resetStick() {
    stickId = null;
    joy.x = joy.y = 0;
    knob.style.transform = '';
  }
  stick.addEventListener('pointerdown', (e) => {
    stickId = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    moveStick(e);
  });
  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId === stickId) moveStick(e);
  });
  stick.addEventListener('pointerup', resetStick);
  stick.addEventListener('pointercancel', resetStick);

  $('tbtns')
    .querySelectorAll('button')
    .forEach((b) => {
      const k = b.dataset.k;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (state !== 'play') return;
        if (k === 'drone') return droneKey('recon');
        if (k === 'fpv') return droneKey('fpv');
        if (k === 'up') {
          upHeld = true;
          return;
        }
        if (D) {
          if (k === 'crouch') downHeld = true;
          if (k === 'fire') dropBomb();
          if (k === 'map') toggleMap();
          return;
        }
        if (k === 'fire') {
          firing = true;
          triggerUsed = false;
        }
        if (k === 'aim') aiming = !aiming;
        if (k === 'reload') reload();
        if (k === 'nade') throwNade();
        if (k === 'heal') useBandage();
        if (k === 'crouch') {
          if (inVehicle) vehMgr.toggleThirdPerson();
          else {
            P.crouch = !P.crouch;
            P.prone = false;
          }
        }
        if (k === 'prone') {
          P.prone = !P.prone;
          P.crouch = false;
        }
        if (k === 'map') toggleMap();
      });
      if (k === 'fire' || k === 'up' || k === 'crouch') {
        const off = () => {
          if (k === 'fire') firing = false;
          if (k === 'up') upHeld = false;
          if (k === 'crouch') downHeld = false;
        };
        for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, off);
      }
    });

  $('pauseBtn').onclick = pauseGame;
  $('act').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (state !== 'play') return;
    if (inVehicle) {
      exitVehicle();
      return;
    }
    actHeld = true;
    if (flagSpot()) return;
    const nv = nearestVehicle();
    if (nv) {
      actHeld = false;
      enterVehicle(nv);
      return;
    }
    launchDrone();
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $('act').addEventListener(ev, () => (actHeld = false));
  $('start').onclick = startMatch;
  $('resume').onclick = () => {
    initAudio();
    resetStick();
    state = 'play';
    show(null);
    lockPointer();
  };
  const toMenu = () => {
    closeDrone();
    clearAir();
    spawnPlanes();
    vehTrans = null;
    if (inVehicle) {
      inVehicle.driver = null;
      inVehicle = null;
      vehMgr.hideVehicleCockpit();
    }
    state = 'menu';
    release();
    resetStick();
    $('hud').hidden = true;
    show('menu');
  };
  $('quit').onclick = () => {
    initAudio();
    toMenu();
  };
  $('again').onclick = toMenu;

  /* ---------- loop & resize ---------- */
  function resize() {
    const w = root.clientWidth || innerWidth;
    const h = root.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  let last = performance.now();
  let orbit = 0;
  let frameId = 0;
  let disposed = false;

  function step(dt: number) {
    if (state === 'play' || state === 'dead') {
      if (state === 'play') {
        if (!inVehicle && !vehTrans) updatePlayer(dt);
        const canDrive = inVehicle && !vehTrans;
        const throttle = canDrive ? (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) - joy.y : 0;
        const steer = canDrive ? clamp((keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + joy.x, -1, 1) : 0;
        const handbrake = canDrive ? Boolean(keys.Space) : false;
        const boost = canDrive ? Boolean(keys.ShiftLeft || keys.ShiftRight) : false;
        vehMgr.updateVehicles(dt, throttle, steer, handbrake, boost, P.yaw, P.pitch);
        if (canDrive && inVehicle && inVehicle.type === 'tank' && firing) {
          fireTankCannon(inVehicle);
        }
        updateCamera(dt);
      }
      const actorPos = inVehicle ? inVehicle.pos : P.pos;
      const actorR = inVehicle ? (inVehicle.type === 'tank' ? 3.4 : inVehicle.type === 'btr' ? 2.9 : 2.3) : 1.05;
      world.updateWorld(dt, camera.position.x, camera.position.z, actorPos.x, actorPos.z, actorR, inVehicle ? 1.2 : 0.85);
      if (M) M.noise = Math.max(0, (M.noise || 0) - dt);
      flash.visible = flash.visible && P.cool > WEAPONS[cfg.cls].rate - 0.045;
      flashLight.intensity = Math.max(0, flashLight.intensity - dt * 40);
      for (const b of bots) updateBot(b, dt);
      if ((state as string) !== 'end') updateNades(dt);
      if ((state as string) !== 'end') updateMines(dt);
      if ((state as string) !== 'end' && M) updateObjectives(dt);
      if (state === 'play') {
        updateDrone(dt);
        updateAction(dt);
        if (D && D.stage === 'fly') updateCamera(0);
      }
      updatePlanes(dt);
      if (state === 'play' || state === 'dead') updateAmbient(dt);
      updateFlags(dt);
      if (state === 'play') updateHud(dt);
      fx.updateFx(dt);
    } else if (state === 'menu') {
      world.updateWorld(dt, camera.position.x, camera.position.z);
      updatePlanes(dt);
      orbit += dt * 0.05;
      gun.visible = false;
      camera.position.set(Math.sin(orbit) * 55, 22, Math.cos(orbit) * 55);
      camera.lookAt(0, 2, 0);
      if (camera.fov !== 72) {
        camera.fov = 72;
        camera.updateProjectionMatrix();
      }
    }
  }

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    if (!sync) {
      frameId = window.setTimeout(cb, 80);
      return;
    }
    gl.flush();
    const poll = () => {
      if (disposed) return;
      const st = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (st === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function loop() {
    if (disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    try {
      step(dt);
    } catch (err) {
      console.error(err);
      if (inVehicle) {
        try {
          exitVehicle();
        } catch {
          // ignore
        }
      }
    }
    skyU.time.value = now / 1000;
    sky.position.copy(camera.position);
    const cx = state === 'menu' ? 0 : Math.round(P.pos.x / 4) * 4;
    const cz = state === 'menu' ? 0 : Math.round(P.pos.z / 4) * 4;
    sun.target.position.set(cx, 0, cz);
    sun.position.set(cx + SUN.x, SUN.y, cz + SUN.z);
    renderer.render(scene, camera);

    if (isSoftwareGl) afterDraw(loop);
    else frameId = requestAnimationFrame(loop);
  }

  frameId = requestAnimationFrame(loop);

  return () => {
    disposed = true;
    cancelAnimationFrame(frameId);
    clearTimeout(frameId);
    removeEventListener('keydown', onKeyDown);
    removeEventListener('keyup', onKeyUp);
    canvas.removeEventListener('mousedown', onMouseDown);
    removeEventListener('mouseup', onMouseUp);
    removeEventListener('mousemove', onMouseMove);
    removeEventListener('contextmenu', onContextMenu);
    document.removeEventListener('pointerlockchange', onPointerLockChange);
    removeEventListener('blur', pauseGame);
    document.removeEventListener('visibilitychange', onVisibility);
    removeEventListener('resize', resize);
    endBuzz(buzz);
    if (envTex) envTex.dispose();
    pmrem.dispose();
    renderer.dispose();
  };
}
