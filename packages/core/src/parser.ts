import {
  type InlineBlockTagSpan,
  attachFdxTagsToScenes,
  buildParagraphTextAndTagSpans,
  hasForbiddenFdxXmlDeclaration,
  scanFdxDocumentBounded,
} from './fdx-tags.js';
import { estimateStoryDays } from './story-days.js';
import {
  buildSceneDisplayLabelMap,
  chooseInitialScheduleStrategy,
  extractCharacterAgeHints,
  extractCharacterAgeHintsForScene,
} from './stripboard.js';
import {
  MAX_PDF_PHYSICAL_PAGES,
  MAX_SCREENPLAY_PAGES,
  OSBS_SCHEMA_VERSION,
  ScreenplayLimitError,
  type BreakdownElement,
  type ParsedScript,
  type PdfCleanupStats,
  type ScriptBlock,
  type ScriptScene,
  type ShootTypeKey,
  type StripType,
} from './types.js';

export class ScannedPdfError extends Error {
  code = 'SCANNED_PDF' as const;
  status = 422;
  constructor(
    message = 'This PDF appears to be a scanned image without selectable text. Run OCR or export directly from Final Draft, Fade In, or Highland as a text-based PDF or .fdx file.'
  ) {
    super(message);
    this.name = 'ScannedPdfError';
  }
}

export class UnsupportedFormatError extends Error {
  code = 'UNSUPPORTED_FORMAT' as const;
  status = 415;
  detectedFormat?: string;
  constructor(message: string, detectedFormat?: string) {
    super(message);
    this.name = 'UnsupportedFormatError';
    if (detectedFormat) this.detectedFormat = detectedFormat;
  }
}

export class PasswordProtectedPdfError extends Error {
  code = 'ENCRYPTED_PDF' as const;
  status = 422;
  constructor(
    message = 'This PDF is password-protected. Save or print an unlocked copy without a password, then upload again.'
  ) {
    super(message);
    this.name = 'PasswordProtectedPdfError';
  }
}

export class CorruptedPdfError extends Error {
  code = 'CORRUPTED_PDF' as const;
  status = 422;
  constructor(
    message = 'This PDF appears corrupted or unreadable. Try re-exporting from Final Draft, Fade In, or your PDF viewer.'
  ) {
    super(message);
    this.name = 'CorruptedPdfError';
  }
}

export class CorruptedFdxError extends Error {
  code = 'CORRUPTED_FDX' as const;
  status = 422;
  constructor(
    message = 'This .fdx file appears truncated or corrupted and no complete scenes could be recovered. Re-export the script from Final Draft and upload again.'
  ) {
    super(message);
    this.name = 'CorruptedFdxError';
  }
}

const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  'fdx',
  'xml',
  'fountain',
  'spmd',
  'pdf',
  'txt',
]);

const OFFICE_EXTENSIONS = new Set(['docx', 'doc', 'rtf', 'pages', 'odt']);
const IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'heic',
  'tif',
  'tiff',
]);

const OFFICE_FORMAT_MESSAGE =
  "Word, RTF, and Pages files (.docx, .rtf, .pages) aren't parsed directly. Export as PDF from Word/Google Docs/Pages (or .fdx from Final Draft) and upload that file.";

const IMAGE_FORMAT_MESSAGE =
  "Image files can't be parsed directly. Export your script as a text-based PDF, .fdx, or .fountain file, or run OCR into a PDF first.";

// N33-E / N34-G: General production scene-number token matching ANY valid 1..64 char
// production label:
// - Alphanumeric/./- or slash label containing at least one digit (e.g. 1, 01, 1A, 2B,
//   A12, 12AB, A12B, U1, A/12, 12/A, PRODUCTION-12345A, 58/59/64-char IDs)
// - Single uppercase letter (e.g. A, B) as a scene heading prefix or OMITTED tag
// Plus optional disambiguation suffix " (2)".
// Excludes plain multi-letter words (no digit) and INT./EXT./EST./I/E.
const SCENE_NUM_TOKEN_SRC =
  '(?:(?:(?=[A-Z0-9./-]{0,63}\\d)[A-Z0-9](?:[A-Z0-9./-]{0,62}[A-Z0-9])?|[A-Z])(?:\\s*\\(\\d+\\))?)';

const ROUND_TRIPPABLE_SCENE_NUM_RE = new RegExp(
  `^${SCENE_NUM_TOKEN_SRC}$`,
  'i'
);

/**
 * Returns true iff `raw` can be stamped into a PDF scene heading and parsed back
 * losslessly by `parseUploadedScreenplay` (N34-G).
 */
export function isRoundTrippableSceneNumberLabel(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) return false;
  if (/^(?:I\/E|INT\/EXT|EXT\/INT)$/i.test(trimmed)) return false;
  return ROUND_TRIPPABLE_SCENE_NUM_RE.test(trimmed);
}

const SLUGLINE_RE = new RegExp(
  `^(?:${SCENE_NUM_TOKEN_SRC}[.、]?\\s+)?(INT\\.?\\/EXT\\.?|EXT\\.?\\/INT\\.?|I\\/E\\.?|INT\\.?|EXT\\.?|EST\\.?)(?:\\s+|-)(.+)$`,
  'i'
);

// Case-sensitive full-word INTERIOR/EXTERIOR heading support (separate from case-insensitive SLUGLINE_RE
// so ordinary prose like "Interior design..." never matches).
const FULL_WORD_SLUGLINE_RE = new RegExp(
  `^(?:${SCENE_NUM_TOKEN_SRC}[.、]?\\s+)?(INTERIOR\\/EXTERIOR|EXTERIOR\\/INTERIOR|INTERIOR|EXTERIOR)(?:\\s+|-)(.+)$`
);

// N36-E: Bare scene-heading opener where a long scene number forced line 1 to break right after INT./EXT.
// e.g. "PRODUCTION-000...000  INT." followed immediately by the location continuation on line 2.
const BARE_HEADING_OPENER_RE = new RegExp(
  `^(?:${SCENE_NUM_TOKEN_SRC}[.、]?\\s+)?(INT\\.?\\/EXT\\.?|EXT\\.?\\/INT\\.?|I\\/E\\.?|INT\\.?|EXT\\.?|EST\\.?)\\s*$`,
  'i'
);

const CJK_SLUGLINE_RE = new RegExp(
  `^(?:${SCENE_NUM_TOKEN_SRC}[.、\\s]+)?(内外景|外内景|内\\/外|外\\/内|内景|外景)[\\s.·、：:]+(.+)$`,
  'i'
);

const OMITTED_HEADING_RE = new RegExp(
  `^(?:(?:${SCENE_NUM_TOKEN_SRC}[.、]?\\s+)?(?:\\(\\s*)?(?:SCENE\\s+)?OMITTED(?:\\s*\\))?(?:\\s+${SCENE_NUM_TOKEN_SRC}\\.?\\*?)?|(?:INT\\.?|EXT\\.?|INT\\.?\\/EXT\\.?|EXT\\.?\\/INT\\.?|I\\/E\\.?|EST\\.?)\\s+(?:\\(\\s*)?(?:SCENE\\s+)?OMITTED(?:\\s*\\))?(?:\\s*[-–—]\\s*(?:DAY|NIGHT|DAWN|DUSK|OMITTED))?)$`,
  'i'
);

const LEADING_SCENE_NUM_RE = new RegExp(
  `^(${SCENE_NUM_TOKEN_SRC})[.、]?\\s+(?=.+)`,
  'i'
);
const TRAILING_SCENE_NUM_RE = new RegExp(
  `\\s+(${SCENE_NUM_TOKEN_SRC})\\.?(\\*?)$`,
  'i'
);

// Trailing time-of-day tokens ONLY (never matched inside location names like NIGHTCLUB or SUNSET BLVD)
const NIGHT_TOKEN_RE =
  /^(?:NIGHT|MIDNIGHT|LATE\s+NIGHT|EVENING|PRE-?DAWN|AFTER\s+DARK|NIGHTTIME)(?:\b.*)?$/i;
const DAWN_TOKEN_RE = /^(?:DAWN|SUNRISE|EARLY\s+MORNING|DAYBREAK)(?:\b.*)?$/i;
const DUSK_TOKEN_RE =
  /^(?:DUSK|SUNSET|MAGIC\s+HOUR|TWILIGHT|GOLDEN\s+HOUR)(?:\b.*)?$/i;
const DAY_TOKEN_RE =
  /^(?:DAY|MORNING|AFTERNOON|NOON|MIDDAY|DAYTIME|LATE\s+MORNING|LATE\s+AFTERNOON)(?:\b.*)?$/i;
