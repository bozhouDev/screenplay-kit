import type {
  BreakdownDocument,
  DepartmentCode,
  ScriptBlock,
} from '@screenplay-kit/schema';

export {
  ACTIVE_DOOD_DAY_CODES,
  DEPARTMENTS,
  DEPARTMENT_CODES,
  DEPARTMENT_FAMILIES,
  DEPT_TO_FDX_CATEGORY,
  DOOD_CODE_META,
  DOOD_DAY_CODES,
  FDX_CATEGORY_TO_DEPT,
  FDX_XML_LIMITS,
  OPTIMIZE_STRATEGIES,
  OSBS_SCHEMA_VERSION,
  STRIP_META,
  STRIP_TYPES,
  getDepartmentMeta,
  getDepartmentsByFamily,
  isActiveDoodDayCode,
  isDepartmentCode,
  isDoodDayCode,
  isStripType,
  mapFdxCategoryNameToDepartment,
  resolveStripType,
  type ActiveDoodDayCode,
  type BreakdownDocument,
  type BreakdownElement,
  type DayScheduleMetric,
  type DepartmentCode,
  type DepartmentFamily,
  type DepartmentFamilyMeta,
  type DepartmentMeta,
  type DisplayDayMeta,
  type DoodCodeMeta,
  type DoodDayCode,
  type DoodDayColumn,
  type DoodDocument,
  type DoodRow,
  type ElementSource,
  type FdxCategoryMappingResult,
  type FdxTagOccurrence,
  type IntExt,
  type OptimizeStrategy,
  type PdfCleanupStats,
  type ScheduleImpact,
  type ScheduleWarning,
  type ScriptBlock,
  type ScriptBlockType,
  type ScriptFormat,
  type ScriptScene,
  type ShootReport,
  type ShootTypeKey,
  type StripColorMeta,
  type StripColorPalette,
  type StripType,
  type StripboardBanner,
  type StripboardBannerKind,
  type StripboardDay,
  type StripboardDocument,
  type StripboardStrip,
  type TimeOfDay,
  type TurnaroundAlert,
} from '@screenplay-kit/schema';

export const MAX_SCREENPLAY_PAGES = 200;
export const MAX_SCREENPLAY_EIGHTHS = MAX_SCREENPLAY_PAGES * 8;
export const MAX_PDF_PHYSICAL_PAGES = 200;

export class ScreenplayLimitError extends Error {
  readonly code = 'SCRIPT_TOO_LARGE' as const;
  readonly status = 413 as const;

  constructor(
    message: string,
    readonly details?: { maxBytes?: number; physicalPages?: number }
  ) {
    super(message);
    this.name = 'ScreenplayLimitError';
  }
}

/**
 * Extended parsed screenplay document produced by `@screenplay-kit/core`.
 * Fully compatible with OSBS v1.0 `BreakdownDocument` and validates via `validateBreakdownDocument`.
 */
export interface ParsedScript extends BreakdownDocument {
  fileName: string;
  shootType: NonNullable<BreakdownDocument['shootType']>;
  stripboardDays: NonNullable<BreakdownDocument['stripboardDays']>;
  parseDurationMs: number;
  /** Uncapped block-based eighths estimate independent of FDX `<SceneProperties Length>` metadata */
  estimatedTotalEighths?: number;
  /** True when a non-standard PDF lacked standard scene headings and fell back to synthetic chunking */
  usedNonStandardPdfFallback?: boolean;
  /** True when heuristics detect a two-column VIDEO | AUDIO commercial script */
  looksLikeTwoColumnAv?: boolean;
  /** Optional pre-scene opening blocks (e.g., FADE IN:, cold title cards) captured for FDX roundtrip */
  fdxOpening?: ScriptBlock[];
  /** Non-fatal deterministic indicator for whether stripboard has been manually modified */
  scheduleCustomized?: boolean;
}

export interface DuplicateElementGroup {
  code: DepartmentCode;
  canonicalName: string;
  variants: Array<{
    name: string;
    sceneCount: number;
    sceneNumbers: number[];
  }>;
}

export interface FormattedLine {
  type:
    | 'slugline'
    | 'action'
    | 'character'
    | 'parenthetical'
    | 'dialogue'
    | 'transition';
  text: string;
  /** Optional production scene number label (e.g. "1A", "2B", "U1") preserved when numbering is enabled */
  sceneNumberLabel?: string;
}
