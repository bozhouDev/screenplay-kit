import { createHash } from 'node:crypto';
import {
  FDX_XML_LIMITS,
  mapFdxCategoryNameToDepartment,
  type BreakdownElement,
  type DepartmentCode,
  type FdxTagOccurrence,
  type ScriptBlock,
  type ScriptScene,
} from './types.js';

export { FDX_XML_LIMITS, mapFdxCategoryNameToDepartment };

const FORBIDDEN_DTD_RE = /<!\s*(?:DOCTYPE|ENTITY)\b/i;

/**
 * Hard XXE / entity-expansion guard: reject any FDX payload containing DTD or ENTITY declarations.
 */
export function hasForbiddenFdxXmlDeclaration(xml: string): boolean {
  return FORBIDDEN_DTD_RE.test(xml);
}

export function computeBlockTextChecksum(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  return createHash('sha256').update(normalized).digest('hex').slice(0, 12);
}

export function makeFdxTagBaselineKey(
  code: DepartmentCode,
  name: string
): string {
  return `${code}::${name.trim().toLowerCase()}`;
}

export function decodeFdxXmlEntities(input: string): string {
  // Decode numeric & named entities BEFORE &amp; so "&amp;ldquo;" is never double-decoded!
  return input
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp >= 0x20 && cp <= 0x10ffff
        ? String.fromCodePoint(cp)
        : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp >= 0x20 && cp <= 0x10ffff
        ? String.fromCodePoint(cp)
        : '';
    })
    .replace(/&ldquo;/g, '\u201C')
    .replace(/&rdquo;/g, '\u201D')
    .replace(/&lsquo;/g, '\u2018')
    .replace(/&rsquo;/g, '\u2019')
    .replace(/&mdash;/g, '\u2014')
    .replace(/&ndash;/g, '\u2013')
    .replace(/&hellip;/g, '\u2026')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export interface ParsedFdxTextRun {
  text: string;
  tagNumber?: string;
}

export interface ParsedFdxParagraph {
  type: string;
  numberLabel?: string;
  runs: ParsedFdxTextRun[];
  explicitEighths?: number;
  explicitStartPage?: number;
}

export interface ParsedFdxTagCategory {
  id: string;
  name: string;
}

export interface ParsedFdxTagDefinition {
  id: string;
  catId: string;
  label: string;
  number?: string;
}

export interface ParsedFdxTagEntry {
  number: string;
  defIds: string[];
  sceneNumber?: string;
  quantity?: number;
  linkedCast?: string;
  isImplied?: boolean;
}

export interface BoundedFdxScanResult {
  title?: string;
  author?: string;
  paragraphs: ParsedFdxParagraph[];
  categories: Map<string, ParsedFdxTagCategory>;
  definitions: Map<string, ParsedFdxTagDefinition>;
  tags: Map<string, ParsedFdxTagEntry>;
  duplicateTagNumbers: string[];
  isTruncatedXml: boolean;
  warnings: string[];
  exceededHardLimit?: string;
}

interface ParsedAttrs {
  attrs: Record<string, string>;
  selfClosing: boolean;
  attrLengthExceeded: boolean;
}

function parseTagAttributes(raw: string): ParsedAttrs {
  const attrs: Record<string, string> = {};
  let attrLengthExceeded = false;
  let i = 0;
  const len = raw.length;
  let selfClosing = false;

  while (i < len) {
    while (i < len && /\s/.test(raw[i])) i += 1;
    if (i >= len) break;
    if (raw[i] === '/' && raw[i + 1] === undefined) {
      selfClosing = true;
      break;
    }
    if (raw[i] === '/') {
      selfClosing = true;
      i += 1;
      continue;
    }
    const nameStart = i;
    while (i < len && !/[\s=/>]/.test(raw[i])) i += 1;
    const name = raw.slice(nameStart, i).toLowerCase();
    while (i < len && /\s/.test(raw[i])) i += 1;
    if (raw[i] !== '=') {
      if (name) attrs[name] = '';
      continue;
    }
    i += 1; // skip '='
    while (i < len && /\s/.test(raw[i])) i += 1;
    let val = '';
    if (raw[i] === '"' || raw[i] === "'") {
      const quote = raw[i];
      i += 1;
      const valStart = i;
      while (i < len && raw[i] !== quote) i += 1;
      const rawVal = raw.slice(valStart, i);
      if (rawVal.length > FDX_XML_LIMITS.maxAttrLength) {
        attrLengthExceeded = true;
      }
      val = decodeFdxXmlEntities(rawVal.slice(0, FDX_XML_LIMITS.maxAttrLength));
      if (i < len && raw[i] === quote) i += 1;
    } else {
      const valStart = i;
      while (i < len && !/[\s/>]/.test(raw[i])) i += 1;
      const rawVal = raw.slice(valStart, i);
      if (rawVal.length > FDX_XML_LIMITS.maxAttrLength) {
        attrLengthExceeded = true;
      }
      val = decodeFdxXmlEntities(rawVal.slice(0, FDX_XML_LIMITS.maxAttrLength));
    }
    if (name) attrs[name] = val;
  }

  return { attrs, selfClosing, attrLengthExceeded };
}

