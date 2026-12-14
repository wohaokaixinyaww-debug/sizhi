import type { Crease, ImageLayer, Pt } from "./types";
import { makeNoise, mkCanvas, mulberry32, uid } from "./noise";

export interface TearOpts {
  mode: "tear" | "cut";
  /** world px amplitude of the ragged edge */
  rough: number;
  /** world px width of the white paper core */
  rim: number;
  /** world px that fragments move apart */
  sep: number;
}

export interface TearResult {
  layers: ImageLayer[];
  /** target transforms after separation */
  targets: { x: number; y: number; rot: number }[];
  /** index (in layers) of the largest fragment */
  main: number;
  /** 真实毛糙裂口中线（世界坐标），用于沿裂口缝合 */
  edge?: Pt[];
  /** 撕口中点处的世界法线：分离时画幅只沿这个方向拉开 */
  normal?: Pt;
}

const PAD = 10;
const PAPER = "#f3f0e9";

function toLocal(layer: ImageLayer, p: Pt): Pt {
  const dx = p.x - layer.x;
  const dy = p.y - layer.y;
  const c = Math.cos(-layer.rot);
  const s = Math.sin(-layer.rot);
  return { x: (dx * c - dy * s) / layer.scale, y: (dx * s + dy * c) / layer.scale };
}

export function resample(pts: Pt[], step: number): Pt[] {
  if (pts.length < 2) return pts.slice();
  const out: Pt[] = [{ ...pts[0] }];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    let ax = pts[i - 1].x;
    let ay = pts[i - 1].y;
    const bx = pts[i].x;
    const by = pts[i].y;
    let seg = Math.hypot(bx - ax, by - ay);
    if (seg === 0) continue;
    while (carry + seg >= step) {
      const t = (step - carry) / seg;
      ax += (bx - ax) * t;
      ay += (by - ay) * t;
      out.push({ x: ax, y: ay });
      seg = Math.hypot(bx - ax, by - ay);
      carry = 0;
    }
    carry += seg;
  }
  const last = pts[pts.length - 1];
  const o = out[out.length - 1];
  if (Math.hypot(o.x - last.x, o.y - last.y) > step * 0.3) out.push({ ...last });
  return out;
}

export function movingAverage(pts: Pt[], win: number, passes = 1): Pt[] {
  let cur = pts;
  for (let p = 0; p < passes; p++) {
    const n = cur.length;
    const out: Pt[] = [];
    for (let i = 0; i < n; i++) {
      if (i === 0 || i === n - 1) {
        out.push(cur[i]);
        continue;
      }
      const r = Math.min(win, i, n - 1 - i);
      let sx = 0;
      let sy = 0;
      for (let k = -r; k <= r; k++) {
        sx += cur[i + k].x;
        sy += cur[i + k].y;
      }
      out.push({ x: sx / (2 * r + 1), y: sy / (2 * r + 1) });
    }
    cur = out;
  }
  return cur;
}

function endDir(pts: Pt[], fromEnd: boolean): Pt {
  const n = pts.length;
  const anchor = fromEnd ? pts[n - 1] : pts[0];
  let best = fromEnd ? pts[0] : pts[n - 1];
  for (let i = 1; i < n; i++) {
    const q = fromEnd ? pts[n - 1 - i] : pts[i];
    if (Math.hypot(q.x - anchor.x, q.y - anchor.y) >= 14) {
      best = q;
      break;
    }
    best = q;
  }
  let dx = fromEnd ? anchor.x - best.x : best.x - anchor.x;
  let dy = fromEnd ? anchor.y - best.y : best.y - anchor.y;
  const l = Math.hypot(dx, dy) || 1;
  dx /= l;
  dy /= l;
  // for the start we want the outward direction
  return fromEnd ? { x: dx, y: dy } : { x: -dx, y: -dy };
}

function polyPath(
  ctx: CanvasRenderingContext2D,
  pts: Pt[],
  nFirst: Pt,
  nLast: Pt,
  side: number,
  big: number
) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  const l = pts[pts.length - 1];
  const f = pts[0];
  ctx.lineTo(l.x + side * nLast.x * big, l.y + side * nLast.y * big);
  ctx.lineTo(f.x + side * nFirst.x * big, f.y + side * nFirst.y * big);
  ctx.closePath();
}

