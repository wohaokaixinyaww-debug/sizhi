import type { Pt, StitchLayer, StitchOpts } from "./types";

/**
 * 缝线：用户画一条轨迹，这里把它变成一串跨在缝口上的针脚。
 * 渲染按"真线"处理，而不是画一条线：
 * - 每针两端先扎针眼（暗孔 + 孔沿高光），线从孔里进出；
 * - 线身用横向渐变做圆感，边缘压暗、偏上一条窄高光；
 * - 线内叠斜向搓纹，放大看是纤维而不是塑料管；
 * - 线下有很淡的软投影，末梢带几根毛丝。
 */

export interface BuiltStitch {
  /** 平滑后的中线 */
  path: Pt[];
  spacing: number;
}

/* ---------------- 颜色 ---------------- */

function parse(c: string) {
  if (c.startsWith("rgb")) {
    const m = c.match(/[\d.]+/g);
    if (m && m.length >= 3) return { r: +m[0], g: +m[1], b: +m[2] };
  }
  const h = c.replace("#", "");
  const n = parseInt(h.length === 3 ? h.replace(/./g, (ch) => ch + ch) : h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** amt>0 提亮，amt<0 压暗 */
export function shade(hex: string, amt: number) {
  const { r, g, b } = parse(hex);
  const f = (c: number) =>
    Math.max(0, Math.min(255, Math.round(amt >= 0 ? c + (255 - c) * amt : c * (1 + amt))));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

/* ---------------- 几何 ---------------- */

function resample(pts: Pt[], step: number) {
  const out: Pt[] = [];
  let carry = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d < 1e-6) continue;
    let t = carry;
    while (t <= d) {
      out.push({ x: a.x + ((b.x - a.x) * t) / d, y: a.y + ((b.y - a.y) * t) / d });
      t += step;
    }
    carry = t - d;
  }
  const last = pts[pts.length - 1];
  if (
    last &&
    (!out.length ||
      Math.hypot(out[out.length - 1].x - last.x, out[out.length - 1].y - last.y) > step * 0.4)
  ) {
    out.push(last);
  }
  return out;
}

/** 手抖平滑：移动平均，让轨迹是手画的弧线而不是像素锯齿 */
function smooth(pts: Pt[], win: number, passes: number) {
  let p = pts;
  for (let k = 0; k < passes; k++) {
    const out = p.map((_, i) => {
      let sx = 0;
      let sy = 0;
      let n = 0;
      for (let j = i - win; j <= i + win; j++) {
        const q = p[Math.max(0, Math.min(p.length - 1, j))];
        sx += q.x;
        sy += q.y;
        n++;
      }
      return { x: sx / n, y: sy / n };
    });
    p = out;
  }
  return p;
}

function norm(a: Pt, b: Pt) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy) || 1;
  return { x: dx / d, y: dy / d, d };
}

function hash01(i: number, seed: number) {
  let x = (i * 374761393 + seed * 668265263) >>> 0;
  x = ((x ^ (x >>> 13)) * 1274126177) >>> 0;
  return (x >>> 0) / 4294967296;
}

const TAU = Math.PI * 2;

export function buildStitch(
  raw: Pt[],
  o: StitchOpts,
  _seed: number,
  closed: boolean,
  _width: number
): BuiltStitch {
  let pts = resample(raw.filter(Boolean), 3);
  if (pts.length < 2) return { path: pts, spacing: o.spacing };
  pts = smooth(pts, 2, 2);
  if (closed && pts.length > 2) pts = [...pts, pts[0]];
  return { path: pts, spacing: Math.max(9, o.spacing) };
}

/* ---------------- 绘制 ---------------- */

