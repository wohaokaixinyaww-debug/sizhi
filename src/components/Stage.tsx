import { useEffect, useRef } from "react";
import type { Layer, Pt } from "@/lib/types";
import { drawScene, hitLayer, layerCorners } from "@/lib/render";
import { buildStitch, drawNeedle, drawThread } from "@/lib/thread";
import { hashStr } from "@/lib/noise";
import { pageBoxOf, type Box } from "@/lib/frame";
import {
  addImages,
  addStitchPath,
  canTransformLayer,
  doFold,
  doTear,
  getState,
  patchLayer,
  pushHistory,
  setState,
  subscribeStore,
  toast,
  useStore,
} from "@/store";
import { Icon } from "./ui";

export const stageSize = { w: 0, h: 0 };
/** 底部工具栏实际高度（由 ToolBars 量），适应屏幕时按统一预留算，避免切换 tab 图片忽大忽小 */
export const uiBars = { h: 96 };
const BARS_MAX = 144;

function pageBox(): Box {
  const s = getState();
  return pageBoxOf(s.layers, s.artboard);
}

/**
 * 适应屏幕：给底部工具栏留出"最高一档"的空间再算缩放。
 * 工具栏随 tab 变高变矮时可用高度不变，图片尺寸就不会跳。
 */
export function computeFit() {
  const { w, h } = stageSize;
  const ab = pageBox();
  if (!w || !h) return getState().view;
  const m = w < 700 ? 16 : 56;
  const bars = Math.max(48, Math.min(BARS_MAX, uiBars.h || 96));
  const vh = Math.max(140, h + bars - BARS_MAX);
  const sc = Math.max(0.02, Math.min((w - 2 * m) / ab.w, (vh - 2 * m) / ab.h));
  const top = m + Math.max(0, (vh - 2 * m - ab.h * sc) / 2);
  return { scale: sc, tx: (w - ab.w * sc) / 2, ty: top };
}
export function fitView() {
  setState({ autoFit: true, view: computeFit() });
}

/** 视口变化时用：autoFit 就重新适应，否则保证页面不会整体跑出可视区 */
export function clampView() {
  const s = getState();
  const { w, h } = stageSize;
  if (!w || !h) return;
  if (s.autoFit) {
    setState({ view: computeFit() });
    return;
  }
  const ab = pageBox();
  const v = s.view;
  const sw = ab.w * v.scale;
  const sh = ab.h * v.scale;
  const keep = Math.min(140, Math.max(60, Math.min(sw, sh) * 0.5));
  let tx = v.tx;
  let ty = v.ty;
  if (tx + sw < keep) tx = keep - sw;
  if (tx > w - keep) tx = w - keep;
  if (ty + sh < keep) ty = keep - sh;
  if (ty > h - keep) ty = h - keep;
  if (tx !== v.tx || ty !== v.ty) setState({ view: { ...v, tx, ty } });
}
export function zoomTo(ns: number) {
  const { w, h } = stageSize;
  const v = getState().view;
  const s = Math.min(8, Math.max(0.05, ns));
  if (!w || !h) {
    setState({ autoFit: false, view: { ...v, scale: s } });
    return;
  }
  const cx = w / 2;
  const cy = h / 2;
  const wx = (cx - v.tx) / v.scale;
  const wy = (cy - v.ty) / v.scale;
  setState({ autoFit: false, view: { scale: s, tx: cx - wx * s, ty: cy - wy * s } });
}

type Gesture =
  | { t: "none" }
  | { t: "pan"; sx: number; sy: number; tx0: number; ty0: number }
  | { t: "move"; id: string; start: Pt; x0: number; y0: number; pushed: boolean }
  | {
      t: "handle";
      id: string;
      c: Pt;
      d0: number;
      a0: number;
      s0: number;
      r0: number;
      pushed: boolean;
    }
  | { t: "tear"; pts: Pt[]; moved: boolean }
  | { t: "stitch"; pts: Pt[] }
  | {
      t: "pinchL";
      id: string;
      d0: number;
      a0: number;
      m0: Pt;
      x0: number;
      y0: number;
      s0: number;
      r0: number;
      pushed: boolean;
    }
  | { t: "pinchV"; d0: number; m0: Pt; v0: { scale: number; tx: number; ty: number } };

