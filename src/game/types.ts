import * as THREE from 'three';

export type Side = 'ua' | 'ru';
export type DirKey = 'bakhmut' | 'vovchansk' | 'sloviansk' | 'pokrovsk';
export type ModeKey = 'conflict' | 'defense';
export type ClsKey = 'rifle' | 'ak' | 'smg' | 'shotgun' | 'mg' | 'sniper' | 'barrett' | 'rpg';
export type TimeKey = 'day' | 'dusk' | 'fog';
export type VehicleType = 'uaz' | 'truck' | 'btr' | 'tank';

export interface GameConfig {
  dir: DirKey;
  side: Side;
  mode: ModeKey;
  cls: ClsKey;
  diff: number;
  time: TimeKey;
}

export interface PointObj {
  n: string;
  name: string;
  x: number;
  z: number;
  owner: Side | null;
  prog: number;
  el: HTMLElement | null;
  cloth?: THREE.Mesh;
  base?: Float32Array;
  ground?: number;
  flag: Side | null;
  raise: number;
  rewarded: boolean;
}

export interface BoxObstacle {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

export interface WheelData {
  pivot: THREE.Group;
  spin: THREE.Group;
  lx: number;
  lz: number;
  restY: number;
  r: number;
  contactR: number;
  isFront: boolean;
  isRear: boolean;
}

export interface Vehicle {
  g: THREE.Group;
  ext: THREE.Group;
  cabinMount: THREE.Group;
  type: VehicleType;
  side: Side;
  wheels: WheelData[];
  steerAngle: number;
  driveSpeed: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  terrainPitch: number;
  prevFwd: number;
  grounded: boolean;
  hp: number;
  driver: 'player' | null;
  maxSpeed: number;
  wheelBase: number;
  trackWidth: number;
  frontZ: number;
  rearZ: number;
  halfTrack: number;
  driverOffset: THREE.Vector3;
  brakeIntensity: number;
  driverDoor?: THREE.Group;
  tailLightRefs?: THREE.Mesh[];
  halfW: number;
  halfL: number;
  hullH: number;
  turret?: THREE.Group;
  barrel?: THREE.Group;
  turretYaw?: number;
  cannonCool?: number;
  recoilOff?: number;
}

export const HALF = 360;
export const GROUND_SIZE = HALF * 2 + 240;

export const POINTS: PointObj[] = [
  { n: 'А', name: '', x: -150, z: 45, owner: null, prog: 0, el: null, flag: null, raise: 0, rewarded: false },
  { n: 'Б', name: '', x: 12, z: 0, owner: null, prog: 0, el: null, flag: null, raise: 0, rewarded: false },
  { n: 'В', name: '', x: 155, z: 40, owner: null, prog: 0, el: null, flag: null, raise: 0, rewarded: false },
];

export interface MapDef {
  label: string;
  names: [string, string, string];
  road: number;
  field: number;
  base: number;
  grass: number;
  tufts: number;
  relief: number;
  hill: number;
  trees: number;
  bare: number;
  roofs: number;
  ruins: number;
  craters: number;
  river?: boolean;
  chalk?: boolean;
  terykon?: { x: number; z: number; h: number; r: number };
}

export const MAPS: Record<DirKey, MapDef> = {
  bakhmut: { label: 'Бахмутський напрямок', names: ['Околиця', 'Центр', 'Висота'], road: 0x6e675c, field: 0x546e34, base: 0x3b5224, grass: 0x70993e, tufts: 0.9, relief: 0.8, hill: 6, trees: 280, bare: 0.85, roofs: 0.12, ruins: 42, craters: 110 },
  vovchansk: { label: 'Вовчанський напрямок', names: ['Хутір', 'Селище', 'Лісова висота'], road: 0x7d6a4e, field: 0x4c7830, base: 0x345921, grass: 0x72ab42, tufts: 1.0, relief: 0.9, hill: 5, trees: 920, bare: 0.06, roofs: 0.55, ruins: 12, craters: 28, river: true },
  sloviansk: { label: "Слов'янський напрямок", names: ['Ферма', 'Село', 'Крейдяна гора'], road: 0x9a8a6a, field: 0x628538, base: 0x426626, grass: 0x86b348, tufts: 1.0, relief: 1.5, hill: 13, trees: 310, bare: 0.1, roofs: 0.75, ruins: 8, craters: 32, chalk: true },
  pokrovsk: { label: 'Покровський напрямок', names: ['Промзона', 'Селище', 'Копер'], road: 0x55524c, field: 0x587534, base: 0x3c5924, grass: 0x78a142, tufts: 0.95, relief: 0.55, hill: 5, trees: 280, bare: 0.3, roofs: 0.4, ruins: 24, craters: 65, terykon: { x: -48, z: -72, h: 24, r: 38 } },
};

export interface BaseStation {
  x: number;
  z: number;
  arsenal?: { x: number; z: number };
  locker?: { x: number; z: number };
  med?: { x: number; z: number };
  ammo?: { x: number; z: number };
}

export const BASES: Record<Side, BaseStation> = {
  ua: { x: -238, z: 248 },
  ru: { x: 238, z: -248 },
};

export const FACTION: Record<Side, { label: string; css: string; hex: number; tape: number; camo: string[]; guns: Record<ClsKey, string> }> = {
  ua: { label: 'ЗСУ', css: '#4c9be8', hex: 0x3d8fe0, tape: 0xf2d230, camo: ['#6b7344', '#4b5531', '#8d8a5c', '#3a3d27', '#766a45'], guns: { rifle: 'M4A1', ak: 'АК-47', smg: 'MP5', shotgun: 'Сайга-12', mg: 'ПКМ', sniper: 'СВД', barrett: 'Barrett M82', rpg: 'РПГ-7' } },
  ru: { label: 'ЗС РФ', css: '#e0584a', hex: 0xd9483a, tape: 0xd9372a, camo: ['#5c6648', '#3f4a33', '#7b7a5a', '#2f3526', '#585038'], guns: { rifle: 'АК-12', ak: 'АК-47', smg: 'ПП-2000', shotgun: 'Сайга-12', mg: 'ПКМ', sniper: 'СВД', barrett: 'Barrett M82', rpg: 'РПГ-7' } },
};

export const NAMES: Record<Side, string[]> = {
  ua: ['Сокіл', 'Бобер', 'Кіт', 'Дід', 'Явір', 'Шторм', 'Лис', 'Коваль', 'Грім', 'Мольфар', 'Тихий', 'Рись'],
  ru: ['Боєць-1', 'Боєць-2', 'Боєць-3', 'Боєць-4', 'Боєць-5', 'Боєць-6', 'Боєць-7', 'Боєць-8', 'Боєць-9', 'Боєць-10', 'Боєць-11', 'Боєць-12'],
};

export interface WeaponDef {
  mag: number;
  res: number;
  rate: number;
  dmg: number;
  spread: number;
  reload: number;
  auto: boolean;
  zoom: number;
  kick: number;
  vel: number;
  drop: number;
  pen: number;
  pellets?: number;
  explosive?: boolean;
}

export const WEAPONS: Record<ClsKey, WeaponDef> = {
  rifle: { mag: 30, res: 180, rate: 0.095, dmg: 38, spread: 0.009, reload: 2.6, auto: true, zoom: 48, kick: 0.018, vel: 780, drop: 0.00012, pen: 0.72 },
  ak: { mag: 30, res: 150, rate: 0.1, dmg: 48, spread: 0.014, reload: 2.8, auto: true, zoom: 50, kick: 0.024, vel: 715, drop: 0.00016, pen: 0.95 },
  smg: { mag: 30, res: 180, rate: 0.07, dmg: 24, spread: 0.018, reload: 2.2, auto: true, zoom: 55, kick: 0.012, vel: 400, drop: 0.00028, pen: 0.35 },
  shotgun: { mag: 8, res: 40, rate: 0.55, dmg: 20, spread: 0.045, reload: 3.5, auto: false, zoom: 58, kick: 0.045, vel: 380, drop: 0.00032, pen: 0.45, pellets: 8 },
  mg: { mag: 100, res: 250, rate: 0.09, dmg: 44, spread: 0.022, reload: 5.5, auto: true, zoom: 54, kick: 0.022, vel: 820, drop: 0.00014, pen: 0.88 },
  sniper: { mag: 10, res: 40, rate: 0.85, dmg: 88, spread: 0.0015, reload: 3.4, auto: false, zoom: 16, kick: 0.06, vel: 830, drop: 0.00009, pen: 1.15 },
  barrett: { mag: 5, res: 25, rate: 1.4, dmg: 130, spread: 0.002, reload: 4.2, auto: false, zoom: 14, kick: 0.1, vel: 900, drop: 0.00007, pen: 1.45 },
  rpg: { mag: 1, res: 6, rate: 2.5, dmg: 220, spread: 0.008, reload: 4.5, auto: false, zoom: 50, kick: 0.08, vel: 120, drop: 0.0004, pen: 2, explosive: true },
};

export const RECOIL: Record<string, { up: number; side: number; drift: number; back: number; rise: number; roll: number; rec: number }> = {
  m4: { up: 0.0125, side: 0.0048, drift: 0.0016, back: 0.85, rise: 0.75, roll: 0.7, rec: 0.45 },
  ak: { up: 0.0175, side: 0.0068, drift: 0.003, back: 1.15, rise: 1.05, roll: 1, rec: 0.4 },
  ak47: { up: 0.022, side: 0.009, drift: 0.004, back: 1.35, rise: 1.25, roll: 1.2, rec: 0.38 },
  smg: { up: 0.008, side: 0.006, drift: 0.002, back: 0.55, rise: 0.45, roll: 0.5, rec: 0.5 },
  shotgun: { up: 0.04, side: 0.018, drift: 0.005, back: 1.8, rise: 1.6, roll: 1.3, rec: 0.45 },
  mg: { up: 0.015, side: 0.0095, drift: -0.0022, back: 1.35, rise: 0.8, roll: 1.5, rec: 0.3 },
  sniper: { up: 0.062, side: 0.014, drift: 0.006, back: 2.3, rise: 2.7, roll: 1.8, rec: 0.6 },
  barrett: { up: 0.09, side: 0.02, drift: 0.008, back: 3.2, rise: 3.5, roll: 2.2, rec: 0.55 },
  rpg: { up: 0.05, side: 0.025, drift: 0.01, back: 2.5, rise: 2, roll: 1.5, rec: 0.5 },
};

export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
