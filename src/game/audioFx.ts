import * as THREE from 'three';
import { clamp, ClsKey, rand, V } from './types';

let ac: AudioContext | null = null;
let noise: AudioBuffer | null = null;

export function getAudioContext() {
  return ac;
}

export function initAudio() {
  try {
    if (!ac) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ac = new Ctx();
      noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    ac.resume();
  } catch {
    ac = null;
  }
}

export function boom(vol: number, dur: number, freq: number, delay = 0, type: BiquadFilterType = 'lowpass') {
  if (!ac || !noise || vol < 0.008) return;
  const s = ac.createBufferSource();
  const f = ac.createBiquadFilter();
  const g = ac.createGain();
  const n = ac.currentTime + delay;
  s.buffer = noise;
  f.type = type;
  f.frequency.value = freq;
  g.gain.setValueAtTime(vol, n);
  g.gain.exponentialRampToValueAtTime(0.001, n + dur);
  s.connect(f);
  f.connect(g);
  g.connect(ac.destination);
  s.start(n, Math.random() * 0.4, dur);
}

export function thump(freq: number, vol: number, dur: number, delay = 0) {
  if (!ac || vol < 0.005) return;
  const o = ac.createOscillator();
  const g = ac.createGain();
  const f = ac.createBiquadFilter();
  const n = ac.currentTime + delay;
  o.type = 'sine';
  o.frequency.setValueAtTime(freq, n);
  o.frequency.exponentialRampToValueAtTime(freq * 0.3, n + dur);
  f.type = 'lowpass';
  f.frequency.value = freq * 2;
  g.gain.setValueAtTime(vol, n);
  g.gain.exponentialRampToValueAtTime(0.001, n + dur);
  o.connect(f);
  f.connect(g);
  g.connect(ac.destination);
  o.start(n);
  o.stop(n + dur + 0.02);
}

export function beep(freq: number, delay: number, dur: number) {
  if (!ac) return;
  const o = ac.createOscillator();
  const g = ac.createGain();
  const n = ac.currentTime + delay;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.12, n);
  g.gain.exponentialRampToValueAtTime(0.001, n + dur);
  o.connect(g);
  g.connect(ac.destination);
  o.start(n);
  o.stop(n + dur);
}

export function gunSound(dist: number, cls: ClsKey = 'rifle') {
  if (!ac) return;
  const d = Math.min(0.85, dist / 380);
  const k = 1 / (1 + dist * 0.055);
  if (dist < 2.5) {
    if (cls === 'barrett' || cls === 'rpg') {
      boom(0.75, 0.04, 3000, 0, 'highpass');
      boom(0.9, 0.4, 650);
      thump(80, 0.6, 0.45, 0);
      thump(50, 0.45, 0.6, 0.02);
      boom(0.4, 1.2, 250, 0.04);
      boom(0.25, 1.8, 110, 0.08);
    } else if (cls === 'shotgun') {
      boom(0.6, 0.04, 2600, 0, 'highpass');
      boom(0.7, 0.2, 900);
      thump(100, 0.4, 0.25, 0);
      boom(0.2, 0.7, 300, 0.03);
    } else if (cls === 'smg') {
      boom(0.35, 0.025, 3200, 0, 'highpass');
      boom(0.4, 0.08, 1800);
      thump(200, 0.18, 0.08, 0);
    } else if (cls === 'sniper') {
      boom(0.55, 0.04, 2800, 0, 'highpass');
      boom(0.7, 0.22, 950);
      thump(120, 0.4, 0.28, 0);
      boom(0.22, 0.85, 320, 0.04);
    } else if (cls === 'mg') {
      boom(0.45, 0.03, 2400, 0, 'highpass');
      boom(0.5, 0.12, 1400);
      thump(160, 0.22, 0.12, 0);
      boom(0.1, 0.35, 400, 0.02);
    } else if (cls === 'ak') {
      boom(0.5, 0.035, 2200, 0, 'highpass');
      boom(0.6, 0.16, 1100);
      thump(140, 0.32, 0.18, 0);
      boom(0.15, 0.5, 380, 0.03);
    } else {
      boom(0.42, 0.03, 3000, 0, 'highpass');
      boom(0.5, 0.12, 1600);
      thump(180, 0.25, 0.12, 0);
      boom(0.1, 0.4, 450, 0.02);
    }
  } else {
    const base = cls === 'barrett' ? 900 : cls === 'sniper' ? 1100 : cls === 'ak' ? 1300 : 1500;
    boom(0.45 * k, 0.18, clamp(base - dist * 18, 280, base), d);
    thump((cls === 'barrett' ? 70 : 110) * (1 - d * 0.3), 0.2 * k, 0.3, d);
    boom(0.12 * k, cls === 'barrett' ? 1.2 : 0.6, 220, d + 0.04);
  }
}