export function Stage() {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const dpr = useRef(1);
  const raf = useRef(0);
  const pointers = useRef(new Map<number, Pt>());
  const gesture = useRef<Gesture>({ t: "none" });
  const hover = useRef<Pt | null>(null);
  const hoverId = useRef<string | null>(null);
  const tool = useStore((s) => s.tool);
  const spc = useStore((s) => s.space);
  const viewScale = useStore((s) => s.view.scale);
  const toastMsg = useStore((s) => s.toast);
  const busy = useStore((s) => s.busy);

  const schedule = () => {
    if (raf.current) return;
    raf.current = requestAnimationFrame(draw);
  };

  const draw = () => {
    raf.current = 0;
    const cv = canvas.current;
    if (!cv) return;
    const ctx = cv.getContext("2d")!;
    const s = getState();
    const d = dpr.current;
    const { scale, tx, ty } = s.view;
    const k = scale * d;
    const ab = s.artboard;
    const box = pageBox();
    const ox = box.x;
    const oy = box.y;
    const pw = box.w * scale;
    const ph = box.h * scale;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);

    // ---- 工作台上的"纸"：两种画幅都有明确页面 ----
    {
      ctx.setTransform(d, 0, 0, d, 0, 0);
      ctx.save();
      ctx.shadowColor = "rgba(26,20,14,0.30)";
      ctx.shadowBlur = 22 * d;
      ctx.shadowOffsetY = 7 * d;
      ctx.fillStyle = "#fff";
      ctx.fillRect(tx, ty, pw, ph);
      ctx.restore();
    }

    // ---- 页面内容（画幅外裁掉）----
    // 画幅矩形在世界坐标里以 (ox,oy) 起算：交给 drawScene 当原点，裁切/纸底都跟着走
    ctx.setTransform(k, 0, 0, k, (tx - ox * scale) * d, (ty - oy * scale) * d);
    drawScene(
      ctx,
      s.layers,
      { ...ab, w: box.w, h: box.h },
      k,
      true,
      false,
      { x: ox, y: oy }
    );

    // ---- 手绘缝线：拖动中直接用真实针脚预览，松手才落图层 ----
    if (gesture.current.t === "stitch" && gesture.current.pts.length > 1) {
      const pts = gesture.current.pts;
      const pv = previewSeed(pts);
      const built = buildStitch(
        pv.local,
        { spacing: s.stitch.spacing },
        pv.seed,
        false,
        s.stitch.width
      );
      ctx.save();
      ctx.translate(pv.cx, pv.cy);
      drawThread(ctx, built, s.stitch.color, s.stitch.width, k, pv.seed);
      ctx.restore();
    }

    // ---- 屏幕空间覆盖层 ----
    ctx.setTransform(d, 0, 0, d, 0, 0);
    const S = (p: Pt) => ({ x: (p.x - ox) * scale + tx, y: (p.y - oy) * scale + ty });
    const sel = s.layers.find((l) => l.id === s.selectedId);

    // 页面描边：最后画，压住图层边缘，边界永远清楚
    {
      ctx.strokeStyle = "rgba(24,18,12,0.28)";
      ctx.lineWidth = 1;
      ctx.strokeRect(tx + 0.5, ty + 0.5, pw - 1, ph - 1);
      ctx.strokeStyle = "rgba(255,255,255,0.45)";
      ctx.strokeRect(tx - 0.5, ty - 0.5, pw + 1, ph + 1);
    }

    // 撕/折工具：高亮即将作用的对象
    if (s.tool !== "tear" && s.tool !== "fold") hoverId.current = null;
    if (hoverId.current) {
      const t = s.layers.find((l) => l.id === hoverId.current);
      if (t) {
        const cs = layerCorners(t).map(S);
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = "rgba(200,55,45,0.75)";
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        cs.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }
    }

    // 选中框（任何工具下都显示，避免"忘了自己选了什么"）
    if (sel && sel.visible) {
      const cs = layerCorners(sel).map(S);
      ctx.save();
      const outline = () => {
        ctx.beginPath();
        cs.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
        ctx.closePath();
        ctx.stroke();
      };
      // 红色专属"线"，选中框用墨色 + 白色底描，才不会被误读成一根线
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.lineWidth = 3;
      outline();
      ctx.strokeStyle = "#1d1c1a";
      ctx.lineWidth = 1.1;
      ctx.setLineDash(sel.locked ? [4, 4] : []);
      outline();
      ctx.setLineDash([]);
      if (
        !sel.locked &&
        canTransformLayer(sel) &&
        (s.tool === "select" || (s.tool === "stitch" && sel.kind === "stitch"))
      ) {
        ctx.fillStyle = "#f3f1ec";
        for (const c of cs.slice(0, 3)) {
          ctx.fillRect(c.x - 3.5, c.y - 3.5, 7, 7);
          ctx.strokeRect(c.x - 3.5, c.y - 3.5, 7, 7);
        }
        // 旋转手柄：菱形，不用圆圈
        const hnd = cs[2];
        ctx.save();
        ctx.translate(hnd.x, hnd.y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = "#1d1c1a";
        ctx.fillRect(-4.6, -4.6, 9.2, 9.2);
        ctx.strokeStyle = "#f3f1ec";
        ctx.lineWidth = 1.4;
        ctx.strokeRect(-4.6, -4.6, 9.2, 9.2);
        ctx.restore();
      }
      ctx.restore();
    }

    // 撕纸 / 折痕预览
    if (gTear(gesture.current) && gesture.current.pts.length > 1) {
      const g = gesture.current;
      const pts = g.pts;
      const sp = pts.map(S);
      ctx.save();
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      const path = () => {
        ctx.beginPath();
        sp.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
      };
      ctx.strokeStyle = "rgba(20,18,15,0.5)";
      ctx.lineWidth = 3.5;
      path();
      ctx.stroke();
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 1.6;
      ctx.setLineDash(s.tool === "fold" ? [2, 6] : [8, 6]);
      path();
      ctx.stroke();
      ctx.restore();
    }

    // 缝纫针：跟着笔尖走，手绘才有落针的手感
    if (gStitch(gesture.current)) {
      const pts = gesture.current.pts;
      if (pts.length > 1) {
        const a = S(pts[pts.length - 2]);
        const b = S(pts[pts.length - 1]);
        drawNeedle(ctx, a.x, a.y, b.x, b.y);
      }
    }
  };

  // subscribe to store -> redraw / refit
  useEffect(() => {
    let lastKey = "";
    const run = () => {
      const s = getState();
      const box = pageBox();
      const key = `${Math.round(box.w)}x${Math.round(box.h)}|${Math.round(box.x)},${Math.round(box.y)}|${s.artboard.frame.kind}|${stageSize.w}x${stageSize.h}`;
      if (s.autoFit && key !== lastKey) {
        lastKey = key;
        setState({ view: computeFit() });
        return;
      }
      lastKey = key;
      schedule();
    };
    const unsub = subscribeStore(run);
    run();
    return () => {
      unsub();
      // 注意：取消后必须清空 id，否则 StrictMode 二次挂载时 schedule() 会以为已有排队帧而永远不画
      if (raf.current) cancelAnimationFrame(raf.current);
      raf.current = 0;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // resize
  useEffect(() => {
    const el = wrap.current!;
    const apply = () => {
      const cv = canvas.current!;
      const r = el.getBoundingClientRect();
      dpr.current = Math.min(2, window.devicePixelRatio || 1);
      stageSize.w = r.width;
      stageSize.h = r.height;
      cv.width = Math.round(r.width * dpr.current);
      cv.height = Math.round(r.height * dpr.current);
      cv.style.width = r.width + "px";
      cv.style.height = r.height + "px";
      const s = getState();
      // 视口变了：能适应就重新适应，手动缩放过的至少别让页面跑出屏幕
      if (s.autoFit) setState({ view: computeFit() });
      else clampView();
      schedule();
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // wheel zoom
  useEffect(() => {
    const cv = canvas.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect();
      const px = e.clientX - r.left;
      const py = e.clientY - r.top;
      const v = getState().view;
      const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016));
      const ns = Math.min(8, Math.max(0.05, v.scale * f));
      const wx = (px - v.tx) / v.scale;
      const wy = (py - v.ty) / v.scale;
      setState({ autoFit: false, view: { scale: ns, tx: px - wx * ns, ty: py - wy * ns } });
    };
    cv.addEventListener("wheel", onWheel, { passive: false });
    return () => cv.removeEventListener("wheel", onWheel);
  }, []);

  const loc = (e: React.PointerEvent): Pt => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toWorld = (p: Pt): Pt => {
    const s = getState();
    const v = s.view;
    const b = pageBox();
    return { x: (p.x - v.tx) / v.scale + b.x, y: (p.y - v.ty) / v.scale + b.y };
  };

  const startPinch = () => {
    const [a, b] = [...pointers.current.values()];
    const s = getState();
    const m0 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const d0 = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const a0 = Math.atan2(b.y - a.y, b.x - a.x);
    const sel = s.layers.find((l) => l.id === s.selectedId);
    const mw = toWorld(m0);
    if (
      s.tool === "select" &&
      sel &&
      !sel.locked &&
      canTransformLayer(sel) &&
      hitLayer([sel], mw.x, mw.y, 40 / s.view.scale)
    ) {
      gesture.current = {
        t: "pinchL",
        id: sel.id,
        d0,
        a0,
        m0,
        x0: sel.x,
        y0: sel.y,
        s0: sel.scale,
        r0: sel.rot,
        pushed: false,
      };
    } else {
      gesture.current = { t: "pinchV", d0, m0, v0: { ...s.view } };
    }
    schedule();
  };

  const onDown = (e: React.PointerEvent) => {
    const p = loc(e);
    pointers.current.set(e.pointerId, p);
    canvas.current!.setPointerCapture(e.pointerId);
    if (pointers.current.size === 2) {
      startPinch();
      return;
    }
    if (pointers.current.size > 2) return;
    const s = getState();
    const v = s.view;
    if (s.space || (e.pointerType === "mouse" && e.button > 0)) {
      gesture.current = { t: "pan", sx: p.x, sy: p.y, tx0: v.tx, ty0: v.ty };
      schedule();
      return;
    }
    const w = toWorld(p);
    const tol = (e.pointerType === "mouse" ? 6 : 14) / v.scale;

    // 撕 / 折：手势即工具，不需要先选对象
    if (s.tool === "tear" || s.tool === "fold") {
      gesture.current = { t: "tear", pts: [w], moved: false };
      schedule();
      return;
    }

    const sel = s.layers.find((l) => l.id === s.selectedId);
    // 先转手柄：选择工具，或刺绣工具下选中了绣线
    const handleTool = s.tool === "select" || (s.tool === "stitch" && sel?.kind === "stitch");
    if (handleTool && sel && !sel.locked && sel.visible && canTransformLayer(sel)) {
      const b = pageBox();
      const hc = layerCorners(sel)[2];
      const sx = (hc.x - b.x) * v.scale + v.tx;
      const sy = (hc.y - b.y) * v.scale + v.ty;
      if (Math.hypot(sx - p.x, sy - p.y) <= (e.pointerType === "mouse" ? 14 : 24)) {
        gesture.current = {
          t: "handle",
          id: sel.id,
          c: { x: sel.x, y: sel.y },
          d0: Math.hypot(w.x - sel.x, w.y - sel.y) || 1,
          a0: Math.atan2(w.y - sel.y, w.x - sel.x),
          s0: sel.scale,
          r0: sel.rot,
          pushed: false,
        };
        return;
      }
    }
    // 缝：按在已有绣线上=移动它；按空白处拖动=画新线
    if (s.tool === "stitch") {
      const hit = hitLayer(s.layers, w.x, w.y, tol, (l) => l.kind === "stitch");
      if (hit) {
        if (hit.id !== s.selectedId) setState({ selectedId: hit.id });
        if (canTransformLayer(hit)) {
          gesture.current = { t: "move", id: hit.id, start: w, x0: hit.x, y0: hit.y, pushed: false };
          schedule();
          return;
        }
      }
      gesture.current = { t: "stitch", pts: [w] };
      schedule();
      return;
    }
    const hit = hitLayer(s.layers, w.x, w.y, tol);
    if (hit) {
      // 点画布上的素材/碎片 = 切到"素材"tab 并选中它
      if (hit.id !== s.selectedId || s.tab !== "assets") {
        setState({ selectedId: hit.id, tab: "assets" });
      }
      // 固定比例模式下，画幅基准原图/碎片不能被单独拖动；拖它等于平移视图
      if (canTransformLayer(hit)) {
        gesture.current = { t: "move", id: hit.id, start: w, x0: hit.x, y0: hit.y, pushed: false };
      } else {
        gesture.current = { t: "pan", sx: p.x, sy: p.y, tx0: v.tx, ty0: v.ty };
      }
    } else {
      if (s.selectedId) setState({ selectedId: null });
      gesture.current = { t: "pan", sx: p.x, sy: p.y, tx0: v.tx, ty0: v.ty };
    }
    schedule();
  };

  const onMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    const p = loc(e);
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    const s = getState();
    const w = toWorld(p);

    // 撕/折工具的悬停高亮
    if ((s.tool === "tear" || s.tool === "fold") && pointers.current.size <= 1) {
      hover.current = w;
      const h = hitLayer(s.layers, w.x, w.y, 10 / s.view.scale, (l) => l.kind === "image");
      const id = h ? h.id : null;
      if (id !== hoverId.current) {
        hoverId.current = id;
        schedule();
      }
    }

    switch (g.t) {
      case "pan":
        setState({
          autoFit: false,
          view: { ...s.view, tx: g.tx0 + p.x - g.sx, ty: g.ty0 + p.y - g.sy },
        });
        break;
      case "move": {
        const dx = w.x - g.start.x;
        const dy = w.y - g.start.y;
        if (!g.pushed) {
          if (Math.hypot(dx, dy) * s.view.scale < 3) return;
          pushHistory();
          g.pushed = true;
        }
        patchLayer(g.id, { x: g.x0 + dx, y: g.y0 + dy });
        break;
      }
      case "handle": {
        if (!g.pushed) {
          pushHistory();
          g.pushed = true;
        }
        const d = Math.hypot(w.x - g.c.x, w.y - g.c.y) || 1;
        let rot = g.r0 + (Math.atan2(w.y - g.c.y, w.x - g.c.x) - g.a0);
        const q = Math.PI / 2;
        const near = Math.round(rot / q) * q;
        if (Math.abs(rot - near) < 0.045) rot = near;
        patchLayer(g.id, { scale: Math.min(14, Math.max(0.03, (g.s0 * d) / g.d0)), rot });
        break;
      }
      case "tear": {
        const last = g.pts[g.pts.length - 1];
        if (Math.hypot(w.x - last.x, w.y - last.y) * s.view.scale >= 2) {
          g.pts.push(w);
          g.moved = true;
          schedule();
        }
        break;
      }
      case "stitch": {
        const last = g.pts[g.pts.length - 1];
        // 按 3 屏幕像素采样：轨迹密一点，线才顺
        if (Math.hypot(w.x - last.x, w.y - last.y) * s.view.scale >= 3) {
          g.pts.push(w);
          schedule();
        }
        break;
      }
      case "pinchL":
      case "pinchV": {
        if (pointers.current.size < 2) break;
        const [a, b] = [...pointers.current.values()];
        const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        if (g.t === "pinchV") {
          const ns = Math.min(8, Math.max(0.05, (g.v0.scale * d) / g.d0));
          const wx = (g.m0.x - g.v0.tx) / g.v0.scale;
          const wy = (g.m0.y - g.v0.ty) / g.v0.scale;
          setState({
            autoFit: false,
            view: { scale: ns, tx: m.x - wx * ns, ty: m.y - wy * ns },
          });
        } else {
          if (!g.pushed) {
            pushHistory();
            g.pushed = true;
          }
          const ang = Math.atan2(b.y - a.y, b.x - a.x);
          patchLayer(g.id, {
            scale: Math.min(14, Math.max(0.03, (g.s0 * d) / g.d0)),
            rot: g.r0 + (ang - g.a0),
            x: g.x0 + (m.x - g.m0.x) / s.view.scale,
            y: g.y0 + (m.y - g.m0.y) / s.view.scale,
          });
        }
        break;
      }
    }
  };

  const finishTear = (g: { t: "tear"; pts: Pt[]; moved: boolean }) => {
    const s = getState();
    const pts = g.pts;
    const tol = 8 / s.view.scale;
    const probe: Pt[] = [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const n = Math.max(1, Math.ceil((Math.hypot(b.x - a.x, b.y - a.y) * s.view.scale) / 12));
      for (let j = 0; j < n; j++)
        probe.push({ x: a.x + ((b.x - a.x) * j) / n, y: a.y + ((b.y - a.y) * j) / n });
    }
    probe.push(pts[pts.length - 1]);
    let target: Layer | null = null;
    for (const p of probe) {
      target = hitLayer(s.layers, p.x, p.y, tol, (l) => l.kind === "image");
      if (target) break;
    }
    if (!target) {
      toast(
        !s.layers.length
          ? "先添加一张图片"
          : s.tool === "fold"
            ? "线要经过一张纸，才能折"
            : "线要经过一张纸，才能撕开"
      );
      return;
    }
    if (s.tool === "fold") {
      doFold(target.id, pts[0], pts[pts.length - 1]);
    } else {
      doTear(target.id, pts, "tear");
    }
  };

  const onUp = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    const p = pointers.current.get(e.pointerId)!;
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    const s = getState();
    if (pointers.current.size > 0 && (g.t === "pinchL" || g.t === "pinchV")) {
      gesture.current = { t: "none" };
      return;
    }
    if (pointers.current.size > 0) return;
    gesture.current = { t: "none" };
    if (e.type === "pointercancel") {
      schedule();
      return;
    }

    const w = toWorld(p);

    if (g.t === "stitch") {
      let len = 0;
      for (let i = 1; i < g.pts.length; i++) {
        len += Math.hypot(g.pts[i].x - g.pts[i - 1].x, g.pts[i].y - g.pts[i - 1].y);
      }
      // 太短的当点击：选中画过的东西，不落线
      if (len < 18) {
        const hit = hitLayer(s.layers, w.x, w.y, 12 / s.view.scale);
        setState({ selectedId: hit ? hit.id : null });
      } else {
        addStitchPath(g.pts, false);
      }
      schedule();
      return;
    }

    if (g.t === "tear") {
      let len = 0;
      for (let i = 1; i < g.pts.length; i++) {
        len += Math.hypot(g.pts[i].x - g.pts[i - 1].x, g.pts[i].y - g.pts[i - 1].y);
      }
      // 工具里轻点不再"顺手选中素材"，否则一点就跳到素材页
      if (!g.moved || len * s.view.scale < 12) {
        toast(s.tool === "fold" ? "按住划一道，松手压出折痕" : "按住划一条线，松手撕开");
        schedule();
        return;
      }
      finishTear(g);
      schedule();
      return;
    }

    schedule();
  };

  const cursor = spc
    ? "grab"
    : tool === "tear" || tool === "fold" || tool === "stitch"
      ? "crosshair"
      : "default";

  return (
    <div
      ref={wrap}
      className="relative min-h-0 flex-1 overflow-hidden bg-board"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files.length) addImages([...e.dataTransfer.files]);
      }}
    >
      <canvas
        ref={canvas}
        className="absolute inset-0 touch-none"
        style={{ cursor }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onContextMenu={(e) => e.preventDefault()}
      />
      <div className="pointer-events-none absolute right-2 top-2 flex items-center gap-1">
        <button
          onClick={() => zoomTo(viewScale / 1.25)}
          aria-label="缩小"
          className="pointer-events-auto flex h-8 w-8 items-center justify-center border border-line bg-paper/90 text-ink-2 backdrop-blur-sm active:bg-paper-2"
        >
          <Icon name="minus" size={15} />
        </button>
        <button
          onClick={() => zoomTo(1)}
          aria-label="实际大小"
          className="pointer-events-auto flex h-8 min-w-[3.2rem] items-center justify-center border border-line bg-paper/90 px-1.5 text-[12px] tabular-nums text-ink-2 backdrop-blur-sm active:bg-paper-2"
        >
          {Math.round(viewScale * 100)}%
        </button>
        <button
          onClick={() => zoomTo(viewScale * 1.25)}
          aria-label="放大"
          className="pointer-events-auto flex h-8 w-8 items-center justify-center border border-line bg-paper/90 text-ink-2 backdrop-blur-sm active:bg-paper-2"
        >
          <Icon name="plus" size={15} />
        </button>
        <button
          onClick={fitView}
          aria-label="适应屏幕"
          className="pointer-events-auto flex h-8 w-8 items-center justify-center border border-line bg-paper/90 text-ink-2 backdrop-blur-sm active:bg-paper-2"
        >
          <Icon name="fit" size={15} />
        </button>
      </div>
      {toastMsg && (
        <div className="rise pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 bg-ink px-3.5 py-2 text-[12.5px] text-paper">
          {toastMsg}
        </div>
      )}
      {busy && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 bg-paper px-3 py-1.5 text-[12px] text-ink-2">
          处理中…
        </div>
      )}
    </div>
  );
}

/** 预览种子/几何要和落层时完全一致，否则松手一瞬线会"跳"一下 */
function previewSeed(pts: Pt[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const local = pts.map((p) => ({ x: p.x - cx, y: p.y - cy }));
  const key = pts.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(";") + "false";
  return { cx, cy, local, seed: Math.abs(hashStr(key)) % 1000000000 };
}

function gStitch(g: Gesture): g is { t: "stitch"; pts: Pt[] } {
  return g.t === "stitch";
}

function gTear(g: Gesture): g is { t: "tear"; pts: Pt[]; moved: boolean } {
  return g.t === "tear";
}
