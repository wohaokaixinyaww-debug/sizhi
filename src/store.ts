import { useSyncExternalStore } from "react";
import type {
  Artboard,
  Blend,
  FrameKind,
  Fx,
  ImageLayer,
  Layer,
  Pt,
  StitchOpts,
  StitchLayer,
  Tab,
  TearRecord,
  Tool,
} from "./lib/types";
import { defaultFx } from "./lib/fx";
import { hashStr, mkCanvas, uid } from "./lib/noise";
import { tearLayer, makeCrease, type TearOpts } from "./lib/tear";
import { makeStitchLayer } from "./lib/thread";
import { layerCorners } from "./lib/render";
import { pageBoxOf } from "./lib/frame";
import { TEXT_FONTS } from "./lib/textstroke";
import { charsToPaths } from "./lib/chars";

export interface Doc {
  layers: Layer[];
  selectedId: string | null;
  artboard: Artboard;
}

export interface TearUi {
  mode: "tear" | "cut" | "fold";
  path: "line" | "free";
  rough: number;
  rim: number;
}

export interface StitchUi extends StitchOpts {
  color: string;
  width: number;
}

export interface FoldUi {
  /** 折痕强度 0..1，落到 fx.crease */
  crease: number;
}

export interface State extends Doc {
  past: Doc[];
  future: Doc[];
  tool: Tool;
  /** 首页（图片编辑 / 自由画布）→ 编辑器 */
  screen: "home" | "editor";
  /** 空格键临时平移 */
  space: boolean;
  /** 底部一级入口（画布 / 素材 / 撕 / 折 / 缝） */
  tab: Tab;
  tear: TearUi;
  stitch: StitchUi;
  fold: FoldUi;
  view: { scale: number; tx: number; ty: number };
  autoFit: boolean;
  toast: string | null;
  exportOpen: boolean;
  busy: boolean;
}

const HISTORY = 60;

let state: State = {
  layers: [],
  selectedId: null,
  artboard: {
    w: 1080,
    h: 1350,
    color: "#f1eee7",
    bgImage: null,
    bgFit: "cover",
    grain: 0.25,
    shadow: 0.5,
    sized: false,
    frame: { kind: "ratio", layerId: null, ratio: null },
  },
  past: [],
  future: [],
  tool: "select",
  screen: "home",
  space: false,
  tab: "page",
  tear: { mode: "tear", path: "free", rough: 14, rim: 7 },
  stitch: {
    spacing: 18,
    color: "#c8372d",
    width: 6,
  },
  fold: { crease: 0.7 },
  view: { scale: 0.4, tx: 0, ty: 0 },
  autoFit: true,
  toast: null,
  exportOpen: false,
  busy: false,
};

// ---- 临时：?demo=1 载入示例内容（用于检查排版/缝线/撕口渲染，验证完删除） ----
if (typeof location !== "undefined" && new URLSearchParams(location.search).has("demo")) {
  const paint = (w: number, h: number, a: string, b: string) => {
    const c = mkCanvas(w, h);
    const g = c.getContext("2d")!;
    const gr = g.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, a);
    gr.addColorStop(1, b);
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(255,255,255,.5)";
    g.beginPath();
    g.arc(w * 0.34, h * 0.3, w * 0.2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(24,20,16,.45)";
    g.fillRect(w * 0.1, h * 0.66, w * 0.62, h * 0.04);
    return c;
  };
  const a = paint(520, 660, "#e7b48a", "#8a5a44");
  const b = paint(480, 620, "#b9c6cf", "#2f4a63");
  const idA = uid();
  const idB = uid();
  const stitch = makeStitchLayer(
    [
      [
        { x: 290, y: 760 },
        { x: 380, y: 660 },
        { x: 470, y: 600 },
        { x: 560, y: 540 },
        { x: 645, y: 470 },
      ],
    ],
    { spacing: 34 },
    "#c8372d",
    6,
    20241128,
    "线迹 1",
    false
  );
  state.screen = "editor";
  state.layers = [
    { kind: "image", id: idA, name: "纸片 A", x: 400, y: 600, rot: 0, scale: 1,
      opacity: 1, blend: "source-over", visible: true, locked: false,
      base: a, baseId: uid(), fx: defaultFx(), creases: [] },
    { kind: "image", id: idB, name: "纸片 B", x: 515, y: 740, rot: 0.05, scale: 0.7,
      opacity: 1, blend: "source-over", visible: true, locked: false,
      base: b, baseId: uid(), fx: defaultFx(), creases: [] },
    ...(stitch ? [stitch] : []),
  ] as Layer[];
  state.selectedId = idB;
  state.tool = "stitch";
  state.tab = "assets";
  state.artboard.frame.layerId = idA;
  const q = new URLSearchParams(location.search);
  if (q.has("tear")) {
    // 模拟用户本来就在「撕」页上划开
    state.tab = "tear";
    state.tool = "tear";
    setTimeout(() => {
      const first = getState().layers.find((l) => l.kind === "image");
      const tp = q.has("v")
        ? [{ x: 400, y: 180 }, { x: 430, y: 400 }, { x: 390, y: 620 }]
        : [{ x: 180, y: 580 }, { x: 400, y: 640 }, { x: 620, y: 590 }];
      if (first) doTear(first.id, tp, "tear");
      if (q.has("seam")) {
        setTimeout(() => {
          const sel = getState().selectedId;
          if (sel) stitchTear(sel);
        }, 500);
      }
      if (q.has("sep")) {
        setTimeout(() => {
          const sel = getState().selectedId;
          if (sel) retouchTear(sel, { sep: parseInt(q.get("sep") || "60", 10) });
        }, 800);
      }
      if (q.has("retouch")) {
        setTimeout(() => {
          const sel = getState().selectedId;
          if (sel) retouchTear(sel, { rough: 28 });
        }, 1100);
      }
      if (q.has("untear")) {
        setTimeout(() => {
          const sel = getState().selectedId;
          if (sel) untearGroup(sel);
        }, 1500);
      }
    }, 60);
  }
  if (q.has("text"))
    setTimeout(() => addStitchText(q.get("text") || "你好", q.get("font") || undefined), 300);
  if (q.has("char"))
    setTimeout(() => addStitchText(q.get("char") || "❤️"), 300);
}