export function drawThread(
  ctx: CanvasRenderingContext2D,
  built: BuiltStitch,
  color: string,
  width: number,
  k: number,
  seed = 1,
  seam = false,
  cross = 0
) {
  const p = built.path;
  const n = p.length;
  if (n < 2) return;
  const w = Math.max(width, 1.05 / Math.max(0.2, k));
  const spacing = built.spacing;

  const arc = new Float64Array(n);
  for (let i = 1; i < n; i++) arc[i] = arc[i - 1] + norm(p[i - 1], p[i]).d;
  const total = arc[n - 1] || 0;
  if (total < 4) return;

  const at = (s: number) => {
    let lo = 0;
    let hi = n - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (arc[mid] <= s) lo = mid;
      else hi = mid;
    }
    const a = p[lo];
    const b = p[Math.min(n - 1, lo + 1)];
    const seg = Math.max(1e-6, arc[lo + 1] - arc[lo]);
    const f = Math.min(1, Math.max(0, (s - arc[lo]) / seg));
    const t = norm(a, b);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, tx: t.x, ty: t.y };
  };

  // 两种针法：
  // - seam：跨缝针脚，垂直（略带同向倾斜）越过撕口，两端扎进两侧纸面；
  // - 默认：沿轨迹走针，用于手绘的自由线迹。
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  if (seam) {
    // 所有针脚朝同一侧倾斜，像连续锁边，而不是一排直钉子
    const sign = hash01(5, seed) > 0.5 ? 1 : -1;
    const slant = sign * (0.26 + hash01(9, seed) * 0.1);
    const footprint = cross > 0 ? cross : Math.max(34, spacing * 2);
    // 斜着走，法向上的跨度仍要等于 footprint，这样两端才稳定落在纸上
    const reach = footprint / Math.cos(slant);
    let idx = 0;
    let s = spacing * 0.45;
    while (s < total - spacing * 0.2) {
      const q = at(s);
      const h1 = hash01(idx * 17 + 3, seed);
      const h2 = hash01(idx * 23 + 7, seed);
      const h3 = hash01(idx * 29 + 11, seed);
      const h4 = hash01(idx * 41 + 13, seed);

      const ang = Math.atan2(q.ty, q.tx) + Math.PI / 2 + slant + (h1 - 0.5) * 0.14;
      const half = reach * 0.5 * (0.94 + h2 * 0.1);
      const bow = (h4 - 0.5) * reach * 0.06;

      drawStitch(
        ctx,
        q.x,
        q.y,
        ang,
        half,
        bow,
        w * (0.94 + h3 * 0.1),
        color,
        shade(color, (h4 - 0.5) * 0.08),
        idx,
        seed
      );
      s += spacing * (0.9 + h4 * 0.18);
      idx++;
    }
  } else {
    // 平针：每针顺着轨迹走，针脚长短跟着针距走
    const len = Math.min(30, Math.max(10, spacing * 0.62));
    let idx = 0;
    let s = spacing * 0.4;
    while (s < total - spacing * 0.2) {
      const q = at(s);
      const h1 = hash01(idx * 17 + 3, seed);
      const h2 = hash01(idx * 23 + 7, seed);
      const h3 = hash01(idx * 29 + 11, seed);
      const h4 = hash01(idx * 41 + 13, seed);

      const ang = Math.atan2(q.ty, q.tx) + (h1 - 0.5) * 0.14;
      const cx = q.x;
      const cy = q.y;
      const half = (len * 0.5) * (0.88 + h2 * 0.24);
      const bow = (h4 - 0.5) * len * 0.12;

      drawStitch(ctx, cx, cy, ang, half, bow, w * (0.9 + h3 * 0.18), color, shade(color, (h4 - 0.5) * 0.08), idx, seed);
      s += spacing * (0.92 + h4 * 0.16);
      idx++;
    }
  }
  ctx.restore();
}

