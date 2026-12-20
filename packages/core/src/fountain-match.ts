export interface NormalizedSpanMatch {
  start: number;
  end: number;
  matchedRaw: string;
}

interface EmphasisPair {
  openStart: number;
  openEnd: number;
  closeStart: number;
  closeEnd: number;
}

interface NormalizedView {
  normalized: string;
  charStartMap: number[];
  charEndMap: number[];
  pairs: EmphasisPair[];
}

const ASCII_IDENT_RE = /[A-Za-z0-9]/;
const WHITESPACE_RE = /\s/;

function isEscapedAt(text: string, idx: number): boolean {
  let backslashes = 0;
  for (let i = idx - 1; i >= 0 && text[i] === '\\'; i -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

function hasBlankLineBetween(
  text: string,
  startIdx: number,
  endIdx: number
): boolean {
  const slice = text.slice(startIdx, endIdx);
  return /\r?\n\s*\r?\n/.test(slice);
}

/**
 * Detects paired Fountain inline emphasis markers (`*italic*`, `**bold**`,
 * `***bold italic***`, and non-identifier `_underline_`) without corrupting
 * legitimate snake_case identifiers like `user_id`.
 */
function detectFountainEmphasisMarkers(text: string): {
  skip: Uint8Array;
  pairs: EmphasisPair[];
} {
  const skip = new Uint8Array(text.length);
  const pairs: EmphasisPair[] = [];

  for (let pass = 0; pass < 3; pass += 1) {
    let foundInPass = false;

    const visIdx: number[] = [];
    for (let i = 0; i < text.length; i += 1) {
      if (!skip[i]) visIdx.push(i);
    }
    const n = visIdx.length;
    if (n < 3) break;

    const charAtVis = (v: number) => text[visIdx[v]];

    // Pass A: paired asterisk runs (*** -> ** -> *)
    for (const markerLen of [3, 2, 1] as const) {
      let v = 0;
      while (v + markerLen * 2 < n) {
        if (skip[visIdx[v]]) {
          v += 1;
          continue;
        }
        let okOpen = true;
        for (let k = 0; k < markerLen; k += 1) {
          if (
            v + k >= n ||
            skip[visIdx[v + k]] ||
            charAtVis(v + k) !== '*' ||
            (k > 0 && visIdx[v + k] !== visIdx[v + k - 1] + 1)
          ) {
            okOpen = false;
            break;
          }
        }
        if (
          !okOpen ||
          isEscapedAt(text, visIdx[v]) ||
          (v > 0 && !skip[visIdx[v - 1]] && charAtVis(v - 1) === '*') ||
          (v + markerLen < n &&
            !skip[visIdx[v + markerLen]] &&
            charAtVis(v + markerLen) === '*')
        ) {
          v += 1;
          continue;
        }

        const firstInner = v + markerLen;
        if (firstInner >= n || WHITESPACE_RE.test(charAtVis(firstInner))) {
          v += markerLen;
          continue;
        }

        let closeVis = -1;
        for (let c = firstInner + 1; c + markerLen <= n; c += 1) {
          if (hasBlankLineBetween(text, visIdx[v], visIdx[c])) break;
          if (skip[visIdx[c]] || charAtVis(c) !== '*') continue;
          let okClose = true;
          for (let k = 0; k < markerLen; k += 1) {
            if (
              c + k >= n ||
              skip[visIdx[c + k]] ||
              charAtVis(c + k) !== '*' ||
              (k > 0 && visIdx[c + k] !== visIdx[c + k - 1] + 1)
            ) {
              okClose = false;
              break;
            }
          }
          if (
            !okClose ||
            isEscapedAt(text, visIdx[c]) ||
            (c > 0 && !skip[visIdx[c - 1]] && charAtVis(c - 1) === '*') ||
            (c + markerLen < n &&
              !skip[visIdx[c + markerLen]] &&
              charAtVis(c + markerLen) === '*')
          ) {
            continue;
          }
          if (WHITESPACE_RE.test(charAtVis(c - 1))) continue;
          closeVis = c;
          break;
        }

        if (closeVis >= 0) {
          const openStart = visIdx[v];
          const openEnd = visIdx[v + markerLen - 1] + 1;
          const closeStart = visIdx[closeVis];
          const closeEnd = visIdx[closeVis + markerLen - 1] + 1;
          for (let k = 0; k < markerLen; k += 1) {
            skip[visIdx[v + k]] = 1;
            skip[visIdx[closeVis + k]] = 1;
          }
          pairs.push({ openStart, openEnd, closeStart, closeEnd });
          foundInPass = true;
          v = closeVis + markerLen;
        } else {
          v += markerLen;
        }
      }
    }

    // Pass B: paired underscore emphasis `_..._` (never strips intra-identifier `user_id`)
    let v = 0;
    while (v + 2 < n) {
      const origOpen = visIdx[v];
      if (skip[origOpen] || text[origOpen] !== '_') {
        v += 1;
        continue;
      }
      const prevOrig = origOpen > 0 ? text[origOpen - 1] : '';
      const nextChar = charAtVis(v + 1);
      if (
        isEscapedAt(text, origOpen) ||
        prevOrig === '_' ||
        ASCII_IDENT_RE.test(prevOrig) ||
        nextChar === '_' ||
        WHITESPACE_RE.test(nextChar)
      ) {
        v += 1;
        continue;
      }

      let closeVis = -1;
      for (let c = v + 2; c < n; c += 1) {
        const origClose = visIdx[c];
        if (hasBlankLineBetween(text, origOpen, origClose)) break;
        if (skip[origClose] || text[origClose] !== '_') continue;
        const prevInner = charAtVis(c - 1);
        const afterOrig =
          origClose + 1 < text.length ? text[origClose + 1] : '';
        if (
          isEscapedAt(text, origClose) ||
          prevInner === '_' ||
          WHITESPACE_RE.test(prevInner) ||
          afterOrig === '_' ||
          ASCII_IDENT_RE.test(afterOrig)
        ) {
          continue;
        }
        closeVis = c;
        break;
      }

      if (closeVis >= 0) {
        const origClose = visIdx[closeVis];
        skip[origOpen] = 1;
        skip[origClose] = 1;
        pairs.push({
          openStart: origOpen,
          openEnd: origOpen + 1,
          closeStart: origClose,
          closeEnd: origClose + 1,
        });
        foundInPass = true;
        v = closeVis + 1;
      } else {
        v += 1;
      }
    }

    if (!foundInPass) break;
  }

  return { skip, pairs };
}

function buildNormalizedView(text: string): NormalizedView {
  const { skip, pairs } = detectFountainEmphasisMarkers(text);
  const chars: string[] = [];
  const charStartMap: number[] = [];
  const charEndMap: number[] = [];

  for (let i = 0; i < text.length; i += 1) {
    if (skip[i]) continue;
    const ch = text[i];
    if (WHITESPACE_RE.test(ch)) {
      if (chars.length > 0 && chars[chars.length - 1] === ' ') {
        charEndMap[charEndMap.length - 1] = i;
      } else {
        chars.push(' ');
        charStartMap.push(i);
        charEndMap.push(i);
      }
      continue;
    }
    const lc = ch.toLowerCase();
    for (let k = 0; k < lc.length; k += 1) {
      chars.push(lc[k]);
      charStartMap.push(i);
      charEndMap.push(i);
    }
  }

  return {
    normalized: chars.join(''),
    charStartMap,
    charEndMap,
    pairs,
  };
}

/**
 * Strips paired Fountain emphasis markers (`*`, `**`, `***`, and non-identifier `_`)
 * while preserving legitimate identifiers like `user_id`.
 */
export function stripFountainEmphasis(text: string): string {
  if (!text) return '';
  const { skip } = detectFountainEmphasisMarkers(text);
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    if (!skip[i]) out += text[i];
  }
  return out;
}

/**
 * Finds `needle` inside `haystack` case-insensitively while tolerating paired Fountain
 * `*` / `_` emphasis markers and collapsed whitespace, returning the exact `[start, end)`
 * span in the original `haystack`.
 */
export function findNormalizedSpan(
  haystack: string,
  needle: string
): NormalizedSpanMatch | null {
  const trimmedNeedle = needle.trim();
  if (!haystack || trimmedNeedle.length < 2) return null;

  const hayLower = haystack.toLowerCase();
  const needleLower = trimmedNeedle.toLowerCase();
  if (
    hayLower.length === haystack.length &&
    needleLower.length === trimmedNeedle.length
  ) {
    const directIdx = hayLower.indexOf(needleLower);
    if (directIdx >= 0) {
      const end = directIdx + trimmedNeedle.length;
      return {
        start: directIdx,
        end,
        matchedRaw: haystack.slice(directIdx, end),
      };
    }
  }

  const needleView = buildNormalizedView(trimmedNeedle);
  const normNeedle = needleView.normalized.trim();
  if (normNeedle.length < 2) return null;

  const hayView = buildNormalizedView(haystack);
  const pos = hayView.normalized.indexOf(normNeedle);
  if (pos < 0) return null;

  let origStart = hayView.charStartMap[pos];
  let origEnd = hayView.charEndMap[pos + normNeedle.length - 1] + 1;

  for (let pass = 0; pass < 3; pass += 1) {
    let changed = false;
    for (const pair of hayView.pairs) {
      if (pair.openEnd === origStart && pair.closeStart < origEnd) {
        origStart = pair.openStart;
        changed = true;
      }
      if (pair.closeStart === origEnd && pair.openStart >= origStart) {
        origEnd = pair.closeEnd;
        changed = true;
      }
    }
    if (!changed) break;
  }

  return {
    start: origStart,
    end: origEnd,
    matchedRaw: haystack.slice(origStart, origEnd),
  };
}
