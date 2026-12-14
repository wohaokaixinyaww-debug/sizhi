import type { Crease, Fx, ImageLayer } from "./types";
import { hashStr, mkCanvas, mulberry32 } from "./noise";

export const defaultFx = (): Fx => ({
  halftone: 0,
  halftoneColor: false,
  halftoneAngle: 45,
  bw: 0,
  fade: 0,
  yellow: 0,
  grain: 0,
  contrast: 0,
  brightness: 0,
  copy: 0,
  crease: 0.7,
});

export function fxIsIdentity(fx: Fx) {
  return (
    !fx.halftone &&
    !fx.bw &&
    !fx.fade &&
    !fx.yellow &&
    !fx.grain &&
    !fx.contrast &&
    !fx.brightness &&
    !fx.copy
  );
}

const PAPER = "#f6f4ee";
const INK = "#171615";

let work: HTMLCanvasElement | null = null;
function getWork(w: number, h: number) {
  if (!work) work = document.createElement("canvas");
  if (work.width !== w || work.height !== h) {
    work.width = w;
    work.height = h;
  }
  const ctx = work.getContext("2d", { willReadFrequently: true })!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

function toneAdjust(img: ImageData, fx: Fx) {
  const d = img.data;
  const cf = fx.contrast >= 0 ? 1 + fx.contrast * 1.6 : 1 + fx.contrast * 0.75;
  const br = fx.brightness * 90;
  const m = fx.copy > 0 ? 1 : Math.min(1, fx.bw + fx.fade * 0.45 * (1 - fx.bw));
  const copy = fx.copy;
  const k = 1 + copy * 7;
  const fade = fx.fade;
  const doCB = cf !== 1 || br !== 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    let r = d[i];
    let g = d[i + 1];
    let b = d[i + 2];
    if (doCB) {
      r = (r - 128) * cf + 128 + br;
      g = (g - 128) * cf + 128 + br;
      b = (b - 128) * cf + 128 + br;
    }
    if (m > 0) {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r += (gray - r) * m;
      g += (gray - g) * m;
      b += (gray - b) * m;
    }
    if (copy > 0) {
      let v = (r - 118) * k + 128;
      v = v < 0 ? 0 : v > 255 ? 255 : v;
      r = g = b = v;
    }
    if (fade > 0) {
      r = r * (1 - 0.5 * fade) + 255 * 0.3 * fade + 6 * fade;
      g = g * (1 - 0.5 * fade) + 255 * 0.3 * fade + 2 * fade;
      b = b * (1 - 0.5 * fade) + 255 * 0.3 * fade - 6 * fade;
    }
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  }
}

function halftone(
  src: HTMLCanvasElement,
  img: ImageData,
  w: number,
  h: number,
  cell: number,
  angle: number,
  color: boolean
) {
  const H = mkCanvas(w, h);
  const hx = H.getContext("2d")!;
  hx.fillStyle = PAPER;
  hx.fillRect(0, 0, w, h);
  const d = img.data;
  const th = (angle * Math.PI) / 180;
  const c = Math.cos(th);
  const s = Math.sin(th);
  const cx0 = w / 2;
  const cy0 = h / 2;
  const R = Math.hypot(w, h) / 2;
  const nI = Math.ceil(R / cell) + 1;
  const off = cell * 0.3;
  const px = (x: number, y: number) => {
    const xi = Math.min(w - 1, Math.max(0, Math.round(x)));
    const yi = Math.min(h - 1, Math.max(0, Math.round(y)));
    return (yi * w + xi) * 4;
  };
  const offs = [
    [0, 0],
    [off, 0],
    [-off, 0],
    [0, off],
    [0, -off],
  ];
  if (!color) {
    hx.fillStyle = INK;
    hx.beginPath();
  }
  for (let j = -nI; j <= nI; j++) {
    for (let i = -nI; i <= nI; i++) {
      const gx = i * cell;
      const gy = j * cell;
      const x = cx0 + gx * c - gy * s;
      const y = cy0 + gx * s + gy * c;
      if (x < -cell || y < -cell || x > w + cell || y > h + cell) continue;
      const ci = px(x, y);
      if (d[ci + 3] < 12) continue;
      let lr = 0,
        lg = 0,
        lb = 0;
      for (const [ox, oy] of offs) {
        const k = px(x + ox, y + oy);
        lr += d[k];
        lg += d[k + 1];
        lb += d[k + 2];
      }
      lr /= 5;
      lg /= 5;
      lb /= 5;
      const lum = (0.299 * lr + 0.587 * lg + 0.114 * lb) / 255;
      const r = cell * 0.56 * Math.sqrt(Math.max(0, 1 - lum));
      if (r < 0.25) continue;
      if (color) {
        hx.fillStyle = `rgb(${lr * 0.85 | 0},${lg * 0.85 | 0},${lb * 0.85 | 0})`;
        hx.beginPath();
        hx.arc(x, y, r, 0, Math.PI * 2);
        hx.fill();
      } else {
        hx.moveTo(x + r, y);
        hx.arc(x, y, r, 0, Math.PI * 2);
      }
    }
  }
  if (!color) hx.fill();
  hx.globalCompositeOperation = "destination-in";
  hx.drawImage(src, 0, 0);
  return H;
}

