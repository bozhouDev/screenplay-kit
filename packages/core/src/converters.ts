import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
  estimateScreenSeconds,
  formatEighths,
} from './eighths.js';
import { computeBlockTextChecksum } from './fdx-tags.js';
import { parseUploadedScreenplay } from './parser.js';
import {
  buildDoodDocument,
  buildSceneDisplayLabelMap,
  buildStripboardDocument,
  formatSceneDisplayLabel,
  getPrimaryLocationKey,
  getSceneCastNames,
} from './stripboard.js';
import {
  DEPARTMENTS,
  DEPT_TO_FDX_CATEGORY,
  STRIP_META,
  type DepartmentCode,
  type DoodDocument,
  type FormattedLine,
  type OptimizeStrategy,
  type ParsedScript,
  type ScriptScene,
  type StripboardDocument,
} from './types.js';

const SLUG_RE =
  /^(?:INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.?|EXT\.?)\s+.+/i;
const TRANS_RE =
  /^(?:FADE IN:|FADE OUT\.|CUT TO:|SMASH CUT TO:|DISSOLVE TO:|MATCH CUT TO:)$/i;

/**
 * Strips XML 1.0 illegal control characters while preserving valid supplementary-plane Unicode.
 */
export function stripInvalidXmlChars(raw: string): string {
  let out = '';
  for (const ch of raw) {
    const cp = ch.codePointAt(0);
    if (
      cp !== undefined &&
      (cp === 0x09 ||
        cp === 0x0a ||
        cp === 0x0d ||
        (cp >= 0x20 && cp <= 0xd7ff) ||
        (cp >= 0xe000 && cp <= 0xfffd) ||
        (cp >= 0x10000 && cp <= 0x10ffff))
    ) {
      out += ch;
    }
  }
  return out;
}

/**
 * Escapes XML text and strips XML 1.0 illegal control characters.
 */
export function xmlEscape(text: string): string {
  return stripInvalidXmlChars(String(text ?? ''))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Neutralizes spreadsheet formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`)
 * while preserving numeric values and plain negative numbers (e.g. `-15.5`).
 */
export function sanitizeSpreadsheetCell<T extends string | number>(val: T): T {
  if (typeof val !== 'string') return val;
  if (/^[=+\-@\t\r]/.test(val) && !/^-\d+(\.\d+)?$/.test(val)) {
    return `'${val}` as T;
  }
  return val;
}

/**
 * Escapes a single CSV cell with formula-injection neutralization and RFC 4180 quoting.
 */
export function csvEscape(val: string | number): string {
  const s = sanitizeSpreadsheetCell(String(val ?? ''));
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * WinAnsi-safe text sanitizer for standard pdf-lib Courier fonts.
 * Maps smart punctuation cleanly and replaces non-Latin scripts with `[Unicode]`
 * rather than throwing encoding errors.
 */
export function sanitizePdfText(input: string): string {
  const raw = String(input ?? '');
  if (!raw) return '';
  const mapped = raw
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201C\u201D\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\u00D7/g, 'x')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u00B7/g, '|')
    .replace(/\u00A0/g, ' ');

  let hasNonLatin = false;
  for (let i = 0; i < mapped.length; i += 1) {
    const code = mapped.charCodeAt(i);
    const isAllowed =
      code === 9 ||
      code === 10 ||
      code === 13 ||
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0xa0 && code <= 0xff);
    if (!isAllowed) {
      hasNonLatin = true;
      break;
    }
  }
  if (!hasNonLatin) {
    return mapped.replace(/\s+/g, ' ').trim();
  }

  let asciiBuf = '';
  let inNonLatin = false;
  for (let i = 0; i < mapped.length; i += 1) {
    const code = mapped.charCodeAt(i);
    const isPrintableLatin =
      (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff);
    if (isPrintableLatin) {
      asciiBuf += mapped[i];
      inNonLatin = false;
    } else if (code === 9 || code === 10 || code === 13) {
      asciiBuf += ' ';
      inNonLatin = false;
    } else if (!inNonLatin) {
      asciiBuf += ' [Unicode] ';
      inNonLatin = true;
    }
  }
  const asciiCollapsed = asciiBuf
    .replace(/(?:\[Unicode\]\s*){2,}/g, '[Unicode] ')
    .replace(/\s+/g, ' ')
    .trim();

  return asciiCollapsed || '[Non-Latin text]';
}

/**
 * Wraps WinAnsi-sanitized text at `maxChars` columns for monospaced Courier layout.
 */
export function wrapText(text: string, maxChars: number): string[] {
  const safeMax = Math.max(8, maxChars);
  const clean = sanitizePdfText(text);
  if (!clean) return [''];
  const words = clean.split(' ');
  const lines: string[] = [];
  let curr = '';

  for (const word of words) {
    if (word.length > safeMax) {
      if (curr) {
        lines.push(curr);
        curr = '';
      }
      for (let i = 0; i < word.length; i += safeMax) {
        const piece = word.slice(i, i + safeMax);
        if (piece.length === safeMax) lines.push(piece);
        else curr = piece;
      }
      continue;
    }
    if (!curr) {
      curr = word;
    } else if (curr.length + 1 + word.length <= safeMax) {
      curr += ` ${word}`;
    } else {
      lines.push(curr);
      curr = word;
    }
  }
  if (curr) lines.push(curr);
  return lines.length > 0 ? lines : [''];
}

/**
 * Auto-formats rough draft text or Fountain text into clean Hollywood screenplay blocks.
 * Recognizes `"CHARACTER: Dialogue"` inline rough notes as well as standard Fountain cues.
 */
