import type { DepartmentCode } from '@screenplay-kit/schema';

const countable = new Set<DepartmentCode>([
  'BG',
  'PR',
  'SD',
  'VH',
  'WP',
  'WD',
  'AN',
  'EQ',
]);
const small =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' '
  );
const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');

const ENGLISH_VAGUE_OR_UNIT_RE =
  /\b(?:or|to|and|through|hundred|thousand|million|years?|months?|weeks?|days?|hours?|minutes?|seconds?|mm|cm|km|feet|inches|caliber|gauge|year-old|liters?|kg|ml|mph)\b|\d+\s*(?:mm|cm|km|kg|ml|mph)\b|[–—/~]|\d-\d/i;

const CJK_CHAR_RE = /[\p{Script=Han}]/u;

// Singular-item Chinese classifiers (excludes vague group/collective words like 群/批/堆/些)
const CJK_EXACT_MEASURE_WORDS =
  '名|个|個|位|辆|輛|台|臺|部|架|艘|匹|只|隻|头|頭|条|條|把|支|枝|根|张|張|件|套|箱|盒|瓶|杯|桶|袋|包|颗|顆|枚|发|發|块|塊|片|座|栋|棟|间|間|扇|盏|盞|面|幅|本|册|冊|卷|挺|门|門|尊|顶|頂|副|具|口';

const CJK_QUANTITY_PHRASE_RE = new RegExp(
  `^([1-9]\\d{0,2}|[一二两兩三四五六七八九十]+)(${CJK_EXACT_MEASURE_WORDS})(.+)$`
);

const CJK_VAGUE_OR_NON_QUANTITY_RE =
  /(?:十几|十幾|几十|幾十|几|幾|多|余|餘|左右|上下|来|來|(?:约|約)(?=\s*[\d一二两兩三四五六七八九十])|大概|大约|大約|差不多|超过|超過|以上|以下|至少|至多|不到|不足|少于|少於|若干|好几|好幾|不少|许多|許多|很多|大量|大批|百|千|万|萬|两三|兩三|三四|四五|五六|六七|七八|八九|三五|二三|到|至|或|[–—/~]|(?:\d|[一二两兩三四五六七八九十])\s*[-、]\s*(?:\d|[一二两兩三四五六七八九十])|\d+\s*(?:年|岁|歲|月|周|週|天|日|小时|小時|分钟|分鐘|秒|口径|口徑|毫米|厘米|公分|米|公里|千米|公斤|千克|斤|克|升|毫升|度|号|號|楼|樓|层|層|代|年代|世纪|世紀)|\d+\s*(?:mm|cm|km|kg|ml|mph)\b|^(?:[一二两兩三四五六七八九十]+)(?:年|岁|歲|个月|個月|周|週|天|日|小时|小時|分钟|分鐘|秒|口径|口徑|号|號|楼|樓|层|層))/i;

const CJK_TIME_OR_UNIT_NOUN_START_RE =
  /^(?:月|个月|個月|年|岁|歲|周|週|天|日|小时|小時|钟头|鐘頭|分钟|分鐘|秒|世纪|世紀|年代|季度|星期|礼拜|禮拜)/;