function finishPass(img: ImageData, fx: Fx, w: number, h: number, seed: number) {
  const d = img.data;
  const y = fx.yellow;
  const gr = fx.grain * 55;
  const rng = mulberry32(seed);
  const edge = Math.max(8, 0.18 * Math.min(w, h));
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    if (d[i + 3] === 0) continue;
    let r = d[i];
    let g = d[i + 1];
    let b = d[i + 2];
    if (y > 0) {
      const px = p % w;
      const py = (p / w) | 0;
      const ed = Math.min(px, w - 1 - px, py, h - 1 - py) / edge;
      let t = 1 - (ed > 1 ? 1 : ed);
      t = t * t;
      r *= (1 - 0.05 * y) * (1 - 0.16 * y * t);
      g *= (1 - 0.2 * y) * (1 - 0.28 * y * t);
      b *= (1 - 0.62 * y) * (1 - 0.5 * y * t);
    }
    if (gr > 0) {
      const n = (rng() - 0.5) * gr;
      r += n;
      g += n;
      b += n;
    }
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  }
}

function drawCreases(out: HTMLCanvasElement, creases: Crease[], intensity: number) {
  const w = out.width;
  const h = out.height;
  const T = mkCanvas(w, h);
  const tx = T.getContext("2d")!;
  const I = intensity;
  for (const cr of creases) {
    const x1 = cr.x1 + w / 2;
    const y1 = cr.y1 + h / 2;
    const x2 = cr.x2 + w / 2;
    const y2 = cr.y2 + h / 2;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const L = Math.hypot(dx, dy);
    if (L < 4) continue;
    const ux = dx / L;
    const uy = dy / L;
    const nx = -uy;
    const ny = ux;
    const rng = mulberry32(cr.seed);
    const step = 2.5;
    const N = Math.max(1, Math.ceil(L / step));
    tx.lineCap = "round";
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      // 两端收住，折痕不会像一条硬线直接切出纸边
      const e = Math.pow(
        Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.035) / 0.93))),
        0.5
      );
      if (e <= 0.001) continue;
      const jitter = (rng() - 0.5) * 0.9 * e;
      const x = x1 + dx * t + nx * jitter;
      const y = y1 + dy * t + ny * jitter;
      const seg = step * 1.15;
      // 一侧的软阴影
      tx.strokeStyle = `rgba(22,16,10,${0.17 * I * e})`;
      tx.lineWidth = 3.4;
      tx.beginPath();
      tx.moveTo(x + nx * 2.4, y + ny * 2.4);
      tx.lineTo(x + nx * 2.4 + ux * seg, y + ny * 2.4 + uy * seg);
      tx.stroke();
      // 更宽的一层，让折痕有纸的厚度
      tx.strokeStyle = `rgba(22,16,10,${0.03 * I * e})`;
      tx.lineWidth = 7;
      tx.beginPath();
      tx.moveTo(x + nx * 3.4, y + ny * 3.4);
      tx.lineTo(x + nx * 3.4 + ux * seg, y + ny * 3.4 + uy * seg);
      tx.stroke();
      // 折起的一道亮脊
      tx.strokeStyle = `rgba(255,255,255,${0.3 * I * e})`;
      tx.lineWidth = 1.5;
      tx.beginPath();
      tx.moveTo(x - nx * 1.4, y - ny * 1.4);
      tx.lineTo(x - nx * 1.4 + ux * seg, y - ny * 1.4 + uy * seg);
      tx.stroke();
      // 折线本身
      tx.strokeStyle = `rgba(28,22,16,${0.16 * I * e})`;
      tx.lineWidth = 0.9;
      tx.beginPath();
      tx.moveTo(x, y);
      tx.lineTo(x + ux * seg, y + uy * seg);
      tx.stroke();
      // 零星纸纤维，避免折痕过于光滑
      if (rng() < 0.05) {
        const off = (rng() - 0.5) * 9;
        tx.strokeStyle = `rgba(255,255,255,${0.28 * I * e})`;
        tx.lineWidth = 0.6;
        tx.beginPath();
        tx.moveTo(x + nx * off, y + ny * off);
        tx.lineTo(x + nx * off + ux * seg * 2, y + ny * off + uy * seg * 2);
        tx.stroke();
      }
    }
  }
  tx.globalCompositeOperation = "destination-in";
  tx.drawImage(out, 0, 0);
  out.getContext("2d")!.drawImage(T, 0, 0);
}

