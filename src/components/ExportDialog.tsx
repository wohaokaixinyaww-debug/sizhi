import { useEffect, useState } from "react";
import { exportImage } from "@/lib/render";
import { contentBounds, getState, setState, useStore } from "@/store";
import { pageBoxOf } from "@/lib/frame";
import { Icon, Seg } from "./ui";

export function ExportDialog() {
  const open = useStore((s) => s.exportOpen);
  const [fmt, setFmt] = useState<"png" | "jpeg">("png");
  const [scale, setScale] = useState(1);
  const [cutout, setCutout] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [working, setWorking] = useState(false);
  const st0 = getState();
  const fullBox = pageBoxOf(st0.layers, st0.artboard);
  const cb = contentBounds(getState().layers);
  const box = cutout && cb.w > 1 && cb.h > 1 ? cb : fullBox;

  useEffect(() => {
    if (!open) return;
    let dead = false;
    let u: string | null = null;
    setWorking(true);
    setUrl(null);
    const t = setTimeout(async () => {
      const s = getState();
      const maxSide = 4096;
      const cur = contentBounds(s.layers);
      const box =
        cutout && cur.w > 1 && cur.h > 1 ? cur : pageBoxOf(s.layers, s.artboard);
      const sc = Math.min(scale, maxSide / Math.max(box.w, box.h));
      const b = await exportImage(
        s.layers,
        s.artboard,
        sc,
        cutout ? "png" : fmt,
        box,
        cutout
      );
      if (dead || !b) return;
      u = URL.createObjectURL(b);
      setBlob(b);
      setUrl(u);
      setWorking(false);
    }, 60);
    return () => {
      dead = true;
      clearTimeout(t);
      if (u) URL.revokeObjectURL(u);
    };
  }, [open, fmt, scale, cutout]);

  if (!open) return null;
  const close = () => setState({ exportOpen: false });
  const ext = cutout ? "png" : fmt === "png" ? "png" : "jpg";
  const canShare =
    typeof navigator !== "undefined" && "canShare" in navigator && "share" in navigator;
  const share = async () => {
    if (!blob) return;
    const file = new File([blob], `撕缝-${Date.now()}.${ext}`, { type: blob.type });
    try {
      if (navigator.canShare({ files: [file] })) await navigator.share({ files: [file] });
    } catch {
      /* cancelled */
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/55 lg:items-center" onClick={close}>
      <div
        className="rise flex max-h-[92dvh] w-full flex-col bg-paper lg:max-w-[460px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex h-12 items-center justify-between border-b border-line px-4">
          <span className="font-serif text-[15px] tracking-[0.2em]">导出</span>
          <button onClick={close} aria-label="关闭" className="-mr-2 flex h-10 w-10 items-center justify-center">
            <Icon name="close" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          <div className="checker mx-auto flex min-h-40 items-center justify-center border border-line p-0">
            {url ? (
              <img src={url} alt="导出预览" className="max-h-[48dvh] w-auto max-w-full" />
            ) : (
              <span className="py-16 text-[12px] text-ink-3">{working ? "正在合成…" : ""}</span>
            )}
          </div>
          <p className="mt-2 text-center text-[11.5px] text-ink-3">
            手机上也可以长按预览图,保存到相册
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Seg
              options={[
                { v: "png", label: "PNG" },
                { v: "jpeg", label: "JPG" },
              ]}
              value={cutout ? "png" : fmt}
              onChange={(v) => {
                if (cutout && v === "jpeg") return;
                setFmt(v);
              }}
            />
            <Seg
              options={[
                { v: 1, label: "1×" },
                { v: 2, label: "2×" },
              ]}
              value={scale}
              onChange={setScale}
            />
          </div>
          <button
            onClick={() => {
              setCutout(!cutout);
              if (!cutout) setFmt("png");
            }}
            className={
              "mt-3 flex h-10 w-full items-center justify-between border px-3 text-[12.5px] " +
              (cutout ? "border-ink bg-ink text-paper" : "border-line text-ink-2")
            }
          >
            <span>透明背景 · 按内容裁切</span>
            <span className="text-[11px] opacity-70">{cutout ? "碎片形状" : "矩形页面"}</span>
          </button>
          <p className="mt-2 text-[11.5px] tabular-nums text-ink-3">
            {Math.round(box.w * Math.min(scale, 4096 / Math.max(box.w, box.h)))} ×{" "}
            {Math.round(box.h * Math.min(scale, 4096 / Math.max(box.w, box.h)))} px
          </p>
        </div>
        <div className="flex gap-3 border-t border-line p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {canShare && (
            <button
              onClick={share}
              disabled={!url}
              className="flex h-11 flex-1 items-center justify-center gap-2 border border-ink text-[14px] disabled:opacity-40"
            >
              <Icon name="share" size={17} />
              分享
            </button>
          )}
          <a
            href={url ?? undefined}
            download={`撕缝-${Date.now()}.${ext}`}
            className={`flex h-11 flex-1 items-center justify-center gap-2 bg-ink text-[14px] tracking-widest text-paper ${
              url ? "" : "pointer-events-none opacity-40"
            }`}
          >
            <Icon name="download" size={17} />
            保存图片
          </a>
        </div>
      </div>
    </div>
  );
}
