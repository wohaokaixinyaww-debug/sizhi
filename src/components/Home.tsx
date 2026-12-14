import { addImages, newDoc } from "@/store";
import { Icon } from "./ui";
import { FilePicker } from "./FilePicker";

const card =
  "flex aspect-[4/5] max-h-[196px] flex-col items-center justify-center gap-3.5 border border-line bg-paper-2/50 text-ink transition-colors active:bg-paper-2";

export function Home() {
  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-paper text-ink">
      <main className="flex flex-1 flex-col items-center justify-center px-8">
        <div className="text-center">
          <h1 className="font-serif text-[32px] leading-none tracking-[0.5em] text-ink">撕缝</h1>
          <p className="mt-4 text-[11px] tracking-[0.3em] text-ink-3">撕开 · 拼贴 · 缝合</p>
        </div>

        <div className="mt-11 grid w-full max-w-[400px] grid-cols-2 gap-3">
          <FilePicker
            multiple
            onFiles={(fs) => {
              newDoc("image");
              addImages(fs);
            }}
            className={card}
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full border border-line bg-paper">
              <Icon name="image" size={22} />
            </span>
            <span className="text-[13.5px] tracking-[0.14em]">图片编辑</span>
            <span className="text-[10.5px] text-ink-3">选一张纸开始</span>
          </FilePicker>

          <button onClick={() => newDoc("free")} className={card}>
            <span className="flex h-12 w-12 items-center justify-center rounded-full border border-line bg-paper">
              <Icon name="canvas" size={22} />
            </span>
            <span className="text-[13.5px] tracking-[0.14em]">自由画布</span>
            <span className="text-[10.5px] text-ink-3">从空白开始</span>
          </button>
        </div>
      </main>
    </div>
  );
}