export function formatRoughScript(rawInput: string): {
  lines: FormattedLine[];
  fountainText: string;
  sceneCount: number;
  estimatedPages: number;
} {
  const rawLines = rawInput.replace(/\r\n/g, '\n').split('\n');
  const out: FormattedLine[] = [];
  let inDialogue = false;
  let sceneCount = 0;

  for (let i = 0; i < rawLines.length; i += 1) {
    const trimmed = rawLines[i].trim();
    if (!trimmed) {
      inDialogue = false;
      continue;
    }

    if (SLUG_RE.test(trimmed)) {
      sceneCount += 1;
      out.push({ type: 'slugline', text: trimmed.toUpperCase() });
      inDialogue = false;
      continue;
    }

    if (TRANS_RE.test(trimmed)) {
      out.push({ type: 'transition', text: trimmed.toUpperCase() });
      inDialogue = false;
      continue;
    }

    const inlineColon = trimmed.match(
      /^([A-Z][A-Z0-9 .'-]{1,28})(?:\s*(\([^)]+\)))?:\s+(.+)$/
    );
    if (inlineColon) {
      out.push({
        type: 'character',
        text: inlineColon[1].trim().toUpperCase(),
      });
      if (inlineColon[2]) {
        out.push({ type: 'parenthetical', text: inlineColon[2].trim() });
      }
      out.push({ type: 'dialogue', text: inlineColon[3].trim() });
      inDialogue = false;
      continue;
    }

    const nextTrimmed = (rawLines[i + 1] || '').trim();
    const stripped = trimmed.replace(/\([^)]*\)/g, '').trim();
    const isCharCue =
      !inDialogue &&
      nextTrimmed.length > 0 &&
      stripped.length >= 2 &&
      stripped.length <= 32 &&
      stripped === stripped.toUpperCase() &&
      /[A-Z]/.test(stripped) &&
      !/[.!?]$/.test(trimmed);

    if (isCharCue) {
      out.push({ type: 'character', text: trimmed.toUpperCase() });
      inDialogue = true;
      continue;
    }

    if (inDialogue) {
      if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
        out.push({ type: 'parenthetical', text: trimmed });
      } else {
        out.push({ type: 'dialogue', text: trimmed });
      }
    } else {
      out.push({ type: 'action', text: trimmed });
    }
  }

  const fountainParts: string[] = [];
  for (const item of out) {
    if (item.type === 'slugline') fountainParts.push(`\n${item.text}\n`);
    else if (item.type === 'character') fountainParts.push(`\n${item.text}`);
    else if (item.type === 'parenthetical') fountainParts.push(item.text);
    else if (item.type === 'dialogue') fountainParts.push(item.text);
    else if (item.type === 'transition')
      fountainParts.push(`\n> ${item.text}\n`);
    else fountainParts.push(`\n${item.text}`);
  }

  const estimatedPages = Math.max(1, Math.ceil(out.length / 26));
  return {
    lines: out,
    fountainText: fountainParts.join('\n').trim(),
    sceneCount,
    estimatedPages,
  };
}

/**
 * Converts a parsed screenplay AST into flat `FormattedLine[]` for PDF/FDX serialization.
 */
export function scriptToFormattedLines(
  script: Pick<ParsedScript, 'scenes' | 'omittedSceneNumbers' | 'fdxOpening'>
): FormattedLine[] {
  const { labelBySceneNumber } = buildSceneDisplayLabelMap(
    script.scenes,
    script.omittedSceneNumbers
  );
  const lines: FormattedLine[] = [];

  if (script.fdxOpening?.length) {
    for (const blk of script.fdxOpening) {
      lines.push({ type: blk.type, text: blk.text });
    }
  }

  for (const sc of script.scenes) {
    const label = formatSceneDisplayLabel(sc, labelBySceneNumber);
    lines.push({
      type: 'slugline',
      text: sc.slugline,
      sceneNumberLabel: sc.sceneNumberLabel ? label : String(sc.sceneNumber),
    });
    for (const blk of sc.blocks) {
      lines.push({ type: blk.type, text: blk.text });
    }
  }

  return lines;
}

/**
 * Serializes a parsed screenplay AST into standards-compliant `.fountain` plain text.
 */
