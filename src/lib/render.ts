import type { Artboard, Layer } from "./types";
import { getImageBitmap } from "./fx";
import { getStitchBuiltList, drawThread, stitchSize, stitchPathsOf } from "./thread";
import { getAlpha } from "./tear";
import { mkCanvas } from "./noise";

export function layerSize(l: Layer) {
  return l.kind === "image" ? { w: l.base.width, h: l.base.height } : stitchSize(l);
}

export function drawLayer(
  ctx: CanvasRenderingContext2D,
  layer: Layer,
  opt: { alpha?: number; shadowK?: number; shadow?: number } = {}
) {
  if (layer.kind === "stitch") {
    // 缝线按当前视口实时画矢量：放大不会糊，也不会有圆点/横线
    const built = getStitchBuiltList(layer);
    if (!built.some((b) => b.path.length >= 2)) return;
    ctx.save();
    ctx.translate(layer.x, layer.y);
    ctx.rotate(layer.rot);
    ctx.scale(layer.scale, layer.scale);
    ctx.globalAlpha = layer.opacity * (opt.alpha ?? 1);
    ctx.globalCompositeOperation = layer.blend;
    for (const b of built) {
      if (b.path.length < 2) continue;
      drawThread(
        ctx,
        b,
        layer.color,
        layer.width,
        (opt.shadowK ?? 1) * layer.scale,
        layer.seed,
        layer.seam,
        layer.cross
      );
    }
    ctx.restore();
    return;
  }
  const c = getImageBitmap(layer);
  const w = layer.base.width;
  const h = layer.base.height;
  ctx.save();
  ctx.translate(layer.x, layer.y);
  ctx.rotate(layer.rot);
  ctx.scale(layer.scale, layer.scale);
  ctx.globalAlpha = layer.opacity * (opt.alpha ?? 1);
  ctx.globalCompositeOperation = layer.blend;
  if (opt.shadow && opt.shadowK && layer.blend === "source-over") {
    const k = opt.shadowK;
    ctx.shadowColor = `rgba(20,14,8,${0.1 + 0.4 * opt.shadow})`;
    ctx.shadowBlur = (3 + 10 * opt.shadow) * k;
    ctx.shadowOffsetX = 1.2 * k * (0.4 + opt.shadow);
    ctx.shadowOffsetY = 2.6 * k * (0.4 + opt.shadow);
  }
  ctx.drawImage(c, -w / 2, -h / 2, w, h);
  ctx.restore();
}

let grainPat: HTMLCanvasElement | null = null;
function getGrain() {
  if (grainPat) return grainPat;
  const c = mkCanvas(256, 256);
  const ctx = c.getContext("2d")!;
  const id = ctx.createImageData(256, 256);
  for (let i = 0; i < id.data.length; i += 4) {
    const v = 150 + Math.random() * 105;
    id.data[i] = v;
    id.data[i + 1] = v * 0.99;
    id.data[i + 2] = v * 0.96;
    id.data[i + 3] = 255;
  }
  ctx.putImageData(id, 0, 0);
  grainPat = c;
  return c;
}

let checkerPat: HTMLCanvasElement | null = null;
function getChecker() {
  if (checkerPat) return checkerPat;
  const c = mkCanvas(32, 32);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fbfaf7";
  ctx.fillRect(0, 0, 32, 32);
  ctx.fillStyle = "#e4e1da";
  ctx.fillRect(0, 0, 16, 16);
  ctx.fillRect(16, 16, 16, 16);
  checkerPat = c;
  return c;
}

export function drawBackground(
  ctx: CanvasRenderingContext2D,
  ab: Artboard,
  preview: boolean,
  origin: { x: number; y: number } = { x: 0, y: 0 }
) {
  const ox = origin.x;
  const oy = origin.y;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, ab.w, ab.h);
  ctx.clip();
  if (ab.color === null) {
    // color=null 且 preview=false 时什么都不画（单图模式：没有纸）
    if (preview) {
      ctx.fillStyle = ctx.createPattern(getChecker(), "repeat")!;
      ctx.fillRect(ox, oy, ab.w, ab.h);
    }
  } else {
    ctx.fillStyle = ab.color;
    ctx.fillRect(ox, oy, ab.w, ab.h);
  }
  const img = ab.bgImage;
  if (img) {
    const iw = img instanceof HTMLImageElement ? img.naturalWidth : img.width;
    const ih = img instanceof HTMLImageElement ? img.naturalHeight : img.height;
    if (ab.bgFit === "stretch") ctx.drawImage(img, ox, oy, ab.w, ab.h);
    else if (ab.bgFit === "tile") {
      ctx.save();
      ctx.beginPath();
      ctx.rect(ox, oy, ab.w, ab.h);
      ctx.clip();
      const pat = ctx.createPattern(img, "repeat");
      if (pat) {
        ctx.fillStyle = pat;
        ctx.fillRect(ox, oy, ab.w, ab.h);
      }
      ctx.restore();
    } else {
      const s =
        ab.bgFit === "cover"
          ? Math.max(ab.w / iw, ab.h / ih)
          : Math.min(ab.w / iw, ab.h / ih);
      const dw = iw * s;
      const dh = ih * s;
      ctx.drawImage(img, ox + (ab.w - dw) / 2, oy + (ab.h - dh) / 2, dw, dh);
    }
  }
  if (ab.grain > 0 && (ab.color !== null || img)) {
    ctx.globalCompositeOperation = "multiply";
    ctx.globalAlpha = ab.grain * 0.55;
    const pat = ctx.createPattern(getGrain(), "repeat");
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(ox, oy, ab.w, ab.h);
    }
  }
  ctx.restore();
}

