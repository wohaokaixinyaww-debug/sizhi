export type Pt = { x: number; y: number };

export type Blend =
  | "source-over"
  | "multiply"
  | "screen"
  | "overlay"
  | "darken"
  | "lighten";

export interface Fx {
  /** 0 = off, 1..10 = dot size */
  halftone: number;
  halftoneColor: boolean;
  halftoneAngle: number;
  bw: number;
  fade: number;
  yellow: number;
  grain: number;
  contrast: number;
  brightness: number;
  /** photocopy / toner look */
  copy: number;
  /** crease intensity */
  crease: number;
}

export interface Crease {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  seed: number;
}

interface LayerBase {
  id: string;
  name: string;
  x: number;
  y: number;
  rot: number;
  scale: number;
  opacity: number;
  blend: Blend;
  visible: boolean;
  locked: boolean;
}

/**
 * 一次撕开的"可重算记录"。
 * 碎片共享同一条记录（source 是同一张画布，不额外占内存），
 * 所以撕完还能回去改毛边/纸边——这才是"撕完再调"。
 */
export interface TearRecord {
  groupId: string;
  /** 撕开前的整张纸 */
  source: HTMLCanvasElement;
  sourceBaseId: string;
  /** 原图的变换：重算时先还原成整张纸 */
  x: number;
  y: number;
  rot: number;
  scale: number;
  name: string;
  /** 撕口折线（世界坐标） */
  path: Pt[];
  /** 真实毛糙裂口中线（世界坐标），缝合贴这条走 */
  edge?: Pt[];
  /** 撕口中点处的世界法线：分离只沿这个方向把画幅拉开 */
  normal?: Pt;
  mode: "tear" | "cut";
  rough: number;
  rim: number;
  sep: number;
  /** 每片"刚撕完"时的变换，用来保留用户后来拖动的位移 */
  origin: { x: number; y: number; rot: number }[];
  main: number;
}

export interface ImageLayer extends LayerBase {
  kind: "image";
  base: HTMLCanvasElement;
  baseId: string;
  fx: Fx;
  creases: Crease[];
  /** 撕开产生的碎片才有 */
  tear?: TearRecord;
}

/**
 * 一条缝线：用户手绘的轨迹（像画笔一样）。
 * 只存"轨迹 + 参数"，针脚在渲染时求解，所以改针距/线型是实时重算。
 */
export interface StitchLayer extends LayerBase {
  kind: "stitch";
  /** 主笔画（局部坐标，相对 x/y，未缩放未旋转） */
  path: Pt[];
  /** 多笔画（文字/图案）：存在时按多条路径渲染 */
  paths?: Pt[][];
  closed: boolean;
  spacing: number;
  color: string;
  width: number;
  /** 确定性抖动种子：同一条线每次渲染都长一样 */
  seed: number;
  /** 自动缝合：针脚横跨撕口，而不是顺着轨迹走 */
  seam?: boolean;
  /** 跨缝针脚在撕口法向上的总长度（局部 px） */
  cross?: number;
  /** 自动缝合：绑定的撕口组，撕口参数变化时整条线跟着重算 */
  seamGroup?: string;
  /** 文字图层：记录内容，改字时重算笔画 */
  text?: { value: string; size: number; font?: string };
}

export type Layer = ImageLayer | StitchLayer;

export type BgFit = "cover" | "contain" | "stretch" | "tile";

/**
 * 画幅只有两种，避免"单图/拼贴/自动"三套语义打架：
 * - ratio：固定比例，画幅以某张原图矩形为基准，只随撕开间距向外扩
 * - free ：自由画布，明确的矩形宽高，所有素材地位等同
 */
export type FrameKind = "ratio" | "free";

export interface Frame {
  kind: FrameKind;
  /** ratio 模式下作为基准的图层 id（首图或它撕出来的主碎片） */
  layerId: string | null;
  /** ratio 模式选择的比例；null = 跟随基准原图 */
  ratio: number | null;
}

export interface Artboard {
  w: number;
  h: number;
  color: string | null;
  bgImage: HTMLCanvasElement | HTMLImageElement | null;
  bgFit: BgFit;
  grain: number;
  shadow: number;
  sized: boolean;
  frame: Frame;
}

/** 缝线参数（颜色/粗细在图层上） */
export interface StitchOpts {
  spacing: number;
  seam?: boolean;
  cross?: number;
}

/** 底部一级入口。撕/折/缝同时是工具，页面/素材不是 */
export type Tab = "page" | "assets" | "tear" | "fold" | "stitch";

/** 当前手势工具：素材与页面入口下手势回到"选择" */
export type Tool = "select" | "tear" | "fold" | "stitch";
