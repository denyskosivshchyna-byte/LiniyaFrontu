import * as THREE from 'three';
import { FACTION, rand, Side } from './types';

export function canvasTex(
  size: number,
  draw: (g: CanvasRenderingContext2D, s: number) => void,
  anisotropy = 4,
  srgb = true
) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return t;
}

function speckle(g: CanvasRenderingContext2D, S: number, n: number, lo: number, hi: number, max: number) {
  for (let i = 0; i < n; i++) {
    const v = rand(lo, hi) | 0;
    g.fillStyle = `rgba(${v},${v},${v},.55)`;
    const r = rand(1, max);
    g.fillRect(rand(0, S), rand(0, S), r, r);
  }
}

export function camoTex(cols: string[], anisotropy = 4) {
  return canvasTex(
    256,
    (g, S) => {
      g.fillStyle = cols[0];
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 460; i++) {
        g.fillStyle = cols[1 + (i % (cols.length - 1))];
        const w = rand(5, 26);
        const h = w * rand(0.35, 1.1);
        g.beginPath();
        if (Math.random() < 0.6) {
          g.ellipse(rand(0, S), rand(0, S), w, h, rand(0, 6), 0, 7);
          g.fill();
        } else {
          g.fillRect(rand(0, S), rand(0, S), w, h);
        }
      }
      for (let i = 0; i < 1200; i++) {
        const v = rand(0, 45) | 0;
        g.fillStyle = `rgba(${v},${v},${v},${rand(0.05, 0.2)})`;
        g.fillRect(rand(0, S), rand(0, S), rand(1, 3), rand(1, 3));
      }
    },
    anisotropy
  );
}

