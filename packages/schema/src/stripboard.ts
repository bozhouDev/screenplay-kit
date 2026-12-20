import type {
  ActiveDoodDayCode,
  DoodCodeMeta,
  DoodDayCode,
  IntExt,
  OptimizeStrategy,
  StripColorMeta,
  StripType,
  TimeOfDay,
} from './types.js';

export const STRIP_TYPES = [
  'int-day',
  'ext-day',
  'int-night',
  'ext-night',
] as const satisfies readonly StripType[];

const STRIP_TYPE_SET = new Set<string>(STRIP_TYPES);

/**
 * 4-color Hollywood Stripboard standard (Day/Night x INT/EXT) with both OSBS standard colors
 * and Movie Magic Scheduling (MMS) classic color codes.
 */
export const STRIP_META: Record<StripType, StripColorMeta> = {
  'int-day': {
    type: 'int-day',
    bg: '#EDEDE8',
    mmsBg: '#EDEDE8',
    ink: '#141518',
    proLabel: 'INT / DAY',
    plainLabel: 'Indoors · Daytime',
    plainLabelZh: '内景 · 日',
    shortCode: 'ID',
  },
  'ext-day': {
    type: 'ext-day',
    bg: '#F3DC6B',
    mmsBg: '#F3DC6B',
    ink: '#141518',
    proLabel: 'EXT / DAY',
    plainLabel: 'Outdoors · Daytime',
    plainLabelZh: '外景 · 日',
    shortCode: 'ED',
  },
  'int-night': {
    type: 'int-night',
    bg: '#86A8F0',
    mmsBg: '#74CF9C',
    ink: '#141518',
    proLabel: 'INT / NIGHT',
    plainLabel: 'Indoors · Night',
    plainLabelZh: '内景 · 夜',
    shortCode: 'IN',
  },
  'ext-night': {
    type: 'ext-night',
    bg: '#74CF9C',
    mmsBg: '#86A8F0',
    ink: '#141518',
    proLabel: 'EXT / NIGHT',
    plainLabel: 'Outdoors · Night',
    plainLabelZh: '外景 · 夜',
    shortCode: 'EN',
  },
};

export const OPTIMIZE_STRATEGIES = [
  'fewest_moves',
  'cast_friendly',
  'daylight_first',
] as const satisfies readonly OptimizeStrategy[];

export const ACTIVE_DOOD_DAY_CODES = [
  'SW',
  'W',
  'H',
  'WF',
  'SWF',
  '',
] as const satisfies readonly ActiveDoodDayCode[];

export const DOOD_DAY_CODES = [
  'SW',
  'W',
  'H',
  'WF',
  'SWF',
  'OFF',
  '',
] as const satisfies readonly DoodDayCode[];

const DOOD_DAY_CODE_SET = new Set<string>(DOOD_DAY_CODES);
const ACTIVE_DOOD_DAY_CODE_SET = new Set<string>(ACTIVE_DOOD_DAY_CODES);

export const DOOD_CODE_META: Record<Exclude<DoodDayCode, ''>, DoodCodeMeta> = {
  SW: {
    code: 'SW',
    name: 'Start / Work',
    nameZh: '进组开拍日',
    description: 'First shooting day for this cast member (followed by more work days).',
    descriptionZh: '该演员的首个拍摄日（后续仍有戏份）。',
  },
  W: {
    code: 'W',
    name: 'Work',
    nameZh: '拍摄日',
    description: 'Active shooting day between Start and Finish.',
    descriptionZh: '首尾拍摄日之间的正常拍摄日。',
  },
  H: {
    code: 'H',
    name: 'Hold',
    nameZh: '待命日（Hold）',
    description: 'Non-working day falling between a cast member’s first and last shooting day.',
    descriptionZh: '演员首拍与杀青之间未安排拍摄但需留档的待命日。',
  },
  WF: {
    code: 'WF',
    name: 'Work / Finish',
    nameZh: '杀青日',
    description: 'Final shooting day for this cast member (started on an earlier day).',
    descriptionZh: '该演员的最后一个拍摄日（非单日完成）。',
  },
  SWF: {
    code: 'SWF',
    name: 'Start / Work / Finish',
    nameZh: '单日进组并杀青',
    description: 'Cast member starts and finishes all scenes on a single shooting day.',
    descriptionZh: '该演员全部戏份在单日内完成进组与杀青。',
  },
  OFF: {
    code: 'OFF',
    name: 'Day Off',
    nameZh: '剧组休息日',
    description: 'Preserved non-shooting schedule day (rest day / turnaround buffer).',
    descriptionZh: '排期中保留的剧组休息日或倒时差缓冲日。',
  },
};

export function isStripType(value: unknown): value is StripType {
  return typeof value === 'string' && STRIP_TYPE_SET.has(value);
}

export function isDoodDayCode(value: unknown): value is DoodDayCode {
  return typeof value === 'string' && DOOD_DAY_CODE_SET.has(value);
}

export function isActiveDoodDayCode(value: unknown): value is ActiveDoodDayCode {
  return typeof value === 'string' && ACTIVE_DOOD_DAY_CODE_SET.has(value);
}

/**
 * Resolves the canonical 4-color strip type from INT/EXT and Time of Day.
 * DAWN/DUSK default to DAY unless explicitly NIGHT; INT/EXT defaults to EXT for outdoor exposure planning.
 */
export function resolveStripType(intExt: IntExt, timeOfDay: TimeOfDay): StripType {
  const isNight = timeOfDay === 'NIGHT';
  const isExt = intExt === 'EXT' || intExt === 'INT/EXT';
  if (isExt && isNight) return 'ext-night';
  if (isExt && !isNight) return 'ext-day';
  if (!isExt && isNight) return 'int-night';
  return 'int-day';
}
