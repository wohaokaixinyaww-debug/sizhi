import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { BgFit, Layer, StitchLayer } from "@/lib/types";
import { drawLayer, layerCorners } from "@/lib/render";
import { TEXT_FONTS } from "@/lib/textstroke";
import {
  addStitchText,
  canTransformLayer,
  deleteLayer,
  duplicateLayer,
  flipLayer,
  getState,
  moveLayer,
  retouchTear,
  setArtboard,
  setBackgroundImage,
  setState,
  setStitchFont,
  setStitchText,
  setTab,
  stitchTear,
  untearGroup,
  updateFx,
  updateLayer,
  useStore,
} from "@/store";
import { computeFit, stageSize, uiBars } from "./Stage";
import { Icon, THREADS } from "./ui";
import { FilePicker } from "./FilePicker";
import { cn } from "@/utils/cn";

const PAPER_COLORS = ["#f1eee7", "#f6f4ee", "#eae4d6", "#ffffff", "#d9d2c2", "#bfb6a4"];
const SIZES = [
  { label: "4:5", w: 1080, h: 1350 },
  { label: "1:1", w: 1080, h: 1080 },
  { label: "3:4", w: 1080, h: 1440 },
  { label: "9:16", w: 1080, h: 1920 },
  { label: "16:9", w: 1920, h: 1080 },
  { label: "A4", w: 1240, h: 1754 },
];

/* ---------------- 统一的两级：一级/二级都是「图标 + 文字」 ---------------- */

const BAR_BTN =
  "relative flex h-12 shrink-0 flex-col items-center justify-center gap-1 px-2.5 transition-colors";

function BarBtn({
  icon,
  label,
  active,
  dim,
  className,
  onClick,
}: {
  icon: string;
  label: string;
  active?: boolean;
  dim?: boolean;
  className?: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        BAR_BTN,
        dim ? "opacity-30" : active ? "text-ink" : "text-ink-3 active:text-ink-2",
        className
      )}
    >
      {active && <span className="absolute left-1/2 top-0 h-[2px] w-5 -translate-x-1/2 bg-ink" />}
      <Icon name={icon} size={17} />
      <span className="text-[10.5px] leading-none tracking-[0.08em]">{label}</span>
    </button>
  );
}

function Bars({ children }: { children: React.ReactNode }) {
  return (
    <div className="no-scrollbar flex h-12 items-stretch overflow-x-auto px-1">{children}</div>
  );
}

function Panel({ children }: { children: React.ReactNode }) {
  return <div className="flex h-12 items-center gap-2 border-b border-line px-3">{children}</div>;
}

function Divider() {
  return <span className="my-2.5 w-px shrink-0 bg-line" />;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div data-bar="1" className="shrink-0 border-t border-line bg-paper">
      {children}
    </div>
  );
}

/* ---------------- L3 只出现一种控件：滑条 / 选项 / 色板 ---------------- */

function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  unit = "",
  format,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  unit?: string;
  format?: (v: number) => string;
}) {
  return (
    <label className="flex min-w-0 flex-1 items-center gap-2">
      <input
        type="range"
        aria-label={label}
        className="rng min-w-0 flex-1"
        style={{ ["--p" as string]: `${((value - min) / (max - min)) * 100}%` }}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
      <span className="w-11 shrink-0 text-right text-[11.5px] tabular-nums text-ink-2">
        {format ? format(value) : Math.round(value) + unit}
      </span>
    </label>
  );
}