export function scriptToFountain(
  script: Pick<
    ParsedScript,
    'title' | 'author' | 'scenes' | 'omittedSceneNumbers' | 'fdxOpening'
  >,
  options?: {
    includeTitlePage?: boolean;
    includeSceneNumbers?: boolean;
  }
): string {
  const parts: string[] = [];

  if (options?.includeTitlePage !== false && (script.title || script.author)) {
    const meta: string[] = [];
    if (script.title) meta.push(`Title: ${script.title}`);
    if (script.author) meta.push(`Author: ${script.author}`);
    if (meta.length > 0) {
      parts.push(meta.join('\n'));
    }
  }

  const { labelBySceneNumber } = buildSceneDisplayLabelMap(
    script.scenes,
    script.omittedSceneNumbers
  );

  const emitBlock = (
    blk: { type: ScriptScene['blocks'][number]['type']; text: string },
    prevType?: string
  ) => {
    const text = blk.text.trim();
    if (!text) return;
    if (blk.type === 'character') {
      const needsAt = !/^[A-Z0-9 .'"()\-/]+$/.test(text);
      parts.push(`${needsAt ? '@' : ''}${text}`);
    } else if (blk.type === 'parenthetical') {
      const hasParens =
        (text.startsWith('(') && text.endsWith(')')) ||
        (text.startsWith('（') && text.endsWith('）'));
      const pText = hasParens ? text : `(${text})`;
      if (prevType === 'character' || prevType === 'dialogue') {
        parts[parts.length - 1] = `${parts[parts.length - 1]}\n${pText}`;
      } else {
        parts.push(pText);
      }
    } else if (blk.type === 'dialogue') {
      if (
        prevType === 'character' ||
        prevType === 'parenthetical' ||
        prevType === 'dialogue'
      ) {
        parts[parts.length - 1] = `${parts[parts.length - 1]}\n${text}`;
      } else {
        parts.push(text);
      }
    } else if (blk.type === 'transition') {
      const isStandardTrans = /^[A-Z0-9 '\-]+TO:$/.test(text);
      parts.push(isStandardTrans ? text : `> ${text}`);
    } else {
      parts.push(text);
    }
  };

  if (script.fdxOpening?.length) {
    let prev: string | undefined;
    for (const blk of script.fdxOpening) {
      emitBlock(blk, prev);
      prev = blk.type;
    }
  }

  for (const sc of script.scenes) {
    const label = formatSceneDisplayLabel(sc, labelBySceneNumber);
    const shouldNumber =
      options?.includeSceneNumbers === true || Boolean(sc.sceneNumberLabel);
    const slug = sc.slugline.trim();
    const isStandardHeading =
      /^(?:INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.?|EXT\.?|EST\.?|内景|外景|内外景|外内景|内\/外|外\/内)/i.test(
        slug
      );
    const prefixedSlug = isStandardHeading ? slug : `.${slug}`;
    parts.push(shouldNumber ? `${prefixedSlug} #${label}#` : prefixedSlug);

    let prev: string | undefined;
    for (const blk of sc.blocks) {
      emitBlock(blk, prev);
      prev = blk.type;
    }
  }

  return `${parts.join('\n\n')}\n`;
}

/**
 * Renders formatted screenplay lines into a Hollywood Courier 12pt US Letter PDF
 * with authentic 1.5" left margin, 1" right margin, centered character cues, and dialogue indents.
 */
export async function buildScreenplayPdfBuffer(params: {
  title: string;
  author?: string;
  lines: FormattedLine[];
  includeTitlePage?: boolean;
  includeSceneNumbers?: boolean;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const courier = await doc.embedFont(StandardFonts.Courier);
  const courierBold = await doc.embedFont(StandardFonts.CourierBold);

  const W = 612; // 8.5 in
  const H = 792; // 11 in
  const LEFT = 108; // 1.5 in
  const TOP = 720; // 1 in from top
  const BOTTOM = 72; // 1 in from bottom
  const LINE_H = 13.5;

  if (params.includeTitlePage !== false) {
    const tp = doc.addPage([W, H]);
    const titleLines = wrapText(
      (params.title || 'UNTITLED SCREENPLAY').toUpperCase(),
      46
    );
    let ty = 460;
    for (const tl of titleLines) {
      tp.drawText(tl, {
        x: Math.max(LEFT, (W - tl.length * 7.2) / 2),
        y: ty,
        size: 12,
        font: courierBold,
        color: rgb(0.08, 0.08, 0.09),
      });
      ty -= 18;
    }
    if (params.author) {
      const by = 'Written by';
      tp.drawText(by, {
        x: (W - by.length * 7.2) / 2,
        y: ty - 18,
        size: 12,
        font: courier,
      });
      const auth = sanitizePdfText(params.author).slice(0, 50);
      tp.drawText(auth, {
        x: Math.max(LEFT, (W - auth.length * 7.2) / 2),
        y: ty - 42,
        size: 12,
        font: courier,
      });
    }
  }

  let pageNum = 1;
  let page = doc.addPage([W, H]);
  let y = TOP;
  let scCounter = 0;

  const newPage = () => {
    pageNum += 1;
    page = doc.addPage([W, H]);
    y = TOP;
    page.drawText(`${pageNum}.`, {
      x: W - 72,
      y: H - 42,
      size: 11,
      font: courier,
      color: rgb(0.2, 0.2, 0.2),
    });
  };

  for (const block of params.lines) {
    if (block.type === 'slugline') {
      scCounter += 1;
      y -= LINE_H * 0.8;
      const displaySceneNum = sanitizePdfText(
        block.sceneNumberLabel?.trim() || String(scCounter)
      );
      const cleanSlugText = sanitizePdfText(block.text);

      const wrapHeadingContinuationLines = (
        text: string,
        maxWidth: number,
        baseSize: number
      ): Array<{ text: string; size: number }> => {
        const out: Array<{ text: string; size: number }> = [];
        const tokens = text.trim().split(/\s+/).filter(Boolean);
        let curr = '';

        const pushDelimiterSplitToken = (token: string) => {
          const parts: string[] = [];
          let buf = '';
          for (let ci = 0; ci < token.length; ci += 1) {
            const ch = token[ci];
            buf += ch;
            if ((ch === '-' || ch === '/') && ci < token.length - 1) {
              parts.push(buf);
              buf = '';
            }
          }
          if (buf) parts.push(buf);

          let lineAcc = '';
          for (const part of parts) {
            const candidate = lineAcc + part;
            if (
              courierBold.widthOfTextAtSize(candidate, baseSize) <= maxWidth
            ) {
              lineAcc = candidate;
              continue;
            }
            if (lineAcc) {
              out.push({ text: lineAcc, size: baseSize });
              lineAcc = '';
            }
            if (courierBold.widthOfTextAtSize(part, baseSize) <= maxWidth) {
              lineAcc = part;
            } else {
              const naturalPartW = courierBold.widthOfTextAtSize(
                part,
                baseSize
              );
              const fitted = (maxWidth / naturalPartW) * baseSize;
              if (fitted >= 2.0) {
                out.push({ text: part, size: fitted });
              } else {
                const maxSliceChars = Math.max(
                  12,
                  Math.floor(maxWidth / courierBold.widthOfTextAtSize('M', 2.0))
                );
                for (let off = 0; off < part.length; off += maxSliceChars) {
                  out.push({
                    text: part.slice(off, off + maxSliceChars),
                    size: 2.0,
                  });
                }
              }
            }
          }
          if (lineAcc) {
            curr = lineAcc;
          }
        };

        for (const tok of tokens) {
          const candidate = curr ? `${curr} ${tok}` : tok;
          if (courierBold.widthOfTextAtSize(candidate, baseSize) <= maxWidth) {
            curr = candidate;
            continue;
          }
          if (curr) {
            out.push({ text: curr, size: baseSize });
            curr = '';
          }
          if (courierBold.widthOfTextAtSize(tok, baseSize) <= maxWidth) {
            curr = tok;
          } else {
            pushDelimiterSplitToken(tok);
          }
        }
        if (curr) {
          out.push({ text: curr, size: baseSize });
        }
        return out;
      };

      const headingLines: Array<{ text: string; size: number }> = [];
      const maxHeadingW = W - LEFT - 48; // 456pt
      if (params.includeSceneNumbers) {
        const fullHeading = `${displaySceneNum}  ${cleanSlugText}`;
        const naturalW = courierBold.widthOfTextAtSize(fullHeading, 12);
        if (naturalW <= maxHeadingW) {
          headingLines.push({ text: fullHeading, size: 12 });
        } else {
          const fittedSize = (maxHeadingW / naturalW) * 12;
          if (fittedSize >= 6) {
            headingLines.push({ text: fullHeading, size: fittedSize });
          } else {
            const prefix = `${displaySceneNum}  `;
            const minSize = 6;
            const charW = courierBold.widthOfTextAtSize('M', minSize);
            const maxCharsAtMinSize = Math.max(
              prefix.length + 14,
              Math.floor(maxHeadingW / charW)
            );
            const firstSlugBudget = Math.max(
              14,
              maxCharsAtMinSize - prefix.length
            );
            const words = cleanSlugText.trim().split(/\s+/).filter(Boolean);
            const firstWords: string[] = [];
            let firstLen = 0;
            let remainderWordsStart = 0;
            let splitTailOfWord = '';
            for (let wi = 0; wi < words.length; wi += 1) {
              const w = words[wi];
              const nextLen =
                firstWords.length === 0 ? w.length : firstLen + 1 + w.length;
              if (firstWords.length > 0 && nextLen > firstSlugBudget) {
                break;
              }
              firstWords.push(w);
              firstLen = nextLen;
              remainderWordsStart = wi + 1;
            }
            if (
              firstWords.length === 1 &&
              /^(?:INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.?|EXT\.?|EST\.?)$/i.test(
                firstWords[0]
              ) &&
              words.length > 1
            ) {
              const locToken = words[1];
              const availForLoc = Math.max(8, firstSlugBudget - firstLen - 1);
              let splitPos = -1;
              for (
                let k = Math.min(availForLoc, locToken.length - 1);
                k >= 4;
                k -= 1
              ) {
                const ch = locToken[k - 1];
                if (ch === '-' || ch === '/') {
                  splitPos = k;
                  break;
                }
              }
              if (splitPos > 0) {
                firstWords.push(locToken.slice(0, splitPos));
                splitTailOfWord = locToken.slice(splitPos);
                remainderWordsStart = 2;
              } else {
                const candidateWhole = `${prefix}${firstWords[0]} ${locToken}`;
                const wholeWAt45 = courierBold.widthOfTextAtSize(
                  candidateWhole,
                  4.5
                );
                if (wholeWAt45 <= maxHeadingW) {
                  firstWords.push(locToken);
                  remainderWordsStart = 2;
                }
              }
            }
            const firstLine = `${prefix}${firstWords.join(' ')}`;
            const remainingTokens = [
              ...(splitTailOfWord ? [splitTailOfWord] : []),
              ...words.slice(remainderWordsStart),
            ];
            const remainder = remainingTokens.join(' ');
            const firstLineNaturalW = courierBold.widthOfTextAtSize(
              firstLine,
              minSize
            );
            const firstLineSize =
              firstLineNaturalW <= maxHeadingW
                ? minSize
                : Math.max(4.5, (maxHeadingW / firstLineNaturalW) * minSize);
            headingLines.push({ text: firstLine, size: firstLineSize });
            if (remainder) {
              headingLines.push(
                ...wrapHeadingContinuationLines(remainder, maxHeadingW, 10)
              );
            }
          }
        }
      } else {
        headingLines.push(
          ...wrapHeadingContinuationLines(cleanSlugText, maxHeadingW, 12)
        );
      }

      const headingBlockHeight = headingLines.length * LINE_H + LINE_H * 2;
      if (y - headingBlockHeight < BOTTOM && y < TOP - LINE_H) {
        newPage();
      }
      for (const hl of headingLines) {
        if (y < BOTTOM) newPage();
        page.drawText(hl.text, {
          x: LEFT,
          y,
          size: hl.size,
          font: courierBold,
          color: rgb(0.08, 0.08, 0.09),
        });
        y -= LINE_H;
      }
      y -= LINE_H * 0.85;
    } else if (block.type === 'action') {
      const wrapped = wrapText(block.text, 59);
      for (const wl of wrapped) {
        if (y < BOTTOM) newPage();
        page.drawText(wl, { x: LEFT, y, size: 12, font: courier });
        y -= LINE_H;
      }
      y -= LINE_H * 0.7;
    } else if (block.type === 'character') {
      y -= LINE_H * 0.25;
      if (y < BOTTOM + LINE_H * 2) newPage();
      const charText = sanitizePdfText(block.text);
      const maxCharW = W - 36 - 266;
      const naturalCharW = courier.widthOfTextAtSize(charText, 12);
      const charSize =
        naturalCharW > maxCharW && naturalCharW > 0
          ? Math.max(7.5, (maxCharW / naturalCharW) * 12)
          : 12;
      page.drawText(charText, {
        x: 266, // 3.7 in
        y,
        size: charSize,
        font: courier,
      });
      y -= LINE_H;
    } else if (block.type === 'parenthetical') {
      const wrapped = wrapText(block.text, 28);
      for (const wl of wrapped) {
        if (y < BOTTOM) newPage();
        page.drawText(wl, {
          x: 223, // 3.1 in
          y,
          size: 12,
          font: courier,
        });
        y -= LINE_H;
      }
    } else if (block.type === 'dialogue') {
      const wrapped = wrapText(block.text, 35);
      for (const wl of wrapped) {
        if (y < BOTTOM) newPage();
        page.drawText(wl, { x: 180, y, size: 12, font: courier }); // 2.5 in
        y -= LINE_H;
      }
      y -= LINE_H * 0.7;
    } else if (block.type === 'transition') {
      if (y < BOTTOM) newPage();
      const transText = sanitizePdfText(block.text).slice(0, 60);
      const maxTransW = W - 72 - LEFT;
      const naturalTransW = courier.widthOfTextAtSize(transText, 12);
      const transSize =
        naturalTransW > maxTransW && naturalTransW > 0
          ? Math.max(7.5, (maxTransW / naturalTransW) * 12)
          : 12;
      const transW = courier.widthOfTextAtSize(transText, transSize);
      page.drawText(transText, {
        x: Math.max(LEFT, W - 72 - transW),
        y,
        size: transSize,
        font: courier,
      });
      y -= LINE_H * 1.7;
    }
  }

  return await doc.save();
}

/**
 * Converts formatted lines into clean Final Draft 5 (`.fdx`) XML.
 */
export function buildFdxXmlFromLines(params: {
  title: string;
  author?: string;
  lines: FormattedLine[];
}): string {
  const typeMap: Record<FormattedLine['type'], string> = {
    slugline: 'Scene Heading',
    action: 'Action',
    character: 'Character',
    parenthetical: 'Parenthetical',
    dialogue: 'Dialogue',
    transition: 'Transition',
  };

  let sceneCounter = 0;
  const paragraphs = params.lines
    .map((l) => {
      if (l.type === 'slugline') {
        sceneCounter += 1;
        const numAttr = xmlEscape(
          l.sceneNumberLabel?.trim() || String(sceneCounter)
        );
        return `    <Paragraph Type="${typeMap[l.type]}" Number="${numAttr}">\n      <Text>${xmlEscape(l.text)}</Text>\n    </Paragraph>`;
      }
      return `    <Paragraph Type="${typeMap[l.type]}">\n      <Text>${xmlEscape(l.text)}</Text>\n    </Paragraph>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<FinalDraft DocumentType="Script" Template="No" Version="5">
  <TitlePage>
    <Content>
      <Paragraph Alignment="Center" Type="Action">
        <Text Style="Bold">${xmlEscape(params.title || 'Untitled Screenplay')}</Text>
      </Paragraph>
      <Paragraph Alignment="Center" Type="Action">
        <Text>Written by</Text>
      </Paragraph>
      <Paragraph Alignment="Center" Type="Action">
        <Text>${xmlEscape(params.author || 'Author')}</Text>
      </Paragraph>
    </Content>
  </TitlePage>
  <Content>
${paragraphs}
  </Content>
</FinalDraft>
`;
}

/**
 * Exports a `ParsedScript` to Final Draft 5 (`.fdx`) XML with:
 * - Scene Heading `Number` attributes + `<SceneProperties Length="..." Page="..." Title="..."/>`
 * - Optional standard Final Draft `<TagData>` (`<TagCategories>`, `<TagDefinitions>`, `<Tags>`)
 *   preserving checksum-verified inline `<Text TagNumber="N">` spans losslessly.
 */
export function buildTaggedFdxXml(
  script: ParsedScript,
  options?: { includeTagData?: boolean }
): string {
  const includeTagData = options?.includeTagData !== false;
  const deptCodes = Object.keys(DEPARTMENTS) as DepartmentCode[];
  const categoryIds = new Map<DepartmentCode, string>();
  deptCodes.forEach((code, idx) => {
    categoryIds.set(code, `cat-${idx + 1}-${code.toLowerCase()}`);
  });

  const tagDefs = new Map<
    string,
    { id: string; number: number; categoryId: string; label: string }
  >();
  const sceneTagRefs: Array<{
    tagNumber: string;
    tagDefIds: string[];
    sceneNumberLabel: string;
    quantity?: number;
    linkedCast?: string;
  }> = [];

  const inlineSpansBySceneBlock = new Map<
    number,
    Map<number, Array<{ start: number; end: number; tagNumber: string }>>
  >();

  let nextTagNumber = 1;
  const allocateTagRef = (params: {
    tagDefId: string;
    sceneNumberLabel: string;
    quantity?: number;
    linkedCast?: string;
  }): { tagNumber: string; refIdx: number } => {
    const tagNumber = String(nextTagNumber);
    nextTagNumber += 1;
    const refIdx = sceneTagRefs.length;
    sceneTagRefs.push({
      tagNumber,
      tagDefIds: [params.tagDefId],
      sceneNumberLabel: params.sceneNumberLabel,
      quantity: params.quantity,
      linkedCast: params.linkedCast,
    });
    return { tagNumber, refIdx };
  };

  const escapeRegexLiteral = (s: string) =>
    s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const findNonOverlappingSpanInBlock = (
    text: string,
    needle: string,
    occupied: Array<{ start: number; end: number }>
  ): { start: number; end: number } | null => {
    const clean = needle.trim();
    if (clean.length < 2) return null;
    const prefix = /^[A-Za-z0-9]/.test(clean) ? '\\b' : '';
    const suffix = /[A-Za-z0-9]$/.test(clean) ? '\\b' : '';
    const re = new RegExp(
      `${prefix}${escapeRegexLiteral(clean)}${suffix}`,
      'gi'
    );
    for (const match of text.matchAll(re)) {
      const start = match.index ?? -1;
      if (start < 0) continue;
      const end = start + match[0].length;
      const overlaps = occupied.some((o) => start < o.end && end > o.start);
      if (!overlaps) {
        return { start, end };
      }
    }
    return null;
  };

  const { labelBySceneNumber } = buildSceneDisplayLabelMap(
    script.scenes,
    script.omittedSceneNumbers
  );

  if (includeTagData) {
    for (const sc of script.scenes) {
      const scLabel = formatSceneDisplayLabel(sc, labelBySceneNumber);
      const blockSpanMap = new Map<
        number,
        Array<{ start: number; end: number; tagNumber: string }>
      >();
      const blockChecksums = sc.blocks.map((b) =>
        computeBlockTextChecksum(b.text)
      );

      const getOrCreateDef = (el: ScriptScene['elements'][number]) => {
        const canonicalName = el.name.trim();
        const key = `${el.code}::${canonicalName.toLowerCase()}`;
        let def = tagDefs.get(key);
        if (!def) {
          const defNum = tagDefs.size + 1;
          def = {
            id: `tagdef-${defNum}`,
            number: defNum,
            categoryId: categoryIds.get(el.code) || 'cat-1-ca',
            label: canonicalName,
          };
          tagDefs.set(key, def);
        }
        return def;
      };

      const placedElementIds = new Set<string>();
      const exactSpanRefByKey = new Map<string, number>();

      for (const el of sc.elements) {
        if (!el.fdxTagOccurrences || el.fdxTagOccurrences.length === 0) continue;
        const def = getOrCreateDef(el);
        let placedAny = false;
        for (const occ of el.fdxTagOccurrences) {
          const blk = sc.blocks[occ.blockIndex];
          if (!blk) continue;
          if (blockChecksums[occ.blockIndex] !== occ.textChecksum) continue;
          if (
            occ.start < 0 ||
            occ.end > blk.text.length ||
            occ.end <= occ.start
          ) {
            continue;
          }
          const exactKey = `${occ.blockIndex}:${occ.start}:${occ.end}`;
          const existingRefIdx = exactSpanRefByKey.get(exactKey);
          if (existingRefIdx !== undefined) {
            const sharedRef = sceneTagRefs[existingRefIdx];
            if (sharedRef && !sharedRef.tagDefIds.includes(def.id)) {
              sharedRef.tagDefIds.push(def.id);
            }
            placedAny = true;
            continue;
          }
          const existingSpans = blockSpanMap.get(occ.blockIndex) || [];
          const overlaps = existingSpans.some(
            (o) => occ.start < o.end && occ.end > o.start
          );
          if (overlaps) continue;

          const { tagNumber, refIdx } = allocateTagRef({
            tagDefId: def.id,
            sceneNumberLabel: scLabel,
            quantity: el.quantity && el.quantity > 1 ? el.quantity : undefined,
            linkedCast: el.linkedCast || undefined,
          });
          exactSpanRefByKey.set(exactKey, refIdx);
          existingSpans.push({
            start: occ.start,
            end: occ.end,
            tagNumber,
          });
          blockSpanMap.set(occ.blockIndex, existingSpans);
          placedAny = true;
        }
        if (placedAny) placedElementIds.add(el.id);
      }

      const remaining = sc.elements
        .filter((el) => !placedElementIds.has(el.id))
        .sort(
          (a, b) =>
            (b.verbatimText || b.name).length -
            (a.verbatimText || a.name).length
        );

      for (const el of remaining) {
        const def = getOrCreateDef(el);
        const needle = (el.verbatimText || el.name).trim();
        let matchedInline = false;

        if (needle.length >= 2) {
          for (let bIdx = 0; bIdx < sc.blocks.length; bIdx += 1) {
            const blk = sc.blocks[bIdx];
            if (blk.type === 'dialogue' || blk.type === 'parenthetical') {
              continue;
            }
            const existingSpans = blockSpanMap.get(bIdx) || [];
            const span = findNonOverlappingSpanInBlock(
              blk.text,
              needle,
              existingSpans
            );
            if (span) {
              const { tagNumber } = allocateTagRef({
                tagDefId: def.id,
                sceneNumberLabel: scLabel,
                quantity:
                  el.quantity && el.quantity > 1 ? el.quantity : undefined,
                linkedCast: el.linkedCast || undefined,
              });
              existingSpans.push({
                start: span.start,
                end: span.end,
                tagNumber,
              });
              blockSpanMap.set(bIdx, existingSpans);
              matchedInline = true;
              break;
            }
          }
        }

        if (!matchedInline) {
          allocateTagRef({
            tagDefId: def.id,
            sceneNumberLabel: scLabel,
            quantity: el.quantity && el.quantity > 1 ? el.quantity : undefined,
            linkedCast: el.linkedCast || undefined,
          });
        }
      }

      if (blockSpanMap.size > 0) {
        inlineSpansBySceneBlock.set(sc.sceneNumber, blockSpanMap);
      }
    }
  }

  const blockTypeMap: Record<ScriptScene['blocks'][number]['type'], string> = {
    action: 'Action',
    character: 'Character',
    parenthetical: 'Parenthetical',
    dialogue: 'Dialogue',
    transition: 'Transition',
  };

  const renderBlockTextRuns = (
    text: string,
    spans?: Array<{ start: number; end: number; tagNumber: string }>
  ): string => {
    if (!spans || spans.length === 0) {
      return `      <Text>${xmlEscape(text)}</Text>`;
    }
    const sorted = [...spans].sort((a, b) => a.start - b.start);
    const runs: string[] = [];
    let cursor = 0;
    for (const sp of sorted) {
      if (sp.start < cursor || sp.end > text.length || sp.end <= sp.start) {
        continue;
      }
      if (sp.start > cursor) {
        runs.push(
          `      <Text>${xmlEscape(text.slice(cursor, sp.start))}</Text>`
        );
      }
      runs.push(
        `      <Text TagNumber="${xmlEscape(sp.tagNumber)}">${xmlEscape(text.slice(sp.start, sp.end))}</Text>`
      );
      cursor = sp.end;
    }
    if (cursor < text.length) {
      runs.push(`      <Text>${xmlEscape(text.slice(cursor))}</Text>`);
    }
    return runs.length > 0
      ? runs.join('\n')
      : `      <Text>${xmlEscape(text)}</Text>`;
  };

  const paragraphXml: string[] = [];

  if (script.fdxOpening?.length) {
    for (const b of script.fdxOpening) {
      paragraphXml.push(
        `    <Paragraph Type="${blockTypeMap[b.type]}">\n` +
          `      <Text>${xmlEscape(b.text)}</Text>\n` +
          `    </Paragraph>`
      );
    }
  }

  for (const sc of script.scenes) {
    const numAttr = xmlEscape(formatSceneDisplayLabel(sc, labelBySceneNumber));
    const lenAttr = xmlEscape(`${formatEighths(sc.eighths)}`);
    const pageAttr = xmlEscape(String(sc.startPage || 1));
    const titleAttr = xmlEscape((sc.synopsis || '').slice(0, 120));
    const blockSpanMap = inlineSpansBySceneBlock.get(sc.sceneNumber);

    paragraphXml.push(
      `    <Paragraph Type="Scene Heading" Number="${numAttr}">\n` +
        `      <SceneProperties Length="${lenAttr}" Page="${pageAttr}" Title="${titleAttr}"/>\n` +
        `      <Text>${xmlEscape(sc.slugline)}</Text>\n` +
        `    </Paragraph>`
    );

    sc.blocks.forEach((b, bIdx) => {
      const runsXml = renderBlockTextRuns(b.text, blockSpanMap?.get(bIdx));
      paragraphXml.push(
        `    <Paragraph Type="${blockTypeMap[b.type]}">\n` +
          `${runsXml}\n` +
          `    </Paragraph>`
      );
    });
  }

  const tagDataBlock = includeTagData
    ? `\n  <TagData>
    <TagCategories>
${deptCodes
  .map((code, idx) => {
    const meta = DEPARTMENTS[code];
    const catId = categoryIds.get(code)!;
    const catName = DEPT_TO_FDX_CATEGORY[code] || meta.name;
    return `      <TagCategory Color="${meta.paperHex}" Id="${catId}" Name="${xmlEscape(catName)}" Number="${idx + 1}" Style="Bold"/>`;
  })
  .join('\n')}
    </TagCategories>
    <TagDefinitions>
${Array.from(tagDefs.values())
  .map(
    (def) =>
      `      <TagDefinition CatId="${def.categoryId}" Id="${def.id}" Label="${xmlEscape(def.label)}" Number="${def.number}"/>`
  )
  .join('\n')}
    </TagDefinitions>
    <Tags>
${sceneTagRefs
  .map((ref) => {
    const attrs = [
      `Number="${xmlEscape(ref.tagNumber)}"`,
      ...(ref.quantity ? [`Quantity="${ref.quantity}"`] : []),
      ...(ref.linkedCast
        ? [`LinkedCast="${xmlEscape(ref.linkedCast)}"`]
        : []),
    ].join(' ');
    const defIdsXml = ref.tagDefIds
      .map((id) => `<DefId>${id}</DefId>`)
      .join('');
    return `      <Tag ${attrs}>${defIdsXml}<SceneNumber>${xmlEscape(ref.sceneNumberLabel)}</SceneNumber></Tag>`;
  })
  .join('\n')}
    </Tags>
  </TagData>`
    : '';

  return `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<FinalDraft DocumentType="Script" Template="No" Version="5">
  <TitlePage>
    <Content>
      <Paragraph Alignment="Center" Type="Action">
        <Text Style="Bold">${xmlEscape(script.title || 'Untitled Screenplay')}</Text>
      </Paragraph>
      <Paragraph Alignment="Center" Type="Action">
        <Text>Written by</Text>
      </Paragraph>
      <Paragraph Alignment="Center" Type="Action">
        <Text>${xmlEscape(script.author || 'Author')}</Text>
      </Paragraph>
    </Content>
  </TitlePage>
  <Content>
${paragraphXml.join('\n')}
  </Content>${tagDataBlock}
</FinalDraft>
`;
}

/**
 * Exports a formula-safe Scene Skeleton CSV from a parsed screenplay.
 */
export function buildSceneSkeletonCsv(script: ParsedScript): string {
  const headers = [
    'Scene #',
    'INT/EXT',
    'Location',
    'Primary Location',
    'Time of Day',
    'Strip Color',
    'Script Day',
    'Start Page',
    'Page Count (1/8ths)',
    'Est. Screen Time',
    'Speaking Cast Count',
    'Cast',
    'Elements',
    'Synopsis',
  ];

  const { labelBySceneNumber } = buildSceneDisplayLabelMap(
    script.scenes,
    script.omittedSceneNumbers
  );

  const rows = script.scenes.map((sc) => {
    const castNames = getSceneCastNames(sc);
    const elementsCell = sc.elements
      .map((el) => {
        const qty = el.quantity && el.quantity > 1 ? ` (x${el.quantity})` : '';
        return `[${el.code}] ${el.name}${qty}`;
      })
      .join('; ');
    return [
      formatSceneDisplayLabel(sc, labelBySceneNumber),
      sc.intExt,
      sc.location,
      getPrimaryLocationKey(sc),
      sc.timeOfDay,
      STRIP_META[sc.stripType].shortCode,
      sc.scriptDay ?? '',
      sc.startPage,
      formatEighths(sc.eighths),
      estimateScreenSeconds(sc.eighths),
      sc.speakingCast.length,
      castNames.join('; '),
      elementsCell,
      sc.synopsis ?? '',
    ];
  });

  return [headers, ...rows]
    .map((row) => row.map(csvEscape).join(','))
    .join('\r\n');
}

/**
 * Exports a formula-safe 4-Color Stripboard schedule CSV.
 */
export function buildStripboardCsv(
  scriptOrDoc: ParsedScript | StripboardDocument,
  options?: { strategy?: OptimizeStrategy; pagesPerDay?: number }
): string {
  const doc: StripboardDocument =
    'scenes' in scriptOrDoc
      ? buildStripboardDocument(scriptOrDoc, options)
      : scriptOrDoc;

  const stripByScene = new Map(
    (doc.strips ?? []).map((s) => [s.sceneNumber, s])
  );
  const headers = [
    'Shoot Day',
    'Scene #',
    'Strip Type',
    'Slugline',
    'Location',
    'Page Count (1/8ths)',
    'Cast IDs',
  ];

  const rows: Array<Array<string | number>> = [];
  for (const day of doc.days) {
    if (day.sceneNumbers.length === 0) {
      rows.push([day.label || `DAY ${day.dayNumber} (OFF)`, '', '', '', '', '0', '']);
      continue;
    }
    for (const scNum of day.sceneNumbers) {
      const strip = stripByScene.get(scNum);
      rows.push([
        day.label || `DAY ${day.dayNumber}`,
        strip?.sceneNumberLabel ?? String(scNum),
        strip ? STRIP_META[strip.stripType].proLabel : '',
        strip?.slugline ?? '',
        strip?.location ?? '',
        strip ? formatEighths(strip.eighths) : '',
        strip?.castIds?.join(', ') ?? '',
      ]);
    }
  }

  return [headers, ...rows]
    .map((row) => row.map(csvEscape).join(','))
    .join('\r\n');
}

/**
 * Exports a formula-safe Cast Day-Out-of-Days (DOOD) matrix CSV.
 */
export function buildDoodCsv(
  scriptOrDoc: ParsedScript | DoodDocument,
  options?: { strategy?: OptimizeStrategy; pagesPerDay?: number }
): string {
  const doc: DoodDocument =
    'scenes' in scriptOrDoc
      ? buildDoodDocument(scriptOrDoc, options)
      : scriptOrDoc;

  const headers = [
    'Cast ID',
    'Character',
    'Scenes',
    ...doc.dayColumns.map((col) => col.label),
    'Work Days',
    'Hold Days',
    'Total Days',
  ];

  const rows = doc.rows.map((row) => [
    row.castId,
    row.character,
    (row.sceneLabels ?? row.sceneNumbers.map(String)).join('; '),
    ...row.displayStatuses,
    row.workDays,
    row.holdDays,
    row.totalDays,
  ]);

  return [headers, ...rows]
    .map((row) => row.map(csvEscape).join(','))
    .join('\r\n');
}

export type ConvertTargetFormat = 'fdx' | 'fountain' | 'pdf' | 'json';

export interface ConvertScreenplayInput {
  fileName: string;
  text?: string;
  bytes?: Uint8Array;
  pdfBuffer?: ArrayBuffer | Uint8Array;
  to: ConvertTargetFormat;
  includeTitlePage?: boolean;
  includeSceneNumbers?: boolean;
  includeTagData?: boolean;
}

export interface ConvertScreenplayResult {
  to: ConvertTargetFormat;
  content: string | Uint8Array;
  script: ParsedScript;
}

/**
 * Unified deterministic converter supporting:
 * - `.fdx` ↔ `.fountain`
 * - `.pdf` → `.fdx` / `.fountain` / `.json` (with `FdxDocProfile` layout recovery)
 * - `.fdx` / `.fountain` / `.txt` → Courier 12pt US Letter `.pdf`
 */
export async function convertScreenplay(
  input: ConvertScreenplayInput
): Promise<ConvertScreenplayResult> {
  const script = await parseUploadedScreenplay({
    fileName: input.fileName,
    text: input.text,
    bytes: input.bytes,
    pdfBuffer: input.pdfBuffer,
    forFdxConversion: input.to === 'fdx' || input.to === 'fountain',
  });

  if (input.to === 'json') {
    return {
      to: 'json',
      content: JSON.stringify(script, null, 2),
      script,
    };
  }

  if (input.to === 'fountain') {
    return {
      to: 'fountain',
      content: scriptToFountain(script, {
        includeTitlePage: input.includeTitlePage,
        includeSceneNumbers: input.includeSceneNumbers,
      }),
      script,
    };
  }

  if (input.to === 'fdx') {
    const content =
      input.includeTagData === true
        ? buildTaggedFdxXml(script, { includeTagData: true })
        : buildFdxXmlFromLines({
            title: script.title,
            author: script.author,
            lines: scriptToFormattedLines(script),
          });
    return {
      to: 'fdx',
      content,
      script,
    };
  }

  // to === 'pdf'
  const pdfBytes = await buildScreenplayPdfBuffer({
    title: script.title,
    author: script.author,
    lines: scriptToFormattedLines(script),
    includeTitlePage: input.includeTitlePage,
    includeSceneNumbers: input.includeSceneNumbers,
  });

  return {
    to: 'pdf',
    content: pdfBytes,
    script,
  };
}