function parseFdxSceneLengthToEighths(
  rawLength: string | undefined
): number | undefined {
  if (!rawLength) return undefined;
  const cleaned = rawLength.trim();
  const fullMatch = cleaned.match(/^(\d+)\s+(\d+)\/8$/);
  if (fullMatch) {
    const whole = Number.parseInt(fullMatch[1], 10);
    const frac = Number.parseInt(fullMatch[2], 10);
    if (Number.isFinite(whole) && Number.isFinite(frac)) {
      const total = whole * 8 + frac;
      return total >= 1 ? total : undefined;
    }
  }
  const fracOnly = cleaned.match(/^(\d+)\/8$/);
  if (fracOnly) {
    const frac = Number.parseInt(fracOnly[1], 10);
    return Number.isFinite(frac) && frac >= 1 ? frac : undefined;
  }
  const wholeOnly = cleaned.match(/^(\d+)$/);
  if (wholeOnly) {
    const whole = Number.parseInt(wholeOnly[1], 10);
    return Number.isFinite(whole) && whole >= 1 ? whole * 8 : undefined;
  }
  return undefined;
}

/**
 * Single-pass bounded XML scanner for the entire FDX import path.
 * - Strictly enforces maxDepth <= 32, maxNodes <= 100k, maxAttrLength <= 1024, maxDecodedChars <= 1.5M.
 * - Scopes paragraphs strictly to the primary top-level `<Content>` block (never lets `<TagData>`,
 *   `<TitlePage>`, `<HeaderAndFooter>`, or `<Note>`/`<ScriptNote>` bleed into scenes).
 * - Unwraps `<DualDialogue>` transparently while preserving paragraph order and inline `<Text TagNumber="N">` spans.
 */
