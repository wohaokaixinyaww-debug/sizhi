import type { Pt } from "./types";
import { mkCanvas } from "./noise";
import { resample } from "./tear";

/**
 * 文字 → 单线笔画（刺绣路径）。
 * 系统字体先画成位图，细化成骨架，再沿骨架抽出折线。
 * 中文/英文都一样：得到的是"写字的那根线"，不是描边轮廓。
 */

/** 可绣的字体：都用系统自带，不额外加载字库 */
export const TEXT_FONTS: { id: string; label: string; css: string }[] = [
  {
    id: "sans",
    label: "黑体",
    css: `"PingFang SC","HarmonyOS Sans SC","Noto Sans SC","Microsoft YaHei",system-ui,sans-serif`,
  },
  {
    id: "serif",
    label: "宋体",
    css: `"Songti SC","STSong","SimSun","Noto Serif SC",serif`,
  },
  {
    id: "kai",
    label: "楷体",
    css: `"Kaiti SC","STKaiti","KaiTi","Noto Serif SC",serif`,
  },
  {
    id: "round",
    label: "圆体",
    css: `"Yuanti SC","YouYuan","Microsoft YaHei",sans-serif`,
  },
  {
    id: "hand",
    label: "手写",
    css: `"Xingkai SC","STXingkai","Segoe Script","KaiTi",cursive`,
  },
];

export function fontCss(id: string | undefined) {
  return (TEXT_FONTS.find((f) => f.id === id) ?? TEXT_FONTS[0]).css;
}

const FONT = (px: number, id?: string) => `${px}px ${fontCss(id)}`;

export function textToPaths(text: string, px: number, font?: string): Pt[][] {
  const src = text.replace(/\s+/g, " ").trim();
  if (!src) return [];

  // 1) 量字宽，画一张带留白的位图（加一点点描边，细笔画才能连成一根线）
  const probe = mkCanvas(8, 8).getContext("2d")!;
  probe.font = FONT(px, font);
  const tw = Math.ceil(probe.measureText(src).width);
  if (!tw) return [];
  const pad = Math.ceil(px * 0.4);
  const W = tw + pad * 2;
  const H = Math.ceil(px * 1.6) + pad * 2;
  const cv = mkCanvas(W, H);
  const ctx = cv.getContext("2d", { willReadFrequently: true })!;
  ctx.font = FONT(px, font);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = Math.max(2, px * 0.055);
  ctx.lineJoin = "round";
  const ty = H / 2;
  ctx.strokeText(src, pad, ty);
  ctx.fillText(src, pad, ty);

  // 2) 二值化 + 裁到字形的紧包围盒
  const data = ctx.getImageData(0, 0, W, H).data;
  let minX = W;
  let minY = H;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (data[(y * W + x) * 4 + 3] > 127) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return [];
  minX = Math.max(0, minX - 1);
  minY = Math.max(0, minY - 1);
  maxX = Math.min(W - 1, maxX + 1);
  maxY = Math.min(H - 1, maxY + 1);
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  let mask: Uint8Array = new Uint8Array(bw * bh);
  for (let y = 0; y < bh; y++)
    for (let x = 0; x < bw; x++)
      mask[y * bw + x] = data[((y + minY) * W + (x + minX)) * 4 + 3] > 127 ? 1 : 0;

  // 3) Zhang-Suen 细化 → 单像素骨架
  mask = thin(mask, bw, bh);

  // 4) 骨架 → 折线
  const chains = traceSkeleton(mask, bw, bh);

  // 5) 简化 + 平滑，缩放到以原点为中心、高度约等于 px
  const cx = bw / 2;
  const cy = bh / 2;
  const out: Pt[][] = [];
  for (const chain of chains) {
    if (chain.length < 2) continue;
    let pts = simplify(chain, 1.5);
    if (pts.length < 2) continue;
    pts = resample(pts, 2);
    if (pts.length < 2) continue;
    let len = 0;
    for (let i = 1; i < pts.length; i++)
      len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (len < 3) continue;
    out.push(pts.map((p) => ({ x: p.x - cx, y: p.y - cy })));
  }
  return out;
}

/* ---------------- Zhang-Suen ---------------- */

