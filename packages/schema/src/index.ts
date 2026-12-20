export {
  DEPARTMENT_CODES,
  DEPARTMENT_FAMILIES,
  DEPARTMENTS,
  getDepartmentMeta,
  getDepartmentsByFamily,
  isDepartmentCode,
} from './departments.js';

export {
  DEPT_TO_FDX_CATEGORY,
  FDX_CATEGORY_TO_DEPT,
  FDX_XML_LIMITS,
  mapFdxCategoryNameToDepartment,
  type FdxCategoryMappingResult,
} from './fdx-tags.js';

export {
  BREAKDOWN_DOCUMENT_SCHEMA,
  DOOD_SCHEMA,
  OSBS_SCHEMAS,
  STRIPBOARD_SCHEMA,
} from './schemas.js';

export {
  ACTIVE_DOOD_DAY_CODES,
  DOOD_CODE_META,
  DOOD_DAY_CODES,
  isActiveDoodDayCode,
  isDoodDayCode,
  isStripType,
  OPTIMIZE_STRATEGIES,
  resolveStripType,
  STRIP_META,
  STRIP_TYPES,
} from './stripboard.js';

export {
  OSBS_SCHEMA_VERSION,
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
  type StripboardBanner,
  type StripboardBannerKind,
  type StripboardDay,
  type StripboardDocument,
  type StripboardStrip,
  type StripColorMeta,
  type StripColorPalette,
  type StripType,
  type TimeOfDay,
  type TurnaroundAlert,
  type ValidationIssue,
  type ValidationResult,
} from './types.js';

export {
  validateBreakdownDocument,
  validateDood,
  validateStripboard,
} from './validate.js';