function drawStitch(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  ang: number,
  half: number,
  bow: number,
  w: number,
  color: string,
  tint: string,
  idx: number,
  seed: number
) {
  const dx = Math.cos(ang);
  const dy = Math.sin(ang);
  const nx = -dy;
  const ny = dx;
  const ax = cx + dx * half;
  const ay = cy + dy * half;
  const bx = cx - dx * half;
  const by = cy - dy * half;

  // 中线：轻微弯一点，像线被拉过去而不是一根直棍
  const N = 10;
  const cl: { x: number; y: number }[] = [];
  for (let j = 0; j <= N; j++) {
    const u = j / N;
    const t = u - 0.5;
    const off = bow * (1 - 4 * t * t) + Math.sin(u * Math.PI * 2 + idx) * half * 0.02;
    cl.push({ x: ax + (bx - ax) * u + nx * off, y: ay + (by - ay) * u + ny * off });
  }
  // 两端收细，中段鼓：线头钻进针眼
  const halfW = (u: number) => {
    const s = Math.sin(Math.PI * Math.min(1, Math.max(0, u)));
    return w * 0.5 * (0.82 + 0.18 * Math.pow(s, 0.3));
  };
  // 轮廓别太顺：每一点的宽度都带一点毛糙，线才不是一根塑料管
  const hwAt = (j: number) =>
    halfW(j / N) * (0.82 + hash01(idx * 37 + j * 7, seed) * 0.32);

  ctx.save();

  // 1) 两端的针眼：先画孔，线从上面盖过去，孔就只剩洞沿
  drawHole(ctx, ax, ay, ang, w, idx * 2 + 1, seed);
  drawHole(ctx, bx, by, ang, w, idx * 2 + 2, seed);

  // 2) 线身：横向明暗，两侧压暗、中间亮，线才有圆柱感；投影跟着线形走，不做大光晕
  const grad = ctx.createLinearGradient(
    cx + nx * w * 1.2,
    cy + ny * w * 1.2,
    cx - nx * w * 1.2,
    cy - ny * w * 1.2
  );
  grad.addColorStop(0, shade(tint, -0.1));
  grad.addColorStop(0.22, shade(tint, -0.02));
  grad.addColorStop(0.45, shade(tint, 0.04));
  grad.addColorStop(0.65, shade(tint, 0));
  grad.addColorStop(0.85, shade(tint, -0.06));
  grad.addColorStop(1, shade(tint, -0.11));

  const ribbon = (ox: number, oy: number) => {
    ctx.beginPath();
    for (let j = 0; j <= N; j++) {
      const hw = hwAt(j);
      const x = cl[j].x + nx * hw + ox;
      const y = cl[j].y + ny * hw + oy;
      if (j === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let j = N; j >= 0; j--) {
      const hw = hwAt(j);
      ctx.lineTo(cl[j].x - nx * hw + ox, cl[j].y - ny * hw + oy);
    }
    ctx.closePath();
  };

  // 绒边：先铺一层略宽、半透明的同色轮廓，线边就不会是刀切一样干净
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = shade(color, 0.04);
  ctx.beginPath();
  for (let j = 0; j <= N; j++) {
    const hw = hwAt(j) * 1.2;
    const x = cl[j].x + nx * hw;
    const y = cl[j].y + ny * hw;
    if (j === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  for (let j = N; j >= 0; j--) {
    const hw = hwAt(j) * 1.2;
    ctx.lineTo(cl[j].x - nx * hw, cl[j].y - ny * hw);
  }
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  // 毛边雾：把一缕同色线模糊一遍垫在底下，边缘会自然散开，不会有刀切感
  ctx.save();
  ctx.filter = `blur(${Math.max(0.45, w * 0.16)}px)`;
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = color;
  ctx.lineWidth = w * 1.15;
  ctx.beginPath();
  for (let j = 0; j <= N; j++) {
    if (j === 0) ctx.moveTo(cl[j].x, cl[j].y);
    else ctx.lineTo(cl[j].x, cl[j].y);
  }
  ctx.stroke();
  ctx.restore();

  ribbon(0, 0);
  ctx.fillStyle = grad;
  ctx.shadowColor = "rgba(30,20,14,0.08)";
  ctx.shadowBlur = Math.max(0.5, w * 0.08);
  ctx.shadowOffsetY = Math.max(0.4, w * 0.08);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // 3) 线内纤维：几股深浅不一的细线顺着针脚走，避免整块塑料感
  ctx.save();
  ribbon(0, 0);
  ctx.clip();
  for (const f of [-1, 0, 1]) {
    ctx.strokeStyle =
      f === 0 ? "rgba(255,255,255,0.035)" : f < 0 ? "rgba(28,12,8,0.09)" : "rgba(255,240,230,0.04)";
    ctx.lineWidth = Math.max(0.5, w * 0.2);
    ctx.beginPath();
    for (let j = 0; j <= N; j++) {
      const hw = hwAt(j) * 0.42 * f;
      const x = cl[j].x + nx * hw;
      const y = cl[j].y + ny * hw;
      if (j === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // 搓纹：斜向的细纹，被线身裁掉，只留在线上
  const ribs = Math.max(2, Math.round(half / Math.max(2.2, w * 0.9)));
  for (let r = 1; r < ribs; r++) {
    const u = r / ribs;
    const j = Math.round(u * N);
    const hw = hwAt(j);
    const px = cl[j].x + nx * hw * 0.9;
    const py = cl[j].y + ny * hw * 0.9;
    const qx = cl[j].x - nx * hw * 0.9 + dx * w * 0.32;
    const qy = cl[j].y - ny * hw * 0.9 + dy * w * 0.32;
    ctx.strokeStyle = "rgba(24,14,10,0.07)";
    ctx.lineWidth = Math.max(0.5, w * 0.14);
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(qx, qy);
    ctx.stroke();
  }
  ctx.restore();

  // 4) 毛边：针脚两侧长出细短的绒毛，这是"毛线"和"电线"的分界
  const hairs = Math.max(14, Math.round(half / Math.max(0.75, w * 0.22)));
  for (let f = 0; f < hairs; f++) {
    const u = hash01(idx * 53 + f, seed);
    const j = Math.max(0, Math.min(N, Math.round(u * N)));
    const side = f % 2 === 0 ? 1 : -1;
    const hw = hwAt(j);
    const ex = cl[j].x + nx * hw * side;
    const ey = cl[j].y + ny * hw * side;
    const h2 = hash01(idx * 61 + f * 3, seed);
    const a = ang + (side > 0 ? 0 : Math.PI) + (h2 - 0.5) * 2.1;
    const l = w * (0.14 + h2 * 0.36);
    const mx = ex + Math.cos(a) * l * 0.55 + Math.cos(a + 1.4) * l * 0.3;
    const my = ey + Math.sin(a) * l * 0.55 + Math.sin(a + 1.4) * l * 0.3;
    ctx.globalAlpha = 0.14 + h2 * 0.18;
    ctx.strokeStyle = shade(color, h2 > 0.6 ? 0.2 : h2 < 0.3 ? -0.14 : 0.03);
    ctx.lineWidth = Math.max(0.28, w * 0.045);
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.quadraticCurveTo(mx, my, ex + Math.cos(a) * l, ey + Math.sin(a) * l);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // 5) 下沿压暗，压住浮起来的感觉
  ctx.globalAlpha = 0.1;
  ctx.strokeStyle = "rgb(30,18,12)";
  ctx.lineWidth = Math.max(0.5, w * 0.24);
  ctx.beginPath();
  for (let j = 0; j <= N; j++) {
    const hw = hwAt(j) * 0.92;
    const x = cl[j].x - nx * hw + 0.35 * w * 0.4;
    const y = cl[j].y - ny * hw + 0.8 * w * 0.4;
    if (j === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.restore();
}

/** 针眼：外圈是纸被线顶起的软阴影，里面是深孔，左上留一圈高光 */
function drawHole(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ang: number,
  w: number,
  i: number,
  seed: number
) {
  const r = Math.max(0.9, w * (0.22 + hash01(i, seed) * 0.04));
  const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r * 1.15);
  g.addColorStop(0, "rgba(12,8,6,0.4)");
  g.addColorStop(0.65, "rgba(20,13,9,0.16)");
  g.addColorStop(1, "rgba(20,13,9,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(x, y + r * 0.05, r * 1.15, r * 1, ang, 0, TAU);
  ctx.fill();

  ctx.fillStyle = "rgba(10,7,5,0.32)";
  ctx.beginPath();
  ctx.ellipse(x, y, r * 0.66, r * 0.48, ang, 0, TAU);
  ctx.fill();
}

/* ---------------- 拖动时的针 ---------------- */

/** 银灰渐变、有针眼，线从针眼里穿出来 */
export function drawNeedle(
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  bx: number,
  by: number
) {
  let dx = bx - ax;
  let dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 1) {
    dx = 1;
    dy = 0;
  } else {
    dx /= len;
    dy /= len;
  }
  const px = -dy;
  const py = dx;
  const tip = { x: bx + dx * 15, y: by + dy * 15 };
  const back = { x: bx - dx * 19, y: by - dy * 19 };
  const w = 3.1;
  const shape = (ox: number, oy: number) => {
    ctx.beginPath();
    ctx.moveTo(tip.x + ox, tip.y + oy);
    ctx.lineTo(back.x + px * w + ox, back.y + py * w + oy);
    ctx.quadraticCurveTo(
      back.x + dx * 2.5 + ox,
      back.y + dy * 2.5 + oy,
      back.x - px * w + ox,
      back.y - py * w + oy
    );
    ctx.closePath();
  };
  ctx.save();
  shape(1.4, 2.2);
  ctx.fillStyle = "rgba(24,18,12,0.2)";
  ctx.fill();
  const g = ctx.createLinearGradient(
    back.x + px * w,
    back.y + py * w,
    back.x - px * w,
    back.y - py * w
  );
  g.addColorStop(0, "#5e636b");
  g.addColorStop(0.22, "#b9bec4");
  g.addColorStop(0.42, "#f5f5f2");
  g.addColorStop(0.6, "#c3c7cc");
  g.addColorStop(1, "#757a81");
  shape(0, 0);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = "rgba(60,62,68,0.55)";
  ctx.lineWidth = 0.6;
  ctx.stroke();
  ctx.save();
  ctx.translate(back.x + dx * 5.2, back.y + dy * 5.2);
  ctx.rotate(Math.atan2(dy, dx));
  ctx.fillStyle = "rgba(41,43,48,0.9)";
  ctx.beginPath();
  ctx.ellipse(0, 0, 3.1, 0.8, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,0.65)";
  ctx.lineWidth = 0.55;
  ctx.beginPath();
  ctx.moveTo(tip.x - dx * 3, tip.y - dy * 3);
  ctx.lineTo(back.x + px * w * 0.55, back.y + py * w * 0.55);
  ctx.stroke();
  ctx.restore();
}

/* ---------------- 图层几何 ---------------- */

export function stitchPathsOf(l: StitchLayer): Pt[][] {
  if (l.paths && l.paths.length) return l.paths;
  return [l.path];
}

export function stitchSize(l: StitchLayer) {
  // 针脚横向伸出轨迹之外，边界要跟着放大，否则选中框/裁切会切掉针眼
  const pad = l.seam
    ? Math.max(l.width * 3 + 8, (l.cross ?? l.spacing * 2) * 0.8 + 8)
    : Math.max(l.width * 3 + 8, l.spacing * 0.85);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const path of stitchPathsOf(l)) {
    for (const p of path) {
      const x = p.x * l.scale;
      const y = p.y * l.scale;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (!isFinite(minX)) return { w: 1, h: 1, ox: 0, oy: 0 };
  return {
    w: maxX - minX + pad * 2,
    h: maxY - minY + pad * 2,
    ox: minX - pad,
    oy: minY - pad,
  };
}

const cache = new WeakMap<StitchLayer, { key: string; built: BuiltStitch[] }>();

export function getStitchBuiltList(l: StitchLayer): BuiltStitch[] {
  const ps = stitchPathsOf(l);
  const key =
    `${l.spacing}|${l.seed}|${l.closed}|${l.width}|${l.text?.value ?? ""}|${l.text?.font ?? ""}|` +
    ps.map((p) => `${p.length}:${p[0] ? Math.round(p[0].x) + "." + Math.round(p[0].y) : ""}`).join(",");
  const hit = cache.get(l);
  if (hit && hit.key === key) return hit.built;
  const built = ps.map((p) =>
    buildStitch(p, { spacing: l.spacing }, l.seed, l.closed, l.width)
  );
  cache.set(l, { key, built });
  return built;
}

export function makeStitchLayer(
  paths: Pt[][],
  o: StitchOpts,
  color: string,
  width: number,
  seed: number,
  name: string,
  closed: boolean,
  text?: { value: string; size: number; font?: string }
): StitchLayer | null {
  const all = paths.flat();
  if (all.length < 2) return null;
  // 轨迹归一化：几何居中到原点，图层位置记中心。这样 stitchSize 的 ox/oy
  // 正好等于 -w/2 / -h/2，layerCorners、命中测试才对得上。
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of all) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const local = paths.map((p) => p.map((q) => ({ x: q.x - cx, y: q.y - cy })));
  const main = local.reduce((a, b) => (b.length > a.length ? b : a), local[0]);
  return {
    kind: "stitch",
    id: "s" + Math.random().toString(36).slice(2, 9),
    name,
    x: cx,
    y: cy,
    rot: 0,
    scale: 1,
    opacity: 1,
    blend: "source-over",
    visible: true,
    locked: false,
    path: main,
    paths: local,
    closed,
    spacing: o.spacing,
    color,
    width,
    seed,
    seam: o.seam,
    cross: o.cross,
    text,
  };
}