const listeners = new Set<() => void>();

export const getState = () => state;
export function setState(patch: Partial<State> | ((s: State) => Partial<State>)) {
  state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) };
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
export function subscribeStore(l: () => void) {
  return subscribe(l);
}
export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => sel(state));
}

// ---- toast ----
let toastTimer: number | undefined;
export function toast(msg: string) {
  setState({ toast: msg });
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => setState({ toast: null }), 2200);
}

// ---- tools ----
export function setTab(tab: Tab) {
  const tool: Tool = tab === "tear" || tab === "fold" || tab === "stitch" ? tab : "select";
  setState({ tab, tool, space: false });
}

/** 首页两个入口：按图编辑 / 空白自由画布 */
export function newDoc(kind: "image" | "free", size?: { w: number; h: number }) {
  setState({
    screen: "editor",
    layers: [],
    selectedId: null,
    past: [],
    future: [],
    artboard: {
      w: size?.w ?? 1080,
      h: size?.h ?? 1350,
      color: "#f1eee7",
      bgImage: null,
      bgFit: "cover",
      grain: 0.25,
      shadow: 0.5,
      sized: !!size,
      frame: { kind: kind === "image" ? "ratio" : "free", layerId: null, ratio: null },
    },
    tab: kind === "image" ? "assets" : "page",
    tool: "select",
    autoFit: true,
    view: { scale: 0.4, tx: 0, ty: 0 },
    toast: null,
    exportOpen: false,
  });
}

export function goHome() {
  setState({ screen: "home", exportOpen: false, toast: null });
}

export function setTool(tool: Tool) {
  setState({ tab: tool === "select" ? "assets" : tool, tool, space: false });
}

// ---- history ----
let lastKey = "";
let lastTime = 0;
export function pushHistory(key?: string) {
  const now = Date.now();
  if (key && key === lastKey && now - lastTime < 900) {
    lastTime = now;
    return;
  }
  lastKey = key ?? "";
  lastTime = now;
  const s = state;
  const past = [...s.past, snap(s)].slice(-HISTORY);
  setState({ past, future: [] });
}
function snap(s: Doc): Doc {
  return { layers: s.layers, selectedId: s.selectedId, artboard: s.artboard };
}
export function undo() {
  const s = state;
  if (!s.past.length) return;
  const prev = s.past[s.past.length - 1];
  lastKey = "";
  setState({
    ...prev,
    past: s.past.slice(0, -1),
    future: [snap(s), ...s.future],
  });
}
export function redo() {
  const s = state;
  if (!s.future.length) return;
  const next = s.future[0];
  lastKey = "";
  setState({
    ...next,
    future: s.future.slice(1),
    past: [...s.past, snap(s)],
  });
}

// ---- layers ----
export function select(id: string | null) {
  setState({ selectedId: id });
}

/**
 * 固定比例模式下，作为画幅基准的原图/碎片不能被单独拖动缩放，
 * 否则"只处理这张图"立刻变成不规则拼贴。自由画布里全部可变换。
 */