export function tearLayer(
  layer: ImageLayer,
  worldPath: Pt[],
  opts: TearOpts
): TearResult | null {
  const base = layer.base;
  const bw = base.width;
  const bh = base.height;
  const diag = Math.hypot(bw, bh);
  let local = worldPath.map((p) => toLocal(layer, p));
  // drop duplicates
  local = local.filter(
    (p, i) => i === 0 || Math.hypot(p.x - local[i - 1].x, p.y - local[i - 1].y) > 0.5
  );
  if (local.length < 2) return null;
  let total = 0;
  for (let i = 1; i < local.length; i++)
    total += Math.hypot(local[i].x - local[i - 1].x, local[i].y - local[i - 1].y);
  if (total < 6 / layer.scale) return null;

  const step = Math.max(1.1, 2.2 / layer.scale);
  let pts = resample(local, step);
  if (pts.length > 6) pts = movingAverage(pts, 6, 3);
  // extend both ends
  const ext = diag + 60;
  const ds = endDir(pts, false);
  const de = endDir(pts, true);
  const a = pts[0];
  const b = pts[pts.length - 1];
  const full: Pt[] = [
    { x: a.x + ds.x * ext, y: a.y + ds.y * ext },
    ...pts,
    { x: b.x + de.x * ext, y: b.y + de.y * ext },
  ];
  let guide = resample(full, step);
  if (guide.length < 4) return null;
  // normals
  const n = guide.length;
  const normals: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = guide[Math.max(0, i - 3)];
    const p1 = guide[Math.min(n - 1, i + 3)];
    const tx = p1.x - p0.x;
    const ty = p1.y - p0.y;
    const l = Math.hypot(tx, ty) || 1;
    normals.push({ x: -ty / l, y: tx / l });
  }
  const sm: Pt[] = normals.map((_, i) => {
    let sx = 0;
    let sy = 0;
    let c = 0;
    for (let k = -4; k <= 4; k++) {
      const q = normals[Math.min(n - 1, Math.max(0, i + k))];
      sx += q.x;
      sy += q.y;
      c++;
    }
    const l = Math.hypot(sx, sy) || 1;
    return { x: sx / l, y: sy / l };
  });
  guide = guide.slice();

  const tear = opts.mode === "tear";
  const roughL = opts.rough / layer.scale;
  const rimL = opts.rim / layer.scale;
  const seed = Math.floor(Math.random() * 1e9);
  const nz = makeNoise(seed);
  const nzr1 = makeNoise(seed + 11);
  const nzr2 = makeNoise(seed + 23);
  const nzr3 = makeNoise(seed + 37);
  const nzr4 = makeNoise(seed + 41);
  const rng = mulberry32(seed + 5);
  const sc = layer.scale;

  const d1: number[] = new Array(n).fill(0);
  if (tear && roughL > 0) {
    let s = 0;
    for (let i = 0; i < n; i++) {
      if (i > 0) s += step;
      const ws = s * sc;
      let v =
        0.9 * nz(ws / 170) +
        0.55 * nz(ws / 58 + 10) +
        0.32 * nz(ws / 19 + 20) +
        0.17 * nz(ws / 6.5 + 30);
      v += (rng() - 0.5) * 0.28;
      // occasional sharp bites
      if (rng() < 0.012) v += (rng() - 0.5) * 1.4;
      d1[i] = v * roughL;
    }
  }

  const rimWidth = (i: number, which: number) => {
    if (!tear || rimL <= 0) return 0;
    const s = i * step * sc;
    const nA = which === 0 ? nzr1 : nzr3;
    const nB = which === 0 ? nzr2 : nzr4;
    const m1 = 0.5 + 0.5 * nA(s / 52 + which * 7);
    const m2 = 0.5 + 0.5 * nB(s / 13 + which * 5);
    const m3 = 0.5 + 0.5 * nB(s / 4 + 3);
    return rimL * (1.55 * Math.pow(m1, 1.4) + 0.35 * m2 + 0.22 * m3);
  };

  const E1: Pt[] = guide.map((p, i) => ({
    x: p.x + sm[i].x * d1[i],
    y: p.y + sm[i].y * d1[i],
  }));

  const BIG = diag * 4;
  const alphaData = getAlpha(base);
  const alphaAt = (x: number, y: number) => {
    const u = Math.round(x + bw / 2);
    const v = Math.round(y + bh / 2);
    if (u < 0 || v < 0 || u >= bw || v >= bh) return 0;
    return alphaData.data[v * bw + u];
  };

  const CW = bw + PAD * 2;
  const CH = bh + PAD * 2;

  interface Frag {
    canvas: HTMLCanvasElement;
    cx: number;
    cy: number;
    area: number;
    side: number;
  }
  const frags: Frag[] = [];

  for (const side of [1, -1]) {
    const C = mkCanvas(CW, CH);
    const cx = C.getContext("2d")!;
    cx.translate(CW / 2, CH / 2);
    const which = side === 1 ? 0 : 1;
    const E2: Pt[] = E1.map((p, i) => {
      const w = rimWidth(i, which);
      return { x: p.x + side * sm[i].x * w, y: p.y + side * sm[i].y * w };
    });
    const hasRim = tear && rimL > 0;
    if (hasRim) {
      const T = mkCanvas(CW, CH);
      const tx = T.getContext("2d")!;
      tx.translate(CW / 2, CH / 2);
      tx.fillStyle = PAPER;
      polyPath(tx, E1, sm[0], sm[n - 1], side, BIG);
      tx.fill();
      // soft inner shade along the paper core border
      tx.save();
      polyPath(tx, E1, sm[0], sm[n - 1], side, BIG);
      tx.clip();
      tx.strokeStyle = "rgba(60,48,36,0.22)";
      tx.lineWidth = 2.4;
      tx.lineJoin = "round";
      tx.beginPath();
      tx.moveTo(E2[0].x, E2[0].y);
      for (let i = 1; i < n; i++) tx.lineTo(E2[i].x, E2[i].y);
      tx.stroke();
      tx.restore();
      tx.globalCompositeOperation = "destination-in";
      tx.drawImage(base, -bw / 2, -bh / 2);
      cx.save();
      cx.setTransform(1, 0, 0, 1, 0, 0);
      cx.drawImage(T, 0, 0);
      cx.restore();
    }
    cx.save();
    polyPath(cx, hasRim ? E2 : E1, sm[0], sm[n - 1], side, BIG);
    cx.clip();
    cx.drawImage(base, -bw / 2, -bh / 2);
    cx.restore();

    // paper fibres
    if (hasRim || !tear) {
      if (tear) {
        const frng = mulberry32(seed + 77 + side);
        cx.lineCap = "round";
        for (let i = 2; i < n - 2; i++) {
          if (frng() > 0.55) continue;
          const p = E1[i];
          if (alphaAt(p.x, p.y) < 128) continue;
          const nn = sm[i];
          const cnt = 1 + Math.floor(frng() * 2.2);
          for (let k = 0; k < cnt; k++) {
            const len = 1.2 + Math.pow(frng(), 2.4) * 8;
            const ang = (frng() - 0.5) * 1.5;
            const dx = -side * nn.x;
            const dy = -side * nn.y;
            const ca = Math.cos(ang);
            const sa = Math.sin(ang);
            const ox = dx * ca - dy * sa;
            const oy = dx * sa + dy * ca;
            cx.strokeStyle = `rgba(250,248,242,${0.35 + frng() * 0.6})`;
            cx.lineWidth = 0.5 + frng() * 0.9;
            cx.beginPath();
            cx.moveTo(p.x + ox * -1.5, p.y + oy * -1.5);
            cx.lineTo(p.x + ox * len, p.y + oy * len);
            cx.stroke();
          }
        }
      }
    }

    // bbox
    const id = cx.getImageData(0, 0, CW, CH);
    // getImageData ignores transform
    const dd = id.data;
    let minX = CW,
      minY = CH,
      maxX = -1,
      maxY = -1,
      area = 0;
    for (let y = 0; y < CH; y++) {
      const row = y * CW * 4;
      for (let x = 0; x < CW; x++) {
        if (dd[row + x * 4 + 3] > 10) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          area++;
        }
      }
    }
    if (maxX < 0 || area < 40) continue;
    minX = Math.max(0, minX - 2);
    minY = Math.max(0, minY - 2);
    maxX = Math.min(CW - 1, maxX + 2);
    maxY = Math.min(CH - 1, maxY + 2);
    const fw = maxX - minX + 1;
    const fh = maxY - minY + 1;
    const out = mkCanvas(fw, fh);
    out.getContext("2d")!.drawImage(C, -minX, -minY);
    frags.push({
      canvas: out,
      cx: (minX + maxX + 1) / 2 - CW / 2,
      cy: (minY + maxY + 1) / 2 - CH / 2,
      area,
      side,
    });
  }
  if (frags.length < 2) return null;

  // world-space normal of the tear at its midpoint
  const cr = Math.cos(layer.rot);
  const sr = Math.sin(layer.rot);
  const toWorld = (p: Pt): Pt => ({
    x: layer.x + (p.x * cr - p.y * sr) * layer.scale,
    y: layer.y + (p.x * sr + p.y * cr) * layer.scale,
  });
  const nm = sm[Math.floor(n / 2)];
  const nW = { x: nm.x * cr - nm.y * sr, y: nm.x * sr + nm.y * cr };

  const layers: ImageLayer[] = [];
  const targets: TearResult["targets"] = [];
  let main = 0;
  frags.forEach((f, idx) => {
    const pos = toWorld({ x: f.cx, y: f.cy });
    const id = uid("l");
    const creases: Crease[] = layer.creases.map((c) => ({
      ...c,
      x1: c.x1 - f.cx,
      y1: c.y1 - f.cy,
      x2: c.x2 - f.cx,
      y2: c.y2 - f.cy,
    }));
    layers.push({
      ...layer,
      id,
      name: layer.name.replace(/·\d+$/, "") + "·" + (idx + 1),
      base: f.canvas,
      baseId: uid("b"),
      x: pos.x,
      y: pos.y,
      creases,
    });
    // target: 严格沿法线对称退开（两片各走 sep/2），不旋转 —— 旋转会让靠近铰链的一片位移偏小，缝隙就不等了
    const push = (opts.sep / 2) * f.side;
    const px = pos.x + nW.x * push;
    const py = pos.y + nW.y * push;
    targets.push({ x: px, y: py, rot: layer.rot });
    if (f.area > frags[main].area) main = idx;
  });
  // 真实裂口中线：E1 才是毛糙的缝，guide 只是手指划的直线。
  // 两端各有一段是为了把纸彻底切开而补长的，缝合只取原来划过的那段。
  const kA = Math.max(0, Math.min(n - 2, Math.round(ext / step)));
  const kB = Math.max(kA + 1, n - 1 - kA);
  const edge = E1.slice(kA, kB + 1).map(toWorld);

  return { layers, targets, main, edge, normal: nW };
}

// ---- alpha mask cache ----
const alphaCache = new WeakMap<HTMLCanvasElement, { w: number; h: number; data: Uint8Array }>();
export function getAlpha(c: HTMLCanvasElement) {
  let hit = alphaCache.get(c);
  if (hit) return hit;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const id = ctx.getImageData(0, 0, c.width, c.height);
  const data = new Uint8Array(c.width * c.height);
  for (let i = 0; i < data.length; i++) data[i] = id.data[i * 4 + 3];
  hit = { w: c.width, h: c.height, data };
  alphaCache.set(c, hit);
  return hit;
}

export function makeCrease(layer: ImageLayer, a: Pt, b: Pt): Crease | null {
  const p = toLocal(layer, a);
  const q = toLocal(layer, b);
  if (Math.hypot(p.x - q.x, p.y - q.y) < 4) return null;
  return { x1: p.x, y1: p.y, x2: q.x, y2: q.y, seed: Math.floor(Math.random() * 1e9) };
}