function Choice<T extends string>({
  items,
  value,
  onChange,
}: {
  items: { v: T; label: string; icon?: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
      {items.map((it) => (
        <button
          key={it.v}
          onClick={() => onChange(it.v)}
          className={cn(
            "flex h-8 shrink-0 items-center gap-1.5 border px-3 text-[12px] transition-colors",
            value === it.v ? "border-ink bg-ink text-paper" : "border-line text-ink-2 active:bg-paper-2"
          )}
        >
          {it.icon && <Icon name={it.icon} size={13} />}
          {it.label}
        </button>
      ))}
    </div>
  );
}

function Swatches({
  value,
  colors,
  onChange,
}: {
  value: string | null;
  colors: string[];
  onChange: (c: string) => void;
}) {
  return (
    <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-2 overflow-x-auto py-1">
      {colors.map((c) => (
        <button
          key={c}
          onClick={() => onChange(c)}
          aria-label={c}
          style={{ background: c }}
          className={cn(
            "h-7 w-7 shrink-0 border",
            value?.toLowerCase() === c.toLowerCase()
              ? "border-ink ring-1 ring-ink ring-offset-1 ring-offset-paper"
              : "border-line"
          )}
        />
      ))}
      <label
        className="relative h-7 w-7 shrink-0 overflow-hidden border border-line"
        style={{
          background:
            "conic-gradient(from 0deg,#c8372d,#e8a33d,#e6dc5a,#4f9a6a,#3d6fb0,#8a55b0,#c8372d)",
        }}
      >
        <input
          type="color"
          value={value ?? "#ffffff"}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          aria-label="自定义颜色"
        />
      </label>
    </div>
  );
}

function Num({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex shrink-0 items-center gap-1">
      <span className="text-[10.5px] text-ink-3">{label}</span>
      <input
        type="number"
        value={Math.round(value)}
        min={200}
        max={4000}
        onChange={(e) => {
          const n = parseInt(e.target.value, 10);
          if (isFinite(n)) onChange(Math.min(4000, Math.max(200, n)));
        }}
        className="h-8 w-[3rem] border border-line bg-paper px-1 text-[11.5px] tabular-nums text-ink outline-none"
      />
    </label>
  );
}

/* ---------------- 更多（浮层） ---------------- */

function Pop({
  align = "left",
  trigger,
  children,
}: {
  align?: "left" | "right";
  trigger: (open: boolean, toggle: () => void) => React.ReactNode;
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left?: number; right?: number; bottom: number }>({ bottom: 0 });
  useEffect(() => {
    if (!open) return;
    const r = anchor.current?.getBoundingClientRect();
    if (r) {
      setPos({
        left: align === "left" ? Math.max(8, Math.min(r.left, window.innerWidth - 240)) : undefined,
        right: align === "right" ? Math.max(8, window.innerWidth - r.right) : undefined,
        bottom: window.innerHeight - r.top + 8,
      });
    }
    const onDown = (e: PointerEvent) => {
      if (!anchor.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open, align]);
  return (
    <div ref={anchor} className="relative shrink-0">
      {trigger(open, () => setOpen((v) => !v))}
      {open &&
        createPortal(
          <div
            style={{ position: "fixed", left: pos.left, right: pos.right, bottom: pos.bottom, zIndex: 60 }}
            onPointerDown={(e) => e.stopPropagation()}
            className="border border-line bg-paper shadow-[0_12px_36px_rgba(30,24,18,.18)]"
          >
            {children(() => setOpen(false))}
          </div>,
          document.body
        )}
    </div>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  close,
  danger,
}: {
  icon: string;
  label: string;
  onClick: () => void;
  close: () => void;
  danger?: boolean;
}) {
  return (
    <button
      onClick={() => {
        onClick();
        close();
      }}
      className={cn(
        "flex w-full items-center gap-2.5 px-3 py-2 text-left text-[12.5px] active:bg-paper-2",
        danger ? "text-[#b23a34]" : "text-ink-2"
      )}
    >
      <Icon name={icon} size={15} />
      {label}
    </button>
  );
}

function MoreMenu({ layer }: { layer: Layer }) {
  return (
    <Pop
      align="right"
      trigger={(_, toggle) => (
        <button onClick={toggle} aria-label="更多操作" className={cn(BAR_BTN, "text-ink-3 active:text-ink-2")}>
          <Icon name="more" size={17} />
          <span className="text-[10.5px] leading-none tracking-[0.08em]">更多</span>
        </button>
      )}
    >
      {(close) => (
        <div className="w-36 py-1">
          <MenuItem icon="copy" label="复制" onClick={() => duplicateLayer(layer.id)} close={close} />
          {layer.kind === "image" && (
            <MenuItem icon="flip" label="翻转" onClick={() => flipLayer(layer.id)} close={close} />
          )}
          <MenuItem
            icon={layer.locked ? "unlock" : "lock"}
            label={layer.locked ? "解锁" : "锁定"}
            onClick={() => updateLayer(layer.id, { locked: !layer.locked }, `lock:${layer.id}`)}
            close={close}
          />
          <MenuItem icon="up" label="上移" onClick={() => moveLayer(layer.id, "up")} close={close} />
          <MenuItem icon="down" label="下移" onClick={() => moveLayer(layer.id, "down")} close={close} />
          <span className="my-1 block h-px bg-line" />
          <MenuItem icon="trash" label="删除" onClick={() => deleteLayer(layer.id)} close={close} danger />
        </div>
      )}
    </Pop>
  );
}

/* ---------------- 画布（只在自由画布下出现） ---------------- */

type CanvasP = "size" | "color" | "fill" | "grain" | "shadow";

const FIT_ITEMS: { v: BgFit; label: string }[] = [
  { v: "cover", label: "铺满" },
  { v: "contain", label: "完整" },
  { v: "tile", label: "平铺" },
];

export function CanvasBar() {
  const ab = useStore((s) => s.artboard);
  const [p, setP] = useState<CanvasP>("size");
  const items: { v: CanvasP; icon: string; label: string }[] = [
    { v: "size", icon: "size", label: "尺寸" },
    { v: "color", icon: "color", label: "底色" },
    { v: "fill", icon: "fill", label: "填充" },
    { v: "grain", icon: "grain", label: "颗粒" },
    { v: "shadow", icon: "shadow", label: "投影" },
  ];
  const cur = p;
  const size = SIZES.find((s) => s.w === ab.w && s.h === ab.h);

  let panel: React.ReactNode = null;
  if (cur === "size") {
    panel = (
      <>
        <Choice
          items={SIZES.map((s) => ({ v: s.label, label: s.label }))}
          value={size?.label ?? ""}
          onChange={(v) => {
            const s = SIZES.find((x) => x.label === v);
            if (!s) return;
            setState({ autoFit: true });
            setArtboard({ w: s.w, h: s.h }, "size");
          }}
        />
        <Num label="宽" value={ab.w} onChange={(v) => setArtboard({ w: v }, "w")} />
        <Num label="高" value={ab.h} onChange={(v) => setArtboard({ h: v }, "h")} />
      </>
    );
  } else if (cur === "color") {
    panel = (
      <Swatches value={ab.color} colors={PAPER_COLORS} onChange={(c) => setArtboard({ color: c }, "color")} />
    );
  } else if (cur === "fill") {
    panel = (
      <>
        <FilePicker
          multiple={false}
          onFiles={(fs) => {
            if (fs[0]) setBackgroundImage(fs[0]);
          }}
          className="flex h-8 shrink-0 items-center gap-1.5 border border-line px-2.5 text-[12px] text-ink-2 active:bg-paper-2"
        >
          <Icon name="image" size={14} />
          {ab.bgImage ? "换图" : "选图"}
        </FilePicker>
        <Choice
          items={FIT_ITEMS}
          value={ab.bgFit}
          onChange={(v) => setArtboard({ bgFit: v }, "fit")}
        />
        {ab.bgImage && (
          <button
            onClick={() => setArtboard({ bgImage: null }, "bg")}
            className="h-8 shrink-0 px-1 text-[12px] text-ink-3 active:text-ink"
          >
            清除
          </button>
        )}
      </>
    );
  } else if (cur === "grain") {
    panel = (
      <Slider
        label="颗粒"
        value={ab.grain * 100}
        min={0}
        max={100}
        onChange={(v) => setArtboard({ grain: v / 100 }, "grain")}
        unit="%"
      />
    );
  } else {
    panel = (
      <Slider
        label="投影"
        value={ab.shadow * 100}
        min={0}
        max={100}
        onChange={(v) => setArtboard({ shadow: v / 100 }, "shadow")}
        unit="%"
      />
    );
  }

  return (
    <Shell>
      <Panel>{panel}</Panel>
      <Bars>
        {items.map((it) => (
          <BarBtn
            key={it.v}
            icon={it.icon}
            label={it.label}
            active={cur === it.v}
            onClick={() => setP(it.v)}
          />
        ))}
      </Bars>
    </Shell>
  );
}

/* ---------------- 素材 ---------------- */

type AssetP = "scale" | "rotate" | "opacity" | "bw" | "fade" | "yellow" | "halftone" | "grain";

const ASSET_ITEMS: { v: AssetP; icon: string; label: string }[] = [
  { v: "scale", icon: "fit", label: "缩放" },
  { v: "rotate", icon: "rotate", label: "旋转" },
  { v: "opacity", icon: "layers", label: "透明" },
  { v: "bw", icon: "contrast", label: "黑白" },
  { v: "fade", icon: "fade", label: "褪色" },
  { v: "yellow", icon: "sun", label: "泛黄" },
  { v: "halftone", icon: "dots", label: "半调" },
  { v: "grain", icon: "grain", label: "颗粒" },
];

/** 点线迹缩略图：参数在「刺绣」里，直接跳过去（完成会回到素材） */
function pickLayer(l: Layer) {
  if (l.kind === "stitch") {
    setTab("stitch");
    setState({ selectedId: l.id });
  } else {
    setState({ selectedId: l.id });
  }
}

export function AssetsBar() {
  const layers = useStore((s) => s.layers);
  const selId = useStore((s) => s.selectedId);
  const sel = layers.find((l) => l.id === selId) || null;
  const img = sel?.kind === "image" ? sel : null;
  const line = sel?.kind === "stitch" ? sel : null;
  const imageMode = useStore((s) => s.artboard.frame.kind === "ratio");
  const [p, setP] = useState<AssetP>("scale");
  const movable = img ? canTransformLayer(img) : false;
  const items = img
    ? ASSET_ITEMS.filter((it) => movable || (it.v !== "scale" && it.v !== "rotate"))
    : [];
  const cur = items.some((it) => it.v === p) ? p : items[0]?.v;

  let panel: React.ReactNode = null;
  if (img && cur === "scale") {
    panel = (
      <Slider
        label="缩放"
        value={img.scale * 100}
        min={5}
        max={400}
        onChange={(v) => updateLayer(img.id, { scale: v / 100 }, `scale:${img.id}`)}
        unit="%"
      />
    );
  } else if (img && cur === "rotate") {
    panel = (
      <Slider
        label="旋转"
        value={img.rot * (180 / Math.PI)}
        min={-180}
        max={180}
        onChange={(v) => updateLayer(img.id, { rot: (v * Math.PI) / 180 }, `rot:${img.id}`)}
        unit="°"
      />
    );
  } else if (img && cur === "opacity") {
    panel = (
      <Slider
        label="透明"
        value={img.opacity * 100}
        min={0}
        max={100}
        onChange={(v) => updateLayer(img.id, { opacity: v / 100 }, `op:${img.id}`)}
        unit="%"
      />
    );
  } else if (img && cur === "halftone") {
    panel = (
      <Slider
        label="半调"
        value={img.fx.halftone}
        min={0}
        max={10}
        step={0.2}
        onChange={(v) => updateFx(img.id, { halftone: v })}
      />
    );
  } else if (img && (cur === "bw" || cur === "fade" || cur === "yellow" || cur === "grain")) {
    const key = cur;
    const label = ASSET_ITEMS.find((it) => it.v === key)!.label;
    panel = (
      <Slider
        label={label}
        value={img.fx[key] * 100}
        min={0}
        max={100}
        onChange={(v) => updateFx(img.id, { [key]: v / 100 })}
        unit="%"
      />
    );
  }

  return (
    <Shell>
      <div className="no-scrollbar flex h-12 items-center gap-1.5 overflow-x-auto px-3">
        {layers.length === 0 && (
          <span className="text-[11.5px] text-ink-3">还没有素材，点「导入」加一张纸</span>
        )}
        {[...layers].reverse().map((l) => (
          <button
            key={l.id}
            onClick={() => pickLayer(l)}
            title={l.name}
            className={cn(
              "relative h-9 w-9 shrink-0 border bg-paper-2",
              l.id === selId ? "border-ink ring-1 ring-ink" : "border-line"
            )}
          >
            <Thumb layer={l} />
            {!l.visible && (
              <span className="absolute inset-0 flex items-center justify-center bg-paper/70">
                <Icon name="eyeoff" size={12} />
              </span>
            )}
            {l.locked && (
              <span className="absolute right-0 top-0 bg-ink px-0.5 text-[8px] text-paper">
                <Icon name="lock" size={9} />
              </span>
            )}
          </button>
        ))}
      </div>

      {img && panel && <Panel>{panel}</Panel>}
      <Bars>
        <FilePicker multiple className={cn(BAR_BTN, "text-ink")}>
          <Icon name="plus" size={17} />
          <span className="text-[10.5px] leading-none tracking-[0.08em]">导入</span>
        </FilePicker>
        {line && (
          <>
            <Divider />
            <BarBtn
              icon="stitch"
              label="调整线迹"
              onClick={() => setTab("stitch")}
            />
            <MoreMenu layer={line} />
          </>
        )}
        {img && (
          <>
            <Divider />
            {items.map((it) => (
              <BarBtn
                key={it.v}
                icon={it.icon}
                label={it.label}
                active={cur === it.v}
                onClick={() => setP(it.v)}
              />
            ))}
            {!imageMode && (
              <>
                <Divider />
                <BarBtn icon="copy" label="复制" onClick={() => duplicateLayer(img.id)} />
                <MoreMenu layer={img} />
              </>
            )}
          </>
        )}
      </Bars>
    </Shell>
  );
}

/* ---------------- 撕 ---------------- */

type TearP = "smooth" | "rim" | "sep";

/** 100 平滑 = 直切，0 平滑 = 最糙的撕裂；内部仍是一根 rough 数值 */
const ROUGH_MAX = 48;

export function TearBar() {
  const tear = useStore((s) => s.tear);
  const layers = useStore((s) => s.layers);
  const selId = useStore((s) => s.selectedId);
  const sel = layers.find((l) => l.id === selId);
  const torn = sel && sel.kind === "image" && sel.tear ? sel : null;
  const [p, setP] = useState<TearP>("smooth");
  const active: TearP = p === "sep" && !torn ? "smooth" : p;

  const rough = torn ? torn.tear!.rough : tear.rough;
  const rim = torn ? torn.tear!.rim : tear.rim;
  const smooth = Math.round(100 - (rough / ROUGH_MAX) * 100);
  const setSmooth = (v: number) => {
    const r = Math.round(((100 - v) / 100) * ROUGH_MAX);
    if (torn) retouchTear(torn.id, { rough: r });
    else setState({ tear: { ...getState().tear, rough: r } });
  };
  const setRim = (v: number) => {
    if (torn) retouchTear(torn.id, { rim: v });
    else setState({ tear: { ...getState().tear, rim: v } });
  };

  return (
    <Shell>
      <Panel>
        {active === "smooth" && (
          <Slider label="平滑度" value={smooth} min={0} max={100} onChange={setSmooth} unit="%" />
        )}
        {active === "rim" && <Slider label="纸边" value={rim} min={0} max={26} onChange={setRim} />}
        {active === "sep" && torn && (
          <Slider
            label="分离"
            value={torn.tear!.sep}
            min={0}
            max={140}
            onChange={(v) => retouchTear(torn.id, { sep: v })}
          />
        )}
      </Panel>
      <Bars>
        <BarBtn icon="tear" label="平滑度" active={active === "smooth"} onClick={() => setP("smooth")} />
        <BarBtn icon="fit" label="纸边" active={active === "rim"} onClick={() => setP("rim")} />
        <BarBtn
          icon="flip"
          label="分离"
          active={active === "sep"}
          dim={!torn}
          onClick={() => torn && setP("sep")}
        />
        <Divider />
        <BarBtn
          icon="stitch"
          label="缝合"
          dim={!torn}
          onClick={() => torn && stitchTear(torn.id)}
        />
        {torn && (
          <>
            <Divider />
            <BarBtn icon="merge" label="拼回" onClick={() => untearGroup(torn.id)} />
          </>
        )}
      </Bars>
    </Shell>
  );
}

/* ---------------- 折 ---------------- */

export function FoldBar() {
  const fold = useStore((s) => s.fold);
  return (
    <Shell>
      <Panel>
        <Slider
          label="折痕"
          value={fold.crease * 100}
          min={0}
          max={100}
          onChange={(v) => setState({ fold: { crease: v / 100 } })}
          unit="%"
        />
      </Panel>
      <Bars>
        <BarBtn icon="fold" label="折痕" active onClick={() => {}} />
      </Bars>
    </Shell>
  );
}

/* ---------------- 刺绣 ---------------- */

type StitchP = "color" | "width" | "spacing";
type EmbMode = "draw" | "char";

export function StitchBar() {
  const st = useStore((s) => s.stitch);
  const layers = useStore((s) => s.layers);
  const selId = useStore((s) => s.selectedId);
  const sel = layers.find((l) => l.id === selId);
  const line = sel?.kind === "stitch" ? sel : null;
  const [mode, setMode] = useState<EmbMode>("draw");
  const [p, setP] = useState<StitchP | null>("width");
  const [text, setText] = useState("");
  const [font, setFont] = useState(TEXT_FONTS[0].id);
  const textId = line?.text ? line.id : null;

  // 选中一条字符线迹：直接进改字状态，输入框带出内容和字体
  useEffect(() => {
    const l = getState().layers.find((x) => x.id === textId);
    if (l && l.kind === "stitch" && l.text) {
      setText(l.text.value);
      setFont(l.text.font ?? TEXT_FONTS[0].id);
      setMode("char");
      setP(null);
    }
  }, [textId]);

  const color = line?.color ?? st.color;
  const width = line?.width ?? st.width;
  const spacing = line?.spacing ?? st.spacing;

  /** 选中线迹时改这条线；没选时改下一次落线的默认值（两边同步，避免画出来对不上） */
  const apply = (
    patch: Partial<Pick<StitchLayer, "color" | "width" | "spacing">>,
    key: string
  ) => {
    if (line) updateLayer(line.id, patch, `${key}:${line.id}`);
    setState({ stitch: { ...getState().stitch, ...patch } });
  };

  const submitText = () => {
    const v = text.trim();
    if (!v) return;
    if (line?.text) setStitchText(line.id, v, font);
    else addStitchText(v, font);
  };

  const changeFont = (f: string) => {
    setFont(f);
    if (line?.text) setStitchFont(line.id, f);
  };

  const items: { v: StitchP; icon: string; label: string }[] = [
    { v: "color", icon: "color", label: "颜色" },
    { v: "width", icon: "adjust", label: "粗细" },
    { v: "spacing", icon: "dots", label: "针距" },
  ];
  const cur: StitchP | null = p;

  let panel: React.ReactNode = null;
  if (cur === "color") {
    panel = <Swatches value={color} colors={THREADS} onChange={(c) => apply({ color: c }, "color")} />;
  } else if (cur === "width") {
    panel = (
      <Slider
        label="粗细"
        value={width}
        min={1.5}
        max={14}
        step={0.5}
        onChange={(v) => apply({ width: v }, "width")}
      />
    );
  } else if (cur === "spacing") {
    panel = (
      <Slider
        label="针距"
        value={spacing}
        min={10}
        max={120}
        onChange={(v) => apply({ spacing: v }, "spacing")}
      />
    );
  } else if (mode === "char") {
    panel = (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitText();
        }}
        className="flex w-full items-center gap-2"
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="输入文字或 emoji，回车绣上"
          maxLength={24}
          spellCheck={false}
          className="h-8 min-w-0 flex-1 border border-line bg-paper px-2 text-[12px] text-ink outline-none placeholder:text-ink-3"
        />
        <select
          value={font}
          onChange={(e) => changeFont(e.target.value)}
          aria-label="字体"
          className="h-8 shrink-0 border border-line bg-paper pl-1.5 pr-1 text-[12px] text-ink-2 outline-none"
        >
          {TEXT_FONTS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="h-8 shrink-0 border border-ink bg-ink px-3 text-[12px] tracking-wide text-paper active:opacity-80"
        >
          绣上
        </button>
      </form>
    );
  }

  return (
    <Shell>
      {panel && <Panel>{panel}</Panel>}
      <Bars>
        <BarBtn
          icon="hand"
          label="手绘"
          active={mode === "draw" && !cur}
          onClick={() => {
            setMode("draw");
            setP(null);
          }}
        />
        <BarBtn
          icon="char"
          label="字符"
          active={mode === "char" && !cur}
          onClick={() => {
            setMode("char");
            setP(null);
          }}
        />
        {items.map((it) => (
          <BarBtn
            key={it.v}
            icon={it.icon}
            label={it.label}
            active={cur === it.v}
            onClick={() => setP(cur === it.v ? null : it.v)}
          />
        ))}
      </Bars>
    </Shell>
  );
}

/* ---------------- 缩略图 ---------------- */

function Thumb({ layer }: { layer: Layer }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const d = Math.min(2, window.devicePixelRatio || 1);
    const S = 36;
    cv.width = Math.round(S * d);
    cv.height = Math.round(S * d);
    const ctx = cv.getContext("2d")!;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, S, S);
    const cs = layerCorners(layer);
    const minX = Math.min(...cs.map((p) => p.x));
    const minY = Math.min(...cs.map((p) => p.y));
    const maxX = Math.max(...cs.map((p) => p.x));
    const maxY = Math.max(...cs.map((p) => p.y));
    const w = Math.max(1, maxX - minX);
    const h = Math.max(1, maxY - minY);
    const k = Math.min((S - 4) / w, (S - 4) / h);
    ctx.translate(S / 2, S / 2);
    ctx.scale(k, k);
    ctx.translate(-(minX + w / 2), -(minY + h / 2));
    drawLayer(ctx, layer);
  }, [layer]);
  return <canvas ref={ref} className="h-full w-full" />;
}

export function ToolBars() {
  const tab = useStore((s) => s.tab);
  const ref = useRef<HTMLDivElement>(null);

  // 工具栏高度随 tab（和三级面板）变化：记下来给"适应屏幕"用，
  // 可用高度按最高的一档预留，切换 tab 时图片尺寸不会忽然变。
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const sync = () => {
      const h = el.offsetHeight;
      if (h === uiBars.h) return;
      uiBars.h = h;
      if (getState().autoFit && stageSize.w) setState({ view: computeFit() });
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tab]);

  let content: React.ReactNode;
  if (tab === "page") content = <CanvasBar />;
  else if (tab === "tear") content = <TearBar />;
  else if (tab === "fold") content = <FoldBar />;
  else if (tab === "stitch") content = <StitchBar />;
  else content = <AssetsBar />;
  return <div ref={ref}>{content}</div>;
}