export function scanFdxDocumentBounded(xml: string): BoundedFdxScanResult {
  const MAX_WARNINGS = 50;
  const warningsSet = new Set<string>();
  const pushWarning = (w: string) => {
    if (warningsSet.size < MAX_WARNINGS) warningsSet.add(w);
  };

  const categories = new Map<string, ParsedFdxTagCategory>();
  const definitions = new Map<string, ParsedFdxTagDefinition>();
  const duplicateDefIds = new Set<string>();
  const tags = new Map<string, ParsedFdxTagEntry>();
  const duplicateTagNumbers = new Set<string>();
  const paragraphs: ParsedFdxParagraph[] = [];
  const titlePageTexts: string[] = [];

  const src = xml.replace(/^\uFEFF/, '');
  const len = src.length;
  const stack: string[] = [];

  let nodeCount = 0;
  let decodedChars = 0;
  let totalDefIdRefs = 0;
  let hasOpenFinalDraft = false;
  let hasCloseFinalDraft = false;
  let hasOpenContent = false;
  let hasCloseContent = false;
  let primaryContentDone = false;
  let openParaCount = 0;
  let closeParaCount = 0;

  let inTitlePage = false;
  let inPrimaryContent = false;
  let inTagData = false;
  let ignoredAnnotationDepth = 0;

  let currentParagraph: ParsedFdxParagraph | null = null;
  let inParagraphText = false;
  let currentTextTagNumber: string | undefined;
  let currentTextBuf = '';

  let inTitlePageText = false;
  let titleTextBuf = '';

  let currentTagEntry: ParsedFdxTagEntry | null = null;
  let currentTagSkippedDuplicate = false;
  let inDefId = false;
  let defIdBuf = '';
  let inSceneNumber = false;
  let sceneNumberBuf = '';

  let i = 0;
  while (i < len) {
    const lt = src.indexOf('<', i);
    if (lt < 0) {
      break;
    }

    // Handle character data between tags
    if (lt > i) {
      const rawText = src.slice(i, lt);
      if (
        (inParagraphText || inTitlePageText || inDefId || inSceneNumber) &&
        ignoredAnnotationDepth === 0
      ) {
        const decoded = decodeFdxXmlEntities(rawText);
        decodedChars += decoded.length;
        if (decodedChars > FDX_XML_LIMITS.maxDecodedChars) {
          return {
            paragraphs,
            categories,
            definitions,
            tags,
            duplicateTagNumbers: Array.from(duplicateTagNumbers),
            isTruncatedXml: true,
            warnings: Array.from(warningsSet),
            exceededHardLimit:
              'FDX decoded text exceeds the 1.5M character safety limit.',
          };
        }
        if (inParagraphText) currentTextBuf += decoded;
        else if (inTitlePageText) titleTextBuf += decoded;
        else if (inDefId) defIdBuf += decoded;
        else if (inSceneNumber) sceneNumberBuf += decoded;
      }
    }

    // Comments <!-- ... -->
    if (src.startsWith('<!--', lt)) {
      const endComment = src.indexOf('-->', lt + 4);
      if (endComment < 0) break;
      i = endComment + 3;
      continue;
    }

    // CDATA <![CDATA[ ... ]]>
    if (src.startsWith('<![CDATA[', lt)) {
      const endCdata = src.indexOf(']]>', lt + 9);
      if (endCdata < 0) break;
      const cdataText = src.slice(lt + 9, endCdata);
      if (
        (inParagraphText || inTitlePageText || inDefId || inSceneNumber) &&
        ignoredAnnotationDepth === 0
      ) {
        decodedChars += cdataText.length;
        if (decodedChars > FDX_XML_LIMITS.maxDecodedChars) {
          return {
            paragraphs,
            categories,
            definitions,
            tags,
            duplicateTagNumbers: Array.from(duplicateTagNumbers),
            isTruncatedXml: true,
            warnings: Array.from(warningsSet),
            exceededHardLimit:
              'FDX decoded text exceeds the 1.5M character safety limit.',
          };
        }
        if (inParagraphText) currentTextBuf += cdataText;
        else if (inTitlePageText) titleTextBuf += cdataText;
        else if (inDefId) defIdBuf += cdataText;
        else if (inSceneNumber) sceneNumberBuf += cdataText;
      }
      i = endCdata + 3;
      continue;
    }

    // Processing instruction <? ... ?>
    if (src.startsWith('<?', lt)) {
      const endPi = src.indexOf('?>', lt + 2);
      if (endPi < 0) break;
      i = endPi + 2;
      continue;
    }

    // Find closing '>' respecting quoted attribute values
    let gt = -1;
    let quoteChar: string | null = null;
    for (let k = lt + 1; k < len; k += 1) {
      const ch = src[k];
      if (quoteChar) {
        if (ch === quoteChar) quoteChar = null;
      } else if (ch === '"' || ch === "'") {
        quoteChar = ch;
      } else if (ch === '>') {
        gt = k;
        break;
      }
    }
    if (gt < 0) {
      // Unclosed tag at EOF -> truncated XML
      return {
        paragraphs,
        categories,
        definitions,
        tags,
        duplicateTagNumbers: Array.from(duplicateTagNumbers),
        isTruncatedXml: true,
        warnings: Array.from(warningsSet),
      };
    }

    const rawTagBody = src.slice(lt + 1, gt).trim();
    i = gt + 1;
    if (!rawTagBody) continue;

    // Closing tag </TagName>
    if (rawTagBody.startsWith('/')) {
      const closeName =
        rawTagBody.slice(1).trim().split(/\s+/)[0]?.toLowerCase() || '';
      if (closeName === 'finaldraft') hasCloseFinalDraft = true;
      if (
        closeName === 'note' ||
        closeName === 'scriptnote' ||
        closeName === 'headerandfooter' ||
        closeName === 'sceneproperties'
      ) {
        if (ignoredAnnotationDepth > 0) ignoredAnnotationDepth -= 1;
        // Pop matching element from stack and continue without disturbing outer paragraph!
        for (let s = stack.length - 1; s >= 0; s -= 1) {
          if (stack[s] === closeName) {
            stack.length = s;
            break;
          }
        }
        continue;
      }

      if (ignoredAnnotationDepth > 0) {
        for (let s = stack.length - 1; s >= 0; s -= 1) {
          if (stack[s] === closeName) {
            stack.length = s;
            break;
          }
        }
        continue;
      }

      if (closeName === 'paragraph') closeParaCount += 1;

      if (closeName === 'text') {
        if (inParagraphText && currentParagraph) {
          if (currentTextBuf.length > 0) {
            currentParagraph.runs.push({
              text: currentTextBuf,
              ...(currentTextTagNumber
                ? { tagNumber: currentTextTagNumber }
                : {}),
            });
          }
        }
        inParagraphText = false;
        currentTextTagNumber = undefined;
        currentTextBuf = '';

        if (inTitlePageText) {
          const cleanTp = titleTextBuf.trim();
          if (cleanTp) titlePageTexts.push(cleanTp);
          inTitlePageText = false;
          titleTextBuf = '';
        }
      } else if (closeName === 'paragraph') {
        if (
          currentParagraph &&
          (inPrimaryContent ||
            (!hasOpenContent &&
              !inTitlePage &&
              !inTagData &&
              !primaryContentDone))
        ) {
          paragraphs.push(currentParagraph);
        }
        currentParagraph = null;
        inParagraphText = false;
        currentTextTagNumber = undefined;
        currentTextBuf = '';
      } else if (closeName === 'content') {
        if (inPrimaryContent) {
          hasCloseContent = true;
          inPrimaryContent = false;
          primaryContentDone = true;
        }
      } else if (closeName === 'titlepage') {
        inTitlePage = false;
      } else if (closeName === 'tagdata') {
        inTagData = false;
        currentTagEntry = null;
        currentTagSkippedDuplicate = false;
      } else if (closeName === 'defid' && inDefId) {
        const cleanDefId = defIdBuf.trim();
        if (
          cleanDefId &&
          currentTagEntry &&
          !currentTagSkippedDuplicate &&
          currentTagEntry.defIds.length < FDX_XML_LIMITS.maxDefIdsPerTag &&
          totalDefIdRefs < FDX_XML_LIMITS.maxTotalDefIdRefs
        ) {
          if (!currentTagEntry.defIds.includes(cleanDefId)) {
            currentTagEntry.defIds.push(cleanDefId);
            totalDefIdRefs += 1;
          }
        } else if (
          currentTagEntry &&
          !currentTagSkippedDuplicate &&
          (currentTagEntry.defIds.length >= FDX_XML_LIMITS.maxDefIdsPerTag ||
            totalDefIdRefs >= FDX_XML_LIMITS.maxTotalDefIdRefs)
        ) {
          pushWarning(
            'Some Final Draft <TagData> tag references exceeded safety limits and were capped.'
          );
        }
        inDefId = false;
        defIdBuf = '';
      } else if (closeName === 'scenenumber' && inSceneNumber) {
        const cleanSc = sceneNumberBuf.trim();
        if (cleanSc && currentTagEntry && !currentTagSkippedDuplicate) {
          currentTagEntry.sceneNumber = cleanSc;
        }
        inSceneNumber = false;
        sceneNumberBuf = '';
      } else if (closeName === 'tag' && inTagData) {
        if (currentTagEntry && !currentTagSkippedDuplicate) {
          tags.set(currentTagEntry.number, currentTagEntry);
        }
        currentTagEntry = null;
        currentTagSkippedDuplicate = false;
      }

      // Pop matching element from stack
      for (let s = stack.length - 1; s >= 0; s -= 1) {
        if (stack[s] === closeName) {
          stack.length = s;
          break;
        }
      }
      continue;
    }

    // Opening or self-closing tag
    nodeCount += 1;
    if (nodeCount > FDX_XML_LIMITS.maxNodes) {
      return {
        paragraphs,
        categories,
        definitions,
        tags,
        duplicateTagNumbers: Array.from(duplicateTagNumbers),
        isTruncatedXml: true,
        warnings: Array.from(warningsSet),
        exceededHardLimit: 'FDX XML exceeds the 100,000 node safety limit.',
      };
    }

    const firstSpace = rawTagBody.search(/[\s/]/);
    const tagName = (
      firstSpace >= 0 ? rawTagBody.slice(0, firstSpace) : rawTagBody
    ).toLowerCase();
    const attrSlice = firstSpace >= 0 ? rawTagBody.slice(firstSpace) : '';
    const { attrs, selfClosing, attrLengthExceeded } =
      parseTagAttributes(attrSlice);
    if (attrLengthExceeded) {
      pushWarning(
        'One or more Final Draft XML attributes exceeded 1,024 characters and were truncated safely.'
      );
    }

    if (!selfClosing) {
      stack.push(tagName);
      if (stack.length > FDX_XML_LIMITS.maxDepth) {
        return {
          paragraphs,
          categories,
          definitions,
          tags,
          duplicateTagNumbers: Array.from(duplicateTagNumbers),
          isTruncatedXml: true,
          warnings: Array.from(warningsSet),
          exceededHardLimit:
            'FDX XML nesting depth exceeds the 32-level safety limit.',
        };
      }
    }

    if (tagName === 'finaldraft') hasOpenFinalDraft = true;
    if (
      (tagName === 'note' ||
        tagName === 'scriptnote' ||
        tagName === 'headerandfooter') &&
      !selfClosing
    ) {
      ignoredAnnotationDepth += 1;
      continue;
    }
    if (ignoredAnnotationDepth > 0) continue;

    if (tagName === 'titlepage' && !selfClosing) {
      inTitlePage = true;
      continue;
    }

    // Primary <Content> directly under <FinalDraft> (or root if no <FinalDraft> wrapper), NEVER inside <TitlePage> or <TagData>
    if (
      tagName === 'content' &&
      !selfClosing &&
      !inTitlePage &&
      !inTagData &&
      !primaryContentDone &&
      !inPrimaryContent
    ) {
      hasOpenContent = true;
      inPrimaryContent = true;
      continue;
    }

    // P1-05: Entering <TagData> (even self-closing `<TagData/>`!) ALWAYS terminates primary content ingestion!
    if (tagName === 'tagdata') {
      inPrimaryContent = false;
      primaryContentDone = true;
      currentParagraph = null;
      inParagraphText = false;
      currentTextTagNumber = undefined;
      currentTextBuf = '';
      if (!selfClosing) {
        inTagData = true;
      }
      continue;
    }

    if (inTitlePage && tagName === 'text' && !selfClosing) {
      inTitlePageText = true;
      titleTextBuf = '';
      continue;
    }

    const allowParagraphHere =
      inPrimaryContent ||
      (!hasOpenContent && !inTitlePage && !inTagData && !primaryContentDone);

    if (allowParagraphHere) {
      if (tagName === 'paragraph') {
        if (!selfClosing) openParaCount += 1;
        const p: ParsedFdxParagraph = {
          type: (attrs.type || 'Action').toLowerCase(),
          ...(attrs.number?.trim() ? { numberLabel: attrs.number.trim() } : {}),
          runs: [],
        };
        if (selfClosing) {
          paragraphs.push(p);
        } else {
          currentParagraph = p;
        }
      } else if (tagName === 'sceneproperties' && currentParagraph) {
        const expEighths = parseFdxSceneLengthToEighths(attrs.length);
        if (expEighths !== undefined) {
          currentParagraph.explicitEighths = expEighths;
        }
        if (attrs.page) {
          const pg = Number.parseInt(attrs.page, 10);
          if (Number.isFinite(pg) && pg >= 1) {
            currentParagraph.explicitStartPage = pg;
          }
        }
        if (!selfClosing) {
          ignoredAnnotationDepth += 1;
        }
      } else if (tagName === 'text' && currentParagraph && !selfClosing) {
        inParagraphText = true;
        currentTextTagNumber = attrs.tagnumber?.trim() || undefined;
        currentTextBuf = '';
      }
      continue;
    }

    if (inTagData) {
      if (tagName === 'tagcategory') {
        const id = attrs.id?.trim();
        const name = attrs.name?.trim();
        if (id && name) {
          if (categories.size < FDX_XML_LIMITS.maxTagCategories) {
            categories.set(id, { id, name });
          } else {
            pushWarning(
              'Final Draft <TagCategories> exceeded the 64-category safety limit; extra categories were ignored.'
            );
          }
        }
      } else if (tagName === 'tagdefinition') {
        const id = attrs.id?.trim();
        const catId = attrs.catid?.trim();
        const label = attrs.label?.trim();
        if (id && catId && label) {
          if (definitions.has(id) || duplicateDefIds.has(id)) {
            // P1-05: Reject colliding duplicate TagDefinition IDs instead of silent last-write-wins!
            definitions.delete(id);
            duplicateDefIds.add(id);
            pushWarning(
              'Duplicate Final Draft <TagDefinition> IDs were detected and skipped to prevent misattribution.'
            );
          } else if (definitions.size < FDX_XML_LIMITS.maxTagDefinitions) {
            definitions.set(id, {
              id,
              catId,
              label: label.slice(0, 120),
              ...(attrs.number?.trim() ? { number: attrs.number.trim() } : {}),
            });
          } else {
            pushWarning(
              'Final Draft <TagDefinitions> exceeded the 2,000-definition safety limit; extra definitions were ignored.'
            );
          }
        }
      } else if (tagName === 'tag' && !selfClosing) {
        const num = attrs.number?.trim();
        if (!num) {
          currentTagEntry = null;
          currentTagSkippedDuplicate = true;
        } else if (tags.has(num) || duplicateTagNumbers.has(num)) {
          // Reject duplicate <Tag Number> safely so ambiguous tags never misattach!
          tags.delete(num);
          duplicateTagNumbers.add(num);
          currentTagEntry = null;
          currentTagSkippedDuplicate = true;
          pushWarning(
            'Duplicate Final Draft <Tag Number> entries were detected and skipped to prevent misattribution.'
          );
        } else if (tags.size >= FDX_XML_LIMITS.maxTags) {
          currentTagEntry = null;
          currentTagSkippedDuplicate = true;
          pushWarning(
            'Final Draft <Tags> exceeded the 10,000-tag safety limit; trailing tags were skipped.'
          );
        } else {
          const parsedQty = attrs.quantity
            ? Number.parseInt(attrs.quantity, 10)
            : Number.NaN;
          currentTagEntry = {
            number: num,
            defIds: [],
            ...(Number.isFinite(parsedQty) && parsedQty >= 2
              ? { quantity: Math.min(999, parsedQty) }
              : {}),
            ...(attrs.linkedcast?.trim()
              ? { linkedCast: attrs.linkedcast.trim().slice(0, 80) }
              : {}),
            ...(attrs.implied?.toLowerCase() === 'yes'
              ? { isImplied: true }
              : {}),
          };
          currentTagSkippedDuplicate = false;
        }
      } else if (tagName === 'defid' && currentTagEntry && !selfClosing) {
        inDefId = true;
        defIdBuf = '';
      } else if (tagName === 'scenenumber' && currentTagEntry && !selfClosing) {
        inSceneNumber = true;
        sceneNumberBuf = '';
      }
    }
  }

  let title: string | undefined;
  let author: string | undefined;
  if (titlePageTexts.length > 0) {
    title = titlePageTexts[0];
    const byIdx = titlePageTexts.findIndex((t) => /^written by|^by$/i.test(t));
    if (byIdx >= 0 && titlePageTexts[byIdx + 1]) {
      author = titlePageTexts[byIdx + 1];
    }
  }

  const isTruncatedXml =
    (hasOpenFinalDraft && !hasCloseFinalDraft) ||
    (hasOpenContent && !hasCloseContent) ||
    openParaCount !== closeParaCount;

  return {
    title,
    author,
    paragraphs,
    categories,
    definitions,
    tags,
    duplicateTagNumbers: Array.from(duplicateTagNumbers),
    isTruncatedXml,
    warnings: Array.from(warningsSet),
  };
}