export function canTransformLayer(l: Layer) {
  const s = state;
  const fr = s.artboard.frame;
  if (fr.kind !== "ratio" || l.kind !== "image") return true;
  const target = s.layers.find((x) => x.id === fr.layerId);
  if (!target || target.kind !== "image") return true;
  if (l.id === target.id) return false;
  if (l.tear && target.tear && l.tear.groupId === target.tear.groupId) return false;
  return true;
}

export function updateLayer(id: string, patch: Partial<Layer>, key?: string) {
  pushHistory(key);
  patchLayer(id, patch);
}
/** patch without recording history */
export function patchLayer(id: string, patch: Partial<Layer>) {
  setState((s) => ({
    layers: s.layers.map((l) => (l.id === id ? ({ ...l, ...patch } as Layer) : l)),
  }));
}
export function updateFx(id: string, patch: Partial<Fx>, key = "fx") {
  pushHistory(key + id);
  setState((s) => ({
    layers: s.layers.map((l) =>
      l.id === id && l.kind === "image" ? { ...l, fx: { ...l.fx, ...patch } } : l
    ),
  }));
}
export function setFx(id: string, fx: Fx) {
  pushHistory();
  setState((s) => ({
    layers: s.layers.map((l) =>
      l.id === id && l.kind === "image" ? { ...l, fx } : l
    ),
  }));
}
export function setBlend(id: string, blend: Blend) {
  updateLayer(id, { blend });
}

export function deleteLayer(id: string) {
  pushHistory();
  setState((s) => {
    const layers = s.layers.filter((l) => l.id !== id);
    const fr = s.artboard.frame;
    let artboard = s.artboard;
    if (fr.kind === "ratio" && fr.layerId === id) {
      const next =
        layers.find((l) => l.kind === "image" && !l.tear) ??
        layers.find((l) => l.kind === "image");
      artboard = { ...s.artboard, frame: { ...fr, layerId: next?.id ?? null } };
    }
    return {
      layers,
      artboard,
      selectedId: s.selectedId === id ? null : s.selectedId,
      autoFit: artboard !== s.artboard ? true : s.autoFit,
    };
  });
}

export function duplicateLayer(id: string) {
  const l = state.layers.find((x) => x.id === id);
  if (!l) return;
  pushHistory();
  const copy: Layer =
    l.kind === "image"
      ? { ...l, id: uid("l"), name: l.name + " 副本", x: l.x + 30, y: l.y + 30 }
      : {
          ...l,
          id: uid("s"),
          name: l.name + " 副本",
          x: l.x + 30,
          y: l.y + 30,
          seed: Math.floor(Math.random() * 1e9),
        };
  setState((s) => {
    const i = s.layers.findIndex((x) => x.id === id);
    const layers = s.layers.slice();
    layers.splice(i + 1, 0, copy);
    return { layers, selectedId: copy.id };
  });
}

export function moveLayer(id: string, to: "up" | "down" | "top" | "bottom") {
  const layers = state.layers.slice();
  const i = layers.findIndex((l) => l.id === id);
  if (i < 0) return;
  let j = i;
  if (to === "up") j = Math.min(layers.length - 1, i + 1);
  if (to === "down") j = Math.max(0, i - 1);
  if (to === "top") j = layers.length - 1;
  if (to === "bottom") j = 0;
  if (j === i) return;
  pushHistory();
  const [it] = layers.splice(i, 1);
  layers.splice(j, 0, it);
  setState({ layers });
}

export function flipLayer(id: string) {
  const l = state.layers.find((x) => x.id === id);
  if (!l || l.kind !== "image") return;
  pushHistory();
  const c = mkCanvas(l.base.width, l.base.height);
  const ctx = c.getContext("2d")!;
  ctx.translate(c.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(l.base, 0, 0);
  setState((s) => ({
    layers: s.layers.map((x) =>
      x.id === id && x.kind === "image"
        ? {
            ...x,
            base: c,
            baseId: uid("b"),
            creases: x.creases.map((cr) => ({ ...cr, x1: -cr.x1, x2: -cr.x2 })),
          }
        : x
    ),
  }));
}

// ---- image loading ----
const MAX_SIDE = 1500;

export function loadImageFile(file: File): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      res(img);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      rej(new Error("load"));
    };
    img.src = url;
  });
}

