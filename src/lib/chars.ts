import type { Pt } from "./types";
import { mkCanvas } from "./noise";
import { fontCss, textToPaths } from "./textstroke";
import { emojiToPaths, EMOJI_FONT } from "./outline";

/**
 * 字符 → 绣线路径。
 * 纯文字：整串走单线笔画（字体有效）；
 * 含 emoji：逐字排开，emoji 取轮廓、文字取单线，按字宽对齐后整体居中。
 */

const PICTO = /\p{Extended_Pictographic}/u;

export function isEmoji(ch: string) {
  return PICTO.test(ch);
}

function graphemes(s: string): string[] {
  const Seg = (
    Intl as unknown as {
      Segmenter?: new (
        locales?: string,
        opts?: { granularity: string }
      ) => { segment: (x: string) => Iterable<{ segment: string }> };
    }
  ).Segmenter;
  if (Seg) return [...new Seg(undefined, { granularity: "grapheme" }).segment(s)].map((x) => x.segment);
  return Array.from(s);
}

export function charsToPaths(value: string, px: number, font?: string): Pt[][] {
  const chars = graphemes(value);
  if (!chars.some(isEmoji)) return textToPaths(value, px, font);

  const ctx = mkCanvas(8, 8).getContext("2d")!;
  let cursor = 0;
  const all: Pt[][] = [];
  for (const ch of chars) {
    if (/^\s+$/.test(ch)) {
      ctx.font = `${px}px ${fontCss(font)}`;
      cursor += ctx.measureText(ch).width;
      continue;
    }
    const emo = isEmoji(ch);
    ctx.font = emo ? `${px}px ${EMOJI_FONT}` : `${px}px ${fontCss(font)}`;
    const adv = ctx.measureText(ch).width;
    const ps = emo ? emojiToPaths(ch, px) : textToPaths(ch, px, font);
    if (ps.length) {
      let minX = Infinity;
      let maxX = -Infinity;
      for (const p of ps)
        for (const q of p) {
          if (q.x < minX) minX = q.x;
          if (q.x > maxX) maxX = q.x;
        }
      const shift = cursor + adv / 2 - (minX + maxX) / 2;
      for (const p of ps) all.push(p.map((q) => ({ x: q.x + shift, y: q.y })));
    }
    cursor += adv;
  }
  if (!all.length) return [];
  let minX = Infinity;
  let maxX = -Infinity;
  for (const p of all)
    for (const q of p) {
      if (q.x < minX) minX = q.x;
      if (q.x > maxX) maxX = q.x;
    }
  const dx = -(minX + maxX) / 2;
  return all.map((p) => p.map((q) => ({ x: q.x + dx, y: q.y })));
}