/** 滑条左半段要够"温柔"：按 2.6 次幂缓起，最佳区间落在滑条中段 */
export function easeFx(f: Fx): Fx {
  const k = (v: number) => Math.pow(Math.min(1, Math.max(0, v)), 2.6);
  return {
    ...f,
    bw: k(f.bw),
    fade: k(f.fade),
    yellow: k(f.yellow),
    grain: k(f.grain),
    copy: k(f.copy),
    halftone: f.halftone > 0 ? Math.pow(f.halftone / 10, 1.6) * 10 : 0,
  };
}

export function renderFx(
  base: HTMLCanvasElement,
  fx0: Fx,
  creases: Crease[],
  seedKey: string
): HTMLCanvasElement {
  const identity = fxIsIdentity(fx0);
  const fx = easeFx(fx0);
  if (identity && creases.length === 0) return base;
  const w = base.width;
  const h = base.height;
  const out = mkCanvas(w, h);
  const octx = out.getContext("2d")!;
  if (!identity) {
    let ctx = getWork(w, h);
    ctx.drawImage(base, 0, 0);
    let img = ctx.getImageData(0, 0, w, h);
    if (fx.bw || fx.fade || fx.contrast || fx.brightness || fx.copy) {
      toneAdjust(img, fx);
    }
    if (fx.halftone > 0) {
      ctx.putImageData(img, 0, 0);
      const cell = 2.5 + fx.halftone * 1.3;
      const H = halftone(work!, img, w, h, cell, fx.halftoneAngle, fx.halftoneColor);
      ctx = getWork(w, h);
      ctx.drawImage(H, 0, 0);
      img = ctx.getImageData(0, 0, w, h);
    }
    if (fx.yellow || fx.grain) finishPass(img, fx, w, h, hashStr(seedKey));
    octx.putImageData(img, 0, 0);
  } else {
    octx.drawImage(base, 0, 0);
  }
  if (creases.length) drawCreases(out, creases, fx.crease);
  return out;
}

// ---- bitmap cache ----
interface Entry {
  key: string;
  canvas: HTMLCanvasElement;
}
const cache = new Map<string, Entry>();

export function getImageBitmap(layer: ImageLayer): HTMLCanvasElement {
  const key = `${layer.baseId}|${JSON.stringify(layer.fx)}|${layer.creases
    .map((c) => `${c.x1 | 0},${c.y1 | 0},${c.x2 | 0},${c.y2 | 0},${c.seed}`)
    .join(";")}`;
  const hit = cache.get(layer.id);
  if (hit && hit.key === key) {
    cache.delete(layer.id);
    cache.set(layer.id, hit);
    return hit.canvas;
  }
  const canvas = renderFx(layer.base, layer.fx, layer.creases, layer.baseId);
  cache.delete(layer.id);
  cache.set(layer.id, { key, canvas });
  if (cache.size > 28) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
  return canvas;
}
