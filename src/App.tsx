import { useEffect } from "react";
import { Icon } from "./components/ui";
import { Stage } from "./components/Stage";
import { ToolBars } from "./components/panels";
import { Home } from "./components/Home";
import { ExportDialog } from "./components/ExportDialog";
import {
  deleteLayer,
  getState,
  goHome,
  patchLayer,
  pushHistory,
  redo,
  setState,
  setTab,
  toast,
  undo,
  useStore,
} from "./store";
import type { Tab, Tool } from "./lib/types";

const TABS: { id: Tab; label: string; icon: string; tool?: Tool }[] = [
  { id: "page", label: "画布", icon: "canvas" },
  { id: "assets", label: "素材", icon: "image", tool: "select" },
  { id: "tear", label: "撕", icon: "tear", tool: "tear" },
  { id: "fold", label: "折", icon: "fold", tool: "fold" },
  { id: "stitch", label: "刺绣", icon: "stitch", tool: "stitch" },
];

/** 第一次进某个工具时给一句手势提示（手机上二级条是横向滚动的，说明文字看不见） */
const HINT: Partial<Record<Tab, string>> = {
  tear: "在纸上按住划一条线，松手撕开",
  fold: "在纸上按住划一道，松手压出折痕",
  stitch: "拖动画线绣上，文字和图案也行",
};

export function goTab(id: Tab) {
  // 固定比例没有画布参数，入口也就不存在
  if (id === "page" && getState().artboard.frame.kind !== "free") return;
  const prev = getState().tab;
  setTab(id);
  if (prev === id) return;
  const h = HINT[id];
  if (h) toast(h);
}

export default function App() {
  const screen = useStore((s) => s.screen);
  const tab = useStore((s) => s.tab);
  const frameKind = useStore((s) => s.artboard.frame.kind);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  // 固定比例下画幅由原图决定，没有可调项，不占一个入口
  const tabs = frameKind === "free" ? TABS : TABS.filter((t) => t.id !== "page");

  // 快捷键：手绘软件里键盘不能只留给撤销
  useEffect(() => {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const tag = t?.tagName || "";
      return (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        !!t?.isContentEditable
      );
    };
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && (e.key === "z" || e.key === "Z")) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && (e.key === "y" || e.key === "Y")) {
        e.preventDefault();
        redo();
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        if (!getState().space) setState({ space: true });
        return;
      }
      if (e.key === "Escape") {
        goTab("assets");
        setState({ selectedId: null });
        return;
      }
      const k = e.key.toLowerCase();
      if (k === "v" || k === "1") goTab("assets");
      else if (k === "t" || k === "2") goTab("tear");
      else if (k === "f" || k === "3") goTab("fold");
      else if (k === "s" || k === "4") goTab("stitch");
      else if (k === "p" || k === "5") goTab("page");
      const sel = getState().selectedId;
      if ((e.key === "Delete" || e.key === "Backspace") && sel) {
        e.preventDefault();
        deleteLayer(sel);
      }
      if (sel && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const d = e.shiftKey ? 10 : 1;
        const l = getState().layers.find((x) => x.id === sel);
        if (!l || l.locked) return;
        pushHistory(`nudge:${sel}`);
        const dx = e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0;
        const dy = e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0;
        patchLayer(sel, { x: l.x + dx, y: l.y + dy });
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") setState({ space: false });
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  if (screen === "home") return <Home />;

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-paper text-ink">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-line pl-1 pr-3">
        <div className="flex items-baseline gap-2.5">
          <button
            onClick={() => {
              if (!getState().layers.length || window.confirm("返回首页会清空当前编辑，继续？")) goHome();
            }}
            aria-label="返回首页"
            className="-ml-0.5 flex h-9 w-9 items-center justify-center text-ink-2 active:bg-paper-2"
          >
            <Icon name="back" size={18} />
          </button>
          <h1 className="font-serif text-[16px] tracking-[0.3em] text-ink">撕缝</h1>
          <span className="hidden text-[11px] tracking-[0.16em] text-ink-3 sm:inline">
            撕开 · 拼贴 · 缝合
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={undo}
            disabled={!canUndo}
            aria-label="撤销"
            className="flex h-8 items-center gap-1 px-1.5 text-[11.5px] text-ink-2 active:bg-paper-2 disabled:opacity-30"
          >
            <Icon name="undo" size={15} />
            撤销
          </button>
          <button
            onClick={redo}
            disabled={!canRedo}
            aria-label="重做"
            className="flex h-8 items-center gap-1 px-1.5 text-[11.5px] text-ink-2 active:bg-paper-2 disabled:opacity-30"
          >
            <Icon name="redo" size={15} />
            重做
          </button>
          <button
            onClick={() => setState({ exportOpen: true })}
            className="ml-1.5 flex h-8 items-center gap-1.5 border border-ink bg-ink px-3 text-[12.5px] tracking-wider text-paper active:opacity-80"
          >
            <Icon name="download" size={14} />
            导出
          </button>
        </div>
      </header>

      <Stage />
      <ToolBars />

      <nav className="flex h-[calc(3.5rem+env(safe-area-inset-bottom))] shrink-0 items-stretch border-t border-line bg-paper pb-[env(safe-area-inset-bottom)]">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => goTab(t.id)}
              aria-pressed={active}
              className={
                "relative flex flex-1 flex-col items-center justify-center gap-1 transition-colors " +
                (active ? "text-ink" : "text-ink-3 active:text-ink-2")
              }
            >
              <span
                className={
                  "absolute left-1/2 top-0 h-[2px] -translate-x-1/2 bg-ink transition-all " +
                  (active ? "w-7 opacity-100" : "w-0 opacity-0")
                }
              />
              <Icon name={t.icon} size={18} />
              <span className="text-[10.5px] leading-none tracking-[0.1em]">
                {t.label}
              </span>
            </button>
          );
        })}
      </nav>

      <ExportDialog />
    </div>
  );
}