function imgToCanvas(img: HTMLImageElement, max: number) {
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = mkCanvas(img.naturalWidth * s, img.naturalHeight * s);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

export async function addImages(files: File[]) {
  const imgs = files.filter((f) => f.type.startsWith("image/"));
  if (!imgs.length) {
    toast("请选择图片文件");
    return;
  }
  setState({ busy: true });
  try {
    pushHistory();
    // 两种画幅都允许一次导入多张
    let idx = 0;
    for (const f of imgs) {
      let img: HTMLImageElement;
      try {
        img = await loadImageFile(f);
      } catch {
        toast("有图片无法读取");
        continue;
      }
      const base = imgToCanvas(img, MAX_SIDE);
      const s = getState();
      const ab0 = s.artboard;
      const mode = ab0.frame.kind;
      let ab = ab0;
      let cx = ab.w / 2;
      let cy = ab.h / 2;
      let cw = ab.w;
      let ch = ab.h;
      let sc = 0.8;

      const target =
        s.layers.find((l) => l.id === ab.frame.layerId && l.kind === "image") ??
        (mode === "ratio" ? s.layers.find((l) => l.kind === "image") : undefined);

      if (mode === "free") {
        if (!ab.sized && s.layers.length === 0) {
          const r = base.width / base.height;
          const long = 1440;
          const w = r >= 1 ? long : Math.round(long * r);
          const h = r >= 1 ? Math.round(long / r) : long;
          ab = { ...ab, w, h, sized: true };
          cx = w / 2;
          cy = h / 2;
          cw = w;
          ch = h;
          sc = 1;
        } else {
          cw = ab.w;
          ch = ab.h;
          sc = Math.min(2, Math.min((cw * 0.8) / base.width, (ch * 0.8) / base.height));
        }
      } else if (target && target.kind === "image") {
        // 固定比例：首图就是画幅基准；后续图片放到基准中心，尺寸按页的 80% 收
        if (target.tear) {
          const r = target.tear;
          cx = r.x;
          cy = r.y;
          cw = r.source.width * r.scale;
          ch = r.source.height * r.scale;
        } else {
          cx = target.x;
          cy = target.y;
          cw = target.base.width * target.scale;
          ch = target.base.height * target.scale;
        }
        sc =
          s.layers.length === 0
            ? 1
            : Math.min(1.5, Math.min((cw * 0.8) / base.width, (ch * 0.8) / base.height));
      } else {
        // 固定比例但还没有基准：第一张图就是基准
        ab = { ...ab, w: base.width, h: base.height, sized: true };
        cx = base.width / 2;
        cy = base.height / 2;
        cw = base.width;
        ch = base.height;
        sc = 1;
      }

      const layer: ImageLayer = {
        kind: "image",
        id: uid("l"),
        name: f.name.replace(/\.[^.]+$/, "").slice(0, 14) || "素材",
        base,
        baseId: uid("b"),
        x: cx + (s.layers.length ? idx * 26 : 0),
        y: cy + (s.layers.length ? idx * 26 : 0),
        rot: 0,
        scale: Math.max(0.05, Math.min(4, sc)),
        opacity: 1,
        blend: "source-over",
        visible: true,
        locked: false,
        fx: defaultFx(),
        creases: [],
      };
      setState((st) => {
        const ab2 =
          st.artboard.frame.kind === "ratio" && !st.artboard.frame.layerId
            ? { ...st.artboard, frame: { ...st.artboard.frame, layerId: layer.id } }
            : st.artboard;
        return {
          artboard: ab2,
          layers: [...st.layers, layer],
          selectedId: layer.id,
          autoFit: ab2 !== st.artboard || ab !== st.artboard ? true : st.autoFit,
        };
      });
      idx++;
    }
  } finally {
    setState({ busy: false });
  }
}

export async function setBackgroundImage(file: File) {
  try {
    const img = await loadImageFile(file);
    const c = imgToCanvas(img, 2000);
    pushHistory();
    setState((s) => ({ artboard: { ...s.artboard, bgImage: c } }));
  } catch {
    toast("背景图读取失败");
  }
}

export function setArtboard(patch: Partial<Artboard>, key?: string) {
  pushHistory(key ?? "ab");
  setState((s) => ({ artboard: { ...s.artboard, ...patch } }));
}

/** 单图模式的"画布"就是内容包围盒：不裁切、不画纸边 */
export function contentBounds(layers: Layer[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const l of layers) {
    if (!l.visible) continue;
    for (const p of layerCorners(l)) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!isFinite(minX)) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * 画幅只有两种，不是三种 App：
 * - ratio：固定比例（默认跟随首图），画幅 = 原图矩形 + 撕开间距，向外扩
 * - free ：自由画布，明确宽高，所有素材地位等同
 * 不规则导出不占第三种模式，放在导出弹窗的"透明/按内容裁切"里。
 */
export function setFrameMode(kind: FrameKind) {
  const s = getState();
  if (s.artboard.frame.kind === kind) return;
  pushHistory("frame");
  if (kind === "free") {
    const b = contentBounds(s.layers);
    const dx = isFinite(b.x) ? -b.x : 0;
    const dy = isFinite(b.y) ? -b.y : 0;
    setState({
      layers: s.layers.map((l) => ({ ...l, x: l.x + dx, y: l.y + dy })),
      artboard: {
        ...s.artboard,
        frame: { kind, layerId: s.artboard.frame.layerId, ratio: null },
        w: b.w > 1 ? Math.min(4096, Math.round(b.w)) : s.artboard.w,
        h: b.h > 1 ? Math.min(4096, Math.round(b.h)) : s.artboard.h,
        sized: true,
      },
      autoFit: true,
    });
    return;
  }
  const keep = s.layers.find((l) => l.id === s.artboard.frame.layerId && l.kind === "image");
  const first =
    s.layers.find((l) => l.kind === "image" && !l.tear) ??
    s.layers.find((l) => l.kind === "image");
  setState({
    artboard: {
      ...s.artboard,
      frame: { kind: "ratio", layerId: (keep ?? first)?.id ?? null, ratio: null },
    },
    autoFit: true,
  });
}

/** 固定比例模式下选比例；null = 跟随基准原图 */
export function setFrameRatio(ratio: number | null) {
  pushHistory("ratio");
  setState((s) => ({
    artboard: { ...s.artboard, frame: { ...s.artboard.frame, ratio } },
    autoFit: true,
  }));
}

// ---- tear / cut / fold ----
function animate(items: { id: string; to: { x: number; y: number; rot: number } }[]) {
  const from = items.map((it) => {
    const l = getState().layers.find((x) => x.id === it.id);
    return l ? { x: l.x, y: l.y, rot: l.rot } : null;
  });
  const t0 = performance.now();
  const dur = 380;
  const tick = (now: number) => {
    const t = Math.min(1, (now - t0) / dur);
    const e = 1 - Math.pow(1 - t, 3);
    setState((s) => ({
      layers: s.layers.map((l) => {
        const i = items.findIndex((it) => it.id === l.id);
        const f = i >= 0 ? from[i] : null;
        if (!f) return l;
        const to = items[i].to;
        return {
          ...l,
          x: f.x + (to.x - f.x) * e,
          y: f.y + (to.y - f.y) * e,
          rot: f.rot + (to.rot - f.rot) * e,
        };
      }),
    }));
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** 撕开后默认只留一条发丝缝：看得见是两片，但不用用户调参数 */
/** 拼贴：碎片可以自己拖，缝隙要小；单图：靠"分离间距"把两片往外推 */
const SEP = 12;
const SEP_FREE = 30;

export function doTear(layerId: string, path: Pt[], mode: "tear" | "cut") {
  const s = getState();
  const layer = s.layers.find((l) => l.id === layerId);
  if (!layer || layer.kind !== "image") return;
  const o: TearOpts = {
    mode,
    rough: s.tear.rough,
    rim: mode === "tear" ? s.tear.rim : 0,
    sep: s.artboard.frame.kind === "free" ? SEP_FREE : SEP,
  };
  const res = tearLayer(layer, path, o);
  if (!res) {
    toast("线没有穿过这张纸,再划长一点");
    return;
  }
  // 记下"怎么撕的"，这样撕完还能回来改毛边/纸边
  const rec: TearRecord = {
    groupId: uid("tg"),
    source: layer.base,
    sourceBaseId: layer.baseId,
    x: layer.x,
    y: layer.y,
    rot: layer.rot,
    scale: layer.scale,
    name: layer.name,
    path: path.slice(),
    edge: res.edge,
    normal: res.normal,
    mode: o.mode,
    rough: o.rough,
    rim: o.rim,
    sep: o.sep,
    origin: res.targets.map((t) => ({ ...t })),
    main: res.main,
  };
  const frags: Layer[] = res.layers.map((l) => ({ ...l, tear: rec }));
  pushHistory();
  const i = s.layers.findIndex((l) => l.id === layerId);
  const layers = s.layers.slice();
  layers.splice(i, 1, ...frags);
  // 撕完自动回到选择工具：下一步就是摆位置
  const fr = s.artboard.frame;
  const artboard =
    fr.kind === "ratio" && fr.layerId === layerId
      ? { ...s.artboard, frame: { ...fr, layerId: frags[res.main].id } }
      : s.artboard;
  // 撕完留在原地：下一步通常是调分离/平滑度，或接着撕
  setState({ layers, artboard, selectedId: frags[res.main].id, tool: "select" });
  animate(frags.map((l, k) => ({ id: l.id, to: res.targets[k] })));
}

export interface TearPatch {
  mode?: "tear" | "cut";
  rough?: number;
  rim?: number;
  sep?: number;
}

/** 找出同一个撕口组的层（撕开的碎片永远是连续的几层） */
function tearGroupOf(layerId: string) {
  const s = getState();
  const sel = s.layers.find((l) => l.id === layerId);
  if (!sel || sel.kind !== "image" || !sel.tear) return null;
  const rec = sel.tear;
  const idxs: number[] = [];
  s.layers.forEach((l, i) => {
    if (l.kind === "image" && l.tear?.groupId === rec.groupId) idxs.push(i);
  });
  if (!idxs.length || idxs[idxs.length - 1] - idxs[0] + 1 !== idxs.length) return null;
  return { rec, idxs, sel };
}

let pendingTear: { layerId: string; patch: TearPatch } | null = null;
let tearRaf = 0;
let tearTimer = 0;

/**
 * 改撕口参数：从原图重算，之前拖动过的碎片位移会保留。
 * 拖动滑块会高频调用，这里按帧合并（再用定时器兜底，后台标签页 rAF 会被暂停）。
 */
export function retouchTear(layerId: string, patch: TearPatch) {
  pendingTear = { layerId, patch: { ...(pendingTear?.patch ?? {}), ...patch } };
  if (tearRaf || tearTimer) return;
  const flush = () => {
    if (tearRaf) cancelAnimationFrame(tearRaf);
    if (tearTimer) window.clearTimeout(tearTimer);
    tearRaf = 0;
    tearTimer = 0;
    const p = pendingTear;
    pendingTear = null;
    if (p) applyRetouch(p.layerId, p.patch);
  };
  tearRaf = requestAnimationFrame(flush);
  tearTimer = window.setTimeout(flush, 140);
}

function applyRetouch(layerId: string, patch: TearPatch) {
  const g = tearGroupOf(layerId);
  if (!g) return;
  const { rec, idxs, sel } = g;
  const o: TearOpts = {
    mode: patch.mode ?? rec.mode,
    rough: patch.rough ?? rec.rough,
    rim: patch.rim ?? rec.rim,
    sep: patch.sep ?? rec.sep,
  };
  const src: ImageLayer = {
    kind: "image",
    id: uid("t"),
    name: rec.name,
    x: rec.x,
    y: rec.y,
    rot: rec.rot,
    scale: rec.scale,
    opacity: sel.opacity,
    blend: sel.blend,
    visible: true,
    locked: false,
    base: rec.source,
    baseId: rec.sourceBaseId,
    fx: sel.fx,
    creases: sel.creases,
  };
  const res = tearLayer(src, rec.path, o);
  if (!res || !res.layers.length) return;
  const prev = idxs.map((i) => getState().layers[i] as ImageLayer);
  const nextRec: TearRecord = {
    ...rec,
    ...o,
    edge: res.edge,
    normal: res.normal,
    origin: res.targets.map((t) => ({ ...t })),
    main: res.main,
  };
  const keep = res.layers.length === prev.length;
  // 固定比例模式下碎片位置只由撕口和分离间距决定，不保留单片拖动
  const frameLocked = getState().artboard.frame.kind === "ratio";
  const next: Layer[] = res.layers.map((l, k) => {
    const old = keep ? prev[k] : undefined;
    const org = keep ? rec.origin[k] : undefined;
    const dx = !frameLocked && old && org ? old.x - org.x : 0;
    const dy = !frameLocked && old && org ? old.y - org.y : 0;
    const dr = !frameLocked && old && org ? old.rot - org.rot : 0;
    const t = res.targets[k];
    return {
      ...l,
      x: t.x + dx,
      y: t.y + dy,
      rot: t.rot + dr,
      fx: sel.fx,
      creases: sel.creases,
      opacity: sel.opacity,
      blend: sel.blend,
      tear: nextRec,
    };
  });
  pushHistory(`tear:${rec.groupId}`);
  const layers = getState().layers.slice();
  layers.splice(idxs[0], idxs.length, ...next);
  // 重算会换新 id：画幅跟随对象要跟着走，否则画幅会突然跳回原图
  const fr = getState().artboard.frame;
  const artboard =
    fr.kind === "ratio" && fr.layerId && prev.some((p) => p.id === fr.layerId)
      ? { ...getState().artboard, frame: { ...fr, layerId: next[res.main].id } }
      : getState().artboard;
  // 已缝的线跟着撕口一起重算：中线位置跟随，跨缝长度按新缝隙重算
  const oldC = edgeCenter(rec.edge ?? rec.path);
  const newC = res.edge && res.edge.length > 1 ? edgeCenter(res.edge) : oldC;
  const seamPaths =
    res.edge && res.edge.length > 1
      ? [res.edge.map((p) => ({ x: p.x - newC.x, y: p.y - newC.y }))]
      : null;
  const out = layers.map((l): Layer => {
    if (l.kind !== "stitch" || l.seamGroup !== rec.groupId || !seamPaths) return l;
    return {
      ...l,
      x: l.x - oldC.x + newC.x,
      y: l.y - oldC.y + newC.y,
      path: seamPaths[0],
      paths: seamPaths,
      cross: seamCross(nextRec),
    };
  });
  setState({ layers: out, artboard, selectedId: next[res.main].id });
}

/** 把撕开的碎片拼回一整张（可撤销） */
export function untearGroup(layerId: string) {
  const g = tearGroupOf(layerId);
  if (!g) return;
  const { rec, idxs, sel } = g;
  const src: ImageLayer = {
    kind: "image",
    id: uid("t"),
    name: rec.name,
    x: rec.x,
    y: rec.y,
    rot: rec.rot,
    scale: rec.scale,
    opacity: sel.opacity,
    blend: sel.blend,
    visible: true,
    locked: false,
    base: rec.source,
    baseId: rec.sourceBaseId,
    fx: sel.fx,
    creases: sel.creases,
  };
  pushHistory();
  const layers = getState().layers.slice();
  layers.splice(idxs[0], idxs.length, src);
  const fr = getState().artboard.frame;
  const artboard =
    fr.kind === "ratio" && fr.layerId && idxs.some((i) => getState().layers[i].id === fr.layerId)
      ? { ...getState().artboard, frame: { ...fr, layerId: src.id } }
      : getState().artboard;
  setState({ layers, artboard, selectedId: src.id });
  toast("已拼回一整张");
}

/** 跨缝针脚的总长：白边两侧 + 当前缝隙 + 咬进纸面的余量，缝越开线越长 */
function seamCross(rec: TearRecord) {
  return rec.mode === "tear"
    ? Math.max(24, rec.sep + 4.3 * rec.rim + 14)
    : Math.max(24, rec.sep + 14);
}

function edgeCenter(pts: Pt[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  if (minX === Infinity) return { x: 0, y: 0 };
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

/** 沿撕口直接生成一条手缝线，不用手绘 */
export function stitchTear(layerId: string) {
  const s = getState();
  const src = s.layers.find((l) => l.id === layerId);
  if (!src || src.kind !== "image" || !src.tear || src.tear.path.length < 2) return;
  const st = s.stitch;
  const rec = src.tear;
  const layer = makeStitchLayer(
    [rec.edge && rec.edge.length > 1 ? rec.edge : rec.path],
    { spacing: st.spacing, seam: true, cross: seamCross(rec) },
    st.color,
    st.width,
    (hashStr(rec.groupId) + Math.floor(Math.random() * 1e6)) >>> 0,
    "撕口缝合",
    false
  );
  if (!layer) return;
  layer.seamGroup = rec.groupId;
  // 缝线压在两片碎片之上、后面加的素材之下，缝口不会穿帮到遮住它的照片上
  const layers = getState().layers.slice();
  let top = layers.findIndex((l) => l.id === layerId);
  layers.forEach((l, i) => {
    if (l.kind === "image" && l.tear?.groupId === rec.groupId) top = Math.max(top, i);
  });
  layers.splice(top + 1, 0, layer);
  pushHistory("auto-stitch");
  // 不跳页：留在撕页，碎片仍选中，方便继续调分离/平滑度
  setState({ layers, selectedId: layerId, tool: "select" });
  toast("已沿撕口缝合");
}

export function doFold(layerId: string, a: Pt, b: Pt) {
  const layer = getState().layers.find((l) => l.id === layerId);
  if (!layer || layer.kind !== "image") return;
  const c = makeCrease(layer, a, b);
  if (!c) return;
  pushHistory();
  setState((s) => ({
    layers: s.layers.map((l) =>
      l.id === layerId && l.kind === "image"
        ? { ...l, creases: [...l.creases, c], fx: { ...l.fx, crease: s.fold.crease } }
        : l
    ),
    selectedId: layerId,
  }));
}

// ---- stitch（手绘轨迹：像画笔一样画，不是打点）----
/** 一次手势画完就落一条线迹；返回新图层 id */
export function addStitchPath(path: Pt[], closed = false) {
  const s = getState();
  if (path.length < 2) return null;
  const n = s.layers.filter((l) => l.kind === "stitch").length + 1;
  const seedKey = path.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(";") + String(closed);
  const layer = makeStitchLayer(
    [path],
    { spacing: s.stitch.spacing },
    s.stitch.color,
    s.stitch.width,
    Math.abs(hashStr(seedKey)) % 1000000000,
    `线迹 ${n}`,
    closed
  );
  if (!layer) return null;
  pushHistory("stitch");
  setState((st) => ({
    layers: [...st.layers, layer],
    selectedId: layer.id,
    tab: "stitch",
    tool: "stitch",
  }));
  return layer.id;
}

function pathsBounds(paths: Pt[][]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of paths)
    for (const q of p) {
      if (q.x < minX) minX = q.x;
      if (q.y < minY) minY = q.y;
      if (q.x > maxX) maxX = q.x;
      if (q.y > maxY) maxY = q.y;
    }
  return { w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
}

/** 字符落到画幅中央：文字与 emoji 都用这一套创建流程 */
function placeStitchPaths(
  paths: Pt[][],
  name: string,
  fit: { maxW: number; maxH: number; cap: number },
  text?: { value: string; size: number; font?: string }
) {
  const s = getState();
  const layer = makeStitchLayer(
    paths,
    // 字符笔画多，针距收密一点才连得起来，看着是一根绣线而不是碎点
    { spacing: Math.min(s.stitch.spacing, 10) },
    s.stitch.color,
    s.stitch.width,
    (Math.random() * 1e9) >>> 0,
    name,
    false,
    text
  );
  if (!layer) return null;
  const b = pathsBounds(paths);
  const box = pageBoxOf(s.layers, s.artboard);
  layer.x = box.x + box.w / 2;
  layer.y = box.y + box.h / 2;
  layer.scale = Math.max(
    0.12,
    Math.min(fit.cap, (box.w * fit.maxW) / b.w, (box.h * fit.maxH) / b.h)
  );
  // 落点避让：中心已有绣线就沿对角线错开，新字符不会直接叠在旧的上面
  const hw = (b.w * layer.scale) / 2;
  const hh = (b.h * layer.scale) / 2;
  const others = s.layers.filter(
    (l): l is StitchLayer => l.kind === "stitch" && l.visible && !l.seamGroup
  );
  for (let i = 0; i < 12; i++) {
    const hit = others.some((l) => {
      const ob = pathsBounds(l.paths && l.paths.length ? l.paths : [l.path]);
      return (
        Math.abs(layer.x - l.x) < hw + (ob.w * l.scale) / 2 + 8 &&
        Math.abs(layer.y - l.y) < hh + (ob.h * l.scale) / 2 + 8
      );
    });
    if (!hit) break;
    layer.x += 28;
    layer.y += 28;
  }
  layer.x = Math.min(Math.max(layer.x, box.x + hw + 8), box.x + box.w - hw - 8);
  layer.y = Math.min(Math.max(layer.y, box.y + hh + 8), box.y + box.h - hh - 8);
  pushHistory("stitch-add");
  setState({
    layers: [...getState().layers, layer],
    selectedId: layer.id,
    tab: "stitch",
    tool: "stitch",
  });
  return layer.id;
}

const TEXT_PX = 200;

export function addStitchText(value: string, font = TEXT_FONTS[0].id) {
  const v = value.replace(/\s+/g, " ").trim().slice(0, 24);
  if (!v) return null;
  const paths = charsToPaths(v, TEXT_PX, font);
  if (!paths.length) {
    toast("没绣出来，换一个试试");
    return null;
  }
  return placeStitchPaths(
    paths,
    "字符 " + v.slice(0, 4),
    { maxW: 0.7, maxH: 0.28, cap: 1.4 },
    { value: v, size: TEXT_PX, font }
  );
}

/** 改字：保留图层位置与大小，只重算笔画 */
export function setStitchText(id: string, value: string, font?: string) {
  const v = value.replace(/\s+/g, " ").trim().slice(0, 24);
  if (!v) return;
  const prev = getState().layers.find((l) => l.id === id);
  const f = font ?? (prev?.kind === "stitch" ? prev.text?.font : undefined) ?? TEXT_FONTS[0].id;
  const paths = charsToPaths(v, TEXT_PX, f);
  if (!paths.length) {
    toast("没绣出来，换一个试试");
    return;
  }
  pushHistory("stitch-text");
  const local = paths.map((p) => p.map((q) => ({ ...q })));
  const main = local.reduce((a, b) => (b.length > a.length ? b : a), local[0]);
  setState((s) => ({
    layers: s.layers.map((l) =>
      l.id === id && l.kind === "stitch"
        ? { ...l, path: main, paths: local, text: { value: v, size: TEXT_PX, font: f } }
        : l
    ),
  }));
}

/** 换字体：字不变，重算笔画 */
export function setStitchFont(id: string, font: string) {
  const l = getState().layers.find((x) => x.id === id);
  if (!l || l.kind !== "stitch" || !l.text) return;
  setStitchText(id, l.text.value, font);
}