export function makeBuzz(f: number, vol: number) {
  if (!ac) return null;
  const g = ac.createGain();
  const a = ac.createOscillator();
  const b = ac.createOscillator();
  a.type = b.type = 'sawtooth';
  a.frequency.value = f;
  b.frequency.value = f * 1.045;
  g.gain.value = vol;
  a.connect(g);
  b.connect(g);
  g.connect(ac.destination);
  a.start();
  b.start();
  return { a, b, g };
}

export function endBuzz(z: { a: OscillatorNode; b: OscillatorNode; g: GainNode } | null) {
  if (!z) return;
  z.a.stop();
  z.b.stop();
  z.g.disconnect();
}

export function createEffects(scene: THREE.Scene, dotTex: THREE.CanvasTexture) {
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const fx: Array<{
    o: THREE.Object3D & { material: THREE.Material & { opacity: number } };
    t: number;
    max?: number;
    own?: boolean;
    v?: THREE.Vector3 | null;
    grav?: number;
    grow?: number;
  }> = [];

  function tracer(a: THREE.Vector3, b: THREE.Vector3, c: number) {
    const g = new THREE.BufferGeometry().setFromPoints([a, b]);
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.8 }));
    scene.add(l);
    fx.push({ o: l as unknown as typeof fx[number]['o'], t: 0.06, own: true });
  }

  function puff(p: THREE.Vector3, c: number, s: number, life: number, vel: THREE.Vector3, grav = 0) {
    const m = new THREE.Mesh(unit, new THREE.MeshBasicMaterial({ color: c, transparent: true }));
    m.position.copy(p);
    m.scale.setScalar(s);
    scene.add(m);
    fx.push({ o: m, t: life, max: life, v: vel, grav });
  }

  function smoke(p: THREE.Vector3, c: number, s: number, life: number, vel: THREE.Vector3 | null, glowing = false, grav = 0) {
    const m = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: dotTex,
        color: c,
        transparent: true,
        depthWrite: false,
        blending: glowing ? THREE.AdditiveBlending : THREE.NormalBlending,
      })
    );
    m.position.copy(p);
    m.scale.setScalar(s);
    scene.add(m);
    fx.push({ o: m, t: life, max: life, grow: s * 1.6, v: vel, grav });
  }

  function impact(p: THREE.Vector3, c: number) {
    smoke(p, c, 0.35, 0.5, V(0, 0.6, 0));
    for (let i = 0; i < 4; i++) puff(p, 0x4a3c28, 0.04, 0.4, V(rand(-1.5, 1.5), rand(1, 3), rand(-1.5, 1.5)), 9);
  }

  function clearFx() {
    for (const f of fx) {
      scene.remove(f.o);
      if (f.own && 'geometry' in f.o) (f.o as THREE.Line).geometry.dispose();
      f.o.material.dispose();
    }
    fx.length = 0;
  }

  function updateFx(dt: number) {
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i];
      f.t -= dt;
      if (f.v) {
        f.v.y -= (f.grav || 0) * dt;
        f.o.position.addScaledVector(f.v, dt);
      }
      if (f.max) {
        if (f.grow) f.o.scale.addScalar(f.grow * dt);
        f.o.material.opacity = Math.max(0, f.t / f.max);
      }
      if (f.t <= 0) {
        scene.remove(f.o);
        if (f.own && 'geometry' in f.o) (f.o as THREE.Line).geometry.dispose();
        f.o.material.dispose();
        fx.splice(i, 1);
      }
    }
  }

  return { tracer, puff, smoke, impact, clearFx, updateFx };
}
