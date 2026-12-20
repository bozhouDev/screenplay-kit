// Types, constants, and OSBS schema re-exports
export * from './types.js';

// Hollywood 1/8th-page engine
export {
  LINES_PER_EIGHTH,
  LINES_PER_PAGE,
  calculateSceneEighths,
  estimateBlockLines,
  estimateScreenSeconds,
  formatDayEighths,
  formatEighths,
  formatEighthsWithUnit,
} from './eighths.js';

// Fountain emphasis normalization & span matching
export {
  findNormalizedSpan,
  stripFountainEmphasis,
  type NormalizedSpanMatch,
} from './fountain-match.js';

// EN & ZH exact quantity parser
export { parseQuantity, verifiedQuantity } from './quantity.js';

// Deterministic Story Days inference
export { estimateStoryDays } from './story-days.js';

// Safe bounded FDX XML scanner & <TagData> reader
export {
  attachFdxTagsToScenes,
  buildParagraphTextAndTagSpans,
  computeBlockTextChecksum,
  decodeFdxXmlEntities,
  hasForbiddenFdxXmlDeclaration,
  makeFdxTagBaselineKey,
  scanFdxDocumentBounded,
  syncFdxImportTagsOnUnchangedScene,
  type BoundedFdxScanResult,
  type InlineBlockTagSpan,
  type ParsedFdxParagraph,
  type ParsedFdxTagCategory,
  type ParsedFdxTagDefinition,
  type ParsedFdxTagEntry,
  type ParsedFdxTextRun,
} from './fdx-tags.js';

// 4-color Stripboard, 3 scheduling strategies, Company Moves, Cast DOOD & 12h Turnaround
export {
  buildDoodDocument,
  buildOptimizedStripboard,
  buildSceneDisplayLabelMap,
  buildStripboardDocument,
  calculateScheduleImpact,
  chooseInitialScheduleStrategy,
  compareStripboardStrategies,
  computeCastIdMap,
  countCompanyMoves,
  extractCharacterAgeHintFromLabel,
  extractCharacterAgeHints,
  extractCharacterAgeHintsForScene,
  findDuplicateElementGroups,
  formatSceneDisplayLabel,
  formatSceneNumbersList,
  getPrimaryLocationKey,
  getSceneCastNames,
  isScheduleEffectivelyCustomized,
  normalizeCastName,
  normalizeLocKey,
  normalizeStripboardDays,
  normalizeStripboardDaysAndBanners,
  resolveActiveStripboardStrategy,
  sanitizeStripboardBanners,
  stripboardDaysMatchOrder,
  type InitialScheduleStrategyChoice,
  type NormalizedStripboardSchedule,
  type StripboardStrategyComparison,
  type StripboardStrategyMetrics,
  type UnnumberedSceneCollision,
} from './stripboard.js';

// Deterministic Shoot Report summary
export {
  buildShootReport,
  type ActiveScheduleMetrics,
  type RecommendedAlternativeStrategy,
  type ShootReportWithSchedule,
} from './shoot-report.js';

// Multi-format deterministic parser (.fdx, .fountain, .pdf, .txt)
export {
  CorruptedFdxError,
  CorruptedPdfError,
  PasswordProtectedPdfError,
  ScannedPdfError,
  UnsupportedFormatError,
  classifySlugline,
  cleanExtractedPdfPages,
  computeDeterministicRuleBaseline,
  extractPdfPagesFromBuffer,
  extractTextFromPdfBuffer,
  finalizeParsedScript,
  inferShootType,
  isRoundTrippableSceneNumberLabel,
  parseFdxText,
  parsePlainOrFountainText,
  parseScreenplay,
  parseUploadedScreenplay,
} from './parser.js';

// Formatters, converters (FDX <-> Fountain <-> Courier PDF), and formula-safe CSV exports
export {
  buildDoodCsv,
  buildFdxXmlFromLines,
  buildSceneSkeletonCsv,
  buildScreenplayPdfBuffer,
  buildStripboardCsv,
  buildTaggedFdxXml,
  convertScreenplay,
  csvEscape,
  formatRoughScript,
  sanitizePdfText,
  sanitizeSpreadsheetCell,
  scriptToFormattedLines,
  scriptToFountain,
  stripInvalidXmlChars,
  wrapText,
  xmlEscape,
  type ConvertScreenplayInput,
  type ConvertScreenplayResult,
  type ConvertTargetFormat,
} from './converters.js';