export function drawScene(
  ctx: CanvasRenderingContext2D,
  layers: Layer[],
  ab: Artboard,
  k: number,
  preview: boolean,
  noBg = false,
  origin: { x: number; y: number } = { x: 0, y: 0 }
) {
  if (!noBg) drawBackground(ctx, ab, preview, origin);
  ctx.save();
  ctx.beginPath();
  ctx.rect(origin.x, origin.y, ab.w, ab.h);
  ctx.clip();
  for (const l of layers) {
    if (!l.visible) continue;
    drawLayer(ctx, l, { shadow: ab.shadow, shadowK: k });
  }
  ctx.restore();
}

// ---- hit testing ----
export function toLocal(l: Layer, wx: number, wy: number) {
  const dx = wx - l.x;
  const dy = wy - l.y;
  const c = Math.cos(-l.rot);
  const s = Math.sin(-l.rot);
  return { x: (dx * c - dy * s) / l.scale, y: (dx * s + dy * c) / l.scale };
}

export function hitLayer(
  layers: Layer[],
  wx: number,
  wy: number,
  tol: number,
  filter?: (l: Layer) => boolean
): Layer | null {
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    if (!l.visible || l.locked) continue;
    if (filter && !filter(l)) continue;
    const p = toLocal(l, wx, wy);
    const t = tol / l.scale;
    if (l.kind === "image") {
      const bw = l.base.width;
      const bh = l.base.height;
      const u = p.x + bw / 2;
      const v = p.y + bh / 2;
      if (u < -t || v < -t || u > bw + t || v > bh + t) continue;
      const a = getAlpha(l.base);
      const r = Math.min(40, Math.ceil(t));
      const stepPx = Math.max(1, Math.floor(r / 4));
      for (let dy = -r; dy <= r; dy += stepPx) {
        for (let dx = -r; dx <= r; dx += stepPx) {
          const x = Math.round(u + dx);
          const y = Math.round(v + dy);
          if (x < 0 || y < 0 || x >= bw || y >= bh) continue;
          if (a.data[y * bw + x] > 40) return l;
        }
      }
    } else {
      const lim = Math.max(t, l.width * 1.2);
      const paths = stitchPathsOf(l);
      // 字符/图案是一块整体：点进包围盒就算选中，不用正好戳中细线
      if (l.text || paths.length > 1) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const path of paths)
          for (const q of path) {
            if (q.x < minX) minX = q.x;
            if (q.x > maxX) maxX = q.x;
            if (q.y < minY) minY = q.y;
            if (q.y > maxY) maxY = q.y;
          }
        if (p.x >= minX - lim && p.x <= maxX + lim && p.y >= minY - lim && p.y <= maxY + lim)
          return l;
        continue;
      }
      for (const path of paths) {
        for (let j = 1; j < path.length; j++) {
          const a = path[j - 1];
          const b = path[j];
          // p 已经是图层局部坐标，路径也按局部坐标比较
          if (distSeg(p.x, p.y, a.x, a.y, b.x, b.y) <= lim) return l;
        }
      }
    }
  }
  return null;
}

function distSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

export function layerCorners(l: Layer) {
  const { w, h } = layerSize(l);
  const c = Math.cos(l.rot);
  const s = Math.sin(l.rot);
  return [
    [-w / 2, -h / 2],
    [w / 2, -h / 2],
    [w / 2, h / 2],
    [-w / 2, h / 2],
  ].map(([x, y]) => ({
    x: l.x + (x * c - y * s) * l.scale,
    y: l.y + (x * s + y * c) * l.scale,
  }));
}

export async function exportImage(
  layers: Layer[],
  ab: Artboard,
  scale: number,
  format: "png" | "jpeg",
  box?: { x: number; y: number; w: number; h: number },
  noBg = false
): Promise<Blob | null> {
  const b = box ?? { x: 0, y: 0, w: ab.w, h: ab.h };
  const c = mkCanvas(Math.round(b.w * scale), Math.round(b.h * scale));
  const ctx = c.getContext("2d")!;
  if (format === "jpeg") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
  }
  ctx.scale(scale, scale);
  if (b.x || b.y) ctx.translate(-b.x, -b.y);
  drawScene(ctx, layers, { ...ab, w: b.w, h: b.h }, scale, false, noBg);
  return new Promise((res) => c.toBlob((b2) => res(b2), `image/${format}`, 0.93));
}