export interface InlineBlockTagSpan {
  blockIndex: number;
  start: number;
  end: number;
  tagNumber: string;
  matchedText: string;
  textChecksum: string;
}

/**
 * Joins a paragraph's `<Text>` runs into normalized single-spaced block text while recording
 * exact `[start, end)` offsets for any inline `<Text TagNumber="N">` runs.
 */
export function buildParagraphTextAndTagSpans(
  runs: ParsedFdxTextRun[],
  blockIndex: number
): {
  text: string;
  spans: InlineBlockTagSpan[];
} {
  let rawBuilt = '';
  const rawSpans: Array<{ start: number; end: number; tagNumber: string }> = [];

  for (const run of runs) {
    const start = rawBuilt.length;
    rawBuilt += run.text;
    const end = rawBuilt.length;
    if (run.tagNumber && end > start) {
      rawSpans.push({ start, end, tagNumber: run.tagNumber });
    }
  }

  // Collapse whitespace identically to `.replace(/\s+/g, ' ').trim()` while tracking exact char index map
  const normChars: string[] = [];
  const rawToNorm: number[] = new Array(rawBuilt.length + 1).fill(0);
  let inWs = true; // trims leading whitespace

  for (let i = 0; i < rawBuilt.length; i += 1) {
    rawToNorm[i] = normChars.length;
    const ch = rawBuilt[i];
    if (/\s/.test(ch)) {
      if (!inWs) {
        normChars.push(' ');
        inWs = true;
      }
    } else {
      normChars.push(ch);
      inWs = false;
    }
  }
  rawToNorm[rawBuilt.length] = normChars.length;

  // Trim trailing single space
  if (normChars.length > 0 && normChars[normChars.length - 1] === ' ') {
    normChars.pop();
    rawToNorm[rawBuilt.length] = normChars.length;
  }

  const text = normChars.join('');
  if (!text || rawSpans.length === 0) {
    return { text, spans: [] };
  }

  const checksum = computeBlockTextChecksum(text);
  const spans: InlineBlockTagSpan[] = [];
  for (const rs of rawSpans) {
    let start = Math.min(text.length, rawToNorm[rs.start] ?? 0);
    let end = Math.min(text.length, rawToNorm[rs.end] ?? text.length);
    // Trim leading/trailing whitespace inside the span itself
    while (start < end && text[start] === ' ') start += 1;
    while (end > start && text[end - 1] === ' ') end -= 1;
    if (end <= start) continue;
    spans.push({
      blockIndex,
      start,
      end,
      tagNumber: rs.tagNumber,
      matchedText: text.slice(start, end),
      textChecksum: checksum,
    });
  }

  return { text, spans };
}