function thin(src: Uint8Array, W: number, H: number) {
  const img = src;
  for (let pass = 0; pass < 60; pass++) {
    let removed = 0;
    for (let step = 0; step < 2; step++) {
      const del: number[] = [];
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const i = y * W + x;
          if (!img[i]) continue;
          const p2 = img[i - W];
          const p3 = img[i - W + 1];
          const p4 = img[i + 1];
          const p5 = img[i + W + 1];
          const p6 = img[i + W];
          const p7 = img[i + W - 1];
          const p8 = img[i - 1];
          const p9 = img[i - W - 1];
          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (B < 2 || B > 6) continue;
          const A =
            (p2 === 0 && p3 === 1 ? 1 : 0) +
            (p3 === 0 && p4 === 1 ? 1 : 0) +
            (p4 === 0 && p5 === 1 ? 1 : 0) +
            (p5 === 0 && p6 === 1 ? 1 : 0) +
            (p6 === 0 && p7 === 1 ? 1 : 0) +
            (p7 === 0 && p8 === 1 ? 1 : 0) +
            (p8 === 0 && p9 === 1 ? 1 : 0) +
            (p9 === 0 && p2 === 1 ? 1 : 0);
          if (A !== 1) continue;
          if (step === 0 ? p2 * p4 * p6 || p4 * p6 * p8 : p2 * p4 * p8 || p2 * p6 * p8)
            continue;
          del.push(i);
        }
      }
      for (const i of del) img[i] = 0;
      removed += del.length;
    }
    if (!removed) break;
  }
  return img;
}

/* ---------------- 骨架连线 ---------------- */

const DIRS: [number, number][] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];

function traceSkeleton(mask: Uint8Array, W: number, H: number): Pt[][] {
  const N = W * H;
  const on = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x] === 1;

  const deg = new Uint8Array(N);
  const nodes: number[] = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!mask[i]) continue;
      let d = 0;
      for (const [dx, dy] of DIRS) if (on(x + dx, y + dy)) d++;
      deg[i] = d;
      if (d !== 2) nodes.push(i);
    }
  }

  const used = new Set<number>();
  const key = (a: number, b: number) => (a < b ? a * N + b : b * N + a);
  const paths: number[][] = [];

  const walk = (start: number, first: number, stopAtNode: boolean) => {
    const out = [start];
    let prev = start;
    let cur = first;
    used.add(key(prev, cur));
    for (let guard = 0; guard < N; guard++) {
      out.push(cur);
      if (stopAtNode && deg[cur] !== 2) break;
      const x = cur % W;
      const y = (cur - x) / W;
      let next = -1;
      for (const [dx, dy] of DIRS) {
        const nx = x + dx;
        const ny = y + dy;
        if (!on(nx, ny)) continue;
        const j = ny * W + nx;
        if (j === prev || used.has(key(cur, j))) continue;
        next = j;
        break;
      }
      if (next < 0) break;
      used.add(key(cur, next));
      prev = cur;
      cur = next;
      if (cur === start) {
        out.push(cur);
        break;
      }
    }
    return out;
  };

  for (const n of nodes) {
    const x = n % W;
    const y = (n - x) / W;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!on(nx, ny)) continue;
      const j = ny * W + nx;
      if (used.has(key(n, j))) continue;
      paths.push(walk(n, j, true));
    }
  }

  // 纯闭环：没有端点的图形（圆环、口字）
  for (let i = 0; i < N; i++) {
    if (!mask[i]) continue;
    const x = i % W;
    const y = (i - x) / W;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!on(nx, ny)) continue;
      const j = ny * W + nx;
      if (used.has(key(i, j))) continue;
      paths.push(walk(i, j, false));
    }
  }

  return paths.map((p) =>
    p.map((i) => {
      const x = i % W;
      return { x, y: (i - x) / W };
    })
  );
}

/* ---------------- Ramer-Douglas-Peucker ---------------- */

export function simplify(pts: Pt[], eps: number): Pt[] {
  if (pts.length <= 2) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    if (b - a < 2) continue;
    let maxD = -1;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = distToSeg(pts[i], pts[a], pts[b]);
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > eps && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
  return out;
}

function distToSeg(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (!l2) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}
