import { useState, type ReactNode } from "react";
import { cn } from "@/utils/cn";

const P: Record<string, string> = {
  select: "M6 3.5l12 7.5-5.6 1.4L9.8 18.5 6 3.5z",
  tear: "M3.5 4.5H11l2 3.6-2.6 3 2.6 3.2-2 5.2H3.5z M15.5 4.5h5v15H14.8",
  fold: "M5 3.8h14v16.4H5z M5 20.2L19 3.8",
  stitch: "M5 19L19 5 M16.5 4.2l3.3 3.3 M5 19c-2-3 2-4.5 1-8",
  hand: "M8.5 11V5.8a1.6 1.6 0 0 1 3.2 0V11 M11.7 11V4.8a1.6 1.6 0 0 1 3.2 0V11 M14.9 11V6.6a1.6 1.6 0 0 1 3.2 0V15c0 3.4-2.6 6-6 6-2.6 0-4.2-1.3-5.4-3.4L4.6 14c-.7-1.2.5-2.5 1.7-1.8L8.5 13.4",
  layers: "M12 4l8.5 4.2L12 12.4 3.5 8.2 12 4z M3.5 12.2L12 16.4l8.5-4.2 M3.5 16.2L12 20.4l8.5-4.2",
  adjust: "M4 7h16 M4 12h16 M4 17h16 M9 4.6v4.8 M15 9.6v4.8 M7 14.6v4.8",
  fx: "M4 7h9 M17 7h3 M4 17h3 M11 17h9",
  canvas: "M7 3.5v3.5H3.5 M17 3.5V7h3.5 M7 20.5V17H3.5 M17 20.5V17h3.5 M7.5 7.5h9v9h-9z",
  undo: "M9 14L4.5 9.5 9 5 M4.5 9.5H14a5.5 5.5 0 0 1 0 11h-3",
  redo: "M15 14l4.5-4.5L15 5 M19.5 9.5H10a5.5 5.5 0 0 0 0 11h3",
  plus: "M12 5v14 M5 12h14",
  minus: "M5 12h14",
  check: "M4.5 12.5l5 5 10-11",
  download: "M12 4v11 M7.5 10.5L12 15l4.5-4.5 M5 19.5h14",
  trash: "M5 7h14 M9 7V4.5h6V7 M7 7l1 13h8l1-13",
  copy: "M9 9h10.5v11H9z M5 15.5V4h10.5",
  flip: "M12 3.5v17 M8 8L3.5 12 8 16z M16 8l4.5 4-4.5 4z",
  up: "M12 19V6 M6.5 11.5L12 6l5.5 5.5",
  down: "M12 5v13 M6.5 12.5L12 18l5.5-5.5",
  top: "M5 4.5h14 M12 20V9 M6.5 14L12 8.5l5.5 5.5",
  bottom: "M5 19.5h14 M12 4v11 M6.5 10l5.5 5.5 5.5-5.5",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z M12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z",
  eyeoff: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z M4 4l16 16",
  lock: "M6 11h12v9H6z M8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  unlock: "M6 11h12v9H6z M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2",
  fit: "M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5",
  close: "M6 6l12 12 M18 6L6 18",
  chevron: "M6 9.5l6 6 6-6",
  image: "M4 5.5h16v13H4z M4 16l5-5 4 4 3-3 4 4 M9 9.5h.01",
  share: "M12 15V4 M7.5 8.5L12 4l4.5 4.5 M5 12v7.5h14V12",
  anchor: "M12 7.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M12 7.5V21 M7 12a5 5 0 0 0 10 0",
  back: "M15 4.5L7.5 12 15 19.5",
  rotate: "M12 5.5a6.5 6.5 0 1 1-6.3 4.8 M12 5.5V2.2 M12 5.5H8.7",
  contrast: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z M12 3.5v17 M12 8a4 4 0 0 1 0 8z",
  fade: "M4 7h16 M6 12h12 M9 17h6",
  sun: "M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z M12 3v1.5 M12 19.5V21 M5.6 5.6l1.1 1.1 M17.3 17.3l1.1 1.1 M3 12h1.5 M19.5 12H21 M5.6 18.4l1.1-1.1 M17.3 6.7l1.1-1.1",
  dots: "M6 6h.01 M12 6h.01 M18 6h.01 M6 12h.01 M12 12h.01 M18 12h.01 M6 18h.01 M12 18h.01 M18 18h.01",
  grain: "M5 7h.01 M9 5h.01 M14 8h.01 M18 6h.01 M7 12h.01 M12 11h.01 M17 13h.01 M5 17h.01 M10 18h.01 M15 16h.01 M19 18h.01",
  ratio: "M4.5 7.5h15v9h-15z M9.5 16.5v-4h3.5",
  size: "M4.5 4.5h5 M4.5 4.5v5 M4.5 4.5l5 5 M19.5 19.5h-5 M19.5 19.5v-5 M19.5 19.5l-5-5",
  color: "M12 3.8s5.8 6 5.8 9.6a5.8 5.8 0 0 1-11.6 0C6.2 9.8 12 3.8 12 3.8z",
  fill: "M5.5 12.5l6.5-6.5 5 5-6.5 6.5z M4 20h16",
  shadow: "M5 5h9v9H5z M10 10h9v9h-9z",
  cut: "M4 12h16 M8 8.5v7 M16 8.5v7",
  merge: "M12 4v6 M9 7l3 3 3-3 M4 15h16v5H4z",
  more: "M5 12h.01 M12 12h.01 M19 12h.01",
  line: "M4 12h16",
  magic: "M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z",
  char: "M5 6h14 M12 6v13 M8.5 19h7",
};