/**
 * Attaches validated Final Draft `<TagData>` elements onto parsed scenes:
 * - Inline `<Text TagNumber="N">` spans strictly take priority over `<SceneNumber>` fallback.
 * - Multi-`<DefId>` per `<Tag>` supported.
 * - Rejects dangling DefIds, duplicate TagNumbers, and ambiguous SceneNumbers.
 * - Stamps `source: 'fdx_import'` and exact `fdxTagOccurrences`.
 * - Enforces per-scene (100) and script-wide (3,000) import limits.
 */
export function attachFdxTagsToScenes(
  scenes: ScriptScene[],
  sceneInlineSpans: Map<number, InlineBlockTagSpan[]>,
  scan: BoundedFdxScanResult
): {
  scenes: ScriptScene[];
  baselineKeys: Record<number, string[]>;
  warnings: string[];
  importedCount: number;
} {
  const warnings = [...scan.warnings];
  const pushWarning = (w: string) => {
    if (!warnings.includes(w)) warnings.push(w);
  };

  if (
    scan.tags.size === 0 ||
    scan.definitions.size === 0 ||
    scenes.length === 0
  ) {
    return { scenes, baselineKeys: {}, warnings, importedCount: 0 };
  }

  const unrecognizedCategories = new Set<string>();
  const inlineReferencedTags = new Set<string>();
  for (const spans of sceneInlineSpans.values()) {
    for (const sp of spans) {
      inlineReferencedTags.add(sp.tagNumber);
    }
  }

  // Build unique SceneNumber -> sceneNumber map (reject ambiguous duplicate labels!)
  const labelCounts = new Map<string, number>();
  const labelToSceneNum = new Map<string, number>();
  for (const sc of scenes) {
    const keys = new Set<string>([String(sc.sceneNumber)]);
    if (sc.sceneNumberLabel?.trim()) {
      keys.add(sc.sceneNumberLabel.trim().toUpperCase());
    }
    for (const k of keys) {
      labelCounts.set(k, (labelCounts.get(k) ?? 0) + 1);
      labelToSceneNum.set(k, sc.sceneNumber);
    }
  }

  // Group imported elements per scene
  const perSceneElements = new Map<number, Map<string, BreakdownElement>>();
  let totalImported = 0;
  let hitTotalCap = false;
  let hitSceneCap = false;
  let hitOccurrenceCap = false;
  let skippedAmbiguousSceneRef = false;
  let skippedDanglingDef = false;

  const addElementToScene = (
    sceneNumber: number,
    code: DepartmentCode,
    name: string,
    opts: {
      reason: string;
      verbatimText?: string;
      quantity?: number;
      linkedCast?: string;
      isImplied?: boolean;
      occurrence?: FdxTagOccurrence;
    }
  ) => {
    let sceneMap = perSceneElements.get(sceneNumber);
    if (!sceneMap) {
      sceneMap = new Map();
      perSceneElements.set(sceneNumber, sceneMap);
    }
    const key = makeFdxTagBaselineKey(code, name);
    const existing = sceneMap.get(key);
    if (existing) {
      if (opts.occurrence) {
        existing.fdxTagOccurrences = existing.fdxTagOccurrences || [];
        const dupOcc = existing.fdxTagOccurrences.some(
          (o) =>
            o.blockIndex === opts.occurrence!.blockIndex &&
            o.start === opts.occurrence!.start &&
            o.end === opts.occurrence!.end &&
            o.tagNumber === opts.occurrence!.tagNumber
        );
        if (!dupOcc) {
          if (existing.fdxTagOccurrences.length < 32) {
            existing.fdxTagOccurrences.push(opts.occurrence);
          } else {
            hitOccurrenceCap = true;
          }
        }
      }
      if (!existing.verbatimText && opts.verbatimText) {
        existing.verbatimText = opts.verbatimText;
      }
      if (
        opts.quantity &&
        (!existing.quantity || opts.quantity > existing.quantity)
      ) {
        existing.quantity = opts.quantity;
      }
      if (opts.linkedCast && !existing.linkedCast) {
        existing.linkedCast = opts.linkedCast;
      }
      return;
    }

    if (totalImported >= FDX_XML_LIMITS.maxImportsTotal) {
      hitTotalCap = true;
      return;
    }
    if (sceneMap.size >= FDX_XML_LIMITS.maxImportsPerScene) {
      hitSceneCap = true;
      return;
    }

    totalImported += 1;
    const el: BreakdownElement = {
      id: `fdx-${sceneNumber}-${sceneMap.size + 1}-${createHash('sha1').update(`${sceneNumber}:${key}`).digest('hex').slice(0, 6)}`,
      code,
      name: name.trim().slice(0, 120),
      ...(opts.verbatimText
        ? { verbatimText: opts.verbatimText.slice(0, 500) }
        : {}),
      reason: opts.reason,
      source: 'fdx_import',
      ...(opts.quantity ? { quantity: opts.quantity } : {}),
      ...(opts.linkedCast ? { linkedCast: opts.linkedCast } : {}),
      ...(opts.occurrence ? { fdxTagOccurrences: [opts.occurrence] } : {}),
    };
    sceneMap.set(key, el);
  };

  const resolveTagDefinitions = (
    tagEntry: ParsedFdxTagEntry
  ): Array<{
    defId: string;
    code: DepartmentCode;
    label: string;
    reason: string;
  }> => {
    const out: Array<{
      defId: string;
      code: DepartmentCode;
      label: string;
      reason: string;
    }> = [];
    for (const defId of tagEntry.defIds) {
      const def = scan.definitions.get(defId);
      if (!def) {
        skippedDanglingDef = true;
        continue;
      }
      const cat = scan.categories.get(def.catId);
      const mapped = mapFdxCategoryNameToDepartment(cat?.name || '');
      if (mapped.unrecognizedCategory) {
        unrecognizedCategories.add(mapped.unrecognizedCategory);
      }
      const reason = mapped.unrecognizedCategory
        ? `Imported from Final Draft [FDX: ${mapped.unrecognizedCategory}]`
        : 'Imported from Final Draft <TagData>';
      out.push({
        defId,
        code: mapped.code,
        label: def.label,
        reason,
      });
    }
    return out;
  };

  // Pass 1 (STRICT PRIORITY): Inline <Text TagNumber="N"> spans inside scene paragraphs
  for (const sc of scenes) {
    const spans = sceneInlineSpans.get(sc.sceneNumber) || [];
    for (const span of spans) {
      const tagEntry = scan.tags.get(span.tagNumber);
      if (!tagEntry) continue;
      const defs = resolveTagDefinitions(tagEntry);
      for (const d of defs) {
        // Scene heading spans carry `blockIndex === -1` so inline TagNumber on a Scene Heading
        // attaches to THIS scene without misplacing an occurrence into body block 0!
        addElementToScene(sc.sceneNumber, d.code, d.label, {
          reason: d.reason,
          verbatimText: span.matchedText,
          quantity: tagEntry.quantity,
          linkedCast: tagEntry.linkedCast,
          isImplied: tagEntry.isImplied,
          ...(span.blockIndex >= 0
            ? {
                occurrence: {
                  blockIndex: span.blockIndex,
                  start: span.start,
                  end: span.end,
                  tagNumber: span.tagNumber,
                  defId: d.defId,
                  textChecksum: span.textChecksum,
                },
              }
            : {}),
        });
      }
    }
  }

  // Pass 2 (FALLBACK ONLY for tags NOT referenced inline): <SceneNumber> inside <Tag>
  for (const [tagNumber, tagEntry] of scan.tags.entries()) {
    if (inlineReferencedTags.has(tagNumber)) continue;
    const rawSc = tagEntry.sceneNumber?.trim();
    if (!rawSc) continue;
    const key = rawSc.toUpperCase();
    const count = labelCounts.get(key) ?? 0;
    if (count !== 1) {
      if (count > 1) skippedAmbiguousSceneRef = true;
      continue;
    }
    const targetSceneNumber = labelToSceneNum.get(key);
    if (!targetSceneNumber) continue;
    const defs = resolveTagDefinitions(tagEntry);
    for (const d of defs) {
      addElementToScene(targetSceneNumber, d.code, d.label, {
        reason: d.reason,
        quantity: tagEntry.quantity,
        linkedCast: tagEntry.linkedCast,
        isImplied: tagEntry.isImplied,
      });
    }
  }

  if (unrecognizedCategories.size > 0) {
    const sampleCats = Array.from(unrecognizedCategories)
      .slice(0, 6)
      .join(', ');
    pushWarning(
      `Imported Final Draft tag categor${unrecognizedCategories.size === 1 ? 'y' : 'ies'} (${sampleCats}) mapped to Props (PR) with [FDX: ...] labels for review.`
    );
  }
  if (skippedAmbiguousSceneRef) {
    pushWarning(
      'Some Final Draft <Tag> entries referenced ambiguous duplicate scene numbers and were skipped.'
    );
  }
  if (skippedDanglingDef) {
    pushWarning(
      'Some Final Draft <Tag> entries referenced missing <TagDefinition> IDs and were skipped.'
    );
  }
  if (hitSceneCap) {
    pushWarning(
      `Some scenes exceeded the ${FDX_XML_LIMITS.maxImportsPerScene}-tag per-scene Final Draft import limit; extra tags were skipped.`
    );
  }
  if (hitTotalCap) {
    pushWarning(
      `This Final Draft file exceeded the ${FDX_XML_LIMITS.maxImportsTotal}-tag script import limit; trailing tags were skipped.`
    );
  }
  if (hitOccurrenceCap) {
    pushWarning(
      'One or more Final Draft tags had more than 32 inline occurrences in a single scene; extra inline positions were truncated.'
    );
  }

  const baselineKeys: Record<number, string[]> = {};
  const nextScenes = scenes.map((sc) => {
    const importedMap = perSceneElements.get(sc.sceneNumber);
    if (!importedMap || importedMap.size === 0) return sc;

    // Avoid duplicating identical rule CA/LO elements already parsed from speaking cues / slugline,
    // while preserving exact imported inline `fdxTagOccurrences` on matching rule elements for lossless round-trip!
    const existingRuleByKey = new Map<string, BreakdownElement>();
    for (const e of sc.elements) {
      existingRuleByKey.set(makeFdxTagBaselineKey(e.code, e.name), e);
    }
    const toAppend: BreakdownElement[] = [];
    const keysForBaseline: string[] = [];
    const updatedElements = sc.elements.map((e) => {
      const k = makeFdxTagBaselineKey(e.code, e.name);
      const matchingImport = importedMap.get(k);
      if (matchingImport?.fdxTagOccurrences?.length) {
        return {
          ...e,
          fdxTagOccurrences: matchingImport.fdxTagOccurrences,
        };
      }
      return e;
    });
    for (const [k, el] of importedMap.entries()) {
      keysForBaseline.push(k);
      if (!existingRuleByKey.has(k)) {
        toAppend.push(el);
      }
    }
    if (keysForBaseline.length > 0) {
      baselineKeys[sc.sceneNumber] = keysForBaseline;
    }
    return {
      ...sc,
      elements:
        toAppend.length > 0
          ? [...updatedElements, ...toAppend]
          : updatedElements,
    };
  });

  return {
    scenes: nextScenes,
    baselineKeys,
    warnings,
    importedCount: totalImported,
  };
}

