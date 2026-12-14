import type { Pt } from "./types";
import { mkCanvas } from "./noise";
import { resample } from "./tear";
import { simplify } from "./textstroke";

/**
 * emoji → 轮廓绣线。
 * 把 emoji 画成位图，取不透明区域的边界（外轮廓 + 内部孔洞），
 * 得到一组闭合折线当绣线轨迹——绣出来就是 emoji 的线框。
 */

export const EMOJI_FONT = `"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji","Segoe UI Symbol",sans-serif`;

const D: [number, number][] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];

export function emojiToPaths(char: string, px: number): Pt[][] {
  const S = Math.ceil(px * 1.5);
  const cv = mkCanvas(S, S);
  const ctx = cv.getContext("2d", { willReadFrequently: true })!;
  ctx.font = `${px}px ${EMOJI_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#fff";
  ctx.fillText(char, S / 2, S / 2 + px * 0.02);

  const data = ctx.getImageData(0, 0, S, S).data;

  // 1) alpha 掩膜 + 紧包围盒
  let minX = S;
  let minY = S;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      if (data[(y * S + x) * 4 + 3] > 127) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return [];

  // 四周留 1px 背景，轮廓不会贴到画布边缘
  const W = maxX - minX + 3;
  const H = maxY - minY + 3;
  const mask = new Uint8Array(W * H);
  for (let y = minY; y <= maxY; y++)
    for (let x = minX; x <= maxX; x++)
      if (data[(y * S + x) * 4 + 3] > 127) mask[(y - minY + 1) * W + (x - minX + 1)] = 1;

  const glyph = label(mask, W, H, 1);
  const holes = label(mask, W, H, 0);

  const minPerim = Math.max(6, px * 0.16);
  const loops: Pt[][] = [];

  // 2) 外轮廓
  for (const comp of glyph) {
    if (comp.pixels.length < 6) continue;
    const P = contour(comp.pixels, comp.on, W, H);
    const loop = finish(P, minPerim, px);
    if (loop) loops.push(loop);
  }

  // 3) 孔洞（内部透空）：只取不碰画布边缘的连通块
  for (const comp of holes) {
    if (comp.touchesBorder || comp.pixels.length < 6) continue;
    const P = contour(comp.pixels, comp.on, W, H);
    const loop = finish(P, minPerim, px);
    if (loop) loops.push(loop);
  }

  // 4) 以字形包围盒中心为原点
  const cx = W / 2;
  const cy = H / 2;
  return loops.map((p) => p.map((q) => ({ x: q.x - cx, y: q.y - cy })));
}

function finish(pts: Pt[], minPerim: number, px: number): Pt[] | null {
  if (pts.length < 4) return null;
  let len = 0;
  for (let i = 1; i < pts.length; i++)
    len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  len += Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
  if (len < minPerim) return null;
  const simp = simplify(pts, Math.max(0.9, px * 0.008));
  return resample(simp, 2);
}

/** 4 邻域连通块标记 */
function label(
  mask: Uint8Array,
  W: number,
  H: number,
  want: 0 | 1
): { pixels: number[]; on: Uint8Array; touchesBorder: boolean }[] {
  const seen = new Uint8Array(W * H);
  const out: { pixels: number[]; on: Uint8Array; touchesBorder: boolean }[] = [];
  for (let i = 0; i < W * H; i++) {
    if (seen[i] || mask[i] !== want) continue;
    const on = new Uint8Array(W * H);
    const pixels: number[] = [];
    let touchesBorder = false;
    const stack = [i];
    seen[i] = 1;
    on[i] = 1;
    while (stack.length) {
      const j = stack.pop()!;
      pixels.push(j);
      const x = j % W;
      const y = (j - x) / W;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) touchesBorder = true;
      const nb = [
        x > 0 ? j - 1 : -1,
        x < W - 1 ? j + 1 : -1,
        y > 0 ? j - W : -1,
        y < H - 1 ? j + W : -1,
      ];
      for (const k of nb) {
        if (k < 0 || seen[k] || mask[k] !== want) continue;
        seen[k] = 1;
        on[k] = 1;
        stack.push(k);
      }
    }
    out.push({ pixels, on, touchesBorder });
  }
  return out;
}

/** Moore 邻域边界追踪：返回闭合折线（不重复首点） */
function contour(pixels: number[], on: Uint8Array, W: number, H: number): Pt[] {
  // 起点：最上、最左的那个像素
  let start = pixels[0];
  let sy = Math.floor(start / W);
  for (const p of pixels) {
    const y = Math.floor(p / W);
    if (y < sy || (y === sy && p % W < start % W)) {
      start = p;
      sy = y;
    }
  }
  // 起点左侧一定是背景，从这里开始顺时针扫描
  let bdir = 4;
  const x0 = start % W;
  const y0 = sy;
  let cx = x0;
  let cy = y0;
  const out: Pt[] = [{ x: x0, y: y0 }];
  const guard = W * H * 4;
  for (let step = 0; step < guard; step++) {
    let found = -1;
    for (let k = 1; k <= 8; k++) {
      const d = (bdir + k) & 7;
      const nx = cx + D[d][0];
      const ny = cy + D[d][1];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (on[ny * W + nx]) {
        found = d;
        break;
      }
    }
    if (found < 0) break;
    cx += D[found][0];
    cy += D[found][1];
    if (cx === x0 && cy === y0) break;
    out.push({ x: cx, y: cy });
    bdir = (found + 4) & 7;
  }
  return out;
}