export function createMaterials(renderer: THREE.WebGLRenderer) {
  const maxAniso = renderer.capabilities.getMaxAnisotropy ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;

  const TEX: Record<string, THREE.CanvasTexture> = {
    noise: canvasTex(
      512,
      (g, S) => {
        g.fillStyle = '#dcdad4';
        g.fillRect(0, 0, S, S);
        for (let i = 0; i < 65; i++) {
          const v = rand(155, 232) | 0;
          g.fillStyle = `rgba(${v},${v},${v},0.11)`;
          g.beginPath();
          g.ellipse(rand(0, S), rand(0, S), rand(18, 72), rand(10, 38), rand(0, 6), 0, 7);
          g.fill();
        }
        for (let i = 0; i < 22000; i++) {
          const v = rand(110, 240) | 0;
          g.fillStyle = `rgba(${v},${v},${v - 4},${rand(0.14, 0.42)})`;
          g.fillRect(rand(0, S), rand(0, S), rand(1, 3.0), rand(1, 3.0));
        }
        for (let i = 0; i < 320; i++) {
          const x = rand(0, S);
          const y = rand(0, S);
          const v = rand(125, 225) | 0;
          g.strokeStyle = `rgba(${v},${v},${v},0.22)`;
          g.lineWidth = rand(0.8, 1.6);
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + rand(-8, 8), y + rand(-8, 8));
          g.stroke();
        }
      },
      maxAniso
    ),
    noiseBump: canvasTex(
      512,
      (g, S) => {
        g.fillStyle = '#808080';
        g.fillRect(0, 0, S, S);
        for (let i = 0; i < 520; i++) {
          const x = rand(0, S);
          const y = rand(0, S);
          const r = rand(4, 16);
          const v = rand(102, 158) | 0;
          const gr = g.createRadialGradient(x, y, 0, x, y, r);
          gr.addColorStop(0, `rgba(${v},${v},${v},0.34)`);
          gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
          g.fillStyle = gr;
          g.beginPath();
          g.arc(x, y, r, 0, Math.PI * 2);
          g.fill();
        }
        for (let i = 0; i < 9500; i++) {
          const v = rand(105, 152) | 0;
          g.fillStyle = `rgba(${v},${v},${v},0.24)`;
          g.fillRect(rand(0, S), rand(0, S), rand(1, 2.2), rand(1, 2.2));
        }
      },
      maxAniso,
      false
    ),
    plaster: canvasTex(
      512,
      (g, S) => {
        g.fillStyle = '#ddd8ce';
        g.fillRect(0, 0, S, S);
        speckle(g, S, 9000, 145, 242, 5.5);
        for (let i = 0; i < 36; i++) {
          g.fillStyle = `rgba(65,52,38,${rand(0.06, 0.17)})`;
          g.beginPath();
          g.arc(rand(0, S), rand(0, S), rand(8, 42), 0, 7);
          g.fill();
        }
        g.strokeStyle = 'rgba(45,35,26,.48)';
        g.lineWidth = 1.3;
        for (let i = 0; i < 14; i++) {
          let x = rand(0, S);
          let y = rand(0, S);
          g.beginPath();
          g.moveTo(x, y);
          for (let k = 0; k < 8; k++) {
            x += rand(-18, 18);
            y += rand(0, 22);
            g.lineTo(x, y);
          }
          g.stroke();
        }
      },
      maxAniso
    ),
    brick: canvasTex(
      512,
      (g, S) => {
        g.fillStyle = '#625d58';
        g.fillRect(0, 0, S, S);
        const bw = 42;
        const bh = 20;
        for (let r = 0; r < 28; r++) {
          for (let c = -1; c < 14; c++) {
            const v = rand(135, 212) | 0;
            g.fillStyle = `rgb(${v},${v - 12},${v - 22})`;
            g.fillRect(c * bw + (r % 2) * (bw / 2) + 1.5, r * bh + 1.5, bw - 3, bh - 3);
            g.fillStyle = 'rgba(0,0,0,.16)';
            g.fillRect(c * bw + (r % 2) * (bw / 2) + 1.5, r * bh + bh - 3.5, bw - 3, 2);
          }
        }
        speckle(g, S, 3500, 60, 180, 3);
      },
      maxAniso
    ),
    metal: canvasTex(
      512,
      (g, S) => {
        g.fillStyle = '#bababa';
        g.fillRect(0, 0, S, S);
        speckle(g, S, 7000, 45, 225, 4.5);
        for (let i = 0; i < 40; i++) {
          g.fillStyle = `rgba(${Math.random() < 0.5 ? '88,46,18' : '22,20,17'},.32)`;
          g.beginPath();
          g.arc(rand(0, S), rand(0, S), rand(4, 28), 0, 7);
          g.fill();
        }
        for (let i = 0; i < 28; i++) {
          g.strokeStyle = `rgba(255,255,255,${rand(0.04, 0.14)})`;
          g.beginPath();
          g.moveTo(rand(0, S), rand(0, S));
          g.lineTo(rand(0, S), rand(0, S));
          g.stroke();
        }
      },
      maxAniso
    ),
    rubber: canvasTex(
      256,
      (g, S) => {
        g.fillStyle = '#323432';
        g.fillRect(0, 0, S, S);
        for (let y = 0; y < S; y += 16) {
          g.fillStyle = '#1f211f';
          g.fillRect(0, y, S, 6);
          g.fillStyle = '#454844';
          g.fillRect(0, y + 6, S, 2);
        }
        for (let x = 0; x < S; x += 32) {
          g.fillStyle = 'rgba(0,0,0,0.28)';
          g.fillRect(x, 0, 4, S);
        }
        speckle(g, S, 1800, 30, 85, 2.5);
      },
      maxAniso
    ),
    wood: canvasTex(
      256,
      (g, S) => {
        g.fillStyle = '#8b6f4e';
        g.fillRect(0, 0, S, S);
        for (let y = 0; y < S; y += 32) {
          g.fillStyle = 'rgba(30,20,10,0.35)';
          g.fillRect(0, y, S, 2);
        }
        for (let i = 0; i < 90; i++) {
          g.strokeStyle = `rgba(${rand(45, 95) | 0},${rand(30, 65) | 0},${rand(15, 40) | 0},0.25)`;
          g.lineWidth = rand(1, 3);
          const y0 = rand(0, S);
          g.beginPath();
          g.moveTo(0, y0);
          g.bezierCurveTo(S * 0.3, y0 + rand(-6, 6), S * 0.7, y0 + rand(-6, 6), S, y0 + rand(-4, 4));
          g.stroke();
        }
      },
      maxAniso
    ),
    bark: canvasTex(
      256,
      (g, S) => {
        g.fillStyle = '#5a4533';
        g.fillRect(0, 0, S, S);
        for (let x = 0; x < S; x += 6) {
          const shade = rand(40, 95) | 0;
          g.fillStyle = `rgba(${shade},${(shade * 0.76) | 0},${(shade * 0.56) | 0},0.45)`;
          g.fillRect(x + rand(-2, 2), 0, rand(2, 5), S);
        }
        for (let i = 0; i < 160; i++) {
          g.strokeStyle = `rgba(22,16,10,${rand(0.25, 0.65)})`;
          g.lineWidth = rand(1, 2.5);
          const x = rand(0, S);
          const y = rand(0, S);
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + rand(-4, 4), y + rand(18, 65));
          g.stroke();
        }
        speckle(g, S, 1800, 40, 120, 2.5);
      },
      maxAniso
    ),
    birch: canvasTex(
      256,
      (g, S) => {
        g.fillStyle = '#d6d2c6';
        g.fillRect(0, 0, S, S);
        speckle(g, S, 1400, 175, 230, 3);
        for (let i = 0; i < 110; i++) {
          const y = rand(0, S);
          const x = rand(0, S);
          const w = rand(10, 48);
          g.fillStyle = `rgba(28,26,24,${rand(0.45, 0.88)})`;
          g.fillRect(x, y, w, rand(1.5, 4.5));
          if (Math.random() < 0.25) {
            g.beginPath();
            g.ellipse(x + w * 0.5, y, w * 0.35, rand(3, 7), 0, 0, Math.PI * 2);
            g.fill();
          }
        }
      },
      maxAniso
    ),
    pineNeedles: canvasTex(
      512,
      (g, S) => {
        g.clearRect(0, 0, S, S);
        // Dark inner needle base layer for deep conifer fullness
        for (let b = 0; b < 22; b++) {
          const by = S * (0.10 + (b / 22) * 0.80);
          const dir = b % 2 ? 1 : -1;
          const len = S * (0.16 + Math.sin((b / 22) * Math.PI * 0.85) * 0.28);
          const ex = S * 0.5 + dir * len;
          const ey = by - len * 0.34;
          for (let n = 0; n < 42; n++) {
            const t = n / 42;
            const nx = S * 0.5 + (ex - S * 0.5) * t;
            const ny = by + (ey - by) * t;
            const ang = (b % 2 ? -0.55 : Math.PI + 0.55) + rand(-1.05, 1.05);
            const nl = rand(18, 42);
            const gr = rand(28, 62) | 0;
            g.strokeStyle = `rgb(${(gr * 0.48) | 0},${gr},${(gr * 0.34) | 0})`;
            g.lineWidth = rand(1.6, 2.5);
            g.beginPath();
            g.moveTo(nx, ny);
            g.lineTo(nx + Math.cos(ang) * nl, ny + Math.sin(ang) * nl);
            g.stroke();
          }
        }
        // Woody central branch & secondary lateral twigs
        g.strokeStyle = '#3b2919';
        g.lineWidth = 7;
        g.beginPath();
        g.moveTo(S * 0.5, S * 0.98);
        g.lineTo(S * 0.5, S * 0.08);
        g.stroke();
        // Outer sunlit needle sprays
        for (let b = 0; b < 24; b++) {
          const by = S * (0.08 + (b / 24) * 0.82);
          const dir = b % 2 ? 1 : -1;
          const len = S * (0.15 + Math.sin((b / 24) * Math.PI * 0.88) * 0.29);
          const ex = S * 0.5 + dir * len;
          const ey = by - len * 0.34;
          g.strokeStyle = '#473320';
          g.lineWidth = 2.6;
          g.beginPath();
          g.moveTo(S * 0.5, by);
          g.lineTo(ex, ey);
          g.stroke();
          for (let n = 0; n < 46; n++) {
            const t = n / 46;
            const nx = S * 0.5 + (ex - S * 0.5) * t;
            const ny = by + (ey - by) * t;
            const ang = (b % 2 ? -0.52 : Math.PI + 0.52) + rand(-0.98, 0.98);
            const nl = rand(18, 44);
            const gr = rand(68, 134) | 0;
            g.strokeStyle = `rgb(${(gr * 0.48) | 0},${gr},${(gr * 0.34) | 0})`;
            g.lineWidth = rand(1.3, 2.1);
            g.beginPath();
            g.moveTo(nx, ny);
            g.lineTo(nx + Math.cos(ang) * nl, ny + Math.sin(ang) * nl);
            g.stroke();
          }
        }
      },
      maxAniso
    ),
    foliage: canvasTex(
      512,
      (g, S) => {
        g.clearRect(0, 0, S, S);
        // Inner branching twigs
        for (let b = 0; b < 11; b++) {
          const sx = S * 0.5 + rand(-28, 28);
          const sy = S * 0.92;
          const ex = S * 0.5 + rand(-165, 165);
          const ey = S * rand(0.14, 0.58);
          g.strokeStyle = '#463725';
          g.lineWidth = rand(2.2, 4.2);
          g.beginPath();
          g.moveTo(sx, sy);
          g.quadraticCurveTo((sx + ex) * 0.5 + rand(-25, 25), (sy + ey) * 0.5, ex, ey);
          g.stroke();
        }
        // Layered true pointed leaves (shadowed inner + sunlit outer)
        for (let i = 0; i < 420; i++) {
          const inner = i < 190;
          const r = rand(12, S * (inner ? 0.38 : 0.45));
          const a = rand(0, Math.PI * 2);
          const lx = S * 0.5 + Math.cos(a) * r;
          const ly = S * 0.50 + Math.sin(a) * r * 0.90;
          const len = rand(12, 23);
          const wid = len * rand(0.42, 0.58);
          const ang = a + rand(-0.9, 0.9);
          const v = (inner ? rand(54, 102) : rand(105, 178)) | 0;
          g.save();
          g.translate(lx, ly);
          g.rotate(ang);
          g.fillStyle = `rgb(${(v * 0.64) | 0},${v},${(v * 0.34) | 0})`;
          g.beginPath();
          g.moveTo(-len * 0.5, 0);
          g.quadraticCurveTo(0, -wid, len * 0.55, 0);
          g.quadraticCurveTo(0, wid, -len * 0.5, 0);
          g.fill();
          if (!inner && len > 15) {
            g.strokeStyle = `rgba(${(v * 0.85) | 0},${Math.min(255, (v * 1.15) | 0)},${(v * 0.45) | 0},0.45)`;
            g.lineWidth = 1;
            g.beginPath();
            g.moveTo(-len * 0.4, 0);
            g.lineTo(len * 0.45, 0);
            g.stroke();
          }
          g.restore();
        }
      },
      maxAniso
    ),
    roofSlate: canvasTex(
      256,
      (g, S) => {
        g.fillStyle = '#6c7072';
        g.fillRect(0, 0, S, S);
        for (let x = 0; x < S; x += 16) {
          g.fillStyle = 'rgba(255,255,255,0.14)';
          g.fillRect(x, 0, 5, S);
          g.fillStyle = 'rgba(0,0,0,0.22)';
          g.fillRect(x + 8, 0, 6, S);
        }
        for (let y = 0; y < S; y += 64) {
          g.fillStyle = 'rgba(20,20,18,0.38)';
          g.fillRect(0, y, S, 3);
        }
        for (let i = 0; i < 24; i++) {
          g.fillStyle = `rgba(${rand(45, 78) | 0},${rand(62, 92) | 0},${rand(32, 48) | 0},0.22)`;
          g.beginPath();
          g.ellipse(rand(0, S), rand(0, S), rand(8, 28), rand(6, 20), rand(0, 6), 0, Math.PI * 2);
          g.fill();
        }
        speckle(g, S, 1600, 60, 170, 2.5);
      },
      maxAniso
    ),
    waterNorm: canvasTex(
      256,
      (g, S) => {
        g.fillStyle = '#808080';
        g.fillRect(0, 0, S, S);
        for (let i = 0; i < 220; i++) {
          const x = rand(0, S);
          const y = rand(0, S);
          const w = rand(14, 48);
          const h = rand(3, 9);
          const v = rand(65, 210) | 0;
          g.fillStyle = `rgba(${v},${v},${v},0.22)`;
          g.beginPath();
          g.ellipse(x, y, w, h, rand(-0.2, 0.2), 0, Math.PI * 2);
          g.fill();
        }
      },
      maxAniso,
      false
    ),
  };

  for (const k of ['ua', 'ru'] as Side[]) {
    TEX['camo_' + k] = camoTex(FACTION[k].camo, maxAniso);
  }

  const dotTex = canvasTex(
    64,
    (g, S) => {
      const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, 'rgba(255,255,255,1)');
      r.addColorStop(0.45, 'rgba(255,255,255,.6)');
      r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r;
      g.fillRect(0, 0, S, S);
    },
    maxAniso
  );

  const mats: Record<string, THREE.MeshStandardMaterial> = {};

  interface MatOpts {
    roughness?: number;
    metalness?: number;
    side?: THREE.Side;
    transparent?: boolean;
    opacity?: number;
    alphaTest?: number;
    flat?: boolean;
    envMapIntensity?: number;
    emissive?: number;
    emissiveIntensity?: number;
    bumpScale?: number;
    bumpTex?: string | null;
  }

  const mat = (c: number, tex?: string | null, opts: MatOpts = {}) => {
    const k = c + '|' + (tex || '') + '|' + JSON.stringify(opts);
    if (mats[k]) return mats[k];
    const bumpSource = opts.bumpTex !== undefined ? (opts.bumpTex ? TEX[opts.bumpTex] : null) : tex ? TEX.noiseBump : null;
    const m = new THREE.MeshStandardMaterial({
      color: c,
      map: tex ? TEX[tex] || null : null,
      bumpMap: bumpSource || null,
      bumpScale: opts.bumpScale ?? (bumpSource ? 0.035 : 0),
      roughness: opts.roughness ?? 0.82,
      metalness: opts.metalness ?? 0.05,
      side: opts.side || THREE.FrontSide,
      transparent: !!opts.transparent,
      opacity: opts.opacity ?? 1,
      alphaTest: opts.alphaTest || 0,
      flatShading: !!opts.flat,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.emissiveIntensity ?? 1,
    });
    if (opts.envMapIntensity != null) m.envMapIntensity = opts.envMapIntensity;
    mats[k] = m;
    return m;
  };

  const refreshCamo = () => {
    for (const k of ['ua', 'ru'] as Side[]) {
      TEX['camo_' + k] = camoTex(FACTION[k].camo, maxAniso);
    }
  };

  return { TEX, dotTex, mat, maxAniso, refreshCamo };
}

export type MaterialLib = ReturnType<typeof createMaterials>;