const CJK_DIGIT_MAP: Record<string, number> = {
  一: 1,
  二: 2,
  两: 2,
  兩: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function parseExactCjkInteger(raw: string): number | undefined {
  if (/^[1-9]\d{0,2}$/.test(raw)) return Number(raw);
  if (raw.length === 1) {
    if (raw === '十') return 10;
    return CJK_DIGIT_MAP[raw];
  }
  if (raw.startsWith('十') && raw.length === 2) {
    const unit = CJK_DIGIT_MAP[raw[1]];
    if (unit && raw[1] !== '两' && raw[1] !== '兩') return 10 + unit;
    return;
  }
  const match = raw.match(/^([二三四五六七八九])十([一二三四五六七八九])?$/);
  if (!match) return;
  const ten = CJK_DIGIT_MAP[match[1]];
  const unit = match[2] ? CJK_DIGIT_MAP[match[2]] : 0;
  if (!ten) return;
  return ten * 10 + unit;
}

function parseEnglishWordNumber(raw: string): number | undefined {
  const token = raw.toLowerCase();
  if (small.includes(token)) {
    const idx = small.indexOf(token);
    return idx > 0 ? idx : undefined;
  }
  const [first, second, extra] = token.split('-');
  if (extra !== undefined) return;
  const ten = tens.indexOf(first);
  if (ten < 0) return;
  if (!second) return (ten + 2) * 10;
  const unit = small.indexOf(second);
  if (unit < 1 || unit > 9) return;
  return (ten + 2) * 10 + unit;
}

function quantityPrefix(phrase: string): number | undefined {
  if (/^half(?:\s+a)?\s+dozen\s+\S/i.test(phrase)) return 6;
  if (/^(?:a\s+)?dozen\s+\S/i.test(phrase)) return 12;
  const dozenMult = phrase.match(/^([1-9]\d{0,2}|[a-z-]+)\s+dozen\s+\S/i);
  if (dozenMult) {
    const multRaw = dozenMult[1];
    const mult = /^[1-9]\d{0,2}$/.test(multRaw)
      ? Number(multRaw)
      : parseEnglishWordNumber(multRaw);
    if (!mult) return;
    return mult * 12;
  }
  if (/\bdozens?\b/i.test(phrase)) return;

  const [first, second] = phrase.toLowerCase().split(/[\s-]+/);
  if (/^[1-9]\d{0,2}\s+\S/.test(phrase)) return Number(first);
  if (small.includes(first) && !phrase.includes(first + '-')) {
    const idx = small.indexOf(first);
    return idx > 0 ? idx : undefined;
  }
  const ten = tens.indexOf(first);
  if (ten < 0) return;
  const unit = small.indexOf(second);
  if (phrase.includes('-') && (unit < 1 || unit > 9)) return;
  return (ten + 2) * 10 + (unit > 0 && unit < 10 ? unit : 0);
}

function cjkQuantityPrefix(phrase: string): number | undefined {
  if (CJK_VAGUE_OR_NON_QUANTITY_RE.test(phrase)) return;
  const m = phrase.match(CJK_QUANTITY_PHRASE_RE);
  if (!m) return;
  const [, rawNum, measureWord, noun] = m;
  const trimmedNoun = noun.trim();
  if (!trimmedNoun || !/\p{L}/u.test(trimmedNoun)) return;
  if (
    (measureWord === '个' || measureWord === '個') &&
    CJK_TIME_OR_UNIT_NOUN_START_RE.test(trimmedNoun)
  ) {
    return;
  }
  if (
    /^(?:口径|口徑|毫米|厘米|公分|公里|千米|岁|歲|年|号|號|楼|樓|层|層)/.test(
      trimmedNoun
    )
  ) {
    return;
  }
  return parseExactCjkInteger(rawNum);
}

const CJK_DISALLOWED_PREFIX_RE =
  /(?:[\d.,:+/–—~-]|第|约|約|大约|大約|大概|左右|差不多|将近|將近|近|超过|超過|逾|超|至少|至多|最多|最少|不到|不足|多达|多達|好几|好幾|几|幾|到|至|或|、|[零〇一二两兩三四五六七八九十百千万萬])$/;

const CJK_DISALLOWED_SUFFIX_RE =
  /^(?:多|余|餘|左右|上下|以上|以下|出头|出頭|来|來|到|至|或|[~–—/-]\s*\d)/;

function isGroundedInActionText(
  phrase: string,
  actionText: string[],
  isCjk: boolean
): boolean {
  const needle = phrase.toLowerCase();
  const startsWithDigit = /^\d/.test(phrase);
  return actionText.some((rawText) => {
    const haystack = rawText.toLowerCase();
    let from = 0;
    while (from <= haystack.length - needle.length) {
      const start = haystack.indexOf(needle, from);
      if (start < 0) return false;
      from = start + 1;
      const prefix = haystack.slice(Math.max(0, start - 24), start);
      const suffix = haystack.slice(
        start + needle.length,
        start + needle.length + 12
      );
      if (isCjk) {
        if (CJK_DISALLOWED_PREFIX_RE.test(prefix)) continue;
        if (startsWithDigit && /\d$/.test(prefix)) continue;
        if (CJK_DISALLOWED_SUFFIX_RE.test(suffix)) continue;
        return true;
      }
      if (
        !/[\p{L}\d.,:+/–—-]$/u.test(prefix) &&
        !/\b(?:about|around|roughly|nearly|over|under|or|to|at least|at most|more than|less than)\s+$/i.test(
          prefix
        )
      ) {
        return true;
      }
    }
    return false;
  });
}

/**
 * Deterministic EN & ZH exact quantity parser grounded in a literal noun phrase on the page.
 * Rejects vague counts, ages, gun calibers, vehicle years, and ungrounded substrings.
 */
export function verifiedQuantity(
  code: DepartmentCode,
  quote: string | undefined,
  proposed?: number | null,
  actionText?: string[]
): number | undefined {
  if (!quote || !countable.has(code)) return;
  const phrase = quote.trim();
  if (!phrase) return;

  const isCjk = CJK_CHAR_RE.test(phrase);
  let count: number | undefined;
  if (isCjk && !/\s/.test(phrase)) {
    count = cjkQuantityPrefix(phrase);
  } else if (isCjk) {
    const compactCjk = phrase.replace(/\s+/g, '');
    if (!ENGLISH_VAGUE_OR_UNIT_RE.test(phrase)) {
      count = cjkQuantityPrefix(compactCjk);
    }
  } else {
    if (!/\s/.test(phrase) || ENGLISH_VAGUE_OR_UNIT_RE.test(phrase)) return;
    count = quantityPrefix(phrase);
  }

  if (!count || count > 999 || (proposed != null && proposed !== count)) return;
  if (actionText && !isGroundedInActionText(phrase, actionText, isCjk)) return;
  return count;
}

export const parseQuantity = verifiedQuantity;
