import type { Artboard, ImageLayer, Layer } from "./types";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 画幅 = 页面矩形（世界坐标）。
 * - free ：自由画布，明确宽高，原点在 0,0
 * - ratio：固定比例，画幅 = 基准原图矩形，撕开时只沿撕口法线方向外扩（左右撕只加宽）
 * - 选了比例预设时，围绕基准中心按比例补齐（多出的部分是纸，不是任意画布）
 */
export function pageBoxOf(layers: Layer[], ab: Artboard): Box {
  const fr = ab.frame;
  if (fr.kind === "free") return { x: 0, y: 0, w: ab.w, h: ab.h };

  const target = layers.find(
    (l) => l.id === fr.layerId && l.kind === "image"
  ) as ImageLayer | undefined;
  let cx = 0;
  let cy = 0;
  let w = ab.w;
  let h = ab.h;
  let rot = 0;
  if (target) {
    if (target.tear) {
      const r = target.tear;
      cx = r.x;
      cy = r.y;
      rot = r.rot;
      w = r.source.width * r.scale;
      h = r.source.height * r.scale;
    } else {
      cx = target.x;
      cy = target.y;
      rot = target.rot;
      w = target.base.width * target.scale;
      h = target.base.height * target.scale;
    }
  }
  const c = Math.cos(rot);
  const sn = Math.sin(rot);
  const hw = w / 2;
  const hh = h / 2;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    const lx = sx * hw;
    const ly = sy * hh;
    const x = cx + lx * c - ly * sn;
    const y = cy + lx * sn + ly * c;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  // 撕开后只沿撕开方向外扩：竖直撕开、左右分开时只加宽，高度不变
  if (target?.tear) {
    const r = target.tear;
    const n = r.normal ?? pathNormal(r.path);
    const g = r.sep / 2;
    const gx = g * Math.abs(n.x);
    const gy = g * Math.abs(n.y);
    minX -= gx;
    maxX += gx;
    minY -= gy;
    maxY += gy;
  }
  let boxW = maxX - minX;
  let boxH = maxY - minY;
  const ratio = fr.ratio;
  if (ratio && ratio > 0) {
    const ecx = (minX + maxX) / 2;
    const ecy = (minY + maxY) / 2;
    if (boxW / boxH > ratio) boxH = boxW / ratio;
    else boxW = boxH * ratio;
    minX = ecx - boxW / 2;
    minY = ecy - boxH / 2;
  }
  return { x: minX, y: minY, w: boxW, h: boxH };
}

/** 画幅中心：文字/字符落点用 */
export function pageCenter(layers: Layer[], ab: Artboard) {
  const b = pageBoxOf(layers, ab);
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
}

/** 撕口中点处的法线（老记录没有 normal 时的兜底） */
function pathNormal(path: { x: number; y: number }[]): { x: number; y: number } {
  if (path.length < 2) return { x: 1, y: 0 };
  const m = Math.max(1, Math.floor(path.length / 2));
  const a = path[m - 1];
  const b = path[Math.min(path.length - 1, m)];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy) || 1;
  return { x: -dy / l, y: dx / l };
}