/**
 * Revision sync for unchanged-text scenes when an updated FDX file changes `<TagData>`:
 * - Adds newly added FDX tags (not in previous baseline and not dismissed by user)
 * - Removes untouched FDX-imported tags (`source === 'fdx_import'`) that disappeared from new FDX
 * - Updates `fdxTagOccurrences` on surviving untouched FDX tags
 * - Preserves rule, manual, and external elements!
 */
export function syncFdxImportTagsOnUnchangedScene(params: {
  prevScene: ScriptScene;
  newScene: ScriptScene;
  prevBaselineKeys: readonly string[];
  newBaselineKeys: readonly string[];
  dismissedKeys: readonly string[];
}): ScriptScene {
  const prevBaseSet = new Set(params.prevBaselineKeys);
  const newBaseSet = new Set(params.newBaselineKeys);
  const dismissedSet = new Set(params.dismissedKeys);

  const newFdxByKey = new Map<string, BreakdownElement>();
  for (const el of params.newScene.elements) {
    if (el.source === 'fdx_import') {
      newFdxByKey.set(makeFdxTagBaselineKey(el.code, el.name), el);
    }
  }

  const kept: BreakdownElement[] = [];
  const presentKeys = new Set<string>();
  for (const el of params.prevScene.elements) {
    const key = makeFdxTagBaselineKey(el.code, el.name);
    if (el.source === 'fdx_import') {
      if (!newBaseSet.has(key) && prevBaseSet.has(key)) {
        continue;
      }
      const fresh = newFdxByKey.get(key);
      if (fresh) {
        const refreshed: BreakdownElement = {
          id: el.id,
          code: fresh.code,
          name: fresh.name,
          source: 'fdx_import',
          ...(fresh.reason ? { reason: fresh.reason } : {}),
          ...(fresh.verbatimText ? { verbatimText: fresh.verbatimText } : {}),
          ...(fresh.quantity ? { quantity: fresh.quantity } : {}),
          ...(fresh.linkedCast ? { linkedCast: fresh.linkedCast } : {}),
          ...(fresh.fdxTagOccurrences
            ? { fdxTagOccurrences: fresh.fdxTagOccurrences }
            : {}),
        };
        kept.push(refreshed);
        presentKeys.add(key);
        continue;
      }
    }
    kept.push(el);
    presentKeys.add(key);
  }

  // Append newly added FDX tags not already present and not previously dismissed by the user
  for (const [key, freshEl] of newFdxByKey.entries()) {
    if (presentKeys.has(key)) continue;
    if (dismissedSet.has(key)) continue;
    if (prevBaseSet.has(key)) continue;
    kept.push(freshEl);
    presentKeys.add(key);
  }

  return {
    ...params.prevScene,
    elements: kept,
  };
}