const CONTINUITY_TOKEN_RE =
  /^(?:CONTINUOUS|CONTINUED|CONT\.?|CONT['’]?D|LATER|(?:A\s+)?MOMENTS?\s+LATER|SECONDS?\s+LATER|MINUTES?\s+LATER|HOURS?\s+LATER|SAME|SAME\s+TIME|FLASHBACK|DREAM|PRESENT|INTERCUT)(?:\b.*)?$/i;

const CJK_NIGHT_TOKEN_RE = /^(?:夜|夜晚|深夜|午夜|晚|晚上|夜里)(?:[\s（(].*)?$/;
const CJK_DAWN_TOKEN_RE = /^(?:黎明|清晨|拂晓|破晓|晨)(?:[\s（(].*)?$/;
const CJK_DUSK_TOKEN_RE = /^(?:黄昏|傍晚|日落|薄暮|暮)(?:[\s（(].*)?$/;
const CJK_DAY_TOKEN_RE =
  /^(?:日|白天|日间|上午|中午|下午|早|早晨)(?:[\s（(].*)?$/;
const CJK_CONTINUITY_TOKEN_RE =
  /^(?:连|续|连续|接上|同前|紧接|同时)(?:[\s（(].*)?$/;

const TRANSITION_RE =
  /^(?:FADE IN:?|FADE OUT\.?|FADE TO BLACK\.?|FADE TO WHITE\.?|CUT TO:?|CUT TO BLACK\.?|SMASH TO:?|SMASH CUT TO:?|DISSOLVE TO:?|MATCH CUT TO:?|JUMP CUT TO:?|TIME CUT:?|INTERCUT:?|BACK TO:?|BACK TO SCENE|END OF ACT.*|THE END|FREEZE FRAME|PRE-LAP:?|[A-Z0-9\s'-]{1,28}\s+TO:)$/i;

const NON_CHARACTER_CAPS_RE =
  /^(?:FADE TO BLACK\.?|CUT TO BLACK\.?|SMASH TO:?|FREEZE FRAME|PRE-LAP:?|TEASER|COLD OPEN|PROLOGUE|EPILOGUE|TAG|ACT\s+(?:ONE|TWO|THREE|FOUR|FIVE|SIX|\d+|[IVX]+)|END OF\s+(?:ACT|TEASER|PART|EPISODE|PILOT).*|PART\s+(?:ONE|TWO|THREE|FOUR|\d+|[IVX]+)|TITLE(?:\s+CARD)?(?::.*|\s+.*)?|CHYRON(?::.*|\s+.*)?|SUPERIMPOSE.*|SUPER(?::.*|\s+.*)?|ON SCREEN.*|TEXT ON SCREEN.*|CARD:?.*|OMITTED|SCENE OMITTED|CONTINUED(?:\s*\(?\d+\)?)?|CONTINUOUS|LATER|LATER\s+(?:THAT|THE|ON|IN|AT)\s+.*|EARLIER\s+(?:THAT|THE|ON|IN|AT)\s+.*|SHORTLY\s+(?:AFTER|BEFORE|THEREAFTER).*|MOMENTS LATER|SECONDS LATER|MINUTES LATER|HOURS LATER|DAYS LATER|WEEKS LATER|MONTHS LATER|YEARS LATER|THAT\s+(?:DAY|MORNING|AFTERNOON|EVENING|NIGHT|DAWN|DUSK)|THE\s+(?:NEXT|FOLLOWING|SAME)\s+(?:DAY|MORNING|AFTERNOON|EVENING|NIGHT|DAWN|DUSK|WEEK|MONTH|YEAR)|NEXT\s+(?:DAY|MORNING|AFTERNOON|EVENING|NIGHT|DAWN|DUSK)|SAME TIME|AT THAT MOMENT|JUST THEN|TIME PASSES|SUDDENLY|MEANWHILE|ELSEWHERE|SILENCE|TOTAL SILENCE|DEAD SILENCE|DARKNESS|PITCH BLACK|BLACKNESS|BLACKOUT|LIGHTS OUT|POWER OUT|BEAT|A BEAT|PAUSE|BACK TO PRESENT|PRESENT DAY|FLASHBACK|END FLASHBACK|FLASH FORWARD|END FLASH FORWARD|DREAM SEQUENCE|END DREAM|MONTAGE|END MONTAGE|SERIES OF SHOTS|END SERIES OF SHOTS|INTERCUT(?:\s+WITH)?|END INTERCUT|SOUND OF\s+.*|MUSIC\s+(?:CUE|UP|OUT|SWELLS|FADES).*|(?:[A-Z0-9-]+\s+){1,3}(?:LATER|AGO|EARLIER))$/i;

// N36-C: Person honorifics/ranks/titles that legitimately precede a surname (e.g. "MR. BURNS", "DR. CROSS")
const CHARACTER_HONORIFIC_RE =
  /^(?:MR\.?|MRS\.?|MS\.?|MISS|DR\.?|PROF\.?|CAPT\.?|CAPTAIN|LT\.?|LIEUTENANT|SGT\.?|SERGEANT|CPL\.?|CORPORAL|DET\.?|DETECTIVE|INSP\.?|INSPECTOR|OFFICER|AGENT|CHIEF|COMM\.?|COMMANDER|GEN\.?|GENERAL|COL\.?|COLONEL|MAJ\.?|MAJOR|PVT\.?|PRIVATE|MAYOR|SENATOR|JUDGE|FATHER|SISTER|BROTHER|PASTOR|REV\.?|UNCLE|AUNT|GRANDPA|GRANDMA|KING|QUEEN|PRINCE|PRINCESS|LORD|LADY|SIR|MADAM|BOSS|COACH|NURSE|DOCTOR|WARDEN|SHERIFF|DEPUTY|MARSHAL|CORONER|LAWYER|ATTORNEY|MINISTER|AMBASSADOR|PRESIDENT|GOVERNOR|DIRECTOR|PRODUCER|YOUNG|OLD|LITTLE|BIG)$/;

// N37-D: Explicit impersonal/environmental/transition subjects that may pair with an action verb
// or transition tail in a 2-word ALL-CAPS action line (e.g. "THUNDER RUMBLES", "EVERYONE RUNS",
// "LIGHTS OUT", "CROWD CHEERS", "RAIN POURS", "GLASS SHATTERS", "SIRENS WAIL", "SILENCE FALLS").
// Human first names (e.g. "JOHN BURNS", "KATE SPARKS", "JANE FALLS") are NEVER in this set.
const IMPERSONAL_TWO_WORD_SUBJECT_SET = new Set([
  'THUNDER',
  'LIGHTNING',
  'RAIN',
  'WIND',
  'STORM',
  'SMOKE',
  'FIRE',
  'FLAMES',
  'WATER',
  'GLASS',
  'LIGHTS',
  'DOORS',
  'WINDOWS',
  'TIRES',
  'BRAKES',
  'SIRENS',
  'ENGINES',
  'ALARM',
  'ALARMS',
  'GUNSHOTS',
  'FOOTSTEPS',
  'SHADOWS',
  'SILENCE',
  'DARKNESS',
  'TIME',
  'EVERYONE',
  'EVERYBODY',
  'SOMEONE',
  'SOMEBODY',
  'NOBODY',
  'NOTHING',
  'EVERYTHING',
  'CROWD',
  'MUSIC',
  'STATIC',
  'BELLS',
  'HORNS',
  'PHONES',
  'CHAOS',
  'PANIC',
  'FADE',
  'CUT',
  'SMASH',
  'MATCH',
  'DISSOLVE',
  'BACK',
  'NEXT',
  'THAT',
  'HOURS',
  'MOMENTS',
  'MINUTES',
  'DAYS',
  'YEARS',
  'WE',
  'THEY',
  'IT',
]);

const TWO_WORD_TRANSITION_TAIL_SET = new Set([
  'OUT',
  'OFF',
  'DOWN',
  'UP',
  'OVER',
  'IN',
  'ON',
  'LATER',
  'EARLIER',
  'AGO',
  'BLACK',
  'WHITE',
  'TO',
]);

// N36-C / N37-D: Non-name sentence subjects in 3-5 word ALL-CAPS action lines
const ACTION_CLAUSE_SUBJECT_SET = new Set([
  ...IMPERSONAL_TWO_WORD_SUBJECT_SET,
  'THE',
  'A',
  'AN',
  'THERE',
  'HERE',
  'MORNING',
  'EVENING',
  'NIGHT',
  'DAY',
  'DAWN',
  'DUSK',
  'SUNLIGHT',
  'MOONLIGHT',
  'BLOOD',
  'HEADLIGHTS',
  'EXPLOSION',
  'SCREAMS',
]);

// N36-C / N37-D: Finite/present-tense screenplay action verbs used ONLY with impersonal subjects,
// article-headed 3-word clauses ("THE CROWD CHEERS", "THE CROWD APPLAUDS", "THE GUN FIRES"),
// or 4-5 word action clauses ("MORNING LIGHT FLOODS THE ROOM") — NEVER against 2-word person names!
const ACTION_CLAUSE_VERB_SET = new Set([
  'FLOODS',
  'FLOOD',
  'FLOODING',
  'FIRES',
  'FIRE',
  'FIRING',
  'RUNS',
  'RUN',
  'RUNNING',
  'STOPS',
  'STOP',
  'OPENS',
  'OPEN',
  'CLOSES',
  'CLOSE',
  'SHUTS',
  'SLAMS',
  'SLAM',
  'SHATTERS',
  'SHATTER',
  'EXPLODES',
  'EXPLODE',
  'ERUPTS',
  'ERUPT',
  'BURSTS',
  'CRASHES',
  'CRASH',
  'SCREECHES',
  'SCREECH',
  'RACES',
  'POURS',
  'POUR',
  'POURING',
  'FALLS',
  'FALL',
  'FALLING',
  'DROPS',
  'DROP',
  'RISES',
  'RISE',
  'FADES',
  'FADE',
  'FLASHES',
  'FLASH',
  'FLASHING',
  'FLICKERS',
  'FLICKER',
  'SHAKES',
  'SHAKE',
  'SHAKING',
  'TREMBLES',
  'TREMBLE',
  'ECHOES',
  'ECHO',
  'RINGS',
  'RING',
  'RINGING',
  'BEEPS',
  'BUZZES',
  'HUMS',
  'ROARS',
  'ROAR',
  'HOWLS',
  'HOWL',
  'WAILS',
  'WAIL',
  'BLARES',
  'BLARE',
  'RUMBLES',
  'RUMBLE',
  'CHEERS',
  'CHEER',
  'APPLAUDS',
  'APPLAUD',
  'CRACKS',
  'SPLITS',
  'BREAKS',
  'BREAK',
  'BURNS',
  'BURN',
  'BURNING',
  'SMOKES',
  'BLEEDS',
  'DIES',
  'COLLAPSES',
  'COLLAPSE',
  'VANISHES',
  'DISAPPEARS',
  'APPEARS',
  'EMERGES',
  'ENTERS',
  'EXITS',
  'WALKS',
  'STEPS',
  'TURNS',
  'LOOKS',
  'STARES',
  'WATCHES',
  'LISTENS',
  'GRABS',
  'SEIZES',
  'PULLS',
  'PUSHES',
  'SHOVES',
  'THROWS',
  'HURLS',
  'HITS',
  'STRIKES',
  'KICKS',
  'PUNCHES',
  'SHOOTS',
  'STABS',
  'SLASHES',
  'SCREAMS',
  'SCREAM',
  'SCREAMING',
  'SHOUTS',
  'YELLS',
  'WHISPERS',
  'LAUGHS',
  'CRIES',
  'WEEPS',
  'GASPS',
  'GASP',
  'COUGHS',
  'CHOKES',
  'SWERVES',
  'SKIDS',
  'SPINS',
  'FLIPS',
  'ROLLS',
  'ROLL',
  'SLIDES',
  'DRIFTS',
  'FLOATS',
  'SINKS',
  'FLIES',
  'SOARS',
  'CLIMBS',
  'JUMPS',
  'LEAPS',
  'DIVES',
  'CRAWLS',
  'CREEPS',
  'CHARGES',
  'RUSHES',
  'HURRIES',
  'FLEES',
  'ESCAPES',
  'FREEZES',
  'HALTS',
  'WAITS',
  'MOVES',
  'SHIFTS',
  'SPREADS',
  'FILLS',
  'COVERS',
  'SWALLOWS',
  'ENGULFS',
  'BLINDS',
  'ILLUMINATES',
  'SHINES',
  'GLOWS',
  'GLEAMS',
  'SPARKS',
  'IGNITES',
  'DETONATES',
  'COLLIDES',
  'SMASHES',
  'TEARS',
  'RIPS',
  'CUTS',
  'SLICES',
  'PIERCES',
  'REVEALS',
  'SHOWS',
  'BEGINS',
  'BEGIN',
  'STARTS',
  'START',
  'ENDS',
  'END',
  'CONTINUES',
  'RESUMES',
  'PASSES',
  'PASS',
  'TICKS',
  'CROSSES',
  'SURGES',
  'SURGE',
  'SWEEPS',
  'SWEEP',
  'SWEEPING',
  'SWELLS',
  'DIMS',
  'GROANS',
  'CREAKS',
  'BANGS',
  'BOOMS',
  'THUDS',
  'POUNDS',
  'DRIPS',
  'CLICKS',
  'SNAPS',
  'POPS',
  'HISSES',
  'WHINES',
  'GROWLS',
  'APPROACHES',
  'APPROACHING',
  'RIDE',
  'RIDES',
  'DRIVES',
  'GOES',
  'COMES',
  'BECOMES',
  'REMAINS',
  'IS',
  'ARE',
  'WAS',
  'WERE',
  'HAS',
  'HAVE',
]);

// N37-C: Shouted ALL-CAPS dialogue exclamations that must NEVER break an active speaker's turn
const SHOUTED_DIALOGUE_EXCLAMATIONS = new Set([
  'RUN NOW',
  'FREEZE',
  'STOP',
  'WAIT',
  'GO',
  'HELP',
  'DUCK',
  'MOVE',
  'DROP IT',
  'GET DOWN',
  'WATCH OUT',
  'LOOK OUT',
  'HOLD ON',
  'SHUT UP',
  'BACK OFF',
  'HURRY',
  'QUIET',
  'NO',
  'YES',
  'PLEASE',
  'NOW',
  'RUN',
  'FIRE',
  'JUMP',
  'HEY',
]);

function looksLikeAllCapsActionClause(
  stripped: string,
  hasExplicitCharacterExtension: boolean
): boolean {
  if (hasExplicitCharacterExtension) return false;
  if (/#\d+/.test(stripped)) return false;
  const tokens = stripped.split(/\s+/).filter(Boolean);
  if (tokens.length < 2) return false;

  const first = tokens[0];
  const normTok = (t: string) => t.replace(/[^A-Z]/g, '');

  // Protect honorific/rank + surname (e.g. "MR. BURNS", "DR. CROSS", "DET. SPARKS")
  if (tokens.length <= 3 && CHARACTER_HONORIFIC_RE.test(first)) {
    return false;
  }

  // Tier 1 (N37-D): 2-word uppercase lines — NEVER reject common actor surnames
  // (e.g. "JOHN BURNS", "KATE SPARKS", "JANE FALLS", "SARAH CROSS", "MARK CHASE").
  // Reject ONLY when word 1 is an explicit impersonal/environmental/transition word paired
  // with an action verb or transition tail (e.g. "THUNDER RUMBLES", "EVERYONE RUNS", "LIGHTS OUT").
  if (tokens.length === 2) {
    const second = normTok(tokens[1]);
    if (!IMPERSONAL_TWO_WORD_SUBJECT_SET.has(normTok(first))) {
      return false;
    }
    return (
      ACTION_CLAUSE_VERB_SET.has(second) ||
      TWO_WORD_TRANSITION_TAIL_SET.has(second)
    );
  }

  // Tier 2 (N37-D): 3-word uppercase lines
  if (tokens.length === 3) {
    const firstNorm = normTok(first);
    const lastNorm = normTok(tokens[2]);
    // Article-headed 3-word action clauses (e.g. "THE CROWD CHEERS", "THE CROWD APPLAUDS",
    // "THE GUN FIRES", "THE CAR STOPS", "THE ENGINE STARTS") while keeping "THE OLD MAN", "THE SECURITY GUARD"
    if (
      (firstNorm === 'THE' || firstNorm === 'A' || firstNorm === 'AN') &&
      ACTION_CLAUSE_VERB_SET.has(lastNorm)
    ) {
      return true;
    }
    // Impersonal 3-word clauses (e.g. "RAIN POURS DOWN", "ALARM BELLS RING", "WE RIDE OUT")
    if (
      IMPERSONAL_TWO_WORD_SUBJECT_SET.has(firstNorm) &&
      tokens.slice(1).some((tok) => ACTION_CLAUSE_VERB_SET.has(normTok(tok)))
    ) {
      return true;
    }
    return false;
  }

  // Tier 3 (4–5 word uppercase lines, e.g. "MORNING LIGHT FLOODS THE ROOM", "WE RIDE AT NIGHT")
  const tailTokens = tokens.slice(1);
  if (tailTokens.some((tok) => ACTION_CLAUSE_VERB_SET.has(normTok(tok)))) {
    return true;
  }
  if (
    ACTION_CLAUSE_SUBJECT_SET.has(normTok(first)) &&
    tailTokens.some((tok) =>
      /^(?:THE|A|AN|IN|INTO|ON|ONTO|AT|OVER|UNDER|THROUGH|ACROSS|FROM|OUT|OFF|DOWN|UP)$/.test(
        tok
      )
    )
  ) {
    return true;
  }

  return false;
}

const CJK_NON_CHARACTER_RE =
  /^(?:片名|剧名|标题|编剧|作者|内景|外景|内外景|外内景|切至|黑屏|淡入|淡出|字幕|全剧终|剧终|完|闪回|闪回结束|蒙太奇|第一幕|第二幕|第三幕|第四幕|尾声|序幕|待续|接上|紧接)$/;

const ACTION_SHOT_RE =
  /^(?:CLOSE ON|ANGLE ON|WIDE ON|TIGHT ON|INSERT|POV|WE SEE|SUPER:|TITLE:|CHYRON:|ON SCREEN|MONTAGE|SERIES OF SHOTS|BEGIN MONTAGE|END MONTAGE|BACK TO)\b/i;

const COMPLEXITY_SIGNALS: Array<{
  tag: string;
  re: RegExp;
  weight: number;
  involvesMinor?: boolean;
}> = [
  {
    tag: 'minor',
    re: /(?<!\d)(?:[1-9]|1[0-7])(?!\d)\s*[-\s]?year[-\s]?old|\b(?:child|kid|toddler|baby|infant|minor|schoolchild)\b/i,
    weight: 26,
    involvesMinor: true,
  },
  {
    tag: 'weapon',
    re: /\b(gun|revolver|pistol|shotgun|rifle|firearm|blade|knife|sword|dagger|grenade|bomb|explosive)\b/i,
    weight: 22,
  },
  {
    tag: 'flame/pyro',
    re: /\b(flare|fire|flame|torch|molotov|explosion|burn|smoke|pyro|lighter|gasoline)\b/i,
    weight: 20,
  },
  {
    tag: 'rain/water',
    re: /\b(rain|storm|downpour|torrential|ocean|river|lake|pool|underwater|boat|trawler|flooded|wet)\b/i,
    weight: 18,
  },
  {
    tag: 'vehicle/stunt',
    re: /\b(car|truck|van|cruiser|motorcycle|screech|crash|chase|skid|helicopter|drone|stunt|fight|punch|fall|jump)\b/i,
    weight: 18,
  },
  {
    tag: 'crowd',
    re: /\b(crowd|officers|patrons|guests|protesters|extras|dozens|packed|commuters|audience)\b/i,
    weight: 14,
  },
  {
    tag: 'animal',
    re: /\b(dog|horse|wolf|bird|cat|snake|livestock)\b/i,
    weight: 12,
  },
];

function decodeXmlEntities(input: string): string {
  // Decode numeric & named entities BEFORE &amp; so "&amp;lt;" is never double-decoded to "<"
  return input
    .replace(/&#(\d+);/g, (_, num) => {
      const cp = Number(num);
      return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff
        ? String.fromCodePoint(cp)
        : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff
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

const PAREN_CHARACTER_EXT_RE =
  /\(\s*(?:V\.?O\.?|O\.?S\.?|O\.?C\.?|CONT['’]?D|CONT\.?|FILTERED|PRE-?LAP|ON\s+(?:PHONE|RADIO|SPEAKER|TV|T\.V\.|SCREEN|INTERCOM)|SUBTITLE|OVER\s+PHONE|画外音|旁白|电话|续)\s*\)/gi;

const CJK_PAREN_CHARACTER_EXT_RE = /（\s*(?:画外音|旁白|电话|续)\s*）/g;

const BRACKET_CHARACTER_EXT_RE =
  /\[\s*(?:V\.?O\.?|O\.?S\.?|O\.?C\.?|CONT['’]?D|CONT\.?|FILTERED|PRE-?LAP|ON\s+(?:PHONE|RADIO|SPEAKER|TV|T\.V\.|SCREEN|INTERCOM)|SUBTITLE|OVER\s+PHONE)\s*\]/gi;

const TRAILING_UNPAREN_CHARACTER_EXT_RE =
  /(?:\s+(?:V\.O\.|O\.S\.|O\.C\.|CONT['’]?D|CONTD|FILTERED))+$/i;

function stripCharacterCueExtensions(raw: string): {
  cleaned: string;
  hadExtension: boolean;
} {
  let working = raw.trim();
  let hadExtension = false;
  while (true) {
    const prev = working;
    const afterDelimited = working
      .replace(PAREN_CHARACTER_EXT_RE, ' ')
      .replace(CJK_PAREN_CHARACTER_EXT_RE, ' ')
      .replace(BRACKET_CHARACTER_EXT_RE, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (afterDelimited !== working) {
      hadExtension = true;
      working = afterDelimited;
    }
    const afterTrailing = working
      .replace(TRAILING_UNPAREN_CHARACTER_EXT_RE, '')
      .trim();
    if (afterTrailing !== working) {
      hadExtension = true;
      working = afterTrailing;
    }
    if (working === prev) break;
  }
  return { cleaned: working, hadExtension };
}

function normalizeCharacterName(raw: string): string {
  const { cleaned } = stripCharacterCueExtensions(raw);
  return cleaned
    .replace(/\([^)]*\)/g, '')
    .replace(/（[^）]*）/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/^\d+\.?\s*/, '')
    .replace(/[^\p{L}\p{N}'’#\-\s.]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(TRAILING_UNPAREN_CHARACTER_EXT_RE, '')
    .trim()
    .toUpperCase();
}

function classifyTimeToken(
  rawToken: string
): 'DAY' | 'NIGHT' | 'DAWN' | 'DUSK' | null {
  const token = rawToken
    .replace(/^\(|\)$/g, '')
    .replace(/^（|）$/g, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/（[^）]*）/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\*+$/g, '')
    .trim();
  if (!token) return null;
  if (/^(?:THE )?(?:NEXT|FOLLOWING) (?:NIGHT|EVENING)\b/i.test(token))
    return 'NIGHT';
  if (/^(?:THE )?(?:NEXT|FOLLOWING) (?:DAY|MORNING|AFTERNOON)\b/i.test(token))
    return 'DAY';
  if (/^(?:LATER\s+)?THAT\s+(?:NIGHT|EVENING)\b/i.test(token)) return 'NIGHT';
  if (/^(?:LATER\s+)?THAT\s+(?:DAY|MORNING|AFTERNOON)\b/i.test(token))
    return 'DAY';
  if (NIGHT_TOKEN_RE.test(token) || CJK_NIGHT_TOKEN_RE.test(token)) {
    return 'NIGHT';
  }
  if (DAWN_TOKEN_RE.test(token) || CJK_DAWN_TOKEN_RE.test(token)) return 'DAWN';
  if (DUSK_TOKEN_RE.test(token) || CJK_DUSK_TOKEN_RE.test(token)) return 'DUSK';
  if (DAY_TOKEN_RE.test(token) || CJK_DAY_TOKEN_RE.test(token)) return 'DAY';
  return null;
}

function isContinuityToken(rawToken: string): boolean {
  const token = rawToken
    .replace(/^\(|\)$/g, '')
    .replace(/^（|）$/g, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/（[^）]*）/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\*+$/g, '')
    .trim();
  if (!token) return false;
  return CONTINUITY_TOKEN_RE.test(token) || CJK_CONTINUITY_TOKEN_RE.test(token);
}

function isTimeOrContinuityToken(rawToken: string): boolean {
  return Boolean(classifyTimeToken(rawToken)) || isContinuityToken(rawToken);
}

function isAnySlugline(line: string): boolean {
  if (CJK_SLUGLINE_RE.test(line)) return true;
  if (SLUGLINE_RE.test(line)) {
    // Guard against lowercase English prose like "a est. 1990..." falsely matching a single-letter scene prefix
    if (/^[a-z][.、]?\s+est\./.test(line.trim())) return false;
    return true;
  }
  const trimmed = line.trim();
  if (
    trimmed.length <= 120 &&
    !/[.!?]$/.test(trimmed) &&
    FULL_WORD_SLUGLINE_RE.test(trimmed)
  ) {
    return true;
  }
  return false;
}

/**
 * Joins a wrapped scene-heading continuation onto `base`.
 * Preserves hyphenated and slash-separated tokens broken across lines without inserting
 * a spurious space after non-spaced delimiters (`SECURITY-` + `CHECKPOINT` -> `SECURITY-CHECKPOINT`,
 * `EQUIPMENT/` + `STORAGE` -> `EQUIPMENT/STORAGE`), while preserving a single space after spaced
 * delimiters (`INT. CITY HALL /` + `BASEMENT - NIGHT` -> `INT. CITY HALL / BASEMENT - NIGHT`)
 * (N36-E, P2-69).
 */
function joinWrappedHeadingText(base: string, cont: string): string {
  const left = base.trimEnd();
  const right = cont.trimStart();
  if (!left) return right;
  if (!right) return left;
  if (
    /\S[-/]$/.test(left) &&
    /^\S/.test(right) &&
    !/^[-–—/]/.test(right) &&
    !isTimeOrContinuityToken(right)
  ) {
    return `${left}${right}`;
  }
  return `${left} ${right}`;
}

/**
 * Returns true if `slug` already terminates in a canonical scene-heading delimiter + time-of-day
 * or continuity token (e.g. `- NIGHT`, `- DAY`, `- CONTINUOUS`, `/ DAWN`, `夜`), meaning any
 * subsequent line MUST NOT be absorbed into the slugline (N36-B, N36-D).
 */
function sluglineHasCanonicalTimeTail(slug: string): boolean {
  const cleaned = extractSluglineNumberLabel(slug).cleanedSlug.trim();
  if (!cleaned) return false;
  if (BARE_HEADING_OPENER_RE.test(cleaned)) return false;
  // Strip leading INT./EXT./INTERIOR/EXTERIOR prefix before checking time delimiters
  const m = cleaned.match(SLUGLINE_RE) || cleaned.match(FULL_WORD_SLUGLINE_RE);
  const body = m ? m[2].trim() : cleaned;
  const delimMatch = body.match(/(?:\s*[-–—/,]\s*|\s+\()([^()\-–—/,]+)\)?$/);
  if (delimMatch && isTimeOrContinuityToken(delimMatch[1])) {
    return true;
  }
  if (CJK_SLUGLINE_RE.test(cleaned)) {
    const cjkParts = cleaned.split(/[\s\-–—·/、]+/).filter(Boolean);
    const last = cjkParts[cjkParts.length - 1] || '';
    if (isTimeOrContinuityToken(last)) return true;
  }
  return false;
}

/**
 * Conservative, high-precision check for whether `nextLine` is a genuine wrapped continuation
 * of `currentHeading` in plain text / Fountain OR single-font PDFs (N36-B, N36-D, N36-E).
 *
 * Accepts ONLY:
 * 1. Continuation after a bare heading opener (`[num] INT.` -> `NORTH-INDUSTRIAL-...`)
 * 2. Explicit trailing connector on `currentHeading` (`INT. CITY HALL /` or `...STORAGE-`)
 * 3. Explicit leading connector on `nextLine` (`/ BASEMENT - NIGHT` or `- NIGHT`)
 * 4. ALL-CAPS location continuation carrying a canonical delimiter + time-of-day tail (`BASEMENT - NIGHT`)
 *
 * Explicitly rejects completed headings (`INT. ROOM - NIGHT`), character cues (`BEN`),
 * ALL-CAPS dialogue (`WE RIDE AT NIGHT`), and ALL-CAPS action (`THE GUN FIRES`, `EVERYONE RUNS`).
 */
function isSafePlainTextHeadingContinuation(
  currentHeading: string,
  nextLine: string
): boolean {
  const base = currentHeading.trim();
  const next = nextLine.trim();
  if (!base || !next || next.length > 120) return false;
  if (
    isAnySlugline(next) ||
    BARE_HEADING_OPENER_RE.test(next) ||
    OMITTED_HEADING_RE.test(next) ||
    TRANSITION_RE.test(next) ||
    ACTION_SHOT_RE.test(next)
  ) {
    return false;
  }
  if (sluglineHasCanonicalTimeTail(base)) return false;
  // Reject sentence-ending punctuation (except standard heading abbreviations / Fountain scene numbers)
  if (/[!?]$/.test(next)) return false;
  if (
    /\.$/.test(next) &&
    !/(?:CONT|EST|ST|AVE|BLVD|RD|DR|MT|FT|NO|APT|STE|DEPT)\.$|\d+\.$|#[^#]+#$/i.test(
      next
    )
  ) {
    return false;
  }

  const nextNoParens = next
    .replace(/\([^)]*\)/g, '')
    .replace(/（[^）]*）/g, '')
    .replace(/\s+#[^#]+#\s*$/, '')
    .trim();
  const nextIsAllCaps =
    /\p{Lu}/u.test(nextNoParens) &&
    nextNoParens === nextNoParens.toUpperCase() &&
    nextNoParens !== nextNoParens.toLowerCase();
  const nextHasCanonicalTimeTail = sluglineHasCanonicalTimeTail(
    `INT. X ${next}`
  );

  // Case 1: Bare opener ("[num] INT.") — next line must supply location text (not lowercase prose)
  if (BARE_HEADING_OPENER_RE.test(base)) {
    return (
      !NON_CHARACTER_CAPS_RE.test(nextNoParens) &&
      /[A-Z\p{Script=Han}]/u.test(next) &&
      !/^[a-z]/.test(next)
    );
  }

  // Case 2: Current heading ends with explicit continuation connector ("/", "-", "–", "—")
  if (/[/\-–—]$/.test(base)) {
    const bareNextTime = isTimeOrContinuityToken(
      nextNoParens.replace(/^[/\-–—\s]+/, '')
    );
    return nextIsAllCaps || nextHasCanonicalTimeTail || bareNextTime;
  }

  // Case 3: Next line begins with explicit heading connector ("/ BASEMENT - NIGHT", "- NIGHT")
  if (/^[/\-–—](?!-)/.test(next)) {
    const afterConnector = nextNoParens.replace(/^[/\-–—\s]+/, '').trim();
    if (!afterConnector) return false;
    return (
      nextIsAllCaps ||
      nextHasCanonicalTimeTail ||
      isTimeOrContinuityToken(afterConnector)
    );
  }

  // Case 4: Unpunctuated ALL-CAPS location continuation ending in canonical delimiter + time-of-day
  // (e.g. "INT. CITY HALL\nBASEMENT - NIGHT"). Rejects "BEN", "WE RIDE AT NIGHT", "THE GUN FIRES".
  if (
    nextIsAllCaps &&
    nextHasCanonicalTimeTail &&
    !NON_CHARACTER_CAPS_RE.test(nextNoParens) &&
    !looksLikeAllCapsActionClause(nextNoParens, false)
  ) {
    return true;
  }

  return false;
}

function extractSluglineNumberLabel(raw: string): {
  cleanedSlug: string;
  sceneNumberLabel?: string;
} {
  let working = raw.trim();
  let label: string | undefined;

  const fountainNum = working.match(/\s+#([^#\n]+)#\s*$/);
  if (fountainNum) {
    label = fountainNum[1].trim();
    working = working.slice(0, fountainNum.index).trim();
  }

  const leadingNum = working.match(LEADING_SCENE_NUM_RE);
  if (leadingNum) {
    const after = working.slice(leadingNum[0].length);
    if (isAnySlugline(after) || OMITTED_HEADING_RE.test(after)) {
      // P2-60: Preserve original scene-number letter case (e.g. "12a" -> "12a")
      if (!label) label = leadingNum[1].replace(/\s+/g, ' ');
      working = after.trim();
    }
  }

  // Strip mirrored trailing shooting-script number (e.g. "1A", "12a", "12A*", "123A (2)") only when
  // starred or matching the leading label (never stripping trailing digits from locations like "ROOM 101"
  // or single-letter suffixes like "ROOM A" unless separated by multiple margin spaces).
  const trailingNum = working.match(TRAILING_SCENE_NUM_RE);
  if (trailingNum) {
    const trailingRaw = trailingNum[1].replace(/\s+/g, ' ');
    const trailingNorm = trailingRaw.toUpperCase();
    const leadingGap = trailingNum[0].slice(
      0,
      trailingNum[0].length - trailingNum[0].trimStart().length
    );
    const matchesLeading =
      Boolean(label) &&
      trailingNorm === label!.toUpperCase() &&
      (/\d/.test(trailingNorm) || leadingGap.length >= 2);
    if (trailingNum[2] === '*' || matchesLeading) {
      if (!label) label = trailingRaw;
      working = working.slice(0, trailingNum.index).trim();
    }
  }

  working = working.replace(/\s+\*+$/, '').trim();
  return { cleanedSlug: working, sceneNumberLabel: label };
}

const ENDING_MARKER_RE =
  /^(?:FADE\s+OUT|FADE\s+TO\s+BLACK|CUT\s+TO\s+BLACK|THE\s+END|END\s+OF\s+(?:SCRIPT|EPISODE|PILOT|ACT(?:\s+[\w-]+)?|SHOW|MOVIE|FILM)|ROLL\s+(?:END\s+)?CREDITS|END\s+CREDITS|FIN)$/i;

function normalizeEndingMarkerCandidate(raw: string): string {
  // N33-F / P2-56: True strictly-shrinking fixed-point loop (no arbitrary pass cap)
  // so arbitrarily deep alternating emphasis/punctuation variants like
  // "**THE END**.", "_FADE OUT_:", "> **_FADE OUT._** <", and "THE END.*.*.*.*.*.*.*.*.*.*"
  // always converge cleanly to their exact fixed point.
  let current = raw.trim().replace(/\s+/g, ' ');
  while (true) {
    const next = current
      .replace(/^[>*_\s]+/, '')
      .replace(/[<*_\s]+$/, '')
      .replace(/[.!:?]+$/, '')
      .trim();
    if (next.length >= current.length) {
      return next;
    }
    current = next;
  }
}

const OMITTED_CONTINUATION_LINE_RE =
  /^(?:(?:&|(?:[A-Z]{0,3}\d+[A-Z0-9./-]*|(?:\(\s*)?(?:SCENE\s+)?OMITTED(?:\s*\))?)\.?[*]?)(?:\s+|$))+$/i;

function isOmittedSceneHeading(
  slugline: string,
  blocks: ScriptBlock[]
): boolean {
  const clean = slugline
    .replace(/\s+#[^#\n]+#\s*$/, '')
    .replace(/\s+\*+$/, '')
    .trim();
  if (!OMITTED_HEADING_RE.test(clean)) return false;
  const substantive = blocks.filter((b) => {
    if (b.type === 'transition') return false;
    const text = normalizeEndingMarkerCandidate(b.text);
    if (!text) return false;
    if (/^(?:\(\s*)?(?:SCENE\s+)?OMITTED(?:\s*\))?$/i.test(text)) {
      return false;
    }
    if (OMITTED_CONTINUATION_LINE_RE.test(text)) {
      return false;
    }
    if (ENDING_MARKER_RE.test(text)) return false;
    return true;
  });
  return substantive.length === 0;
}

export function classifySlugline(
  rawSlug: string,
  prevTimeOfDay?: 'DAY' | 'NIGHT' | 'DAWN' | 'DUSK'
): {
  intExt: 'INT' | 'EXT' | 'INT/EXT';
  location: string;
  primaryLocation: string;
  timeOfDay: 'DAY' | 'NIGHT' | 'DAWN' | 'DUSK';
  stripType: StripType;
} {
  const cleaned = extractSluglineNumberLabel(rawSlug).cleanedSlug;

  let intExt: 'INT' | 'EXT' | 'INT/EXT' = 'INT';
  let rest = cleaned;
  let isCjkSlug = false;

  const m = cleaned.match(SLUGLINE_RE) || cleaned.match(FULL_WORD_SLUGLINE_RE);
  if (m) {
    const prefix = m[1].toUpperCase();
    if (prefix.includes('/') || prefix.startsWith('I/E')) {
      intExt = 'INT/EXT';
    } else if (prefix.startsWith('EXT') || prefix.startsWith('EST')) {
      intExt = 'EXT';
    } else {
      intExt = 'INT';
    }
    // Strip stray leading dash from period-less headings like "EXT - HURON FOREST"
    rest = m[2]
      .trim()
      .replace(/^[-–—]+\s*/, '')
      .trim();
  } else {
    const cjkM = cleaned.match(CJK_SLUGLINE_RE);
    if (cjkM) {
      isCjkSlug = true;
      const prefix = cjkM[1];
      if (
        prefix === '内外景' ||
        prefix === '外内景' ||
        prefix === '内/外' ||
        prefix === '外/内'
      ) {
        intExt = 'INT/EXT';
      } else if (prefix === '外景') {
        intExt = 'EXT';
      } else {
        intExt = 'INT';
      }
      rest = cjkM[2].trim();
    }
  }

  // Inverted heading format (e.g. "EXT. NIGHT. HOUSING PROJECTS -- MOSCOW" in Bourne Ultimatum):
  // extract leading `(DAY|NIGHT|DAWN|DUSK|MORNING|EVENING).\s+` cleanly and strip from location.
  let invertedTimeOfDay: 'DAY' | 'NIGHT' | 'DAWN' | 'DUSK' | null = null;
  if (!isCjkSlug) {
    const invertedLeadMatch = rest.match(
      /^(DAY|NIGHT|DAWN|DUSK|MORNING|EVENING)\.\s+(.+)$/i
    );
    if (invertedLeadMatch) {
      invertedTimeOfDay = classifyTimeToken(invertedLeadMatch[1]);
      rest = invertedLeadMatch[2].trim();
    }
  }

  // Split by dash separators (" - ", " – ", " — ") so we inspect ONLY trailing time/continuity tokens
  const segments = (
    isCjkSlug
      ? rest.split(
          /\s+[-–—]\s+|\s*[-–—]\s*(?=(?:日|白天|日间|夜|夜晚|深夜|午夜|黎明|清晨|黄昏|傍晚|连|续|连续|接上|同前|紧接)(?:[\s（(].*)?$)/
        )
      : rest.split(/\s+[-–—]\s+/)
  )
    .map((s) => s.trim())
    .filter(Boolean);

  let timeOfDay: 'DAY' | 'NIGHT' | 'DAWN' | 'DUSK' = 'DAY';
  const locSegments = [...segments];

  // Peel trailing continuity & time-of-day tokens from the end only (never scan inside location words!)
  let matchedExplicitTime = false;
  let sawContinuityToken = false;
  while (locSegments.length > 1) {
    const tail = locSegments[locSegments.length - 1];
    const parsedTime = classifyTimeToken(tail);
    if (parsedTime) {
      if (!matchedExplicitTime) {
        timeOfDay = parsedTime;
        matchedExplicitTime = true;
      }
      locSegments.pop();
      continue;
    }
    if (isTimeOrContinuityToken(tail)) {
      // Check if tail itself embeds a time word in parentheses e.g. "CONTINUOUS (NIGHT)"
      const parenMatch = tail.match(/[（(]([^）)]+)[）)]/);
      if (!matchedExplicitTime && parenMatch) {
        const innerTime = classifyTimeToken(parenMatch[1]);
        if (innerTime) {
          timeOfDay = innerTime;
          matchedExplicitTime = true;
        }
      }
      if (!matchedExplicitTime) {
        sawContinuityToken = true;
      }
      locSegments.pop();
      continue;
    }
    break;
  }

  // Peel comma-separated trusted time/continuity tails (e.g. ", night", ", the next morning",
  // ", later that evening", ", a moment later") ONLY when the trailing clause matches trusted cues
  // so geographic commas like "PARIS, FRANCE" or "LANGLEY, VA" are never corrupted.
  while (locSegments.length >= 1) {
    const lastIdx = locSegments.length - 1;
    const commaMatch = locSegments[lastIdx].match(/^(.+?)\s*,\s*([^,]+)$/);
    if (!commaMatch || commaMatch[1].trim().length < 2) break;
    const commaTail = commaMatch[2].trim();
    const parsedCommaTime = classifyTimeToken(commaTail);
    if (parsedCommaTime) {
      if (!matchedExplicitTime) {
        timeOfDay = parsedCommaTime;
        matchedExplicitTime = true;
      }
      locSegments[lastIdx] = commaMatch[1].trim();
      continue;
    }
    if (isContinuityToken(commaTail)) {
      const parenMatch = commaTail.match(/[（(]([^）)]+)[）)]/);
      if (!matchedExplicitTime && parenMatch) {
        const innerTime = classifyTimeToken(parenMatch[1]);
        if (innerTime) {
          timeOfDay = innerTime;
          matchedExplicitTime = true;
        }
      }
      if (!matchedExplicitTime) {
        sawContinuityToken = true;
      }
      locSegments[lastIdx] = commaMatch[1].trim();
      continue;
    }
    break;
  }

  // Handle single-segment sluglines with no dash separator, e.g. "EXT. ALLEYWAY NIGHT" or "内景 咖啡馆 夜"
  if (!matchedExplicitTime && locSegments.length === 1) {
    const trailingWordMatch = locSegments[0].match(
      /^(.+?)\s+(DAY|NIGHT|DAWN|DUSK|SUNRISE|SUNSET|MIDNIGHT|EVENING|CONTINUOUS|LATER|日|白天|夜|夜晚|深夜|黎明|清晨|黄昏|傍晚|连|续)\s*$/i
    );
    if (trailingWordMatch && trailingWordMatch[1].trim().length >= 2) {
      const candidateTime = classifyTimeToken(trailingWordMatch[2]);
      if (candidateTime) {
        timeOfDay = candidateTime;
        matchedExplicitTime = true;
        locSegments[0] = trailingWordMatch[1].trim();
      } else if (isContinuityToken(trailingWordMatch[2])) {
        sawContinuityToken = true;
        locSegments[0] = trailingWordMatch[1].trim();
      }
    }
  }

  if (!matchedExplicitTime && invertedTimeOfDay) {
    timeOfDay = invertedTimeOfDay;
    matchedExplicitTime = true;
  }

  // M1: Inherit previous scene's timeOfDay when slugline carries ONLY continuity tokens (e.g. CONTINUOUS / SAME / MOMENTS LATER)
  if (!matchedExplicitTime && sawContinuityToken && prevTimeOfDay) {
    timeOfDay = prevTimeOfDay;
  }

  const normalizedLocParts = locSegments
    .map((p) =>
      p
        .replace(/^[.\-–—]+\s*/, '')
        .trim()
        .toUpperCase()
    )
    .filter(Boolean);

  const location =
    normalizedLocParts.join(' - ') ||
    rest
      .replace(/^[.\-–—]+\s*/, '')
      .trim()
      .toUpperCase() ||
    'UNSPECIFIED LOCATION';
  const primaryLocation = (
    normalizedLocParts[0] ||
    location.split(/\s+[-–—]\s+/)[0] ||
    location
  )
    .trim()
    .toUpperCase();

  const isNight = timeOfDay === 'NIGHT' || timeOfDay === 'DUSK';
  const isExt = intExt === 'EXT';
  const stripType: StripType = isExt
    ? isNight
      ? 'ext-night'
      : 'ext-day'
    : isNight
      ? 'int-night'
      : 'int-day';

  return { intExt, location, primaryLocation, timeOfDay, stripType };
}

function countEstimatedLinesFromBlocks(blocks: ScriptBlock[]): number {
  let lines = 2; // Scene heading + trailing space
  for (const b of blocks) {
    const charsPerLine =
      b.type === 'dialogue' ? 35 : b.type === 'parenthetical' ? 24 : 58;
    const wrapped = Math.max(1, Math.ceil(b.text.length / charsPerLine));
    lines += wrapped + (b.type === 'action' ? 1 : 0);
  }
  return lines;
}

function estimateEighthsFromBlocks(blocks: ScriptBlock[]): number {
  const lines = countEstimatedLinesFromBlocks(blocks);
  // Hollywood standard: ~55 lines per page => 6.875 lines per 1/8th page
  return Math.max(1, Math.min(80, Math.ceil(lines / 6.875)));
}

function estimateUncappedEighthsFromBlocks(blocks: ScriptBlock[]): number {
  const lines = countEstimatedLinesFromBlocks(blocks);
  return Math.max(1, Math.ceil(lines / 6.875));
}

/**
 * Computes the deterministic zero-AI parser baseline for a scene from its slugline and blocks:
 * speaking character cues (CA) + scene heading location (LO).
 * Shared between `buildRuleScene()` and sample data (`samples.ts`) so baselines never drift.
 */
export function computeDeterministicRuleBaseline(
  slugline: string,
  blocks: ScriptBlock[]
): {
  speakingCast: string[];
  location: string;
  ruleItemCount: number;
} {
  const meta = classifySlugline(slugline);
  const castSet = new Set<string>();
  for (const b of blocks) {
    if (b.type === 'character') {
      if (/[-–—]$/.test(b.text.trim())) continue;
      const normalized = normalizeCharacterName(b.text);
      if (
        normalized.length >= 2 &&
        normalized.length <= 36 &&
        !/[-–—]$/.test(normalized) &&
        !TRANSITION_RE.test(normalized) &&
        !NON_CHARACTER_CAPS_RE.test(normalized) &&
        !ACTION_SHOT_RE.test(normalized)
      ) {
        castSet.add(normalized);
      }
    }
  }
  const speakingCast = Array.from(castSet);
  return {
    speakingCast,
    location: meta.location,
    ruleItemCount: speakingCast.length + 1,
  };
}

function buildRuleScene(
  sceneNumber: number,
  slugline: string,
  blocks: ScriptBlock[],
  runningEighths: number,
  options?: {
    sceneNumberLabel?: string;
    explicitStartPage?: number;
    explicitEighths?: number;
    /** Lifts the 80/8 single-scene cap ONLY for validated explicit FDX lengths (up to 400/8). */
    maxEighths?: number;
    prevTimeOfDay?: 'DAY' | 'NIGHT' | 'DAWN' | 'DUSK';
  }
): ScriptScene {
  const meta = classifySlugline(slugline, options?.prevTimeOfDay);
  const blockEighths = estimateEighthsFromBlocks(blocks);
  const singleSceneCap =
    options?.maxEighths && options.maxEighths > 80
      ? Math.min(400, Math.round(options.maxEighths))
      : 80;
  const eighths =
    options?.explicitEighths && options.explicitEighths >= 1
      ? Math.max(
          1,
          Math.min(singleSceneCap, Math.round(options.explicitEighths))
        )
      : blockEighths;
  const startPage =
    options?.explicitStartPage && options.explicitStartPage >= 1
      ? options.explicitStartPage
      : Math.floor(runningEighths / 8) + 1;

  const baseline = computeDeterministicRuleBaseline(slugline, blocks);
  const speakingCast = baseline.speakingCast;
  const actionTexts = blocks
    .filter((b) => b.type === 'action')
    .map((b) => b.text);
  const cleanSlug = slugline
    .replace(/\s+#[^#\n]+#\s*$/, '')
    .replace(/^\d+[A-Z]?[.、]?\s+/, '')
    // Preserve an explicit story date (DAY 7), after mirrored shooting
    // numbers have been removed by extractSluglineNumberLabel.
    .replace(/(?<!\bDAY|\bNIGHT)\s+\d+[A-Z]?\.?\*?$/i, '')
    .replace(/\s+\*+$/, '')
    .trim();
  const rawText = [
    cleanSlug,
    ...blocks.map((b) => (b.type === 'character' ? `\n${b.text}` : b.text)),
  ].join('\n');

  const actionCombined = actionTexts.join(' ');
  const firstAction = actionTexts[0] || '';
  const synopsis =
    firstAction.length > 140
      ? `${firstAction.slice(0, 137).trim()}...`
      : firstAction || `${meta.intExt} at ${meta.location}`;

  // Deterministic production complexity scoring (Hardest-First ordering)
  let score = 12;
  const complexityTags: string[] = [];
  if (meta.timeOfDay === 'NIGHT') {
    score += 22;
    complexityTags.push('night');
  }
  if (meta.intExt === 'EXT') {
    score += 10;
    complexityTags.push('ext');
  }
  if (speakingCast.length >= 4) {
    score += 14;
    complexityTags.push(`${speakingCast.length} cast`);
  }
  if (eighths >= 12) {
    score += 12;
    complexityTags.push(`${Math.floor(eighths / 8)}+ pgs`);
  }

  for (const sig of COMPLEXITY_SIGNALS) {
    if (sig.re.test(actionCombined) || sig.re.test(meta.location)) {
      score += sig.weight;
      if (!complexityTags.includes(sig.tag)) complexityTags.push(sig.tag);
    }
  }
  const sceneAgeHints = extractCharacterAgeHintsForScene({
    speakingCast,
    elements: [],
    blocks,
  });
  if (
    Object.keys(sceneAgeHints).length > 0 &&
    !complexityTags.includes('minor')
  ) {
    score += 26;
    complexityTags.push('minor');
  }

  const complexityScore = Math.min(100, score);

  // Deterministic rule-level elements (Speaking Cast + Location — zero AI cost)
  const ruleElements: BreakdownElement[] = [
    ...speakingCast.map((name, idx) => ({
      id: `sc${sceneNumber}-ca-${idx}`,
      code: 'CA' as const,
      name,
      verbatimText: name,
      reason: 'Speaking character cue parsed deterministically',
      source: 'rule' as const,
    })),
    {
      id: `sc${sceneNumber}-lo-0`,
      code: 'LO' as const,
      name: meta.location,
      reason: 'Scene heading location',
      source: 'rule' as const,
    },
  ];

  const cappedComplexityTags = complexityTags.slice(0, 4);
  if (
    complexityTags.includes('minor') &&
    !cappedComplexityTags.includes('minor')
  ) {
    cappedComplexityTags[cappedComplexityTags.length - 1] = 'minor';
  }

  return {
    sceneNumber,
    ...(options?.sceneNumberLabel
      ? { sceneNumberLabel: options.sceneNumberLabel }
      : {}),
    slugline: cleanSlug,
    intExt: meta.intExt,
    location: meta.location,
    primaryLocation: meta.primaryLocation,
    timeOfDay: meta.timeOfDay,
    stripType: meta.stripType,
    scriptDay: meta.timeOfDay === 'NIGHT' ? 'NIGHT 1' : 'DAY 1',
    startPage,
    eighths,
    synopsis,
    speakingCast,
    blocks,
    rawText,
    complexityScore,
    complexityTags: cappedComplexityTags,
    elements: ruleElements,
  };
}

/**
 * Strips XML comments and Final Draft <Note> / <ScriptNote> annotations so script notes
 * never leak into scene action or dialogue text.
 */
function stripFdxAnnotations(xml: string): string {
  return xml
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ScriptNote\b[^>]*\/>/gi, '')
    .replace(/<Note\b[^>]*\/>/gi, '')
    .replace(/<ScriptNote\b[^>]*>[\s\S]*?<\/ScriptNote>/gi, '')
    .replace(/<Note\b[^>]*>[\s\S]*?<\/Note>/gi, '')
    .replace(/<HeaderAndFooter\b[^>]*>[\s\S]*?<\/HeaderAndFooter>/gi, '');
}

/**
 * Unwraps Final Draft <DualDialogue> blocks into sequential inner <Paragraph> nodes so
 * non-recursive paragraph matching never swallows or drops the first dual-dialogue speaker.
 */
function unwrapFdxDualDialogue(xml: string): string {
  return xml
    .replace(
      /<Paragraph\b[^>]*>\s*<DualDialogue\b[^>]*>([\s\S]*?)<\/DualDialogue>\s*<\/Paragraph>/gi,
      '$1'
    )
    .replace(/<DualDialogue\b[^>]*>([\s\S]*?)<\/DualDialogue>/gi, '$1');
}

const FDX_MAX_EXPLICIT_SCENE_EIGHTHS = 400; // 50 pages max for a single validated explicit FDX scene length

/**
 * Parses Final Draft `<SceneProperties Length="..."/>` values (`"3/8"`, `"1 2/8"`, `"2"`)
 * into validated positive eighths (up to 400/8). Invalid, zero, negative, or non-finite values
 * return `undefined` so block-based estimation is used instead.
 */
function parseFdxLengthEighths(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  let eighths: number | undefined;
  const mixed = trimmed.match(/^(\d+)\s+(\d+)\s*\/\s*8$/);
  if (mixed) {
    const whole = Number(mixed[1]);
    const frac = Number(mixed[2]);
    if (
      Number.isFinite(whole) &&
      Number.isFinite(frac) &&
      whole >= 0 &&
      frac >= 0 &&
      frac <= 8
    ) {
      eighths = whole * 8 + frac;
    }
  } else {
    const fracOnly = trimmed.match(/^(\d+)\s*\/\s*8$/);
    if (fracOnly) {
      const frac = Number(fracOnly[1]);
      if (Number.isFinite(frac) && frac >= 1) {
        eighths = frac;
      }
    } else {
      const wholeOnly = trimmed.match(/^(\d+)$/);
      if (wholeOnly) {
        const whole = Number(wholeOnly[1]);
        if (Number.isFinite(whole) && whole >= 1) {
          eighths = whole * 8;
        }
      }
    }
  }

  if (eighths === undefined || !Number.isFinite(eighths) || eighths < 1) {
    return undefined;
  }
  return Math.min(FDX_MAX_EXPLICIT_SCENE_EIGHTHS, Math.round(eighths));
}

function parseFdxStartPage(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const page = Number(trimmed);
  if (!Number.isFinite(page) || page < 1 || page > 5000) return undefined;
  return page;
}

function extractFdxSceneProperties(cleanInner: string): {
  explicitEighths?: number;
  explicitStartPage?: number;
} {
  const spMatch = cleanInner.match(/<SceneProperties\b([^>]*?)\/?>/i);
  if (!spMatch) return {};
  const spAttrs = spMatch[1] || '';
  const lengthMatch = spAttrs.match(/\bLength="([^"]+)"/i);
  const pageMatch = spAttrs.match(/\bPage="([^"]+)"/i);
  return {
    explicitEighths: parseFdxLengthEighths(lengthMatch?.[1]),
    explicitStartPage: parseFdxStartPage(pageMatch?.[1]),
  };
}

/**
 * Parses Final Draft (.fdx) XML into clean scene blocks.
 * - Preserves original `Number="1A"` attributes via `sceneNumberLabel`
 * - Reads validated `<SceneProperties Length="..." Page="..."/>` for accurate FDX 1/8th-page counts
 * - Unwraps `<DualDialogue>` so every speaker & dialogue block parses cleanly
 * - Skips `OMITTED` shooting-script headings into `omittedSceneNumbers`
 * - Strips `<Note>` / `<ScriptNote>` annotations & flags truncated XML via `parseWarnings`
 * - Gracefully falls back if an FDX file contains paragraphs without explicit `Scene Heading` types
 */
export function parseFdxText(
  xml: string,
  fileName: string
): {
  title: string;
  author?: string;
  scenes: ScriptScene[];
  usedFallback?: boolean;
  omittedSceneNumbers?: string[];
  parseWarnings?: string[];
  looksLikeTwoColumnAv?: boolean;
  fdxImportBaselineKeys?: Record<number, string[]>;
} {
  // Hard XXE / DTD / ENTITY rejection before ANY XML scanning
  if (hasForbiddenFdxXmlDeclaration(xml)) {
    throw new CorruptedFdxError(
      'This .fdx file contains forbidden XML DTD/ENTITY declarations and was rejected for security.'
    );
  }

  let title = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  let author: string | undefined;

  const scan = scanFdxDocumentBounded(xml);
  if (scan.exceededHardLimit) {
    throw new CorruptedFdxError(scan.exceededHardLimit);
  }
  if (scan.title) title = scan.title;
  if (scan.author) author = scan.author;

  const isTruncatedXml = scan.isTruncatedXml;
  const scenes: ScriptScene[] = [];
  const omittedSceneNumbers: string[] = [];
  const parseWarnings: string[] = [...scan.warnings];
  const sceneInlineSpans = new Map<number, InlineBlockTagSpan[]>();
  let currentSlug: string | null = null;
  let currentNumberLabel: string | undefined;
  let currentExplicitEighths: number | undefined;
  let currentExplicitStartPage: number | undefined;
  let currentBlocks: ScriptBlock[] = [];
  let currentSpans: InlineBlockTagSpan[] = [];
  let runningEighths = 0;
  let prevTimeOfDay: 'DAY' | 'NIGHT' | 'DAWN' | 'DUSK' | undefined;
  const allParagraphLines: string[] = [];

  const flushFdxScene = () => {
    if (!currentSlug) return;
    if (isOmittedSceneHeading(currentSlug, currentBlocks)) {
      const extracted = extractSluglineNumberLabel(currentSlug);
      const omittedLabel =
        currentNumberLabel || extracted.sceneNumberLabel || 'OMITTED';
      omittedSceneNumbers.push(omittedLabel);
      currentSlug = null;
      currentNumberLabel = undefined;
      currentExplicitEighths = undefined;
      currentExplicitStartPage = undefined;
      currentBlocks = [];
      currentSpans = [];
      return;
    }
    const sc = buildRuleScene(
      scenes.length + 1,
      currentSlug,
      currentBlocks,
      runningEighths,
      {
        sceneNumberLabel: currentNumberLabel,
        explicitEighths: currentExplicitEighths,
        explicitStartPage: currentExplicitStartPage,
        ...(currentExplicitEighths !== undefined
          ? { maxEighths: FDX_MAX_EXPLICIT_SCENE_EIGHTHS }
          : {}),
        prevTimeOfDay,
      }
    );
    scenes.push(sc);
    if (currentSpans.length > 0) {
      sceneInlineSpans.set(sc.sceneNumber, currentSpans);
    }
    prevTimeOfDay = sc.timeOfDay;
    runningEighths += sc.eighths;
    currentSlug = null;
    currentNumberLabel = undefined;
    currentExplicitEighths = undefined;
    currentExplicitStartPage = undefined;
    currentBlocks = [];
    currentSpans = [];
  };

  for (const para of scan.paragraphs) {
    const pType = para.type;
    const blockIdx = currentBlocks.length;
    const { text, spans } = buildParagraphTextAndTagSpans(para.runs, blockIdx);
    if (!text) continue;

    allParagraphLines.push(text);

    if (pType === 'scene heading') {
      flushFdxScene();
      currentSlug = text;
      currentNumberLabel = para.numberLabel || undefined;
      currentExplicitEighths = para.explicitEighths;
      currentExplicitStartPage = para.explicitStartPage;
      currentBlocks = [];
      // P1-05: Preserve any inline <Text TagNumber="N"> on Scene Headings as blockIndex -1
      // so they attach to THIS scene and NEVER fall through to a conflicting trailing <SceneNumber>!
      currentSpans = spans.map((sp) => ({ ...sp, blockIndex: -1 }));
    } else if (currentSlug) {
      const mapped: ScriptBlock['type'] =
        pType === 'character'
          ? 'character'
          : pType === 'parenthetical'
            ? 'parenthetical'
            : pType === 'dialogue'
              ? 'dialogue'
              : pType === 'transition'
                ? 'transition'
                : 'action';
      currentBlocks.push({ type: mapped, text });
      if (spans.length > 0) {
        currentSpans.push(...spans);
      }
    }
  }

  flushFdxScene();

  if (isTruncatedXml) {
    parseWarnings.push(
      'This .fdx file appears truncated or incomplete — some trailing lines may be missing. Re-export from Final Draft if any scenes look cut off.'
    );
  }

  // N30-C: If formal Scene Headings were present and ALL were OMITTED, never fabricate
  // fake scenes by falling back to plain-text prose chunking!
  if (scenes.length === 0 && omittedSceneNumbers.length > 0) {
    return {
      title,
      author,
      scenes: [],
      usedFallback: false,
      omittedSceneNumbers,
      ...(parseWarnings.length > 0 ? { parseWarnings } : {}),
    };
  }

  // Graceful fallback when an FDX file has paragraphs but no Type="Scene Heading"
  if (scenes.length === 0 && allParagraphLines.length > 0) {
    const fallback = parsePlainOrFountainText(
      allParagraphLines.join('\n\n'),
      fileName
    );
    const mergedWarnings = [
      ...parseWarnings,
      ...(fallback.parseWarnings || []),
    ];
    const mergedOmitted = [
      ...omittedSceneNumbers,
      ...(fallback.omittedSceneNumbers || []),
    ];
    if (fallback.scenes.length === 0 && isTruncatedXml) {
      throw new CorruptedFdxError();
    }
    return {
      title: title || fallback.title,
      author: author || fallback.author,
      scenes: fallback.scenes,
      usedFallback: true,
      ...(mergedOmitted.length > 0
        ? { omittedSceneNumbers: mergedOmitted }
        : {}),
      ...(mergedWarnings.length > 0 ? { parseWarnings: mergedWarnings } : {}),
      ...(fallback.looksLikeTwoColumnAv ? { looksLikeTwoColumnAv: true } : {}),
    };
  }

  if (scenes.length === 0 && isTruncatedXml) {
    throw new CorruptedFdxError();
  }

  // Attach Final Draft <TagData> elements (strict inline TagNumber priority + SceneNumber fallback)
  const tagged = attachFdxTagsToScenes(scenes, sceneInlineSpans, scan);
  const finalWarnings = Array.from(
    new Set([...parseWarnings, ...tagged.warnings])
  );

  return {
    title,
    author,
    scenes: tagged.scenes,
    usedFallback: false,
    ...(omittedSceneNumbers.length > 0 ? { omittedSceneNumbers } : {}),
    ...(finalWarnings.length > 0 ? { parseWarnings: finalWarnings } : {}),
    ...(Object.keys(tagged.baselineKeys).length > 0
      ? { fdxImportBaselineKeys: tagged.baselineKeys }
      : {}),
  };
}

const TRAILING_EDGE_PAGE_NUM_RE =
  /(?:\s+-\s*\d{1,4}\s*-|\s+page\s*\d{1,4}\.?|\s+\d{1,4}\s*\/\s*\d{1,4}|\s+\d{1,4}\.?)$/i;

const EXPLICIT_RUNNING_HEADER_RE =
  /\b(?:rev\.?|revised|draft|confidential|shooting\s+script|pink|blue|yellow|goldenrod)\b|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/i;

function normalizePdfEdgeLine(trimmed: string): {
  key: string;
  hasTrailingPageNum: boolean;
} {
  const hasTrailingPageNum = TRAILING_EDGE_PAGE_NUM_RE.test(trimmed);
  const normalizedTail = hasTrailingPageNum
    ? trimmed.replace(TRAILING_EDGE_PAGE_NUM_RE, ' #PAGE#')
    : trimmed;
  const key = normalizedTail
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  return { key, hasTrailingPageNum };
}

/**
 * Strips recurring PDF headers/footers, standalone page numbers, continuation markers,
 * and trailing revision asterisks (`*`) while preserving page breaks via `\f`.
 */
const PDF_DIALOGUE_COLUMN_MARKER = '\u0007';
const PDF_MORE_MARKER = '\u0006';

function stripPdfDialogueMarker(text: string): string {
  let out = text;
  if (out.includes(PDF_DIALOGUE_COLUMN_MARKER)) {
    out = out.replaceAll(PDF_DIALOGUE_COLUMN_MARKER, '');
  }
  if (out.includes(PDF_MORE_MARKER)) {
    out = out.replaceAll(PDF_MORE_MARKER, '');
  }
  return out;
}

export function cleanExtractedPdfPages(
  pages: string[],
  preserveMoreMarker = false
): {
  cleanedText: string;
  stats: PdfCleanupStats;
} {
  const stats: PdfCleanupStats = {
    removedHeaders: 0,
    removedPageNumbers: 0,
    removedRevisionMarks: 0,
    pageCount: pages.length,
  };

  const pageLines = pages.map((p) =>
    p.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  );

  // Detect recurring header/footer strings appearing on >= 50% of pages (or both pages of a 2-page PDF for explicit running headers)
  const edgeFreq = new Map<string, number>();
  const explicitRunningKeys = new Set<string>();
  if (pageLines.length >= 2) {
    for (const lines of pageLines) {
      const nonEmpty = lines
        .map((l) => stripPdfDialogueMarker(l).trim())
        .filter(Boolean);
      const candidates = new Set<string>();
      const topLines = nonEmpty.slice(0, 2);
      const bottomLines = pageLines.length >= 3 ? nonEmpty.slice(-2) : [];
      for (const line of [...topLines, ...bottomLines]) {
        const { key, hasTrailingPageNum } = normalizePdfEdgeLine(line);
        if (key.length >= 3 && key.length <= 80 && !isAnySlugline(line)) {
          candidates.add(key);
          if (hasTrailingPageNum || EXPLICIT_RUNNING_HEADER_RE.test(line)) {
            explicitRunningKeys.add(key);
          }
        }
      }
      for (const c of candidates) {
        edgeFreq.set(c, (edgeFreq.get(c) || 0) + 1);
      }
    }
  }

  const recurringThreshold =
    pageLines.length === 2 ? 2 : Math.max(3, Math.ceil(pageLines.length * 0.5));
  const recurringEdges = new Set<string>();
  for (const [k, count] of edgeFreq.entries()) {
    if (
      count >= recurringThreshold &&
      (pageLines.length >= 3 || explicitRunningKeys.has(k))
    ) {
      recurringEdges.add(k);
    }
  }

  const cleanedPages: string[] = [];
  for (const lines of pageLines) {
    const out: string[] = [];
    const nonEmptyIndices: number[] = [];
    lines.forEach((l, idx) => {
      if (l.trim()) nonEmptyIndices.push(idx);
    });
    const edgeSet = new Set([
      ...nonEmptyIndices.slice(0, 2),
      ...nonEmptyIndices.slice(-2),
    ]);

    for (let i = 0; i < lines.length; i += 1) {
      let line = lines[i];
      const trimmed = stripPdfDialogueMarker(line).trim();
      if (!trimmed) {
        out.push('');
        continue;
      }

      // Standalone page numbers only at top/bottom page edges (avoid deleting numeric dialogue in body)
      if (
        edgeSet.has(i) &&
        (/^(?:page\s*)?\d{1,4}\.?$/i.test(trimmed) ||
          /^-\s*\d{1,4}\s*-$/.test(trimmed) ||
          /^\d{1,4}\s*\/\s*\d{1,4}$/.test(trimmed))
      ) {
        stats.removedPageNumbers += 1;
        continue;
      }

      // Page-break continuation markers
      if (
        /^(?:\(MORE\)|\(CONTINUED\)|CONTINUED:\s*(?:\(\d+\))?)$/i.test(trimmed)
      ) {
        stats.removedHeaders += 1;
        if (preserveMoreMarker && /^\(MORE\)$/i.test(trimmed)) {
          out.push(PDF_MORE_MARKER);
        }
        continue;
      }

      // Recurring page header/footer (protect single-word character cues like "ALICE")
      if (edgeSet.has(i)) {
        const { key: normKey, hasTrailingPageNum } =
          normalizePdfEdgeLine(trimmed);
        const looksLikeSingleCue =
          /^[A-Z][A-Z0-9'.-]{1,24}$/.test(trimmed) && !/\d/.test(trimmed);
        if (!looksLikeSingleCue && recurringEdges.has(normKey)) {
          stats.removedHeaders += 1;
          if (hasTrailingPageNum) {
            stats.removedPageNumbers += 1;
          }
          continue;
        }
      }

      // Strip trailing revision asterisks ("   *" or " *").
      // In FDX conversion mode, only strip whitespace-separated margin stars so multi-line
      // Fountain inline emphasis ("...better.*") never loses its closing asterisk.
      const stripPattern = preserveMoreMarker ? /\s+\*+\s*$/ : /\s*\*+\s*$/;
      const shouldStripStars = preserveMoreMarker
        ? /\s+\*+\s*$/.test(line)
        : /\s+\*+\s*$/.test(line) || /\*+$/.test(trimmed);
      if (shouldStripStars) {
        const stripped = line.replace(stripPattern, '');
        if (stripped !== line) {
          stats.removedRevisionMarks += 1;
          line = stripped;
        }
      }

      out.push(line);
    }
    cleanedPages.push(out.join('\n'));
  }

  return {
    cleanedText: cleanedPages.join('\n\f\n'),
    stats,
  };
}

function stripFountainComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/[ \t]*\[\[[\s\S]*?\]\][ \t]*/g, (match) =>
      match.startsWith(' ') && match.endsWith(' ') ? ' ' : ''
    );
}

function detectTwoColumnAvScript(rawLines: string[]): boolean {
  const hasVideoAudioHeader = rawLines.some((l) =>
    /\b(?:VIDEO|VISUAL)\b.*\bAUDIO\b|\bAUDIO\b.*\b(?:VIDEO|VISUAL)\b/i.test(l)
  );
  const pipeLineCount = rawLines.filter((l) => l.includes('|')).length;
  const timecodeLineCount = rawLines.filter((l) =>
    /\b\d{1,2}:\d{2}(?:\s*[-–—]\s*\d{1,2}:\d{2})?\b/.test(l)
  ).length;
  return (
    (hasVideoAudioHeader && pipeLineCount >= 2) ||
    (pipeLineCount >= 4 && timecodeLineCount >= 2)
  );
}

/**
 * Parses Fountain (.fountain), plain text (.txt), and extracted PDF screenplay text.
 * - Preserves `\f` page breaks for accurate startPage & 1/8th-page calculation
 * - Strips Fountain boneyards (`/* ... *\/`), inline notes (`[[...]]`), sections (`#`), synopses (`=`), and handles `@`/`^`/`!`/`~`/`>`/`EST.`/`#1A#`
 * - Supports Chinese screenplay sluglines (`内景`/`外景`/`内外景`) and CJK character cues
 * - Prevents `inDialogue` runaway in blank-line-free PDF streams & blocks false speaking cast
 * - Avoids single-slugline dead zone by preserving pre-slugline preamble text
 */
export function parsePlainOrFountainText(
  rawInput: string,
  fileName: string,
  forFdxConversion = false
): {
  fdxOpening?: ScriptBlock[];
  title: string;
  author?: string;
  scenes: ScriptScene[];
  usedFallback: boolean;
  omittedSceneNumbers?: string[];
  parseWarnings?: string[];
  looksLikeTwoColumnAv?: boolean;
} {
  const normalizedNewlines = rawInput
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const looksLikeTwoColumnAv = detectTwoColumnAvScript(
    normalizedNewlines.split('\n')
  );
  const parseWarnings: string[] = [];
  if (looksLikeTwoColumnAv) {
    parseWarnings.push(
      'This looks like a two-column A/V commercial script. Standard screenplay breakdown expects single-column INT./EXT. scenes — you can still tag items manually here, or convert each beat to a scene heading in the Rough Script Formatter.'
    );
  }

  // Printed brackets in a PDF are literal text, not Fountain comments.
  const text = forFdxConversion
    ? normalizedNewlines
    : stripFountainComments(normalizedNewlines);
  const hasPageBreaks = text.includes('\f');
  const rawLines = text.split('\n');

  // Map each line index to its 1-based PDF page number and page line density
  const linePageNumbers: number[] = [];
  const pageLineCounts = new Map<number, number>();
  let currPage = 1;
  for (const rawLine of rawLines) {
    if (rawLine.includes('\f')) {
      currPage += (rawLine.match(/\f/g) || []).length;
    }
    linePageNumbers.push(currPage);
    if (rawLine.replace(/\f/g, '').trim().length > 0) {
      pageLineCounts.set(currPage, (pageLineCounts.get(currPage) || 0) + 1);
    }
  }

  const DIRECT_HEADING_START_PLAIN_RE =
    /^(?:INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.?|EXT\.?|EST\.?|INTERIOR\/EXTERIOR|EXTERIOR\/INTERIOR|INTERIOR|EXTERIOR)(?:\s+|-)/i;

  const lines = rawLines.map((l) => {
    const clean = l.replace(/\f/g, '');
    const trimmed = clean.trim();
    const leftMatch = trimmed.match(/^(\d(?:\s\d){1,2})([.、]?)\s+(.+)$/);
    if (!leftMatch) return clean;
    const mergedLeft = leftMatch[1].replace(/\s+/g, '');
    let rest = leftMatch[3].trim();
    if (!DIRECT_HEADING_START_PLAIN_RE.test(rest) || !isAnySlugline(rest)) {
      return clean;
    }
    const rightMatch = rest.match(/\s+(\d(?:\s\d){1,2})([.、]?)(\*?)$/);
    if (rightMatch && rightMatch[1].replace(/\s+/g, '') === mergedLeft) {
      rest = `${rest.slice(0, rightMatch.index).trim()} ${mergedLeft}${rightMatch[2]}${rightMatch[3]}`;
    }
    return `${mergedLeft}${leftMatch[2]} ${rest}`;
  });

  let title = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  let author: string | undefined;

  // Fountain key: value & Chinese screenplay title header
  let startIdx = 0;
  for (let i = 0; i < Math.min(lines.length, 15); i++) {
    const line = stripPdfDialogueMarker(lines[i]).trim();
    if (/^title:\s*/i.test(line)) {
      title = line.replace(/^title:\s*/i, '').trim() || title;
      startIdx = i + 1;
    } else if (/^(?:片名|剧名|标题)\s*[：:]\s*/.test(line)) {
      title =
        line.replace(/^(?:片名|剧名|标题)\s*[：:]\s*/, '').trim() || title;
      startIdx = i + 1;
    } else if (/^(author|credit|by):\s*/i.test(line)) {
      const val = line.replace(/^(author|credit|by):\s*/i, '').trim();
      if (val && !/^written by$/i.test(val)) author = val;
      startIdx = i + 1;
    } else if (/^(?:编剧|作者)\s*[：:]\s*/.test(line)) {
      const val = line.replace(/^(?:编剧|作者)\s*[：:]\s*/, '').trim();
      if (val) author = val;
      startIdx = i + 1;
    } else if (/^(draft date|contact|source|copyright|notes):/i.test(line)) {
      startIdx = i + 1;
    } else if (isAnySlugline(line)) {
      break;
    }
  }

  // Detect whether input is a dense blank-line-free PDF extraction
  const nonEmptyTotal = lines
    .slice(startIdx)
    .filter((l) => l.trim().length > 0).length;
  const blankTotal = lines
    .slice(startIdx)
    .filter((l) => l.trim().length === 0).length;
  const isDenseStream =
    nonEmptyTotal >= 8 && blankTotal / Math.max(1, nonEmptyTotal) < 0.08;

  const scenes: ScriptScene[] = [];
  const omittedSceneNumbers: string[] = [];
  const preambleLines: string[] = [];
  let fdxOpening: ScriptBlock[] | undefined;
  let currentSlug: string | null = null;
  let currentNumberLabel: string | undefined;
  let currentBlocks: ScriptBlock[] = [];
  let currentStartPage: number | undefined;
  let currentSceneLineIndices: number[] = [];
  let runningEighths = 0;
  let prevTimeOfDay: 'DAY' | 'NIGHT' | 'DAWN' | 'DUSK' | undefined;
  let inDialogue = false;
  let dialogueLineCount = 0;
  let prevLineWasBlank = true;
  let lastBodyLinePage = 0;
  let lastCharacterBase: string | null = null;
  let pendingMoreSpeakerBase: string | null = null;

  const joinBlockLine = (prevText: string, nextLine: string): string => {
    if (forFdxConversion) {
      if (
        (/[A-Za-z0-9]-$/.test(prevText) &&
          !/--$/.test(prevText) &&
          /^[a-z]/.test(nextLine)) ||
        (/\s-$/.test(prevText) && /^-\s/.test(nextLine))
      ) {
        return `${prevText}${nextLine}`;
      }
      const prevEnd = prevText.slice(-1);
      const nextStart = nextLine.slice(0, 1);
      const cjkRe = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
      if (
        (cjkRe.test(prevEnd) && cjkRe.test(nextStart)) ||
        (cjkRe.test(prevEnd) && nextLine.startsWith('--'))
      ) {
        return `${prevText}${nextLine}`;
      }
    }
    return `${prevText} ${nextLine}`;
  };

  const isLikelyCharacterCue = (
    line: string,
    nextLine: string,
    afterBlankOrHeading: boolean
  ): boolean => {
    if (!line || !nextLine) return false;
    if (line.length < 2 || line.length > 38) return false;
    if (
      isAnySlugline(line) ||
      TRANSITION_RE.test(line) ||
      ACTION_SHOT_RE.test(line) ||
      NON_CHARACTER_CAPS_RE.test(line)
    ) {
      return false;
    }
    if (/:$/.test(line) || /：$/.test(line)) return false;
    if (/^\d+\.?$/.test(line)) return false; // Page number
    if (/\b(?:18|19|20)\d{2}\b/.test(line)) return false; // Year cards like "LONDON 1998"

    // Strip [V.O.]/[O.S.]/[CONT'D], (...), and trailing unparenthesized CONTD/CONT'D/V.O./O.S./O.C./FILTERED
    // BEFORE trailing-period rejection so cues like "MARGARET V.O." and "SIMON O.S." are recovered cleanly.
    const {
      cleaned: lineWithoutExt,
      hadExtension: hasExplicitCharacterExtension,
    } = stripCharacterCueExtensions(line);
    if (!lineWithoutExt) return false;
    if (/[-–—]$/.test(lineWithoutExt)) return false; // Hyphen-ended ALL-CAPS action line break
    if (/[.!?]$/.test(lineWithoutExt) && !/[)）]$/.test(lineWithoutExt)) {
      return false;
    }

    const stripped = lineWithoutExt
      .replace(/\([^)]*\)/g, '')
      .replace(/（[^）]*）/g, '')
      .replace(/\[[^\]]*\]/g, '')
      .replace(/\s*\^$/, '')
      .trim();
    if (stripped.length < 2) return false;
    if (/[-–—]$/.test(stripped)) return false;
    if (
      TRANSITION_RE.test(stripped) ||
      NON_CHARACTER_CAPS_RE.test(stripped) ||
      ACTION_SHOT_RE.test(stripped)
    ) {
      return false;
    }
    if (stripped.split(/\s+/).length > 5) return false;

    // Standard uppercase Latin / Cyrillic / accented screenplay cue
    const hasUppercaseLetter = /\p{Lu}/u.test(stripped);
    if (
      hasUppercaseLetter &&
      stripped === stripped.toUpperCase() &&
      stripped !== stripped.toLowerCase()
    ) {
      if (
        looksLikeAllCapsActionClause(stripped, hasExplicitCharacterExtension)
      ) {
        return false;
      }
      return true;
    }

    // CJK standalone character cue (e.g. "林墨", "苏晴", "林墨（画外音）"): 2–8 CJK chars after blank line, followed by dialogue
    if (
      afterBlankOrHeading &&
      !isAnySlugline(nextLine) &&
      !CJK_NON_CHARACTER_RE.test(stripped) &&
      !/[，。！？、；：,.!?;:"“”‘’《》【】—-]/.test(stripped) &&
      !/^\d+[.、\s]/.test(stripped)
    ) {
      const cjkChars = stripped.match(
        /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu
      );
      if (
        cjkChars &&
        cjkChars.length >= 2 &&
        cjkChars.length <= 8 &&
        stripped.length <= 10 &&
        /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}A-Za-z0-9#·.\s]+$/u.test(
          stripped
        )
      ) {
        return true;
      }
    }

    return false;
  };

  const looksLikeActionBreak = (
    trimmed: string,
    prevBlock: ScriptBlock | undefined
  ): boolean => {
    if (ACTION_SHOT_RE.test(trimmed)) return true;
    // Character introduction in action line, e.g. "LILY (8) watches..." or "MARCUS (40s) clutches..."
    if (/\b[A-Z]{2,}(?:\s+[A-Z]{2,})?\s*\(\d{1,2}s?(?:[^)]*)\)/.test(trimmed)) {
      return true;
    }
    // In dense PDF streams without blank lines, standard dialogue lines wrap around <= 38–46 chars;
    // a full-width narrative line (> 50 chars) after a finished dialogue sentence is Action.
    const prevEndedSentence =
      prevBlock?.type === 'dialogue' &&
      /[.!?。！？]["'”’)\]]*$/.test(prevBlock.text.trim());
    if (isDenseStream) {
      if (
        trimmed.length >= 50 &&
        (prevEndedSentence || dialogueLineCount >= 1)
      ) {
        return true;
      }
      if (
        prevEndedSentence &&
        dialogueLineCount >= 2 &&
        trimmed.length >= 42 &&
        /^[A-Z][a-z]/.test(trimmed) &&
        !/^(?:I|I'|You|We|They|He|She|It|That|This|What|Why|How|No|Yes|Wait|Stop|Please|Well|Oh)\b/.test(
          trimmed
        )
      ) {
        return true;
      }
    } else if (
      prevEndedSentence &&
      trimmed.length >= 58 &&
      dialogueLineCount >= 1
    ) {
      // Even in normal text, a full-width 58+ char line right after completed dialogue is Action
      return true;
    }
    return false;
  };

  const computePageBasedEighths = (
    lineIndices: number[]
  ): number | undefined => {
    if (!hasPageBreaks || lineIndices.length === 0) return undefined;
    const linesPerPageInScene = new Map<number, number>();
    for (const idx of lineIndices) {
      const p = linePageNumbers[idx] || 1;
      linesPerPageInScene.set(p, (linesPerPageInScene.get(p) || 0) + 1);
    }
    let pageFraction = 0;
    for (const [p, count] of linesPerPageInScene.entries()) {
      const totalOnPage = Math.max(12, pageLineCounts.get(p) || 55);
      pageFraction += Math.min(1, count / totalOnPage);
    }
    return Math.max(1, Math.min(80, Math.round(pageFraction * 8)));
  };

  const flushCurrentScene = () => {
    if (!currentSlug) {
      if (fdxOpening && !scenes.length && currentBlocks.length)
        fdxOpening = currentBlocks;
      return;
    }
    if (isOmittedSceneHeading(currentSlug, currentBlocks)) {
      const extracted = extractSluglineNumberLabel(currentSlug);
      omittedSceneNumbers.push(
        currentNumberLabel || extracted.sceneNumberLabel || 'OMITTED'
      );
      currentSlug = null;
      currentNumberLabel = undefined;
      currentBlocks = [];
      currentStartPage = undefined;
      currentSceneLineIndices = [];
      return;
    }
    const pageEighths = computePageBasedEighths(currentSceneLineIndices);
    const sc = buildRuleScene(
      scenes.length + 1,
      currentSlug,
      currentBlocks,
      runningEighths,
      {
        sceneNumberLabel: currentNumberLabel,
        explicitStartPage: hasPageBreaks ? currentStartPage : undefined,
        explicitEighths: pageEighths,
        prevTimeOfDay,
      }
    );
    scenes.push(sc);
    prevTimeOfDay = sc.timeOfDay;
    runningEighths += sc.eighths;
    currentSlug = null;
    currentNumberLabel = undefined;
    currentBlocks = [];
    currentStartPage = undefined;
    currentSceneLineIndices = [];
  };

  for (let i = startIdx; i < lines.length; i++) {
    const rawLine = lines[i];
    if (forFdxConversion && rawLine === PDF_MORE_MARKER) {
      if (lastCharacterBase) {
        pendingMoreSpeakerBase = lastCharacterBase;
      }
      continue;
    }
    const isPdfDialogueColumnLine = rawLine.startsWith(
      PDF_DIALOGUE_COLUMN_MARKER
    );
    const trimmed = stripPdfDialogueMarker(rawLine).trim();
    if (!trimmed) {
      inDialogue = false;
      dialogueLineCount = 0;
      prevLineWasBlank = true;
      continue;
    }

    const wasBlank = prevLineWasBlank;
    prevLineWasBlank = false;
    const curPageNum = linePageNumbers[i] || 1;
    const wrapsPage = lastBodyLinePage > 0 && lastBodyLinePage !== curPageNum;
    const prevBlockAtStart = currentBlocks[currentBlocks.length - 1];

    // Skip standalone page numbers like "12." or "Page 12"
    if (/^(?:page\s+)?\d+\.?$/i.test(trimmed)) continue;

    // Skip Fountain sections ("# Act I") and synopses ("= Scene summary")
    if (/^#{1,6}\s+/.test(trimmed) || /^=\s+/.test(trimmed)) {
      inDialogue = false;
      dialogueLineCount = 0;
      prevLineWasBlank = true;
      continue;
    }

    // Final Draft cross-page speech stitching: consume repeated `SPEAKER (CONT'D)` right after `(MORE)`
    if (forFdxConversion && pendingMoreSpeakerBase) {
      const moreTarget = pendingMoreSpeakerBase;
      pendingMoreSpeakerBase = null;
      const cueCand = trimmed.startsWith('@')
        ? trimmed.slice(1).trim()
        : trimmed;
      const hasContdExt = /\(\s*(?:CONT['’]?D|CONT\.?|CONTINUED)\s*\)/i.test(
        cueCand
      );
      if (hasContdExt) {
        const { cleaned: baseCand } = stripCharacterCueExtensions(cueCand);
        if (normalizeCharacterName(baseCand) === moreTarget) {
          inDialogue = true;
          dialogueLineCount = prevBlockAtStart?.type === 'dialogue' ? 1 : 0;
          lastBodyLinePage = curPageNum;
          currentSceneLineIndices.push(i);
          continue;
        }
      }
    }

    // Un-cued cross-page dialogue continuation (e.g. page break mid-dialogue without `(MORE)`/`(CONT'D)`)
    if (
      forFdxConversion &&
      wrapsPage &&
      isPdfDialogueColumnLine &&
      (prevBlockAtStart?.type === 'dialogue' ||
        prevBlockAtStart?.type === 'parenthetical' ||
        prevBlockAtStart?.type === 'character') &&
      !isAnySlugline(trimmed) &&
      !TRANSITION_RE.test(trimmed) &&
      !trimmed.startsWith('>') &&
      !trimmed.startsWith('!') &&
      !trimmed.startsWith('.')
    ) {
      inDialogue = true;
    }

    // Forced Fountain heading ".SCENE", standard INT./EXT./EST., CJK slugline, or standalone OMITTED heading
    const isForcedHeading =
      trimmed.startsWith('.') &&
      !trimmed.startsWith('..') &&
      trimmed.length > 3;
    const isStandaloneOmitted =
      !inDialogue &&
      (wasBlank || !currentSlug) &&
      OMITTED_HEADING_RE.test(
        trimmed
          .replace(/\s+#[^#\n]+#\s*$/, '')
          .replace(/\s+\*+$/, '')
          .trim()
      );
    const isBareOpenerWithContinuation =
      !inDialogue &&
      BARE_HEADING_OPENER_RE.test(trimmed) &&
      i + 1 < lines.length &&
      lines[i + 1].trim().length > 0 &&
      isSafePlainTextHeadingContinuation(trimmed, lines[i + 1].trim());
    if (
      isAnySlugline(trimmed) ||
      isBareOpenerWithContinuation ||
      isForcedHeading ||
      isStandaloneOmitted
    ) {
      flushCurrentScene();
      let rawHeading = isForcedHeading ? trimmed.slice(1).trim() : trimmed;
      const consumedHeadingIndices = [i];
      // N36-B / N36-E: Safely rejoin wrapped plain-text / Fountain / bare-opener headings
      // ONLY when continuation lines satisfy explicit connector or canonical time-tail rules.
      if (!isStandaloneOmitted && !isForcedHeading) {
        let contCount = 0;
        while (
          contCount < 10 &&
          i + 1 < lines.length &&
          lines[i + 1].trim().length > 0 &&
          isSafePlainTextHeadingContinuation(rawHeading, lines[i + 1].trim())
        ) {
          i += 1;
          rawHeading = joinWrappedHeadingText(rawHeading, lines[i].trim());
          consumedHeadingIndices.push(i);
          contCount += 1;
        }
      }
      const { cleanedSlug, sceneNumberLabel } =
        extractSluglineNumberLabel(rawHeading);
      currentSlug = cleanedSlug || rawHeading;
      currentNumberLabel = sceneNumberLabel;
      currentStartPage = linePageNumbers[consumedHeadingIndices[0]] || 1;
      currentSceneLineIndices = consumedHeadingIndices;
      currentBlocks = [];
      inDialogue = false;
      dialogueLineCount = 0;
      prevLineWasBlank = true;
      lastCharacterBase = null;
      pendingMoreSpeakerBase = null;
      lastBodyLinePage = curPageNum;
      continue;
    }

    // Preserve the opening beat, transition, and voice-over before the first scene
    // without copying a cover page or inventing a numbered scene.
    if (
      forFdxConversion &&
      !currentSlug &&
      !scenes.length &&
      (trimmed.startsWith('>') ||
        TRANSITION_RE.test(trimmed) ||
        /^(?:!?FADE IN:?|(?:OVER )?BLACK[.:]?)$/i.test(trimmed))
    ) {
      fdxOpening ??= [];
    }
    if (!currentSlug && (!fdxOpening || scenes.length > 0)) {
      preambleLines.push(trimmed);
      lastBodyLinePage = curPageNum;
      continue;
    }

    currentSceneLineIndices.push(i);
    lastBodyLinePage = curPageNum;

    // Fountain forced action ("!FORCED ACTION")
    if (trimmed.startsWith('!') && trimmed.length >= 2) {
      const forcedAction = trimmed.slice(1).trim();
      inDialogue = false;
      dialogueLineCount = 0;
      lastCharacterBase = null;
      if (forcedAction) {
        currentBlocks.push({ type: 'action', text: forcedAction });
      }
      continue;
    }

    // Fountain forced transition ("> CUT TO:") vs centered text ("> THE END <")
    if (trimmed.startsWith('>') && trimmed.length >= 2) {
      if (trimmed.endsWith('<') && trimmed.length >= 3) {
        const centered = trimmed.slice(1, -1).trim();
        inDialogue = false;
        dialogueLineCount = 0;
        lastCharacterBase = null;
        if (centered) {
          currentBlocks.push({
            type: TRANSITION_RE.test(centered) ? 'transition' : 'action',
            text: centered,
          });
        }
        continue;
      }
      const forcedTrans = trimmed.slice(1).trim();
      inDialogue = false;
      dialogueLineCount = 0;
      lastCharacterBase = null;
      if (forcedTrans) {
        currentBlocks.push({ type: 'transition', text: forcedTrans });
      }
      continue;
    }

    // Fountain lyrics ("~Singing in the rain~")
    if (trimmed.startsWith('~') && trimmed.length >= 2) {
      const lyricText = trimmed
        .replace(/^~+\s*/, '')
        .replace(/\s*~+$/, '')
        .trim();
      if (lyricText) {
        if (inDialogue) {
          const prev = currentBlocks[currentBlocks.length - 1];
          if (prev && prev.type === 'dialogue') {
            prev.text = `${prev.text} ${lyricText}`;
          } else {
            currentBlocks.push({ type: 'dialogue', text: lyricText });
          }
          dialogueLineCount += 1;
        } else {
          currentBlocks.push({ type: 'action', text: lyricText });
        }
      }
      continue;
    }

    if (TRANSITION_RE.test(trimmed)) {
      currentBlocks.push({ type: 'transition', text: trimmed });
      inDialogue = false;
      dialogueLineCount = 0;
      lastCharacterBase = null;
      continue;
    }

    const nextTrimmed = stripPdfDialogueMarker(lines[i + 1] || '').trim();

    // Fountain forced mixed-case character cue ("@McCLANE")
    if (
      trimmed.startsWith('@') &&
      !trimmed.startsWith('@@') &&
      trimmed.length >= 2 &&
      nextTrimmed.length > 0
    ) {
      const forcedChar = trimmed
        .slice(1)
        .replace(/\s*\^$/, '')
        .trim();
      if (forcedChar.length >= 2 && forcedChar.length <= 56) {
        currentBlocks.push({ type: 'character', text: forcedChar });
        lastCharacterBase = normalizeCharacterName(
          stripCharacterCueExtensions(forcedChar).cleaned
        );
        inDialogue = true;
        dialogueLineCount = 0;
        continue;
      }
    }

    // H3 + N37-C + N38-C + N38-D:
    // - When PDF column geometry explicitly places this line in the dialogue column
    //   (`isPdfDialogueColumnLine`, e.g. x=180 strictly left of character column x=250),
    //   NEVER promote an uppercase shouted phrase (`NOT NOW`, `I MEAN IT`) to a fake character!
    // - In standard blank-line-delimited or left-aligned text, DO break out cleanly when a
    //   credible consecutive speaker cue (1-3 words, non-exclamation) is immediately followed
    //   by fresh mixed-case dialogue or a parenthetical — INCLUDING after interruption dashes
    //   (`--` / `—`, e.g. `BEN\nYou cannot just--\nELENA\nWe should go.`).
    const cueCandidate = /\s+\^$/.test(trimmed)
      ? trimmed.replace(/\s+\^$/, '').trim()
      : trimmed;
    const prevBlockForCue = currentBlocks[currentBlocks.length - 1];
    const prevDialogueIncomplete =
      prevBlockForCue?.type === 'dialogue' &&
      /[,;:]$/.test(prevBlockForCue.text.trim());
    const strippedCueForBreak = cueCandidate
      .replace(/\([^)]*\)/g, '')
      .replace(/（[^）]*）/g, '')
      .trim();
    const strippedCueWordsForBreak = strippedCueForBreak
      .split(/\s+/)
      .filter(Boolean);
    const nextLooksLikeFreshDialogueOrParen =
      nextTrimmed.length > 0 &&
      !isAnySlugline(nextTrimmed) &&
      !TRANSITION_RE.test(nextTrimmed) &&
      ((nextTrimmed.startsWith('(') && nextTrimmed.endsWith(')')) ||
        (nextTrimmed.startsWith('（') && nextTrimmed.endsWith('）')) ||
        (/[a-z]/.test(nextTrimmed) &&
          /^[A-Z"'\u201C\u2018(]/.test(nextTrimmed)) ||
        /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(
          nextTrimmed
        ));
    const isConsecutiveSpeakerBreak =
      inDialogue &&
      !isPdfDialogueColumnLine &&
      dialogueLineCount >= 1 &&
      !prevDialogueIncomplete &&
      strippedCueWordsForBreak.length >= 1 &&
      strippedCueWordsForBreak.length <= 3 &&
      !SHOUTED_DIALOGUE_EXCLAMATIONS.has(strippedCueForBreak.toUpperCase()) &&
      nextLooksLikeFreshDialogueOrParen;

    if (
      !(isPdfDialogueColumnLine && inDialogue) &&
      (isDenseStream || !inDialogue || isConsecutiveSpeakerBreak)
    ) {
      if (isLikelyCharacterCue(cueCandidate, nextTrimmed, wasBlank)) {
        const cueWords = cueCandidate
          .replace(/\([^)]*\)/g, '')
          .replace(/（[^）]*）/g, '')
          .trim()
          .split(/\s+/)
          .filter(Boolean);
        const hasExt =
          /\(\s*(?:V\.?O\.?|O\.?S\.?|O\.?C\.?|CONT'?D|CONT\.?|FILTERED|PRE-?LAP)\s*\)/i.test(
            cueCandidate
          );
        if (
          cueWords.length >= 4 &&
          !hasExt &&
          !/#\d+/.test(cueCandidate) &&
          !parseWarnings.some((w) => w.includes('ambiguous ALL-CAPS'))
        ) {
          parseWarnings.push(
            `Long ambiguous ALL-CAPS line ("${cueCandidate}") was parsed as a character cue — please verify it is not an action line.`
          );
        }
        currentBlocks.push({ type: 'character', text: cueCandidate });
        lastCharacterBase = normalizeCharacterName(
          stripCharacterCueExtensions(cueCandidate).cleaned
        );
        inDialogue = true;
        dialogueLineCount = 0;
        continue;
      }
    }

    if (inDialogue) {
      const prev = currentBlocks[currentBlocks.length - 1];
      if (
        forFdxConversion &&
        prev?.type === 'parenthetical' &&
        ((prev.text.startsWith('(') && !prev.text.endsWith(')')) ||
          (prev.text.startsWith('（') && !prev.text.endsWith('）')))
      ) {
        prev.text = joinBlockLine(prev.text, trimmed);
        continue;
      }
      if (
        (trimmed.startsWith('(') && trimmed.endsWith(')')) ||
        (trimmed.startsWith('（') && trimmed.endsWith('）'))
      ) {
        currentBlocks.push({ type: 'parenthetical', text: trimmed });
        continue;
      }
      if (
        forFdxConversion &&
        ((trimmed.startsWith('(') && !trimmed.includes(')')) ||
          (trimmed.startsWith('（') && !trimmed.includes('）')))
      ) {
        const closeCh = trimmed.startsWith('(') ? ')' : '）';
        let closesSoon = false;
        for (let lk = 1; lk <= 3 && i + lk < lines.length; lk += 1) {
          const look = stripPdfDialogueMarker(lines[i + lk] || '').trim();
          if (!look || isAnySlugline(look)) break;
          if (look.includes(closeCh)) {
            closesSoon = true;
            break;
          }
        }
        if (closesSoon) {
          currentBlocks.push({ type: 'parenthetical', text: trimmed });
          continue;
        }
      }
      if (
        !(forFdxConversion && isPdfDialogueColumnLine) &&
        looksLikeActionBreak(trimmed, prev)
      ) {
        inDialogue = false;
        dialogueLineCount = 0;
        lastCharacterBase = null;
        currentBlocks.push({ type: 'action', text: trimmed });
        continue;
      }
      if (prev && prev.type === 'dialogue') {
        prev.text = joinBlockLine(prev.text, trimmed);
      } else {
        currentBlocks.push({ type: 'dialogue', text: trimmed });
      }
      dialogueLineCount += 1;
    } else {
      const prev = currentBlocks[currentBlocks.length - 1];
      // A page break can split one sentence in the middle of a paragraph.
      const continuesAction =
        forFdxConversion &&
        wrapsPage &&
        (!/[.!?:…"')\]”’]$/.test((prev?.text ?? '').trim()) ||
          /^[a-z]/.test(trimmed));
      if (
        prev?.type === 'action' &&
        (!forFdxConversion || !wasBlank || continuesAction)
      ) {
        prev.text = joinBlockLine(prev.text, trimmed);
      } else {
        currentBlocks.push({ type: 'action', text: trimmed });
      }
    }
  }

  flushCurrentScene();

  const extraMeta = {
    ...(fdxOpening?.length ? { fdxOpening } : {}),
    ...(omittedSceneNumbers.length > 0 ? { omittedSceneNumbers } : {}),
    ...(parseWarnings.length > 0 ? { parseWarnings } : {}),
    ...(looksLikeTwoColumnAv ? { looksLikeTwoColumnAv: true } : {}),
  };

  const FALLBACK_CHUNK_MAX_CHARS = 28_000;
  const GIANT_SCENE_CHAR_THRESHOLD = 35_000;
  const LOW_COVERAGE_TEXT_CHARS = 100_000;
  const LOW_COVERAGE_MIN_SCENES = 4;

  const splitOversizedParagraph = (
    paragraph: string,
    maxChars: number
  ): string[] => {
    if (paragraph.length <= maxChars) return [paragraph];
    const pieces: string[] = [];
    let remaining = paragraph;
    while (remaining.length > maxChars) {
      const windowText = remaining.slice(0, maxChars);
      let cut = -1;
      // 1. Prefer newline boundary in the second half of the budget
      const nlIdx = windowText.lastIndexOf('\n');
      if (nlIdx >= Math.floor(maxChars * 0.4)) {
        cut = nlIdx + 1;
      }
      // 2. Next prefer sentence boundary (. ! ? 。 ！ ？)
      if (cut < 0) {
        let bestSentenceCut = -1;
        for (const m of windowText.matchAll(
          /[.!?。！？]["'”’)\]]?(?:\s+|$)/g
        )) {
          if (m.index !== undefined) {
            const endPos = m.index + m[0].length;
            if (endPos >= Math.floor(maxChars * 0.4) && endPos <= maxChars) {
              bestSentenceCut = endPos;
            }
          }
        }
        if (bestSentenceCut > 0) cut = bestSentenceCut;
      }
      // 3. Next prefer whitespace boundary
      if (cut < 0) {
        const wsIdx = windowText.lastIndexOf(' ');
        if (wsIdx >= Math.floor(maxChars * 0.4)) {
          cut = wsIdx + 1;
        }
      }
      // 4. Hard fallback slice for unbroken strings
      if (cut <= 0) cut = maxChars;
      const head = remaining.slice(0, cut).trim();
      if (head.length > 0) pieces.push(head);
      remaining = remaining.slice(cut).trimStart();
    }
    if (remaining.trim().length > 0) {
      pieces.push(remaining.trim());
    }
    return pieces;
  };

  const buildCharacterBudgetFallbackScenes = (): ScriptScene[] => {
    const rawParagraphs = stripPdfDialogueMarker(text)
      .replace(/\f/g, '\n\n')
      .split(/\n{2,}/)
      .map((p) =>
        p
          .replace(/[ \t]+/g, ' ')
          .replace(/\n+/g, '\n')
          .trim()
      )
      .filter((p) => p.length > 0);

    const expandedParagraphs: string[] = [];
    for (const para of rawParagraphs) {
      if (para.length <= FALLBACK_CHUNK_MAX_CHARS) {
        expandedParagraphs.push(para);
      } else {
        expandedParagraphs.push(
          ...splitOversizedParagraph(para, FALLBACK_CHUNK_MAX_CHARS)
        );
      }
    }

    const joinedFallback = expandedParagraphs.join(' ');
    const cjkFallbackCount = (
      joinedFallback.match(
        /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu
      ) || []
    ).length;
    const latinOrDigitCount = (
      joinedFallback.match(/[A-Za-z0-9\u00C0-\u024F\u0400-\u04FF]/g) || []
    ).length;
    const weightedFallbackChars = latinOrDigitCount + cjkFallbackCount * 3;
    const hasEnoughFallbackSubstance =
      weightedFallbackChars >= 25 ||
      (expandedParagraphs.length >= 2 && weightedFallbackChars >= 20);

    if (expandedParagraphs.length === 0 || !hasEnoughFallbackSubstance) {
      return [];
    }

    const totalChars = expandedParagraphs.reduce(
      (sum, p) => sum + p.length + 1,
      0
    );
    const fallbackScenes: ScriptScene[] = [];
    let fallbackRunning = 0;

    // Preserve 1-paragraph-per-scene for short rough treatments (<=6 short paragraphs)
    // so title-chunk deprioritization & free preview recommendations remain stable.
    if (
      expandedParagraphs.length <= 6 &&
      totalChars <= FALLBACK_CHUNK_MAX_CHARS
    ) {
      for (const para of expandedParagraphs) {
        const sc = buildRuleScene(
          fallbackScenes.length + 1,
          `INT. SCENE ${fallbackScenes.length + 1} - DAY`,
          [{ type: 'action', text: para }],
          fallbackRunning
        );
        fallbackScenes.push(sc);
        fallbackRunning += sc.eighths;
      }
      return fallbackScenes;
    }

    const targetChunks = Math.max(
      Math.min(6, expandedParagraphs.length),
      Math.ceil(totalChars / FALLBACK_CHUNK_MAX_CHARS)
    );
    const softChunkBudget = Math.min(
      FALLBACK_CHUNK_MAX_CHARS,
      Math.max(1, Math.ceil(totalChars / targetChunks))
    );

    let chunkBlocks: ScriptBlock[] = [];
    let chunkChars = 0;
    const flushChunk = () => {
      if (chunkBlocks.length === 0) return;
      const sc = buildRuleScene(
        fallbackScenes.length + 1,
        `INT. SCENE ${fallbackScenes.length + 1} - DAY`,
        chunkBlocks,
        fallbackRunning
      );
      fallbackScenes.push(sc);
      fallbackRunning += sc.eighths;
      chunkBlocks = [];
      chunkChars = 0;
    };

    for (const para of expandedParagraphs) {
      const nextLen = para.length + (chunkBlocks.length > 0 ? 1 : 0);
      if (
        chunkBlocks.length > 0 &&
        (chunkChars + nextLen > FALLBACK_CHUNK_MAX_CHARS ||
          chunkChars >= softChunkBudget)
      ) {
        flushChunk();
      }
      chunkBlocks.push({ type: 'action', text: para });
      chunkChars += chunkBlocks.length > 1 ? para.length + 1 : para.length;
    }
    flushChunk();
    return fallbackScenes;
  };

  // Fix single-slugline dead zone, non-standard rough treatment fallback, and low-coverage / giant-scene guard
  const maxParsedSceneChars = scenes.reduce(
    (max, s) => Math.max(max, (s.rawText ?? '').length),
    0
  );
  const triggersGiantOrLowCoverageGuard =
    scenes.length > 0 &&
    (maxParsedSceneChars > GIANT_SCENE_CHAR_THRESHOLD ||
      (text.length >= LOW_COVERAGE_TEXT_CHARS &&
        scenes.length < LOW_COVERAGE_MIN_SCENES));

  if (triggersGiantOrLowCoverageGuard) {
    const fallbackScenes = buildCharacterBudgetFallbackScenes();
    if (fallbackScenes.length > 0) {
      const guardWarnings = [
        ...parseWarnings,
        'Non-standard or sparse scene headings were detected across a long script — split into character-budgeted chunks to preserve full script text safely.',
      ];
      return {
        title,
        author,
        scenes: fallbackScenes,
        usedFallback: true,
        ...(omittedSceneNumbers.length > 0 ? { omittedSceneNumbers } : {}),
        parseWarnings: guardWarnings,
        ...(looksLikeTwoColumnAv ? { looksLikeTwoColumnAv: true } : {}),
      };
    }
  }

  if (scenes.length < 2) {
    // N30-C: Never fabricate fake scenes when formal headings existed and ALL were OMITTED
    if (scenes.length === 0 && omittedSceneNumbers.length > 0) {
      return { title, author, scenes: [], usedFallback: false, ...extraMeta };
    }
    if (scenes.length === 0) {
      const fallbackScenes = buildCharacterBudgetFallbackScenes();
      if (fallbackScenes.length > 0) {
        return {
          title,
          author,
          scenes: fallbackScenes,
          usedFallback: true,
          ...extraMeta,
        };
      }
    } else if (scenes.length === 1) {
      // Preserve substantial pre-slugline narrative prose while ignoring title-page metadata blocks
      const substantivePreamble = preambleLines.filter(
        (l) =>
          l.length > 24 &&
          !/^(?:written by|by\b|draft|rev\.?|revised|copyright|fade in:?|contact|email|phone|wga|registered|based on)/i.test(
            l
          ) &&
          !/[@]/.test(l) &&
          !/^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(l)
      );
      const preambleText = substantivePreamble.join(' ').trim();
      if (
        preambleText.length >= 80 &&
        substantivePreamble.some((l) => l.length >= 45)
      ) {
        const openingScene = buildRuleScene(
          1,
          'INT. OPENING SCENE - DAY',
          [{ type: 'action', text: preambleText }],
          0
        );
        const existing = scenes[0];
        const renumberedExisting = buildRuleScene(
          2,
          existing.slugline,
          existing.blocks,
          openingScene.eighths,
          { sceneNumberLabel: existing.sceneNumberLabel }
        );
        return {
          title,
          author,
          scenes: [openingScene, renumberedExisting],
          usedFallback: true,
          ...extraMeta,
        };
      }
    }
  }

  return { title, author, scenes, usedFallback: false, ...extraMeta };
}

export function inferShootType(
  totalEighths: number,
  sceneCount: number
): ShootTypeKey {
  const pages = totalEighths / 8;
  if (pages <= 3 && sceneCount <= 8) return 'commercial';
  if (pages >= 60) return 'feature';
  return 'short';
}

export function finalizeParsedScript(params: {
  title: string;
  author?: string;
  fileName: string;
  format: 'fdx' | 'fountain' | 'pdf' | 'txt';
  scenes: ScriptScene[];
  startedAt: number;
  usedFallback?: boolean;
  pdfCleanupStats?: PdfCleanupStats;
  omittedSceneNumbers?: string[];
  parseWarnings?: string[];
  looksLikeTwoColumnAv?: boolean;
  fdxImportBaselineKeys?: Record<number, string[]>;
}): ParsedScript {
  // N31-B + P2-48: Reserve explicit production scene numbers and OMITTED numbers FIRST so
  // unnumbered scenes never reuse an OMITTED number or overwrite an explicit label,
  // while keeping internal numeric `sceneNumber` relational keys untouched.
  const {
    labelBySceneNumber,
    duplicateLabels,
    unnumberedCollisions,
    explicitOmittedOverlaps,
  } = buildSceneDisplayLabelMap(params.scenes, params.omittedSceneNumbers);
  const finalScenes =
    duplicateLabels.length > 0 || unnumberedCollisions.length > 0
      ? params.scenes.map((sc) => {
          const displayLabel = labelBySceneNumber.get(sc.sceneNumber);
          const rawLabel =
            sc.sceneNumberLabel?.trim() || String(sc.sceneNumber);
          if (displayLabel && displayLabel !== rawLabel) {
            return { ...sc, sceneNumberLabel: displayLabel };
          }
          return sc;
        })
      : params.scenes;

  const storyDays = estimateStoryDays(finalScenes);
  const mergedWarnings = [...(params.parseWarnings || [])];
  if (duplicateLabels.length > 0) {
    mergedWarnings.push(
      `Duplicate scene numbers detected (SC ${duplicateLabels.join(', ')}) — disambiguated for display.`
    );
  }
  if (unnumberedCollisions.length > 0) {
    const avoided = Array.from(
      new Set(unnumberedCollisions.map((c) => c.avoidedLabel))
    );
    const assigned = unnumberedCollisions.map((c) => c.assignedLabel);
    mergedWarnings.push(
      `Colliding unnumbered scene(s) avoided explicit or OMITTED scene numbers (SC ${avoided.join(', ')}) — disambiguated as ${assigned.join(', ')} to keep production numbers unique.`
    );
  }
  if (explicitOmittedOverlaps.length > 0) {
    mergedWarnings.push(
      `Explicit scene number(s) overlap with OMITTED scene number(s) (SC ${explicitOmittedOverlaps.join(', ')}) — please review script numbering.`
    );
  }

  // P2-43: Zero valid scenes must report 0 eighths rather than fabricating 1/8 page.
  const totalEighths =
    finalScenes.length === 0
      ? 0
      : Math.max(
          1,
          finalScenes.reduce((acc, s) => acc + s.eighths, 0)
        );
  // Independent uncapped block-based eighths across all scenes (bypasses 80/8 single-scene cap)
  // so server-side 200-page enforcement cannot be bypassed by tampered FDX XML or hidden by capping.
  const estimatedTotalEighths =
    finalScenes.length === 0
      ? 0
      : finalScenes.reduce(
          (acc, s) => acc + estimateUncappedEighthsFromBlocks(s.blocks),
          0
        );
  const shootType = inferShootType(totalEighths, finalScenes.length);

  const scenesWithStoryDays = finalScenes.map((scene, i) => ({
    ...scene,
    scriptDay: storyDays[i],
  }));
  const characterAgeHints = extractCharacterAgeHints(scenesWithStoryDays);
  const initialSchedule = chooseInitialScheduleStrategy(scenesWithStoryDays, 5);

  return {
    schemaVersion: OSBS_SCHEMA_VERSION,
    title: params.title,
    ...(params.author ? { author: params.author } : {}),
    fileName: params.fileName,
    format: params.format,
    shootType,
    totalEighths,
    estimatedTotalEighths,
    scenes: scenesWithStoryDays,
    stripboardDays: initialSchedule.days,
    scheduleStrategy: initialSchedule.strategy,
    ...(Object.keys(characterAgeHints).length > 0 ? { characterAgeHints } : {}),
    ...(params.pdfCleanupStats
      ? { pdfCleanupStats: params.pdfCleanupStats }
      : {}),
    ...(params.omittedSceneNumbers && params.omittedSceneNumbers.length > 0
      ? { omittedSceneNumbers: params.omittedSceneNumbers }
      : {}),
    ...(mergedWarnings.length > 0 ? { parseWarnings: mergedWarnings } : {}),
    ...(params.looksLikeTwoColumnAv ? { looksLikeTwoColumnAv: true } : {}),
    parseDurationMs: Math.max(12, Date.now() - params.startedAt),
    ...(params.usedFallback ? { usedNonStandardPdfFallback: true } : {}),
  };
}

interface PdfTextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
  fontName?: string;
}

interface PdfVisualLine {
  text: string;
  minX: number;
  maxX: number;
  y: number;
  height: number;
  fontName: string;
  forceBlankBefore?: boolean;
  characterCue?: boolean;
  dialogueContinuation?: boolean;
  fromDualColumn?: boolean;
  skipForFdx?: boolean;
}

interface FdxDocProfile {
  docLineStep: number;
  docActionX: number;
  docRightMargin: number;
  docDialogueX?: number;
  docCharX?: number;
  headingFonts: Map<string, number>;
  bodyFonts: Set<string>;
  hasDoubleSpaceHeadings: boolean;
}

interface ExtractedGeometricPage {
  visualLines: PdfVisualLine[];
  lineStep: number;
  minPageX: number;
  warnings: string[];
  filteredRotatedOrWatermark: boolean;
  detectedDualColumn: boolean;
}

const FDX_TITLE_CREDIT_RE =
  /\b(?:written\s+by|screenplay\s+by|teleplay\s+by|story\s+by|by)\b/i;
const FDX_STRONG_TITLE_CREDIT_RE =
  /\b(?:written\s+by|screenplay\s+by|teleplay\s+by|story\s+by)\b/i;

function pageHasCharDialoguePair(lines: PdfVisualLine[]): boolean {
  for (let i = 0; i + 1 < lines.length; i += 1) {
    const a = lines[i];
    const b = lines[i + 1];
    if (
      a.minX - b.minX >= 25 &&
      a.y - b.y >= 6 &&
      a.y - b.y <= 18 &&
      a.text.length <= 38 &&
      !/^[（(]/.test(a.text)
    ) {
      return true;
    }
  }
  return false;
}

function detectTitlePageAndExtractMeta(pageLines: PdfVisualLine[]): {
  isTitlePage: boolean;
  coverTitle?: string;
  coverAuthor?: string;
} {
  if (pageLines.length === 0 || pageLines.length > 28) {
    return { isTitlePage: false };
  }
  for (const vl of pageLines) {
    if (
      isAnySlugline(vl.text) ||
      BARE_HEADING_OPENER_RE.test(vl.text) ||
      OMITTED_HEADING_RE.test(vl.text) ||
      /^FADE IN:?$/i.test(vl.text.trim())
    ) {
      return { isTitlePage: false };
    }
  }
  const hasStrongCredit = pageLines.some((vl) =>
    FDX_STRONG_TITLE_CREDIT_RE.test(vl.text)
  );
  const hasWeakCredit = pageLines.some((vl) =>
    FDX_TITLE_CREDIT_RE.test(vl.text)
  );
  const hasDialoguePair = pageHasCharDialoguePair(pageLines);

  if (!hasStrongCredit) {
    if (hasDialoguePair || pageLines.length > 18) {
      return { isTitlePage: false };
    }
    const avgLen =
      pageLines.reduce((sum, vl) => sum + vl.text.length, 0) / pageLines.length;
    const proseSentenceCount = pageLines.filter(
      (vl) => /[.!?]$/.test(vl.text.trim()) && /[a-z]/.test(vl.text)
    ).length;
    if (!hasWeakCredit && (avgLen > 45 || proseSentenceCount > 1)) {
      return { isTitlePage: false };
    }
  }

  let coverTitle: string | undefined;
  let coverAuthor: string | undefined;
  const creditIdx = pageLines.findIndex((vl) =>
    FDX_STRONG_TITLE_CREDIT_RE.test(vl.text)
  );
  if (creditIdx >= 0) {
    const titleParts = pageLines
      .slice(0, creditIdx)
      .map((vl) => vl.text.trim())
      .filter((t) => t.length > 0 && !/^print$/i.test(t));
    if (titleParts.length > 0) {
      coverTitle = titleParts.join(' ');
    }
    const creditLine = pageLines[creditIdx].text.trim();
    const inlineMatch = creditLine.match(
      /^(?:written|screenplay|teleplay|story)\s+by\s+(.+)$/i
    );
    if (inlineMatch?.[1]?.trim()) {
      coverAuthor = inlineMatch[1].trim();
    } else if (creditIdx + 1 < pageLines.length) {
      coverAuthor = pageLines[creditIdx + 1].text.trim() || undefined;
    }
  }

  return { isTitlePage: true, coverTitle, coverAuthor };
}

function isEpigraphFlyleaf(pageLines: PdfVisualLine[]): boolean {
  if (pageLines.length === 0 || pageLines.length > 4) return false;
  if (pageHasCharDialoguePair(pageLines)) return false;
  for (const vl of pageLines) {
    if (
      isAnySlugline(vl.text) ||
      BARE_HEADING_OPENER_RE.test(vl.text) ||
      OMITTED_HEADING_RE.test(vl.text) ||
      TRANSITION_RE.test(vl.text) ||
      /^FADE IN:?$/i.test(vl.text.trim())
    ) {
      return false;
    }
  }
  return true;
}

function pickBucketPeak(
  counts: Map<number, number>,
  minCount: number
): number | undefined {
  let bestBucket: number | undefined;
  let bestCount = minCount - 1;
  for (const [bucket, count] of counts.entries()) {
    if (
      count > bestCount ||
      (count === bestCount && bestBucket !== undefined && bucket < bestBucket)
    ) {
      bestCount = count;
      bestBucket = bucket;
    }
  }
  return bestBucket;
}

function buildFdxDocProfile(
  bodyPages: ExtractedGeometricPage[]
): FdxDocProfile {
  const gaps: number[] = [];
  const wideMinXCounts = new Map<number, number>();
  const allMinXCounts = new Map<number, number>();
  const nonEdgeLinesPerPage: PdfVisualLine[][] = [];

  for (const pg of bodyPages) {
    const lines = pg.visualLines.filter((vl, idx, arr) => {
      if (
        (idx === 0 || idx === arr.length - 1) &&
        STANDALONE_PAGE_NUM_SEGMENT_RE.test(vl.text)
      ) {
        return false;
      }
      return true;
    });
    nonEdgeLinesPerPage.push(lines);

    for (let i = 0; i < lines.length; i += 1) {
      const vl = lines[i];
      if (!vl.fromDualColumn) {
        const b = Math.round(vl.minX / 2) * 2;
        allMinXCounts.set(b, (allMinXCounts.get(b) || 0) + 1);
        if (vl.maxX - vl.minX >= 140 || vl.text.length >= 42) {
          wideMinXCounts.set(b, (wideMinXCounts.get(b) || 0) + 1);
        }
      }
      if (i > 0) {
        const prev = lines[i - 1];
        if (
          !vl.forceBlankBefore &&
          !vl.fromDualColumn &&
          !prev.fromDualColumn
        ) {
          const dy = prev.y - vl.y;
          if (dy >= 7 && dy <= 32) gaps.push(dy);
        }
      }
    }
  }

  gaps.sort((a, b) => a - b);
  const docLineStep =
    gaps.length >= 2
      ? gaps[Math.floor((gaps.length - 1) * 0.25)]
      : gaps.length === 1
        ? gaps[0]
        : 12;

  // Use the leftmost significant wide-line margin so dialogue-heavy scripts never pick dialogueX as actionX
  let docActionX: number | undefined;
  const maxWideCount = Array.from(wideMinXCounts.values()).reduce(
    (m, c) => Math.max(m, c),
    0
  );
  const totalWideCount = Array.from(wideMinXCounts.values()).reduce(
    (s, c) => s + c,
    0
  );
  if (maxWideCount > 0) {
    const minSigCount =
      totalWideCount < 25 ? 1 : Math.max(2, Math.floor(maxWideCount * 0.08));
    const sigLeftBuckets = Array.from(wideMinXCounts.entries())
      .filter(([, c]) => c >= minSigCount)
      .sort((a, b) => a[0] - b[0]);
    docActionX = sigLeftBuckets[0]?.[0];
  }
  if (docActionX === undefined) {
    const commonX = Array.from(allMinXCounts.entries())
      .filter(([, c]) => c >= 2)
      .sort((a, b) => a[0] - b[0]);
    docActionX = commonX[0]?.[0] ?? 108;
  }

  const rightEdges: number[] = [];
  const dialogueXCounts = new Map<number, number>();
  const charXCounts = new Map<number, number>();
  for (const lines of nonEdgeLinesPerPage) {
    for (const vl of lines) {
      if (vl.fromDualColumn) continue;
      if (vl.maxX - vl.minX >= 140 && vl.maxX <= docActionX + 445) {
        rightEdges.push(vl.maxX);
      }
      if (
        vl.minX >= docActionX + 45 &&
        vl.minX <= docActionX + 115 &&
        !/^[（(]/.test(vl.text) &&
        !STANDALONE_PAGE_NUM_SEGMENT_RE.test(vl.text)
      ) {
        const b = Math.round(vl.minX / 2) * 2;
        dialogueXCounts.set(b, (dialogueXCounts.get(b) || 0) + 1);
      }
    }
  }
  rightEdges.sort((a, b) => a - b);
  const docRightMargin =
    rightEdges.length > 0
      ? rightEdges[Math.floor((rightEdges.length - 1) * 0.95)]
      : 515;
  const docDialogueX = pickBucketPeak(dialogueXCounts, 3);

  const charMinX = Math.max(
    docActionX + 108,
    (docDialogueX ?? docActionX + 65) + 35
  );
  for (const lines of nonEdgeLinesPerPage) {
    for (const vl of lines) {
      if (vl.fromDualColumn) continue;
      if (
        vl.minX >= charMinX &&
        vl.minX <= docActionX + 215 &&
        vl.text.length <= 45 &&
        !/^[（(]/.test(vl.text) &&
        !STANDALONE_PAGE_NUM_SEGMENT_RE.test(vl.text)
      ) {
        const b = Math.round(vl.minX / 2) * 2;
        charXCounts.set(b, (charXCounts.get(b) || 0) + 1);
      }
    }
  }
  const docCharX = pickBucketPeak(charXCounts, 3);

  const headingFonts = new Map<string, number>();
  const headingSlugCounts = new Map<string, number>();
  const bodyFontStats = new Map<
    string,
    { dialogueCount: number; longProseCount: number; proseChars: number }
  >();
  const ensureBodyStat = (fn: string) => {
    let st = bodyFontStats.get(fn);
    if (!st) {
      st = { dialogueCount: 0, longProseCount: 0, proseChars: 0 };
      bodyFontStats.set(fn, st);
    }
    return st;
  };
  for (const lines of nonEdgeLinesPerPage) {
    for (const vl of lines) {
      if (!vl.fontName || vl.fromDualColumn) continue;
      if (isAnySlugline(vl.text)) {
        const anchor =
          Math.abs(vl.minX - docActionX) <= 18
            ? vl.minX
            : LEADING_SCENE_NUM_RE.test(vl.text) && vl.minX <= docActionX + 10
              ? docActionX
              : undefined;
        if (anchor !== undefined) {
          if (!headingFonts.has(vl.fontName)) {
            headingFonts.set(vl.fontName, anchor);
          }
          headingSlugCounts.set(
            vl.fontName,
            (headingSlugCounts.get(vl.fontName) || 0) + 1
          );
        }
      } else if (
        !BARE_HEADING_OPENER_RE.test(vl.text) &&
        !OMITTED_HEADING_RE.test(vl.text) &&
        !STANDALONE_PAGE_NUM_SEGMENT_RE.test(vl.text)
      ) {
        if (
          docDialogueX !== undefined &&
          Math.abs(vl.minX - docDialogueX) <= 15
        ) {
          const st = ensureBodyStat(vl.fontName);
          st.dialogueCount += 1;
          st.proseChars += vl.text.length;
        } else if (vl.maxX - vl.minX >= 220 && /[a-z]/.test(vl.text)) {
          const st = ensureBodyStat(vl.fontName);
          st.longProseCount += 1;
          st.proseChars += vl.text.length;
        } else if (
          vl.minX > docActionX + 45 &&
          vl.text.length <= 45 &&
          !TRANSITION_RE.test(vl.text)
        ) {
          const st = ensureBodyStat(vl.fontName);
          st.proseChars += vl.text.length;
        }
      }
    }
  }
  const bodyFonts = new Set<string>();
  for (const [fn, st] of bodyFontStats.entries()) {
    const slugCount = headingSlugCounts.get(fn) || 0;
    if (
      st.dialogueCount >= 2 ||
      (st.longProseCount >= Math.max(4, Math.ceil(slugCount * 0.5)) &&
        st.proseChars >= 800) ||
      (slugCount === 0 && (st.longProseCount >= 2 || st.proseChars >= 350))
    ) {
      bodyFonts.add(fn);
    }
  }
  // Single-page PDFs with only a few short lines still cleanly distinguish non-heading fonts
  if (bodyFonts.size === 0 && headingFonts.size > 0) {
    for (const [fn, st] of bodyFontStats.entries()) {
      if (!headingFonts.has(fn) && st.proseChars > 0) {
        bodyFonts.add(fn);
      }
    }
  }

  const hasDistinctHeadingFont = Array.from(headingFonts.keys()).some(
    (f) => !bodyFonts.has(f)
  );
  let slugGaps = 0;
  let slugDoubleCount = 0;
  let actionGaps = 0;
  let actionSingleCount = 0;
  if (!hasDistinctHeadingFont) {
    for (const lines of nonEdgeLinesPerPage) {
      for (let i = 1; i < lines.length; i += 1) {
        const cur = lines[i];
        const prev = lines[i - 1];
        if (cur.fromDualColumn || prev.fromDualColumn) continue;
        const dyPrev = prev.y - cur.y;
        if (dyPrev <= 0) continue;
        if (isAnySlugline(cur.text)) {
          slugGaps += 1;
          if (dyPrev >= docLineStep * 2.65) slugDoubleCount += 1;
        } else if (
          Math.abs(cur.minX - docActionX) <= 10 &&
          cur.text.length >= 25 &&
          /[a-z]/.test(cur.text) &&
          dyPrev >= docLineStep * 1.6
        ) {
          actionGaps += 1;
          if (dyPrev <= docLineStep * 2.3) actionSingleCount += 1;
        }
      }
    }
  }
  const hasDoubleSpaceHeadings =
    !hasDistinctHeadingFont &&
    slugGaps >= 3 &&
    slugDoubleCount / slugGaps >= 0.75 &&
    (actionGaps === 0 || actionSingleCount / actionGaps >= 0.75);

  return {
    docLineStep,
    docActionX,
    docRightMargin,
    docDialogueX,
    docCharX,
    headingFonts,
    bodyFonts,
    hasDoubleSpaceHeadings,
  };
}

// Reuse Fountain's explicit heading and character cues for the converter only.
// Font identities are scoped to one PDF. A font shared with body text is
// insufficient evidence for an unprefixed scene heading.
function markFdxLayout(
  lines: PdfVisualLine[],
  step: number,
  minPageX: number,
  profile: FdxDocProfile
) {
  const left = profile.docActionX ?? minPageX;
  const effectiveStep = Math.min(step, profile.docLineStep * 1.15);
  const maxGap = Math.min(effectiveStep * 1.45, 20);
  const { headingFonts, bodyFonts } = profile;
  const minRightTransX = Math.max(
    left + 210,
    (profile.docCharX ?? left + 140) + 55
  );

  let speakerX: number | undefined;
  let dialogueX: number | undefined;
  let inUnclosedParen = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.skipForFdx) continue;
    if (line.fromDualColumn) {
      speakerX = undefined;
      dialogueX = undefined;
      inUnclosedParen = false;
      continue;
    }
    const prev = i > 0 ? lines[i - 1] : undefined;
    const next = i + 1 < lines.length ? lines[i + 1] : undefined;
    const gap = prev ? prev.y - line.y : Infinity;
    const { text, minX, fontName } = line;
    // On sparse pages every gap can be a full blank line. In that case
    // the page's measured line step overestimates normal body leading.
    if (
      prev &&
      minX <= left + 12 &&
      Math.abs(minX - prev.minX) < 8 &&
      gap >= Math.max(line.height, prev.height) * 1.8 &&
      gap >= 20
    ) {
      line.forceBlankBefore = true;
    }
    const headingX = headingFonts.get(fontName);
    const isolated = gap > maxGap && (!next || line.y - next.y > maxGap);
    const isMirroredNumbered = /^(\d+[A-Za-z]?)\s+(.+?)\s+\1$/.test(text);
    const isDistinctHeadingFont =
      headingX !== undefined &&
      (Math.abs(minX - headingX) <= 10 ||
        (isMirroredNumbered && minX <= left + 10)) &&
      bodyFonts.size > 0 &&
      !bodyFonts.has(fontName);
    const isDoubleSpacedSecondary =
      profile.hasDoubleSpaceHeadings &&
      gap >= profile.docLineStep * 2.65 &&
      (!next || line.y - next.y >= profile.docLineStep * 1.6) &&
      Math.abs(minX - left) <= 10 &&
      text.length >= 3 &&
      text.length <= 56 &&
      /\p{Lu}/u.test(text) &&
      text === text.toUpperCase() &&
      !/[.!?]$/.test(text) &&
      !/\bTO:$/.test(text) &&
      !/:$/.test(text) &&
      !isAnySlugline(text) &&
      !BARE_HEADING_OPENER_RE.test(text) &&
      !OMITTED_HEADING_RE.test(text) &&
      !TRANSITION_RE.test(text) &&
      !PDF_WATERMARK_STAMP_RE.test(text) &&
      (!NON_CHARACTER_CAPS_RE.test(text) ||
        /\b(?:POV|TITLES?|MONTAGE|SERIES OF SHOTS|FLASHBACK|DREAM SEQUENCE)$/.test(
          text
        ));
    const isLeftIntercutOrMontage =
      isolated &&
      Math.abs(minX - left) <= 12 &&
      line.maxX < left + 340 &&
      /^(?:INTERCUT|MONTAGE|END\s+MONTAGE)\b/i.test(text) &&
      !/\bWITH:?$/i.test(text) &&
      !isAnySlugline(text);
    const isRightAlignedTransition =
      isolated &&
      text.length >= 2 &&
      text.length <= 48 &&
      /\p{L}/u.test(text) &&
      !STANDALONE_PAGE_NUM_SEGMENT_RE.test(text) &&
      !/^\*+$/.test(text) &&
      !OMITTED_HEADING_RE.test(text) &&
      !PDF_WATERMARK_STAMP_RE.test(text) &&
      !isRoundTrippableSceneNumberLabel(text) &&
      !isAnySlugline(text) &&
      ((minX >= minRightTransX && line.maxX >= profile.docRightMargin - 50) ||
        (/:$/.test(text) &&
          minX >= left + 195 &&
          line.maxX >= profile.docRightMargin - 35) ||
        /^INTERCUT\s+WITH:?$/i.test(text));

    if (
      isDistinctHeadingFont &&
      !isAnySlugline(text) &&
      !BARE_HEADING_OPENER_RE.test(text) &&
      !OMITTED_HEADING_RE.test(text) &&
      (!TRANSITION_RE.test(text) || /^THE END$/i.test(text)) &&
      !PDF_WATERMARK_STAMP_RE.test(text) &&
      text.length >= 3 &&
      /\p{L}/u.test(text) &&
      (isolated ||
        (gap > maxGap &&
          next &&
          !next.fromDualColumn &&
          next.fontName === fontName &&
          Math.abs(next.minX - minX) <= 10 &&
          line.y - next.y <= maxGap &&
          !isAnySlugline(next.text) &&
          !OMITTED_HEADING_RE.test(next.text) &&
          (!lines[i + 2] || next.y - lines[i + 2].y > maxGap)))
    ) {
      let headingText = text;
      if (!isolated && next) {
        headingText = joinWrappedHeadingText(text, next.text);
        next.skipForFdx = true;
      }
      // A production draft may print matching numbers on both margins
      // even for a secondary heading with no INT./EXT. prefix.
      const numbered = headingText.match(/^(\d+[A-Za-z]?)\s+(.+?)\s+\1$/);
      line.text = numbered
        ? `.${numbered[2]} #${numbered[1]}#`
        : `.${headingText}`;
      speakerX = undefined;
      dialogueX = undefined;
      inUnclosedParen = false;
      continue;
    }
    if (isDoubleSpacedSecondary || isLeftIntercutOrMontage) {
      const numbered = text.match(/^(\d+[A-Za-z]?)\s+(.+?)\s+\1$/);
      line.text = numbered ? `.${numbered[2]} #${numbered[1]}#` : `.${text}`;
      speakerX = undefined;
      dialogueX = undefined;
      inUnclosedParen = false;
      continue;
    }
    if (isRightAlignedTransition) {
      line.text = `> ${text}`;
      speakerX = undefined;
      dialogueX = undefined;
      inUnclosedParen = false;
      continue;
    }
    if (
      isolated &&
      /^(?:FADE IN:?|BACK TO SCENE|THE END|END OF ACT\b.*)$/i.test(text) &&
      line.maxX < left + 320
    ) {
      // Centered end titles and left-margin beats, unlike right-aligned cuts.
      line.text = `!${text}`;
      speakerX = undefined;
      dialogueX = undefined;
      inUnclosedParen = false;
      continue;
    }

    // A speaker is indented beyond both action and the following speech.
    // Do not confuse the end of a wrapped parenthetical with a speaker.
    if (
      !inUnclosedParen &&
      next &&
      !next.fromDualColumn &&
      minX >= left + 95 &&
      next.minX >= left + 35 &&
      minX - next.minX >= 22 &&
      line.y - next.y <= maxGap &&
      text.length <= 56 &&
      !/^[(@（]|[!?:.]$/.test(text) &&
      /\p{L}/u.test(text) &&
      !isAnySlugline(text) &&
      !isAnySlugline(next.text) &&
      !TRANSITION_RE.test(next.text) &&
      !(speakerX !== undefined && minX < speakerX - 15 && gap <= maxGap)
    ) {
      line.characterCue = true;
      speakerX = minX;
      dialogueX = undefined;
      inUnclosedParen = false;
    } else if (
      speakerX !== undefined &&
      minX >= left + 45 &&
      minX <= speakerX - 15 &&
      gap <= effectiveStep * 2 &&
      (inUnclosedParen ||
        dialogueX === undefined ||
        Math.abs(minX - dialogueX) <= 12 ||
        /^[（(]/.test(text))
    ) {
      if (inUnclosedParen) {
        if (text.includes(')') || text.includes('）')) {
          inUnclosedParen = false;
        }
      } else if (/^[（(]/.test(text)) {
        if (
          (text.startsWith('(') && !text.includes(')')) ||
          (text.startsWith('（') && !text.includes('）'))
        ) {
          inUnclosedParen = true;
        }
      } else {
        dialogueX ??= minX;
      }
      line.dialogueContinuation = true;
    } else {
      speakerX = undefined;
      dialogueX = undefined;
      inUnclosedParen = false;
      // Protect centered title cards / centered action lines from being parsed as Character cues
      if (
        profile.docDialogueX !== undefined &&
        minX >= profile.docDialogueX + 30 &&
        !/^[（(.!>]/.test(text) &&
        !isAnySlugline(text) &&
        !TRANSITION_RE.test(text) &&
        !STANDALONE_PAGE_NUM_SEGMENT_RE.test(text) &&
        !PDF_WATERMARK_STAMP_RE.test(text)
      ) {
        line.text = `!${text}`;
      }
    }
  }
}

const PDF_WATERMARK_STAMP_RE =
  /^(?:DRAFT|CONFIDENTIAL|WATERMARK|DO\s+NOT\s+(?:COPY|DISTRIBUTE)|COPY|PRELIMINARY|FOR\s+REVIEW\s+ONLY|INTERNAL\s+USE\s+ONLY|SCRIPT\s+COPY)$/i;

const STANDALONE_PAGE_NUM_SEGMENT_RE =
  /^(?:(?:page\s*)?\d{1,4}\.?|-\s*\d{1,4}\s*-|\d{1,4}\s*\/\s*\d{1,4})$/i;

/**
 * Reconstructs screenplay lines from raw `pdfjs` `getTextContent()` geometry:
 * - Filters rotated margin stamps / diagonal watermarks (`Math.abs(b) > 0.05 || Math.abs(c) > 0.05`)
 *   and oversized horizontal watermark stamps with an explicit review warning (P2-66)
 * - Separates wide-gap side-by-side dual-column blocks (e.g. dual dialogue `BEN | ELENA`) into
 *   clean sequential left/right column blocks without concatenating cues, while keeping running
 *   headers + page numbers, revision asterisks, and mirrored scene numbers intact (P2-66)
 * - Preserves real vertical paragraph breaks as blank lines (`gap > lineStep * 1.45`)
 * - Conservatively rejoins wrapped scene headings (including `[num] INT.` bare openers) strictly
 *   within font-anchored single-line spacing, never merging into completed headings (`- NIGHT`)
 *   or pulling single-font character/dialogue/action lines into headings (N35-C, N35-D, N36-D, N36-E).
 */
function extractGeometricPageLines(
  content: { items?: unknown[] },
  markDualLines = false
): ExtractedGeometricPage {
  const rawItems = Array.isArray(content.items) ? content.items : [];
  const warnings: string[] = [];
  let filteredRotatedOrWatermark = false;
  let detectedDualColumn = false;

  const horizontalItems: Array<{
    str: string;
    x: number;
    y: number;
    width: number;
    height: number;
    fontName: string;
  }> = [];

  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as PdfTextItemLike;
    // Skip empty AND whitespace-only items (pdfjs synthesizes wide `" "` spans across
    // multi-column gutters, e.g. width 198pt between side-by-side `BEN` and `ELENA`,
    // which would otherwise hide the true horizontal column gap). Single-space word
    // separation is reconstructed accurately from real inter-item x-gaps below (P2-66).
    if (typeof item.str !== 'string' || item.str.trim().length === 0) continue;
    const tr = Array.isArray(item.transform) ? item.transform : null;
    const a = tr && Number.isFinite(tr[0]) ? tr[0] : 12;
    const b = tr && Number.isFinite(tr[1]) ? tr[1] : 0;
    const c = tr && Number.isFinite(tr[2]) ? tr[2] : 0;
    const d = tr && Number.isFinite(tr[3]) ? tr[3] : 12;
    const x = tr && Number.isFinite(tr[4]) ? tr[4] : 0;
    const y = tr && Number.isFinite(tr[5]) ? tr[5] : 0;

    // P2-66: Exclude rotated margin labels (e.g. 90° "COPY") and diagonal watermarks (e.g. 45° "DRAFT")
    if (Math.abs(b) > 0.05 || Math.abs(c) > 0.05 || a < -0.05 || d < -0.05) {
      if (item.str.trim().length > 0) {
        filteredRotatedOrWatermark = true;
      }
      continue;
    }

    const fontSize =
      tr && Number.isFinite(tr[0]) && Number.isFinite(tr[1])
        ? Math.hypot(tr[0], tr[1])
        : Number.isFinite(item.height) && (item.height ?? 0) > 0
          ? (item.height as number)
          : 12;
    horizontalItems.push({
      str: item.str,
      x,
      y,
      width: Number.isFinite(item.width) ? (item.width as number) : 0,
      height: fontSize > 0 ? fontSize : 12,
      fontName: typeof item.fontName === 'string' ? item.fontName : '',
    });
  }

  if (horizontalItems.length === 0) {
    if (filteredRotatedOrWatermark) {
      warnings.push(
        'Rotated margin labels or diagonal/oversized watermark stamps were ignored during PDF extraction — please review scene headings and cast cues.'
      );
    }
    return {
      visualLines: [],
      lineStep: 13.5,
      minPageX: 0,
      warnings,
      filteredRotatedOrWatermark,
      detectedDualColumn,
    };
  }

  // Filter oversized horizontal watermark stamps (e.g. 48pt "DRAFT" / "CONFIDENTIAL")
  const sizes = horizontalItems
    .filter((it) => it.str.trim().length > 0)
    .map((it) => it.height)
    .sort((a, b) => a - b);
  const medianFontSize =
    sizes.length > 0 ? sizes[Math.floor(sizes.length / 2)] : 12;
  const positioned = horizontalItems.filter((it) => {
    const t = it.str.trim();
    if (
      t.length > 0 &&
      it.height >= Math.max(medianFontSize * 2.1, 24) &&
      PDF_WATERMARK_STAMP_RE.test(t)
    ) {
      filteredRotatedOrWatermark = true;
      return false;
    }
    return true;
  });

  if (positioned.length === 0) {
    if (filteredRotatedOrWatermark) {
      warnings.push(
        'Rotated margin labels or diagonal/oversized watermark stamps were ignored during PDF extraction — please review scene headings and cast cues.'
      );
    }
    return {
      visualLines: [],
      lineStep: 13.5,
      minPageX: 0,
      warnings,
      filteredRotatedOrWatermark,
      detectedDualColumn,
    };
  }

  positioned.sort((a, b) => b.y - a.y || a.x - b.x);

  const rawGroups: Array<typeof positioned> = [];
  for (const item of positioned) {
    const lastGroup = rawGroups[rawGroups.length - 1];
    if (lastGroup) {
      const ref = lastGroup[0];
      const tol = Math.max(2.5, Math.min(ref.height, item.height) * 0.35);
      if (Math.abs(item.y - ref.y) <= tol) {
        lastGroup.push(item);
        continue;
      }
    }
    rawGroups.push([item]);
  }

  const buildVisualSegment = (
    items: typeof positioned,
    yVal: number
  ): PdfVisualLine | null => {
    let lineText = '';
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxHeight = 0;
    const fontWeights = new Map<string, number>();

    for (let idx = 0; idx < items.length; idx += 1) {
      const cur = items[idx];
      if (idx > 0) {
        const prev = items[idx - 1];
        const prevEnd = prev.x + Math.max(0, prev.width);
        const gap = cur.x - prevEnd;
        const spaceThresh = Math.max(
          1.5,
          Math.min(prev.height, cur.height) * 0.22
        );
        if (
          gap > spaceThresh &&
          !lineText.endsWith(' ') &&
          !cur.str.startsWith(' ')
        ) {
          lineText += ' ';
        }
      }
      lineText += cur.str;
      const nonSpaceLen = cur.str.replace(/\s+/g, '').length;
      if (nonSpaceLen > 0) {
        if (cur.x < minX) minX = cur.x;
        const estWidth =
          cur.width > 0 ? cur.width : cur.str.length * cur.height * 0.6;
        if (cur.x + estWidth > maxX) maxX = cur.x + estWidth;
        if (cur.height > maxHeight) maxHeight = cur.height;
        if (cur.fontName) {
          fontWeights.set(
            cur.fontName,
            (fontWeights.get(cur.fontName) || 0) + nonSpaceLen
          );
        }
      }
    }

    const trimmed = lineText.trim();
    if (!trimmed) return null;

    let dominantFont = '';
    let dominantWeight = -1;
    for (const [fn, weight] of fontWeights.entries()) {
      if (weight > dominantWeight) {
        dominantWeight = weight;
        dominantFont = fn;
      }
    }

    return {
      text: trimmed,
      minX: Number.isFinite(minX) ? minX : 0,
      maxX: Number.isFinite(maxX) ? maxX : 0,
      y: yVal,
      height: maxHeight || 12,
      fontName: dominantFont,
    };
  };

  const visualLines: PdfVisualLine[] = [];
  let activeDual: {
    gutterX: number;
    left: PdfVisualLine[];
    right: PdfVisualLine[];
    lastY: number;
  } | null = null;

  const pushDualColumnSide = (
    side: PdfVisualLine[],
    forceBlankFirst: boolean
  ) => {
    if (side.length === 0) return;
    const isCueSide =
      markDualLines &&
      side.length >= 2 &&
      side.slice(1).some((s) => side[0].minX - s.minX >= 25) &&
      side[0].text.length <= 38 &&
      !/^[（(]/.test(side[0].text);
    for (let sIdx = 0; sIdx < side.length; sIdx += 1) {
      const seg = side[sIdx];
      visualLines.push({
        ...seg,
        ...(forceBlankFirst && sIdx === 0 ? { forceBlankBefore: true } : {}),
        ...(markDualLines ? { fromDualColumn: true } : {}),
        ...(isCueSide && sIdx === 0 ? { characterCue: true } : {}),
        ...(isCueSide && sIdx > 0 ? { dialogueContinuation: true } : {}),
      });
    }
  };

  const flushActiveDual = () => {
    if (!activeDual) return;
    pushDualColumnSide(activeDual.left, false);
    pushDualColumnSide(activeDual.right, true);
    activeDual = null;
  };

  // Strictly scoped PDF margin helper: merges narrowly-kerned single-digit scene numbers
  // (e.g. "1 0 INT. KITCHEN - DAY 1 0" -> "10 INT. KITCHEN - DAY 10") ONLY at left/right
  // scene-number margins immediately adjacent to a valid INT./EXT. slugline, never touching
  // body digits, ROOM 101, DAY 7, years, A31/B61/FB3C, or dual dialogue.
  const DIRECT_HEADING_START_RE =
    /^(?:INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.?|EXT\.?|EST\.?|INTERIOR\/EXTERIOR|EXTERIOR\/INTERIOR|INTERIOR|EXTERIOR)(?:\s+|-)/i;

  const mergeKernedPdfMarginSceneNumbers = (lineText: string): string => {
    const trimmed = lineText.trim();
    const leftMatch = trimmed.match(/^(\d(?:\s\d){1,2})([.、]?)\s+(.+)$/);
    if (!leftMatch) return lineText;
    const mergedLeftDigits = leftMatch[1].replace(/\s+/g, '');
    const punct = leftMatch[2];
    let rest = leftMatch[3].trim();
    const startsWithValidHeading =
      DIRECT_HEADING_START_RE.test(rest) &&
      (isAnySlugline(rest) || BARE_HEADING_OPENER_RE.test(rest));
    if (!startsWithValidHeading) return lineText;

    // Mirror-merge matching right-margin kerned digits (e.g. "... - DAY 1 0" -> "... - DAY 10")
    const rightMatch = rest.match(/\s+(\d(?:\s\d){1,2})([.、]?)(\*?)$/);
    if (rightMatch) {
      const mergedRightDigits = rightMatch[1].replace(/\s+/g, '');
      if (mergedRightDigits === mergedLeftDigits) {
        rest = `${rest.slice(0, rightMatch.index).trim()} ${mergedRightDigits}${rightMatch[2]}${rightMatch[3]}`;
      }
    }
    return `${mergedLeftDigits}${punct} ${rest}`;
  };

  for (const group of rawGroups) {
    group.sort((a, b) => a.x - b.x);
    const groupY = group[0].y;

    // Split same-baseline items wherever a wide horizontal column gutter appears
    const runs: Array<typeof positioned> = [[group[0]]];
    for (let idx = 1; idx < group.length; idx += 1) {
      const cur = group[idx];
      const prev = group[idx - 1];
      const prevEnd =
        prev.x +
        (prev.width > 0 ? prev.width : prev.str.length * prev.height * 0.6);
      const gap = cur.x - prevEnd;
      const colGapThresh = Math.max(Math.min(prev.height, cur.height) * 5, 55);
      if (gap > colGapThresh) {
        runs.push([cur]);
      } else {
        runs[runs.length - 1].push(cur);
      }
    }

    const segments = runs
      .map((r) => buildVisualSegment(r, groupY))
      .filter((s): s is PdfVisualLine => s !== null);

    if (segments.length === 0) continue;

    // Determine whether multi-segment baseline should remain joined (running header + page num,
    // revision asterisk, or numbered scene heading) vs split as side-by-side dual columns (P2-66).
    let treatAsSingleLine = segments.length === 1;
    let mergedSingleLineOverride: string | undefined;
    if (segments.length >= 2) {
      const combinedLine = buildVisualSegment(group, groupY);
      const combinedText = combinedLine?.text || '';
      const kernedMergedText = mergeKernedPdfMarginSceneNumbers(combinedText);
      const lastSegText = segments[segments.length - 1].text;
      const isHeaderWithPageNum =
        STANDALONE_PAGE_NUM_SEGMENT_RE.test(lastSegText);
      const isRevisionMark = /^\*+$/.test(lastSegText);
      const isHeadingRow =
        isAnySlugline(kernedMergedText) ||
        BARE_HEADING_OPENER_RE.test(kernedMergedText) ||
        OMITTED_HEADING_RE.test(kernedMergedText);
      if (isHeaderWithPageNum || isRevisionMark || isHeadingRow) {
        treatAsSingleLine = true;
        if (kernedMergedText !== combinedText) {
          mergedSingleLineOverride = kernedMergedText;
        }
      }
    }

    if (treatAsSingleLine) {
      const rawMergedSeg =
        segments.length === 1 ? segments[0] : buildVisualSegment(group, groupY);
      if (!rawMergedSeg) continue;
      const normalizedSegText =
        mergedSingleLineOverride ??
        mergeKernedPdfMarginSceneNumbers(rawMergedSeg.text);
      const mergedSeg =
        normalizedSegText !== rawMergedSeg.text
          ? { ...rawMergedSeg, text: normalizedSegText }
          : rawMergedSeg;
      if (activeDual) {
        const dy = activeDual.lastY - groupY;
        const canContinueColumn =
          dy >= 0 &&
          dy <= 22 &&
          !isAnySlugline(mergedSeg.text) &&
          !BARE_HEADING_OPENER_RE.test(mergedSeg.text) &&
          !OMITTED_HEADING_RE.test(mergedSeg.text);
        if (canContinueColumn && mergedSeg.minX >= activeDual.gutterX - 20) {
          activeDual.right.push(mergedSeg);
          activeDual.lastY = groupY;
          continue;
        }
        if (canContinueColumn && mergedSeg.maxX <= activeDual.gutterX + 20) {
          activeDual.left.push(mergedSeg);
          activeDual.lastY = groupY;
          continue;
        }
        flushActiveDual();
        visualLines.push({ ...mergedSeg, forceBlankBefore: true });
        continue;
      }
      visualLines.push(mergedSeg);
      continue;
    }

    // Genuine multi-column baseline (e.g. side-by-side dual dialogue BEN | ELENA)
    detectedDualColumn = true;
    if (segments.length === 2) {
      const [leftSeg, rightSeg] = segments;
      const gutterX = (leftSeg.maxX + rightSeg.minX) / 2;
      if (
        activeDual &&
        activeDual.lastY - groupY <= 40 &&
        Math.abs(gutterX - activeDual.gutterX) <= 80
      ) {
        activeDual.left.push(leftSeg);
        activeDual.right.push(rightSeg);
        activeDual.lastY = groupY;
      } else {
        flushActiveDual();
        activeDual = {
          gutterX,
          left: [leftSeg],
          right: [rightSeg],
          lastY: groupY,
        };
      }
    } else {
      flushActiveDual();
      for (let sIdx = 0; sIdx < segments.length; sIdx += 1) {
        const seg = segments[sIdx];
        visualLines.push({
          ...seg,
          ...(sIdx > 0 ? { forceBlankBefore: true } : {}),
          ...(markDualLines ? { fromDualColumn: true } : {}),
        });
      }
    }
  }
  flushActiveDual();

  if (filteredRotatedOrWatermark) {
    warnings.push(
      'Rotated margin labels or diagonal/oversized watermark stamps were ignored during PDF extraction — please review scene headings and cast cues.'
    );
  }
  if (detectedDualColumn) {
    warnings.push(
      'Side-by-side dual-column layout was detected and separated by column during PDF extraction — please review dual dialogue and cast cues.'
    );
  }

  if (visualLines.length === 0) {
    return {
      visualLines,
      lineStep: 13.5,
      minPageX: 0,
      warnings,
      filteredRotatedOrWatermark,
      detectedDualColumn,
    };
  }

  // Single-line vertical step via lower quartile of positive line gaps [6, 40] pt
  // (adapts cleanly to both standard 12-13.5pt screenplays and double-spaced 26pt PDFs
  // without inserting phantom blank lines between Character cues and Dialogue).
  const positiveGaps: number[] = [];
  for (let i = 1; i < visualLines.length; i += 1) {
    if (visualLines[i].forceBlankBefore) continue;
    const dy = visualLines[i - 1].y - visualLines[i].y;
    if (dy >= 6 && dy <= 40) positiveGaps.push(dy);
  }
  positiveGaps.sort((a, b) => a - b);
  const lineStep =
    positiveGaps.length >= 2
      ? positiveGaps[Math.floor((positiveGaps.length - 1) * 0.25)]
      : positiveGaps.length === 1 && positiveGaps[0] <= 18
        ? positiveGaps[0]
        : 13.5;

  const minPageX = visualLines.reduce(
    (m, l) => Math.min(m, l.minX),
    Number.POSITIVE_INFINITY
  );

  return {
    visualLines,
    lineStep,
    minPageX,
    warnings,
    filteredRotatedOrWatermark,
    detectedDualColumn,
  };
}

function serializeGeometricPageLines(
  page: ExtractedGeometricPage,
  fdxProfile?: FdxDocProfile
): {
  text: string;
  warnings: string[];
} {
  const { visualLines, lineStep, minPageX, warnings } = page;
  if (visualLines.length === 0) return { text: '', warnings };

  // Identify fonts used by body prose, indented lines, or standalone paragraphs after blank gaps,
  // plus check whether the entire page is single-font (N36-D).
  // Single-font PDFs or headings sharing body font MUST ONLY merge continuations satisfying
  // `isSafePlainTextHeadingContinuation`, never swallowing `BEN` / `WE RIDE AT NIGHT` / `THE GUN FIRES`.
  const allPageFonts = new Set(
    visualLines.map((l) => l.fontName).filter(Boolean)
  );
  const bodyProseFontCounts = new Map<string, number>();
  for (let i = 0; i < visualLines.length; i += 1) {
    const vl = visualLines[i];
    if (
      !vl.fontName ||
      isAnySlugline(vl.text) ||
      BARE_HEADING_OPENER_RE.test(vl.text)
    ) {
      continue;
    }
    const isSentenceProse = /[.!?]$/.test(vl.text) && /[a-z]/.test(vl.text);
    const isIndentedBlock = vl.minX > minPageX + 24;
    const afterParagraphBreak =
      i > 0 &&
      (vl.forceBlankBefore || visualLines[i - 1].y - vl.y > lineStep * 1.45);
    if (isSentenceProse || isIndentedBlock || afterParagraphBreak) {
      bodyProseFontCounts.set(
        vl.fontName,
        (bodyProseFontCounts.get(vl.fontName) || 0) + vl.text.length
      );
    }
  }

  const isPdfParenLine = (vl: PdfVisualLine): boolean => {
    const t = vl.text.trim();
    return (
      (t.startsWith('(') && t.endsWith(')')) ||
      (t.startsWith('（') && t.endsWith('）'))
    );
  };

  const looksLikePdfCueOrParen = (vl: PdfVisualLine): boolean => {
    const t = vl.text.trim();
    if (!t || t.length > 42) return false;
    if (isPdfParenLine(vl)) return true;
    const { cleaned } = stripCharacterCueExtensions(t);
    if (
      !cleaned ||
      isAnySlugline(t) ||
      BARE_HEADING_OPENER_RE.test(t) ||
      TRANSITION_RE.test(t) ||
      /[.!?]$/.test(cleaned) ||
      /[-–—]$/.test(cleaned)
    ) {
      return false;
    }
    const stripped = cleaned
      .replace(/\([^)]*\)/g, '')
      .replace(/（[^）]*）/g, '')
      .replace(/\[[^\]]*\]/g, '')
      .trim();
    if (stripped.length < 2) return false;
    if (
      /\p{Lu}/u.test(stripped) &&
      stripped === stripped.toUpperCase() &&
      stripped !== stripped.toLowerCase()
    ) {
      return true;
    }
    return /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]{2,8}$/u.test(
      stripped
    );
  };

  // Preserve layout cues for FDX without changing the breakdown parser's scene boundaries.
  if (fdxProfile) {
    markFdxLayout(visualLines, lineStep, minPageX, fdxProfile);
  }

  const outLines: string[] = [];
  let prevWasCueOrParen = false;
  let activeCueX: number | null = null;
  let activeDialogueX: number | null = null;
  let seenNonMetaLineOnPage = false;
  let inTopOfPageDialogueRun = false;
  let prevEmittedLine: PdfVisualLine | null = null;
  for (let i = 0; i < visualLines.length; i += 1) {
    const cur = visualLines[i];
    if (cur.skipForFdx) continue;
    const prev = prevEmittedLine;
    const prevWasCueAtStep: boolean = prevWasCueOrParen;
    let emittedBlankBefore = false;
    if (prev) {
      const prevGap = prev.y - cur.y;
      const rightJump = cur.minX - prev.minX >= 32;
      const leftJump = prev.minX - cur.minX >= 32;
      const keepCueToDialogueAttached =
        leftJump &&
        prevWasCueAtStep &&
        !isAnySlugline(cur.text) &&
        !BARE_HEADING_OPENER_RE.test(cur.text) &&
        !TRANSITION_RE.test(cur.text);
      if (
        cur.forceBlankBefore ||
        (!cur.dialogueContinuation &&
          (prevGap > lineStep * 1.45 ||
            rightJump ||
            (leftJump && !keepCueToDialogueAttached)))
      ) {
        outLines.push('');
        emittedBlankBefore = true;
        activeDialogueX = null;
        activeCueX = null;
        inTopOfPageDialogueRun = false;
      }
    }

    const cleanedForOmitted = cur.text
      .replace(/\s+#[^#\n]+#\s*$/, '')
      .replace(/\s+\*+$/, '')
      .trim();
    const isBareOpener = BARE_HEADING_OPENER_RE.test(cur.text);
    const isHeading =
      (isAnySlugline(cur.text) || isBareOpener) &&
      !OMITTED_HEADING_RE.test(cleanedForOmitted);

    if (isHeading && cur.fontName) {
      seenNonMetaLineOnPage = true;
      inTopOfPageDialogueRun = false;
      prevWasCueOrParen = false;
      activeCueX = null;
      activeDialogueX = null;
      const headingSharesBodyFont =
        allPageFonts.size <= 1 ||
        (bodyProseFontCounts.get(cur.fontName) || 0) > 0;
      let mergedHeading = cur.text;
      let lastIdx = i;
      for (let j = i + 1; j < visualLines.length; j += 1) {
        const next = visualLines[j];
        if (next.skipForFdx) continue;
        if (next.forceBlankBefore) break;
        const dy = visualLines[j - 1].y - next.y;
        // N36-D: Anchor heading continuation spacing strictly to font size so sparse 24pt
        // 12pt-font PDFs never merge separate action paragraphs into a heading, while still
        // joining compact 14pt wrapped headings (including 6pt+10pt 64-char scene numbers).
        const refFontSize = Math.max(cur.height, next.height);
        const maxHeadingContGap = Math.min(
          Math.max(lineStep * 1.38, refFontSize * 1.25),
          Math.max(refFontSize * 1.65, 17.5)
        );
        if (dy < 0 || dy > maxHeadingContGap) break;
        if (Math.abs(next.minX - cur.minX) > 12) break;
        if (next.fontName !== cur.fontName) break;
        if (
          isAnySlugline(next.text) ||
          BARE_HEADING_OPENER_RE.test(next.text) ||
          OMITTED_HEADING_RE.test(next.text) ||
          TRANSITION_RE.test(next.text)
        ) {
          break;
        }
        if (sluglineHasCanonicalTimeTail(mergedHeading)) {
          break;
        }
        if (
          headingSharesBodyFont &&
          !isSafePlainTextHeadingContinuation(mergedHeading, next.text)
        ) {
          break;
        }
        mergedHeading = joinWrappedHeadingText(mergedHeading, next.text);
        lastIdx = j;
      }
      outLines.push(mergedHeading);
      prevEmittedLine = visualLines[lastIdx];
      i = lastIdx;
      continue;
    }

    const curIsParen = isPdfParenLine(cur);
    const curIsTransition =
      TRANSITION_RE.test(cur.text) || cur.text.startsWith('>');
    const curIsMetaPageNum =
      !seenNonMetaLineOnPage && STANDALONE_PAGE_NUM_SEGMENT_RE.test(cur.text);
    const curJumpedLeftFromCue: boolean =
      prev !== null && prevWasCueAtStep && prev.minX - cur.minX >= 20;

    // N38-D: Preserve explicit PDF dialogue-column geometry (e.g. Character x=250 -> Dialogue x=180)
    // so uppercase shouted dialogue inside the dialogue column (`NOT NOW`, `I MEAN IT`) is never
    // promoted to a fictitious speaking character in Cast DOOD.
    let markAsPdfDialogueColumn = false;
    const isAtDocDialogueColumn =
      fdxProfile?.docDialogueX !== undefined &&
      fdxProfile.docDialogueX >= fdxProfile.docActionX + 45 &&
      Math.abs(cur.minX - fdxProfile.docDialogueX) <= 12;
    const isTopOfPageDialogueContinuation =
      !curIsMetaPageNum &&
      !isHeading &&
      !curIsTransition &&
      !cur.characterCue &&
      !/^[.!>]/.test(cur.text) &&
      activeCueX === null &&
      ((!seenNonMetaLineOnPage && isAtDocDialogueColumn) ||
        (inTopOfPageDialogueRun &&
          !emittedBlankBefore &&
          (isAtDocDialogueColumn || curIsParen)));

    if (curIsTransition) {
      activeCueX = null;
      activeDialogueX = null;
      prevWasCueOrParen = false;
      inTopOfPageDialogueRun = false;
    } else if (isTopOfPageDialogueContinuation) {
      inTopOfPageDialogueRun = true;
      markAsPdfDialogueColumn = true;
      prevWasCueOrParen = curIsParen;
    } else if (cur.fromDualColumn && cur.dialogueContinuation && !curIsParen) {
      markAsPdfDialogueColumn = true;
      prevWasCueOrParen = false;
    } else if (curIsParen) {
      prevWasCueOrParen = true;
      if (
        fdxProfile &&
        !seenNonMetaLineOnPage &&
        cur.minX >= fdxProfile.docActionX + 45
      ) {
        markAsPdfDialogueColumn = true;
        inTopOfPageDialogueRun = true;
      }
    } else if (
      !emittedBlankBefore &&
      activeCueX !== null &&
      !isHeading &&
      ((curJumpedLeftFromCue && activeCueX - cur.minX >= 25) ||
        (activeDialogueX !== null &&
          Math.abs(cur.minX - activeDialogueX) <= 12 &&
          activeCueX - cur.minX >= 25))
    ) {
      if (activeDialogueX === null) {
        activeDialogueX = cur.minX;
      }
      markAsPdfDialogueColumn = true;
      prevWasCueOrParen = false;
    } else {
      const curLooksLikeCue: boolean =
        !curJumpedLeftFromCue &&
        (Boolean(cur.characterCue) || looksLikePdfCueOrParen(cur));
      prevWasCueOrParen = curLooksLikeCue;
      if (curLooksLikeCue) {
        activeCueX = cur.minX;
        activeDialogueX = null;
        inTopOfPageDialogueRun = false;
      } else if (emittedBlankBefore) {
        activeCueX = null;
        activeDialogueX = null;
        inTopOfPageDialogueRun = false;
      }
    }

    if (!curIsMetaPageNum) {
      seenNonMetaLineOnPage = true;
    }
    prevEmittedLine = cur;

    outLines.push(
      markAsPdfDialogueColumn
        ? `${PDF_DIALOGUE_COLUMN_MARKER}${cur.text}`
        : cur.characterCue
          ? `@${cur.text}`
          : cur.text
    );
  }

  return { text: outLines.join('\n'), warnings };
}

function extractGeometricPageText(content: { items?: unknown[] }): {
  text: string;
  warnings: string[];
} {
  return serializeGeometricPageLines(extractGeometricPageLines(content, false));
}

/**
 * Extracts per-page text from a PDF Buffer using `unpdf` / `pdfjs` geometry (Node/Edge safe),
 * preserves real paragraph breaks & geometrically wrapped scene headings, detects scanned
 * image-only, password-protected, and corrupted PDFs, and strips headers/page numbers/revision marks.
 */
export async function extractPdfPagesFromBuffer(
  buffer: ArrayBuffer | Uint8Array,
  forFdxConversion = false
): Promise<{
  pages: string[];
  cleanedText: string;
  cleanedTextWithGeometry: string;
  stats: PdfCleanupStats;
  warnings: string[];
  coverTitle?: string;
  coverAuthor?: string;
}> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  // Pass an isolated copy so PDF.js worker transfer never detaches the caller's ArrayBuffer
  const uint8 =
    buffer instanceof Uint8Array
      ? buffer.slice()
      : new Uint8Array(buffer.slice(0));
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;
  try {
    pdf = await getDocumentProxy(uint8);
    if (
      typeof pdf.numPages === 'number' &&
      pdf.numPages > MAX_PDF_PHYSICAL_PAGES
    ) {
      throw new ScreenplayLimitError(
        `This PDF contains ${pdf.numPages} physical pages, exceeding the ${MAX_PDF_PHYSICAL_PAGES}-page PDF extraction safety limit (screenplay passes also support up to ${MAX_SCREENPLAY_PAGES} screenplay pages).`,
        { physicalPages: pdf.numPages }
      );
    }

    let pages: string[] = [];
    const warningSet = new Set<string>();
    let coverTitle: string | undefined;
    let coverAuthor: string | undefined;
    if (
      typeof pdf.numPages === 'number' &&
      pdf.numPages >= 1 &&
      typeof pdf.getPage === 'function'
    ) {
      if (forFdxConversion) {
        const rawPages: ExtractedGeometricPage[] = [];
        for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
          const page = await pdf.getPage(pageNum);
          const textContent = await page.getTextContent();
          const extractedRaw = extractGeometricPageLines(textContent, true);
          rawPages.push(extractedRaw);
          for (const w of extractedRaw.warnings) {
            warningSet.add(w);
          }
        }
        let bodyStartIdx = 0;
        if (rawPages.length >= 2) {
          const tp = detectTitlePageAndExtractMeta(rawPages[0].visualLines);
          if (tp.isTitlePage) {
            bodyStartIdx = 1;
            coverTitle = tp.coverTitle;
            coverAuthor = tp.coverAuthor;
            if (
              rawPages.length >= 5 &&
              isEpigraphFlyleaf(rawPages[1].visualLines)
            ) {
              bodyStartIdx = 2;
            }
          }
        }
        const bodyPages = rawPages.slice(bodyStartIdx);
        const fdxProfile = buildFdxDocProfile(bodyPages);
        for (const bp of bodyPages) {
          pages.push(serializeGeometricPageLines(bp, fdxProfile).text);
        }
      } else {
        for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
          const page = await pdf.getPage(pageNum);
          const textContent = await page.getTextContent();
          const extractedPage = extractGeometricPageText(textContent);
          pages.push(extractedPage.text);
          for (const w of extractedPage.warnings) {
            warningSet.add(w);
          }
        }
      }
    }

    if (pages.length === 0 || pages.every((p) => p.trim().length === 0)) {
      const result = await extractText(pdf, { mergePages: false });
      pages = Array.isArray(result.text)
        ? result.text.map((p) => String(p || ''))
        : [String(result.text || '')];
    }

    const { cleanedText: rawCleanedText, stats } = cleanExtractedPdfPages(
      pages,
      forFdxConversion
    );
    const cleanedText = stripPdfDialogueMarker(rawCleanedText);
    const cleanPages = pages.map((p) => stripPdfDialogueMarker(p));

    // Unicode-aware scanned PDF detection (supports Latin, CJK, Cyrillic, Arabic, etc.)
    const letterMatches = cleanedText.match(/\p{L}/gu);
    const letterCount = letterMatches ? letterMatches.length : 0;
    const avgCharsPerPage =
      cleanPages.length > 0 ? letterCount / cleanPages.length : letterCount;
    if (
      cleanPages.length >= 1 &&
      (letterCount < 25 || (cleanPages.length >= 2 && avgCharsPerPage < 15))
    ) {
      throw new ScannedPdfError();
    }

    return {
      pages: cleanPages,
      cleanedText,
      cleanedTextWithGeometry: rawCleanedText,
      stats,
      warnings: Array.from(warningSet),
      ...(coverTitle ? { coverTitle } : {}),
      ...(coverAuthor ? { coverAuthor } : {}),
    };
  } catch (error) {
    if (
      error instanceof ScreenplayLimitError ||
      error instanceof ScannedPdfError ||
      error instanceof PasswordProtectedPdfError ||
      error instanceof CorruptedPdfError
    ) {
      throw error;
    }
    const errName = error instanceof Error ? error.name : '';
    const errMsg = error instanceof Error ? error.message : String(error ?? '');
    if (
      errMsg.includes('exceeding the 200-page PDF extraction safety limit') ||
      errMsg.includes('exceeding the 200-page screenplay limit')
    ) {
      throw error;
    }
    if (errName === 'PasswordException' || /password/i.test(errMsg)) {
      throw new PasswordProtectedPdfError();
    }
    throw new CorruptedPdfError();
  } finally {
    if (pdf) {
      const destroyable = pdf as unknown as {
        destroy?: () => Promise<void> | void;
        loadingTask?: { destroy?: () => Promise<void> | void };
      };
      await Promise.resolve(destroyable.destroy?.()).catch(() => {});
      await Promise.resolve(destroyable.loadingTask?.destroy?.()).catch(
        () => {}
      );
    }
  }
}

/**
 * Extracts cleaned text (preserving `\f` page breaks) from a PDF Buffer.
 */
export async function extractTextFromPdfBuffer(
  buffer: ArrayBuffer | Uint8Array
): Promise<string> {
  const { cleanedText } = await extractPdfPagesFromBuffer(buffer);
  return cleanedText;
}

function bytesStartWith(bytes: Uint8Array, prefix: number[]): boolean {
  if (bytes.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i += 1) {
    if (bytes[i] !== prefix[i]) return false;
  }
  return true;
}

function bytesMatchAsciiAt(
  bytes: Uint8Array,
  offset: number,
  ascii: string
): boolean {
  if (bytes.length < offset + ascii.length) return false;
  for (let i = 0; i < ascii.length; i += 1) {
    if (bytes[offset + i] !== ascii.charCodeAt(i)) return false;
  }
  return true;
}

function validateUploadExtensionAndMagicBytes(params: {
  fileName: string;
  bytes?: Uint8Array;
  text?: string;
}): { format: 'fdx' | 'fountain' | 'pdf' | 'txt'; decodedBytesText: string } {
  const trimmedName = (params.fileName || '').trim();
  const lastDot = trimmedName.lastIndexOf('.');
  const hasExt = lastDot > 0 && lastDot < trimmedName.length - 1;
  const ext = hasExt ? trimmedName.slice(lastDot + 1).toLowerCase() : 'txt';

  if (OFFICE_EXTENSIONS.has(ext)) {
    throw new UnsupportedFormatError(OFFICE_FORMAT_MESSAGE, ext);
  }
  if (IMAGE_EXTENSIONS.has(ext)) {
    throw new UnsupportedFormatError(IMAGE_FORMAT_MESSAGE, ext);
  }
  if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
    throw new UnsupportedFormatError(
      `Unsupported file format (.${ext}). Please upload a screenplay in .fdx, .fountain, text-based .pdf, or plain .txt format.`,
      ext
    );
  }

  const format: 'fdx' | 'fountain' | 'pdf' | 'txt' =
    ext === 'fdx' || ext === 'xml'
      ? 'fdx'
      : ext === 'fountain' || ext === 'spmd'
        ? 'fountain'
        : ext === 'pdf'
          ? 'pdf'
          : 'txt';

  const bytes = params.bytes;
  if (bytes && bytes.length > 0) {
    // ZIP / DOCX / Pages / ODT magic bytes (PK\x03\x04 or PK\x05\x06)
    if (
      bytesStartWith(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
      bytesStartWith(bytes, [0x50, 0x4b, 0x05, 0x06])
    ) {
      throw new UnsupportedFormatError(OFFICE_FORMAT_MESSAGE, 'docx');
    }
    // Legacy Word .doc OLE2 Compound Document (\xD0\xCF\x11\xE0)
    if (bytesStartWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) {
      throw new UnsupportedFormatError(OFFICE_FORMAT_MESSAGE, 'doc');
    }
    // Image magic bytes: PNG, JPEG, GIF, WEBP
    if (bytesStartWith(bytes, [0x89, 0x50, 0x4e, 0x47])) {
      throw new UnsupportedFormatError(IMAGE_FORMAT_MESSAGE, 'png');
    }
    if (bytesStartWith(bytes, [0xff, 0xd8, 0xff])) {
      throw new UnsupportedFormatError(IMAGE_FORMAT_MESSAGE, 'jpg');
    }
    if (
      bytesMatchAsciiAt(bytes, 0, 'GIF87a') ||
      bytesMatchAsciiAt(bytes, 0, 'GIF89a')
    ) {
      throw new UnsupportedFormatError(IMAGE_FORMAT_MESSAGE, 'gif');
    }
    if (
      bytesMatchAsciiAt(bytes, 0, 'RIFF') &&
      bytesMatchAsciiAt(bytes, 8, 'WEBP')
    ) {
      throw new UnsupportedFormatError(IMAGE_FORMAT_MESSAGE, 'webp');
    }
    // RTF header ({\rtf), tolerating optional leading BOM/whitespace
    let startOffset = 0;
    if (bytesStartWith(bytes, [0xef, 0xbb, 0xbf])) startOffset = 3;
    while (
      startOffset < bytes.length &&
      (bytes[startOffset] === 0x20 ||
        bytes[startOffset] === 0x09 ||
        bytes[startOffset] === 0x0a ||
        bytes[startOffset] === 0x0d)
    ) {
      startOffset += 1;
    }
    if (bytesMatchAsciiAt(bytes, startOffset, '{\\rtf')) {
      throw new UnsupportedFormatError(OFFICE_FORMAT_MESSAGE, 'rtf');
    }

    // PDF file uploaded with a non-.pdf extension
    if (format !== 'pdf' && bytesMatchAsciiAt(bytes, startOffset, '%PDF-')) {
      throw new UnsupportedFormatError(
        'This file is a PDF with a non-.pdf extension. Rename it to end in .pdf and upload again.',
        'pdf'
      );
    }

    if (format !== 'pdf') {
      // P2-34: Decode genuine UTF-16 LE / BE BOM text uploads BEFORE NUL-byte binary rejection
      const isUtf16LeBom =
        bytes.length >= 2 &&
        bytes.length % 2 === 0 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xfe &&
        !(bytes.length >= 4 && bytes[2] === 0x00 && bytes[3] === 0x00);
      const isUtf16BeBom =
        bytes.length >= 2 &&
        bytes.length % 2 === 0 &&
        bytes[0] === 0xfe &&
        bytes[1] === 0xff;

      let decoded: string;
      if (isUtf16LeBom || isUtf16BeBom) {
        decoded = new TextDecoder(
          isUtf16LeBom ? 'utf-16le' : 'utf-16be'
        ).decode(bytes.subarray(2));
        // P2-41: Scan the ENTIRE decoded text for illegal NUL code units (no 2048-char blind spot)
        if (decoded.includes('\u0000')) {
          throw new UnsupportedFormatError(
            'This file appears to be binary data rather than screenplay text. Export your script as a text-based PDF, .fdx, .fountain, or UTF-8 .txt file.',
            'binary'
          );
        }
        if (/^\s*\{\\rtf/i.test(decoded)) {
          throw new UnsupportedFormatError(OFFICE_FORMAT_MESSAGE, 'rtf');
        }
      } else {
        // P2-41: Scan the ENTIRE byte payload for illegal NUL bytes (no 2048-byte blind spot)
        if (bytes.includes(0x00)) {
          throw new UnsupportedFormatError(
            'This file appears to be binary data rather than screenplay text. Export your script as a text-based PDF, .fdx, .fountain, or UTF-8 .txt file.',
            'binary'
          );
        }
        decoded = new TextDecoder('utf-8').decode(bytes);
      }

      let replacementCount = 0;
      for (let i = 0; i < decoded.length; i += 1) {
        if (decoded.charCodeAt(i) === 0xfffd) replacementCount += 1;
      }
      if (decoded.length > 0 && replacementCount / decoded.length > 0.02) {
        throw new UnsupportedFormatError(
          "This file appears to contain binary or non-UTF-8 data that can't be parsed as screenplay text. Export your script as a text-based PDF, .fdx, .fountain, or UTF-8 .txt file.",
          'binary'
        );
      }
      return { format, decodedBytesText: decoded.replace(/^\uFEFF/, '') };
    }
  }

  if (format !== 'pdf' && params.text) {
    if (params.text.includes('\u0000')) {
      throw new UnsupportedFormatError(
        'This file appears to be binary data rather than screenplay text. Export your script as a text-based PDF, .fdx, .fountain, or UTF-8 .txt file.',
        'binary'
      );
    }
    if (/^\s*\{\\rtf/i.test(params.text)) {
      throw new UnsupportedFormatError(OFFICE_FORMAT_MESSAGE, 'rtf');
    }
  }

  return { format, decodedBytesText: '' };
}

/**
 * High-level universal parser entry point for `.fdx`, `.fountain`, `.pdf`, `.txt`.
 */
export async function parseUploadedScreenplay(input: {
  fileName: string;
  text?: string;
  pdfBuffer?: ArrayBuffer | Uint8Array;
  forFdxConversion?: boolean;
  bytes?: Uint8Array;
}): Promise<ParsedScript & { fdxOpening?: ScriptBlock[] }> {
  const startedAt = Date.now();
  const { format, decodedBytesText } = validateUploadExtensionAndMagicBytes({
    fileName: input.fileName,
    bytes: input.bytes,
    text: input.text,
  });

  if (format === 'fdx') {
    const raw = (input.text || decodedBytesText).replace(/^\uFEFF/, '');
    const parsed = parseFdxText(raw, input.fileName);
    return finalizeParsedScript({
      ...parsed,
      fileName: input.fileName,
      format,
      startedAt,
    });
  }

  let rawText = (input.text || decodedBytesText).replace(/^\uFEFF/, '');
  let pdfCleanupStats: PdfCleanupStats | undefined;
  let pdfExtractionWarnings: string[] = [];
  let coverTitle: string | undefined;
  let coverAuthor: string | undefined;
  const pdfBuf =
    input.pdfBuffer || (format === 'pdf' ? input.bytes : undefined);
  if (format === 'pdf' && pdfBuf) {
    const extracted = await extractPdfPagesFromBuffer(
      pdfBuf,
      input.forFdxConversion
    );
    rawText = extracted.cleanedTextWithGeometry;
    pdfCleanupStats = extracted.stats;
    pdfExtractionWarnings = extracted.warnings;
    coverTitle = extracted.coverTitle;
    coverAuthor = extracted.coverAuthor;
  }

  const parsed = parsePlainOrFountainText(
    rawText,
    input.fileName,
    format === 'pdf' && input.forFdxConversion
  );
  const defaultTitle = input.fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ');
  const finalTitle =
    format === 'pdf' &&
    input.forFdxConversion &&
    coverTitle &&
    parsed.title === defaultTitle
      ? coverTitle
      : parsed.title;
  const finalAuthor =
    format === 'pdf' && input.forFdxConversion && !parsed.author && coverAuthor
      ? coverAuthor
      : parsed.author;
  const combinedWarnings = Array.from(
    new Set([...pdfExtractionWarnings, ...(parsed.parseWarnings || [])])
  );
  const result = finalizeParsedScript({
    title: finalTitle,
    author: finalAuthor,
    fileName: input.fileName,
    format,
    scenes: parsed.scenes,
    startedAt,
    usedFallback: parsed.usedFallback,
    pdfCleanupStats,
    omittedSceneNumbers: parsed.omittedSceneNumbers,
    parseWarnings: combinedWarnings.length > 0 ? combinedWarnings : undefined,
    looksLikeTwoColumnAv: parsed.looksLikeTwoColumnAv,
  });
  return parsed.fdxOpening
    ? { ...result, fdxOpening: parsed.fdxOpening }
    : result;
}

/**
 * Alias for `parseUploadedScreenplay` — parses `.fdx`, `.fountain`, text `.pdf`, or `.txt`
 * into an OSBS v1.0 compliant `ParsedScript` AST.
 */
export const parseScreenplay = parseUploadedScreenplay;
