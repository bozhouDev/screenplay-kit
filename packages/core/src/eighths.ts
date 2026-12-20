import type { ScriptBlock } from '@screenplay-kit/schema';

export const LINES_PER_PAGE = 54;
export const LINES_PER_EIGHTH = LINES_PER_PAGE / 8;

/**
 * Formats an integer count of Hollywood 1/8th-pages into industry notation
 * (e.g., `3` -> `"3/8"`, `8` -> `"1"`, `13` -> `"1 5/8"`). Minimum `1/8`.
 */
export function formatEighths(totalEighths: number): string {
  const safe = Math.max(1, Math.round(totalEighths));
  const whole = Math.floor(safe / 8);
  const rem = safe % 8;
  if (whole === 0) return `${rem}/8`;
  if (rem === 0) return `${whole}`;
  return `${whole} ${rem}/8`;
}

/**
 * Formats an integer count of Hollywood 1/8th-pages with `"pg"` / `"pgs"` suffix.
 */
export function formatEighthsWithUnit(totalEighths: number): string {
  const formatted = formatEighths(totalEighths);
  return totalEighths <= 8 ? `${formatted} pg` : `${formatted} pgs`;
}

/**
 * Formats a shoot day's page count cleanly: returns `'0 pgs'` for 0-scene empty / Day Off
 * days instead of clamping to `'1/8 pg'` like single-scene `formatEighths`.
 */
export function formatDayEighths(totalEighths: number): string {
  if (!Number.isFinite(totalEighths) || totalEighths <= 0) return '0 pgs';
  return formatEighthsWithUnit(totalEighths);
}

/**
 * Estimates approximate screen runtime from Hollywood 1/8ths (1 page ≈ 60 seconds, minimum 10s).
 */
export function estimateScreenSeconds(eighths: number): string {
  const sec = Math.max(10, Math.round((eighths / 8) * 60));
  if (sec < 60) return `~${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s > 0 ? `~${m}m ${s}s` : `~${m}m`;
}

/**
 * Estimates screen line count for a single screenplay block using standard Courier 12pt
 * column widths (Action 60 cols, Dialogue 35 cols, Parenthetical 25 cols, with CJK double-width support).
 */
export function estimateBlockLines(block: ScriptBlock): number {
  const visualLength = (text: string): number => {
    let width = 0;
    for (const ch of text) {
      const cp = ch.codePointAt(0) ?? 0;
      const isWide =
        (cp >= 0x2e80 && cp <= 0x9fff) ||
        (cp >= 0xac00 && cp <= 0xd7af) ||
        (cp >= 0xf900 && cp <= 0xfaff) ||
        (cp >= 0xff00 && cp <= 0xff60);
      width += isWide ? 2 : 1;
    }
    return width;
  };

  const w = Math.max(1, visualLength(block.text.trim()));
  switch (block.type) {
    case 'character':
      return 2; // blank line + character cue
    case 'parenthetical':
      return Math.max(1, Math.ceil(w / 25));
    case 'dialogue':
      return Math.max(1, Math.ceil(w / 35));
    case 'transition':
      return 2;
    case 'action':
    default:
      return Math.max(1, Math.ceil(w / 60)) + 1;
  }
}

/**
 * Calculates a scene's length in Hollywood 1/8th-pages (minimum `1`) from its blocks.
 * Standard 54 lines/page = 6.75 lines per 1/8th page, including 2 lines for the scene heading.
 */
export function calculateSceneEighths(blocks: ScriptBlock[]): number {
  let lines = 2; // scene heading + trailing space
  for (const b of blocks) {
    lines += estimateBlockLines(b);
  }
  return Math.max(1, Math.round(lines / LINES_PER_EIGHTH));
}
