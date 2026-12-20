export const OSBS_SCHEMA_VERSION = '1.0.0' as const;

export type DepartmentFamily =
  | 'PEOPLE'
  | 'OBJECTS'
  | 'LOOK'
  | 'FX'
  | 'PLACE_GEAR';

export type DepartmentCode =
  | 'CA' // Cast
  | 'BG' // Background / Extras
  | 'ST' // Stunts
  | 'PR' // Props
  | 'SD' // Set Dressing
  | 'VH' // Vehicles
  | 'WP' // Weapons
  | 'WD' // Wardrobe
  | 'HM' // Hair & Makeup
  | 'SX' // SFX (Practical)
  | 'VX' // VFX (Visual Effects)
  | 'SM' // Sound & Music
  | 'LO' // Locations
  | 'AN' // Animals
  | 'EQ'; // Special Equipment

export interface DepartmentMeta {
  code: DepartmentCode;
  name: string;
  nameZh: string;
  plainName: string;
  plainNameZh: string;
  family: DepartmentFamily;
  familyLabel: string;
  familyLabelZh: string;
  /** Dark UI pill accent */
  darkHex: string;
  darkBg: string;
  darkBorder: string;
  /** Printable white-paper underline & sheet header accent */
  paperHex: string;
}

export interface DepartmentFamilyMeta {
  id: DepartmentFamily;
  label: string;
  labelZh: string;
  codes: readonly DepartmentCode[];
}

export type IntExt = 'INT' | 'EXT' | 'INT/EXT';

export type TimeOfDay = 'DAY' | 'NIGHT' | 'DAWN' | 'DUSK';

export type StripType = 'int-day' | 'ext-day' | 'int-night' | 'ext-night';

export type StripColorPalette = 'osbs' | 'mms';

export interface StripColorMeta {
  type: StripType;
  /** Standard OSBS 4-color strip hex */
  bg: string;
  /** Movie Magic Scheduling (MMS) classic color hex (swaps blue/green for nights) */
  mmsBg: string;
  ink: string;
  proLabel: string;
  plainLabel: string;
  plainLabelZh: string;
  shortCode: 'ID' | 'ED' | 'IN' | 'EN';
}

export type ScriptFormat = 'fdx' | 'fountain' | 'pdf' | 'txt';

export type ShootTypeKey =
  | 'short'
  | 'commercial'
  | 'mv'
  | 'vertical'
  | 'feature';

export type OptimizeStrategy =
  | 'fewest_moves'
  | 'cast_friendly'
  | 'daylight_first';

export type ScriptBlockType =
  | 'action'
  | 'character'
  | 'parenthetical'
  | 'dialogue'
  | 'transition';

export interface ScriptBlock {
  type: ScriptBlockType;
  text: string;
}

export interface FdxTagOccurrence {
  blockIndex: number;
  start: number;
  end: number;
  tagNumber: string;
  defId: string;
  /** Short hash of normalized block text so round-trip export only reuses offsets when unchanged */
  textChecksum: string;
}

export type ElementSource = 'rule' | 'manual' | 'fdx_import' | 'external';

export interface BreakdownElement {
  id: string;
  code: DepartmentCode;
  name: string;
  verbatimText?: string;
  reason?: string;
  source: ElementSource;
  quantity?: number;
  linkedCast?: string;
  notes?: string;
  fdxTagOccurrences?: FdxTagOccurrence[];
}

export interface ScriptScene {
  sceneNumber: number;
  /** Original alphanumeric scene number label from FDX or production script (e.g. "1A", "12B") */
  sceneNumberLabel?: string;
  slugline: string;
  intExt: IntExt;
  location: string;
  /** Primary/master location extracted from compound headings (e.g. "HOSPITAL" from "HOSPITAL - LOBBY") */
  primaryLocation?: string;
  timeOfDay: TimeOfDay;
  stripType: StripType;
  scriptDay?: string;
  startPage: number;
  /** Duration in Hollywood 1/8ths of a page (minimum 1) */
  eighths: number;
  synopsis?: string;
  speakingCast: string[];
  blocks: ScriptBlock[];
  rawText?: string;
  /** 0–100 deterministic production complexity score */
  complexityScore?: number;
  complexityTags?: string[];
  elements: BreakdownElement[];
}

export type StripboardBannerKind = 'move' | 'meal' | 'dayoff' | 'note';

export interface StripboardBanner {
  id: string;
  dayNumber: number;
  /** Insertion position inside the day's strip list (0 = top of day) */
  afterIndex: number;
  label: string;
  kind: StripboardBannerKind;
}

export interface StripboardDay {
  dayNumber: number;
  label: string;
  sceneNumbers: number[];
}

export interface StripboardStrip {
  sceneNumber: number;
  sceneNumberLabel?: string;
  slugline: string;
  stripType: StripType;
  eighths: number;
  location: string;
  primaryLocation?: string;
  castIds?: number[];
}

export interface TurnaroundAlert {
  fromDay: number;
  toDay: number;
  displayFromDay?: number;
  displayToDay?: number;
  message: string;
}