export function Icon({
  name,
  size = 20,
  className,
}: {
  name: keyof typeof P | string;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {(P[name] ?? "").split(" M").map((d, i) => (
        <path key={i} d={(i ? "M" : "") + d} />
      ))}
    </svg>
  );
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * 带数值输入的滑块：滑到大概位置，再点数字输入精确值。
 * 双击标签复位 —— 成熟软件里这条能省掉一半的来回拖拽。
 */
export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  format,
  reset,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  reset?: number;
}) {
  const [edit, setEdit] = useState(false);
  const [txt, setTxt] = useState("");
  const p = ((value - min) / (max - min)) * 100;
  const commit = () => {
    setEdit(false);
    const n = parseFloat(txt);
    if (!isFinite(n)) return;
    const c = clamp(n, min, max);
    if (c !== value) onChange(c);
  };
  return (
    <div className="block select-none">
      <div className="flex items-baseline justify-between text-[12px] text-ink-2">
        <span
          title={reset !== undefined ? "双击复位" : undefined}
          onDoubleClick={() => reset !== undefined && onChange(reset)}
          className="cursor-default"
        >
          {label}
        </span>
        {edit ? (
          <input
            autoFocus
            value={txt}
            inputMode="decimal"
            onChange={(e) => setTxt(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") setEdit(false);
              if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                const n = clamp(
                  (parseFloat(txt) || value) + (e.key === "ArrowUp" ? step : -step),
                  min,
                  max
                );
                setTxt(String(Math.round(n * 100) / 100));
                onChange(n);
              }
            }}
            className="w-16 border-b border-ink bg-transparent text-right text-[12px] tabular-nums text-ink outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setTxt(String(Math.round(value * 100) / 100));
              setEdit(true);
            }}
            className="tabular-nums text-ink-3 hover:text-ink"
          >
            {format ? format(value) : Math.round(value * 100) / 100}
          </button>
        )}
      </div>
      <input
        type="range"
        className="rng"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ ["--p" as string]: `${p}%` }}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </div>
  );
}

/** 工具选项条用的一行紧凑滑块 */
export function MiniSlider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  unit = "",
  format,
  width = 62,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  unit?: string;
  format?: (v: number) => string;
  width?: number;
}) {
  return (
    <label className="flex shrink-0 items-center gap-2">
      <span className="text-[11.5px] whitespace-nowrap text-ink-3">{label}</span>
      <input
        type="range"
        className="rng"
        style={{
          ["--p" as string]: `${((value - min) / (max - min)) * 100}%`,
          width,
        }}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
      <span className="w-9 shrink-0 text-[11.5px] tabular-nums text-ink-2">
        {format ? format(value) : Math.round(value) + unit}
      </span>
    </label>
  );
}

export function Seg<T extends string | number>({
  options,
  value,
  onChange,
  className,
}: {
  options: { v: T; label: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex shrink-0 border border-line", className)}>
      {options.map((o, i) => (
        <button
          key={String(o.v)}
          onClick={() => onChange(o.v)}
          className={cn(
            "h-9 px-2.5 text-[13px] whitespace-nowrap transition-colors",
            i > 0 && "border-l border-line",
            value === o.v ? "bg-ink text-paper" : "text-ink-2 active:bg-paper-2"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Chip({
  active,
  children,
  onClick,
  className,
}: {
  active?: boolean;
  children: ReactNode;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "h-8 shrink-0 border px-3 text-[13px] transition-colors",
        active ? "border-ink bg-ink text-paper" : "border-line text-ink-2 active:bg-paper-2",
        className
      )}
    >
      {children}
    </button>
  );
}

export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="space-y-2.5 border-t border-line pt-3 first:border-t-0 first:pt-0">
      {title && (
        <h3 className="font-serif text-[12px] tracking-[0.18em] text-ink-3">{title}</h3>
      )}
      {children}
    </section>
  );
}

export function IconBtn({
  icon,
  label,
  onClick,
  disabled,
  active,
  className,
}: {
  icon: string;
  label?: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  className?: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={cn(
        "flex flex-col items-center justify-center gap-0.5 text-ink transition-colors active:bg-paper-2 disabled:opacity-30",
        active && "text-thread",
        className
      )}
    >
      <Icon name={icon} size={19} />
      {label && <span className="text-[10.5px] leading-none text-ink-2">{label}</span>}
    </button>
  );
}

export const SWATCHES = [
  "#c8372d",
  "#e8a33d",
  "#1d1c1a",
  "#f3f0e8",
  "#2f4a7a",
  "#3f6b4f",
  "#8a5a3c",
  "#d98aa0",
];

export const THREADS = [
  "#c8372d",
  "#1d1c1a",
  "#f3f0e8",
  "#e8a33d",
  "#2f4a7a",
  "#3f6b4f",
  "#8a5a3c",
  "#d98aa0",
  "#6b6f78",
  "#b23a5a",
];

export function ColorPick({
  value,
  onChange,
  swatches = SWATCHES,
  allowNone,
}: {
  value: string | null;
  onChange: (c: string | null) => void;
  swatches?: string[];
  allowNone?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {allowNone && (
        <button
          onClick={() => onChange(null)}
          aria-label="透明"
          className={cn(
            "checker h-8 w-8 border",
            value === null ? "border-ink ring-1 ring-ink" : "border-line"
          )}
        />
      )}
      {swatches.map((c) => (
        <button
          key={c}
          onClick={() => onChange(c)}
          aria-label={c}
          style={{ background: c }}
          className={cn(
            "h-8 w-8 border",
            value?.toLowerCase() === c
              ? "border-ink ring-1 ring-ink ring-offset-1 ring-offset-paper"
              : "border-line"
          )}
        />
      ))}
      <label
        className="relative h-8 w-8 overflow-hidden border border-line"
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