export interface DayScheduleMetric {
  dayNumber: number;
  displayDayNumber?: number;
  sceneCount: number;
  totalEighths: number;
  overloaded: boolean;
  companyMoves: number;
  hasNight: boolean;
  hasDay: boolean;
  hasExt: boolean;
  hasIntCover: boolean;
}

export interface ScheduleWarning {
  sceneNumber: number;
  dayNumber: number;
  kind?: 'minor_night' | 'turnaround' | 'overload' | 'weather_cover';
  message: string;
}

export interface StripboardDocument {
  schemaVersion?: typeof OSBS_SCHEMA_VERSION;
  title?: string;
  strategy: OptimizeStrategy;
  colorPalette?: StripColorPalette;
  days: StripboardDay[];
  strips?: StripboardStrip[];
  banners?: StripboardBanner[];
  totalCompanyMoves?: number;
  turnaroundAlerts?: TurnaroundAlert[];
  dayMetrics?: DayScheduleMetric[];
  warnings?: ScheduleWarning[];
}

export type ActiveDoodDayCode = 'SW' | 'W' | 'H' | 'WF' | 'SWF' | '';
export type DoodDayCode = ActiveDoodDayCode | 'OFF';

export interface DoodCodeMeta {
  code: Exclude<DoodDayCode, ''>;
  name: string;
  nameZh: string;
  description: string;
  descriptionZh: string;
}

export interface DoodDayColumn {
  displayDay: number;
  activeDay: number | null;
  isOffDay: boolean;
  label: string;
}

export interface DisplayDayMeta {
  displayDay: number;
  activeDay: number | null;
  isOffDay: boolean;
  sceneCount: number;
}

export interface DoodRow {
  castId: number;
  character: string;
  sceneNumbers: number[];
  /** Production-facing scene number labels aligned 1:1 with `sceneNumbers` */
  sceneLabels?: string[];
  /** Indexed by active shoot dayNumber (1..totalDays) */
  dayCodes: Record<number, ActiveDoodDayCode>;
  /** Indexed by displayDay - 1 (0..displayDayCount - 1), aligned 1:1 with dayColumns */
  displayStatuses: DoodDayCode[];
  /** Indexed by displayDay (1..displayDayCount) */
  displayDayCodes: Record<number, DoodDayCode>;
  workDays: number;
  holdDays: number;
  totalDays: number;
}

export interface DoodDocument {
  schemaVersion?: typeof OSBS_SCHEMA_VERSION;
  title?: string;
  totalDays: number;
  displayDayCount: number;
  dayColumns: DoodDayColumn[];
  rows: DoodRow[];
  totalCastWorkDays?: number;
  totalHoldDays?: number;
}

export interface PdfCleanupStats {
  removedHeaders: number;
  removedPageNumbers: number;
  removedRevisionMarks: number;
  pageCount?: number;
}

export interface ShootReport {
  title: string;
  estimatedDaysMin: number;
  estimatedDaysMax: number;
  pagesPerDay: number;
  totalPagesFormatted: string;
  estimatedRuntimeMinutes: number;
  sceneCount: number;
  nightScenes: number;
  nightPct: number;
  dayScenes?: number;
  dayPct?: number;
  extScenes: number;
  extPct: number;
  intScenes?: number;
  intPct?: number;
  uniqueLocations: number;
  topLocations?: Array<{
    name: string;
    primaryLocation: string;
    sceneCount: number;
    totalEighths: number;
  }>;
  scriptOrderMoves: number;
  optimizedMoves: number;
  movesSaved: number;
  busiestCast: Array<{
    name: string;
    sceneCount: number;
    castId?: number;
    isMinorHint?: boolean;
  }>;
  toughestScenes: Array<{
    sceneNumber: number;
    sceneNumberLabel?: string;
    location: string;
    tags: string[];
    complexityScore: number;
  }>;
}

export interface ScheduleImpact {
  totalDays: number;
  displayDayCount: number;
  activeToDisplayDay: number[];
  displayDaysMeta: DisplayDayMeta[];
  dayColumns: DoodDayColumn[];
  totalCompanyMoves: number;
  totalCastWorkDays: number;
  totalHoldDays: number;
  turnaroundAlerts: TurnaroundAlert[];
  dayMetrics: DayScheduleMetric[];
  castIdMap: Record<string, number>;
  warnings: ScheduleWarning[];
  dood: DoodRow[];
}

export interface BreakdownDocument {
  schemaVersion?: typeof OSBS_SCHEMA_VERSION;
  title: string;
  author?: string;
  fileName?: string;
  format: ScriptFormat;
  shootType?: ShootTypeKey;
  totalEighths: number;
  scenes: ScriptScene[];
  stripboardDays?: StripboardDay[];
  scheduleStrategy?: OptimizeStrategy;
  banners?: StripboardBanner[];
  castOrder?: string[];
  characterAgeHints?: Record<string, number>;
  omittedSceneNumbers?: string[];
  parseWarnings?: string[];
  pdfCleanupStats?: PdfCleanupStats;
  parseDurationMs?: number;
}

export interface ValidationIssue {
  path: string;
  message: string;
  code: string;
}

export type ValidationResult<T> =
  | { valid: true; data: T; errors: [] }
  | { valid: false; errors: ValidationIssue[] };
