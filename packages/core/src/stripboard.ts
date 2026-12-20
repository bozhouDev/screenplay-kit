export { formatEighths } from './eighths.js';

import {
  OSBS_SCHEMA_VERSION,
  type DayScheduleMetric,
  type DepartmentCode,
  type DisplayDayMeta,
  type DoodDayCode,
  type DoodDayColumn,
  type DoodDocument,
  type DoodRow,
  type DuplicateElementGroup,
  type OptimizeStrategy,
  type ParsedScript,
  type ScheduleImpact,
  type ScriptScene,
  type StripColorPalette,
  type StripboardBanner,
  type StripboardDay,
  type StripboardDocument,
  type StripboardStrip,
  type TurnaroundAlert,
} from './types.js';

export function normalizeLocKey(loc: string): string {
  return loc
    .toUpperCase()
    .replace(/\s*[-–—]\s*(CONT\.?|CONTINUOUS|LATER|SAME TIME).*$/i, '')
    .trim();
}

export function getPrimaryLocationKey(scene: ScriptScene): string {
  if (scene.primaryLocation?.trim()) {
    return scene.primaryLocation.trim().toUpperCase();
  }
  const full = normalizeLocKey(scene.location);
  return full.split(/\s+[-–—]\s+/)[0]?.trim() || full;
}

export interface UnnumberedSceneCollision {
  sceneNumber: number;
  assignedLabel: string;
  avoidedLabel: string;
}

/**
 * Builds a deterministic map from internal numeric `scene.sceneNumber` -> unique
 * production-facing scene number label while strictly reserving all explicit
 * `sceneNumberLabel` values and `omittedSceneNumbers` first:
 * 1. Explicit labels keep their exact trimmed label (disambiguating only duplicate
 *    explicit labels as `"123A"`, `"123A (2)"`, `"123A (3)"`, while keeping `"1"` and `"01"` distinct).
 * 2. Unnumbered scenes use `String(scene.sceneNumber)` only when it does not collide with
 *    any explicit or omitted label; otherwise they receive a clean non-colliding temporary
 *    label (`"U1"`, `"U2"`, ...).
 */
export function buildSceneDisplayLabelMap(
  scenes: ScriptScene[],
  omittedSceneNumbers?: string[]
): {
  labelBySceneNumber: Map<number, string>;
  collidingLabels: string[];
  duplicateLabels: string[];
  unnumberedCollisions: UnnumberedSceneCollision[];
  explicitOmittedOverlaps: string[];
} {
  const normalizeKey = (value: string) => value.trim().toUpperCase();
  const omittedKeys = new Set(
    (omittedSceneNumbers ?? []).map(normalizeKey).filter(Boolean)
  );
  const reservedExplicitKeys = new Set<string>();
  for (const sc of scenes) {
    const explicit = sc.sceneNumberLabel?.trim();
    if (explicit) {
      reservedExplicitKeys.add(normalizeKey(explicit));
    }
  }

  const usedKeys = new Set<string>();
  const duplicateSet = new Set<string>();
  const collidingSet = new Set<string>();
  const explicitOmittedOverlapSet = new Set<string>();
  const unnumberedCollisions: UnnumberedSceneCollision[] = [];
  const labelBySceneNumber = new Map<number, string>();

  // Pass 1: Assign explicit production scene numbers first so auto-numbering never overwrites them.
  for (const sc of scenes) {
    const raw = sc.sceneNumberLabel?.trim();
    if (!raw) continue;
    const key = normalizeKey(raw);
    if (omittedKeys.has(key)) {
      explicitOmittedOverlapSet.add(raw);
    }
    let display = raw;
    if (usedKeys.has(key)) {
      duplicateSet.add(raw);
      collidingSet.add(raw);
      let suffix = 2;
      display = `${raw} (${suffix})`;
      while (
        usedKeys.has(normalizeKey(display)) ||
        reservedExplicitKeys.has(normalizeKey(display)) ||
        omittedKeys.has(normalizeKey(display))
      ) {
        suffix += 1;
        display = `${raw} (${suffix})`;
      }
    }
    usedKeys.add(normalizeKey(display));
    labelBySceneNumber.set(sc.sceneNumber, display);
  }

  // Pass 2: Assign unnumbered scenes without colliding with explicit, used, or OMITTED labels.
  let unnumberedIndex = 1;
  for (const sc of scenes) {
    if (sc.sceneNumberLabel?.trim()) continue;
    const fallback = String(sc.sceneNumber);
    const fallbackKey = normalizeKey(fallback);
    if (
      !usedKeys.has(fallbackKey) &&
      !omittedKeys.has(fallbackKey) &&
      !reservedExplicitKeys.has(fallbackKey)
    ) {
      usedKeys.add(fallbackKey);
      labelBySceneNumber.set(sc.sceneNumber, fallback);
      continue;
    }

    let candidate = `U${unnumberedIndex}`;
    while (
      usedKeys.has(normalizeKey(candidate)) ||
      omittedKeys.has(normalizeKey(candidate)) ||
      reservedExplicitKeys.has(normalizeKey(candidate))
    ) {
      unnumberedIndex += 1;
      candidate = `U${unnumberedIndex}`;
    }
    unnumberedIndex += 1;
    usedKeys.add(normalizeKey(candidate));
    labelBySceneNumber.set(sc.sceneNumber, candidate);
    collidingSet.add(fallback);
    unnumberedCollisions.push({
      sceneNumber: sc.sceneNumber,
      assignedLabel: candidate,
      avoidedLabel: fallback,
    });
  }

  return {
    labelBySceneNumber,
    collidingLabels: Array.from(collidingSet),
    duplicateLabels: Array.from(duplicateSet),
    unnumberedCollisions,
    explicitOmittedOverlaps: Array.from(explicitOmittedOverlapSet),
  };
}

export function formatSceneDisplayLabel(
  scene: Pick<ScriptScene, 'sceneNumber' | 'sceneNumberLabel'>,
  labelMap?: ReadonlyMap<number, string>
): string {
  return (
    labelMap?.get(scene.sceneNumber) ||
    scene.sceneNumberLabel?.trim() ||
    String(scene.sceneNumber)
  );
}

export function formatSceneNumbersList(
  sceneNumbers: number[],
  labelMap: ReadonlyMap<number, string>,
  separator = ', '
): string {
  return sceneNumbers
    .map((num) => labelMap.get(num) ?? String(num))
    .join(separator);
}

/**
 * Counts location transitions ("company moves") across an ordered schedule.
 */
export function countCompanyMoves(
  days: StripboardDay[],
  sceneMap: Map<number, ScriptScene>
): number {
  let moves = 0;
  for (const day of days) {
    let prevLoc: string | null = null;
    for (const scNum of day.sceneNumbers) {
      const sc = sceneMap.get(scNum);
      if (!sc) continue;
      const loc = normalizeLocKey(sc.location);
      if (prevLoc && prevLoc !== loc) moves += 1;
      prevLoc = loc;
    }
  }
  return moves;
}

/**
 * Groups scenes into balanced Shoot Days using one of 3 1st AD strategies.
 */
export function buildOptimizedStripboard(
  scenes: ScriptScene[],
  strategy: OptimizeStrategy = 'fewest_moves',
  pagesPerDay = 5
): StripboardDay[] {
  if (scenes.length === 0) return [];

  const targetEighths = Math.max(8, Math.round(pagesPerDay * 8));
  const sorted = [...scenes];

  if (strategy === 'fewest_moves') {
    sorted.sort((a, b) => {
      const primaryCmp = getPrimaryLocationKey(a).localeCompare(
        getPrimaryLocationKey(b)
      );
      if (primaryCmp !== 0) return primaryCmp;
      const locCmp = normalizeLocKey(a.location).localeCompare(
        normalizeLocKey(b.location)
      );
      if (locCmp !== 0) return locCmp;
      const timeOrder = (t: string) => (t === 'NIGHT' || t === 'DUSK' ? 1 : 0);
      return (
        timeOrder(a.timeOfDay) - timeOrder(b.timeOfDay) ||
        a.sceneNumber - b.sceneNumber
      );
    });
  } else if (strategy === 'daylight_first') {
    const stripOrder = {
      'ext-day': 0,
      'int-day': 1,
      'int-night': 2,
      'ext-night': 3,
    };
    sorted.sort(
      (a, b) =>
        stripOrder[a.stripType] - stripOrder[b.stripType] ||
        getPrimaryLocationKey(a).localeCompare(getPrimaryLocationKey(b)) ||
        normalizeLocKey(a.location).localeCompare(
          normalizeLocKey(b.location)
        ) ||
        a.sceneNumber - b.sceneNumber
    );
  } else {
    // cast_friendly: group by lead cast footprint + location
    const castFreq = new Map<string, number>();
    for (const s of scenes) {
      for (const c of getSceneCastNames(s)) {
        castFreq.set(c, (castFreq.get(c) || 0) + 1);
      }
    }
    const leadSignature = (s: ScriptScene) =>
      [...getSceneCastNames(s)]
        .sort((x, y) => (castFreq.get(y) || 0) - (castFreq.get(x) || 0))
        .slice(0, 2)
        .join('|');

    sorted.sort(
      (a, b) =>
        leadSignature(a).localeCompare(leadSignature(b)) ||
        getPrimaryLocationKey(a).localeCompare(getPrimaryLocationKey(b)) ||
        normalizeLocKey(a.location).localeCompare(
          normalizeLocKey(b.location)
        ) ||
        a.sceneNumber - b.sceneNumber
    );
  }

  const days: StripboardDay[] = [];
  let bucket: ScriptScene[] = [];
  let bucketEighths = 0;

  const flush = () => {
    if (bucket.length === 0) return;
    const nightCount = bucket.filter(
      (s) => s.timeOfDay === 'NIGHT' || s.timeOfDay === 'DUSK'
    ).length;
    const dominantLoc = normalizeLocKey(bucket[0].location).slice(0, 18);
    const label =
      nightCount > bucket.length / 2
        ? `DAY ${days.length + 1} · NIGHT`
        : `DAY ${days.length + 1} · ${dominantLoc}`;
    days.push({
      dayNumber: days.length + 1,
      label,
      sceneNumbers: bucket.map((s) => s.sceneNumber),
    });
    bucket = [];
    bucketEighths = 0;
  };

  for (const sc of sorted) {
    if (bucket.length > 0 && bucketEighths + sc.eighths > targetEighths) {
      flush();
    }
    bucket.push(sc);
    bucketEighths += sc.eighths;
  }
  flush();

  return days;
}

const CAST_HONORIFIC_PERIOD_RE = /\b(DR|MR|MRS|MS|LT|SGT|DET|CAPT)\.(?=\s|$)/gi;

const TRAILING_CAST_EXTENSION_RE =
  /(?:\s+(?:V\.O\.|O\.S\.|O\.C\.|CONT['’]?D|CONTD|FILTERED|MINOR))+$/i;

const NON_PERSON_AGE_HINT_WORDS = new Set([
  'CONTINUED',
  'CONT',
  'SCENE',
  'ACT',
  'PAGE',
  'PART',
  'DAY',
  'NIGHT',
  'DAWN',
  'DUSK',
  'MORNING',
  'EVENING',
  'WEEK',
  'MONTH',
  'YEAR',
  'ROOM',
  'FLOOR',
  'LEVEL',
  'STAGE',
  'TAKE',
  'SHOT',
  'TRACK',
  'CHANNEL',
  'LINE',
  'ITEM',
  'UNIT',
  'CAR',
  'BUS',
  'GATE',
  'DOOR',
  'TABLE',
  'DESK',
  'NUMBER',
  'NO',
  'INT',
  'EXT',
  'TITLE',
  'SUPER',
  'CHYRON',
  'MONTAGE',
  'INTERCUT',
  'FLASHBACK',
  'ANGLE',
  'CLOSE',
  'WIDE',
  'INSERT',
  'POV',
  'SECTION',
  'CHAPTER',
  'EPISODE',
  'DRAFT',
  'REV',
  'REVISION',
  'VERSION',
  'FIG',
  'FIGURE',
  'OMITTED',
]);

const PAREN_MINOR_AGE_RE =
  /[（(]\s*(?:age\s+)?(?<!\d)([1-9]|1[0-7])(?!\d)(?=\s*(?:[),，）]|years?\s*old\b|y\.?o\.?\b|minor\b|岁|歲))(?:[^)）]{0,40})[)）]/i;

const ACTION_CHAR_AGE_INTRO_RE =
  /\b([A-Z][A-Z'.-]*(?:\s+[A-Z][A-Z'.-]*){0,2})\s*\(\s*(?:age\s+)?(?<!\d)([1-9]|1[0-7])(?!\d)(?=\s*(?:[),]|years?\s*old\b|y\.?o\.?\b|minor\b))(?:[^)]{0,40})\)/g;

const ACTION_CJK_CHAR_AGE_INTRO_RE =
  /([\p{Script=Han}]{2,6})\s*[（(]\s*(?<!\d)([1-9]|1[0-7])(?!\d)\s*[岁歲](?:[^）)]{0,20})?[）)]/gu;

/**
 * Extracts a character-level minor age hint (<18) from a raw character label BEFORE
 * parentheticals are stripped (e.g. "MAYA (8)", "LILY (8, minor)", "KID (12)").
 * Returns null for adult ages (>=18), decade ranges ("40s"), or non-age parentheticals.
 */
export function extractCharacterAgeHintFromLabel(
  raw: string
): { name: string; age: number } | null {
  if (!raw || !/[（(]/.test(raw)) return null;
  const ageMatch = raw.match(PAREN_MINOR_AGE_RE);
  if (!ageMatch) return null;
  const age = Number(ageMatch[1]);
  if (!Number.isInteger(age) || age < 1 || age >= 18) return null;
  const name = normalizeCastName(raw);
  if (!name || name.length < 2) return null;
  const tokens = name.split(/\s+/);
  if (tokens.every((t) => NON_PERSON_AGE_HINT_WORDS.has(t))) return null;
  return { name, age };
}

/**
 * Extracts character-level `<18` age hints from a single scene (character blocks, CA elements,
 * speakingCast, and character-introduction action lines like `MAYA (8) watches...`) BEFORE
 * parenthetical stripping, keeping character-level minor evidence separate from scene-level flags.
 */
export function extractCharacterAgeHintsForScene(
  scene: Pick<ScriptScene, 'speakingCast' | 'elements' | 'blocks'>
): Record<string, number> {
  const hints: Record<string, number> = {};
  const record = (name: string, age: number) => {
    if (!name || name.length < 2 || age < 1 || age >= 18) return;
    const prev = hints[name];
    if (prev === undefined || age < prev) {
      hints[name] = age;
    }
  };

  for (const raw of scene.speakingCast || []) {
    const found = extractCharacterAgeHintFromLabel(raw);
    if (found) record(found.name, found.age);
  }
  for (const el of scene.elements || []) {
    if (el.code !== 'CA') continue;
    const found = extractCharacterAgeHintFromLabel(el.name);
    if (found) record(found.name, found.age);
  }
  for (const block of scene.blocks || []) {
    if (block.type === 'character') {
      const found = extractCharacterAgeHintFromLabel(block.text);
      if (found) record(found.name, found.age);
      continue;
    }
    if (block.type !== 'action') continue;
    for (const match of block.text.matchAll(ACTION_CHAR_AGE_INTRO_RE)) {
      const rawName = match[1];
      const age = Number(match[2]);
      const name = normalizeCastName(rawName);
      if (!name || name.length < 2) continue;
      const tokens = name.split(/\s+/);
      if (tokens.some((t) => NON_PERSON_AGE_HINT_WORDS.has(t))) continue;
      record(name, age);
    }
    for (const match of block.text.matchAll(ACTION_CJK_CHAR_AGE_INTRO_RE)) {
      const name = normalizeCastName(match[1]);
      const age = Number(match[2]);
      if (name && name.length >= 2) record(name, age);
    }
  }
  return hints;
}

/**
 * Extracts merged character-level `<18` age hints across all scenes.
 */
export function extractCharacterAgeHints(
  scenes: Array<Pick<ScriptScene, 'speakingCast' | 'elements' | 'blocks'>>
): Record<string, number> {
  const merged: Record<string, number> = {};
  for (const sc of scenes) {
    const scHints = extractCharacterAgeHintsForScene(sc);
    for (const [name, age] of Object.entries(scHints)) {
      const prev = merged[name];
      if (prev === undefined || age < prev) {
        merged[name] = age;
      }
    }
  }
  return merged;
}

/**
 * Normalizes a character label (e.g. "LILY (8, minor)" or "MARCUS (40s)") to its canonical cast name ("LILY", "MARCUS").
 * Normalizes ONLY unambiguous honorific periods (`DR.`/`MR.`/`MRS.`/`MS.`/`LT.`/`SGT.`/`DET.`/`CAPT.`)
 * and NEVER strips apostrophes so `DAD'S`/`DADS` and `O'NEIL`/`ONEIL` stay distinct.
 */
export function normalizeCastName(raw: string): string {
  return raw
    .replace(/\([^)]*\)/g, ' ')
    .replace(/（[^）]*）/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(CAST_HONORIFIC_PERIOD_RE, '$1')
    .replace(/[^\p{L}\p{N}'’#.\-\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(TRAILING_CAST_EXTENSION_RE, '')
    .trim()
    .toUpperCase();
}

/**
 * Returns ALL cast members present on set in a scene — BOTH speaking cast AND
 * non-speaking featured/minor actors tagged in CA elements (e.g. LILY watching silently in Scene 1).
 */
export function getSceneCastNames(scene: ScriptScene): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  const add = (raw: string) => {
    const clean = normalizeCastName(raw);
    if (!clean || clean.length < 2) return;
    if (!seen.has(clean)) {
      seen.add(clean);
      ordered.push(clean);
    }
  };
  for (const name of scene.speakingCast || []) add(name);
  for (const el of scene.elements || []) {
    if (el.code === 'CA') add(el.name);
  }
  return ordered;
}

/**
 * Computes Hollywood-standard Cast IDs (#1, #2, #3...) sorted by scene count descending,
 * honoring any user-specified `castOrder` first.
 */
export function computeCastIdMap(
  scenes: ScriptScene[],
  castOrder?: string[]
): Record<string, number> {
  const freq = new Map<string, number>();
  for (const sc of scenes) {
    for (const name of getSceneCastNames(sc)) {
      freq.set(name, (freq.get(name) || 0) + 1);
    }
  }

  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const raw of castOrder || []) {
    const norm = normalizeCastName(raw);
    if (norm && freq.has(norm) && !seen.has(norm)) {
      seen.add(norm);
      ordered.push(norm);
    }
  }

  const remaining = Array.from(freq.entries())
    .filter(([name]) => !seen.has(name))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name]) => name);

  const fullOrder = [...ordered, ...remaining];
  const map: Record<string, number> = {};
  fullOrder.forEach((name, idx) => {
    map[name] = idx + 1;
  });
  return map;
}

/**
 * Normalizes shoot days so dayNumber is always contiguous 1..N.
 * By default filters out empty days (preventing Cast DOOD misalignment),
 * unless `allowEmptyDays` is explicitly set (e.g. when a user clicks "+ Add Shoot Day").
 */
export function normalizeStripboardDays(
  days: StripboardDay[],
  options?: { allowEmptyDays?: boolean }
): StripboardDay[] {
  const allowEmpty = Boolean(options?.allowEmptyDays);
  return days
    .filter(
      (d) =>
        Array.isArray(d.sceneNumbers) &&
        (allowEmpty || d.sceneNumbers.length > 0)
    )
    .map((d, idx) => ({
      ...d,
      dayNumber: idx + 1,
      label: d.label.replace(/^DAY\s+\d+/i, `DAY ${idx + 1}`),
    }));
}

/**
 * Cleans banners so every banner points to a valid dayNumber and non-negative afterIndex.
 * When `days` is supplied, also clamps each surviving banner's `afterIndex` to
 * `[0, targetDay.sceneNumbers.length]` (P2-49 server/client parity).
 */
export function sanitizeStripboardBanners(
  banners: StripboardBanner[] | undefined,
  dayCount: number,
  days?: readonly StripboardDay[]
): StripboardBanner[] {
  if (!Array.isArray(banners) || dayCount <= 0) return [];
  const maxAfterIndexByDay = Array.isArray(days)
    ? new Map<number, number>(
        days
          .filter(
            (d) =>
              d && Number.isFinite(d.dayNumber) && Array.isArray(d.sceneNumbers)
          )
          .map((d) => [Math.round(d.dayNumber), d.sceneNumbers.length])
      )
    : undefined;
  const seenIds = new Set<string>();
  const out: StripboardBanner[] = [];
  for (const b of banners) {
    if (
      !b ||
      typeof b.id !== 'string' ||
      typeof b.label !== 'string' ||
      b.label.trim().length === 0 ||
      !Number.isFinite(b.dayNumber) ||
      b.dayNumber < 1 ||
      b.dayNumber > dayCount
    ) {
      continue;
    }
    const cleanId = b.id.trim().slice(0, 40);
    if (!cleanId || seenIds.has(cleanId)) continue;
    seenIds.add(cleanId);
    const dayNumber = Math.round(b.dayNumber);
    const rawAfterIndex = Math.max(0, Math.round(Number(b.afterIndex) || 0));
    const maxAfterIndex = maxAfterIndexByDay?.get(dayNumber);
    const afterIndex =
      maxAfterIndex !== undefined
        ? Math.max(0, Math.min(maxAfterIndex, rawAfterIndex))
        : rawAfterIndex;
    out.push({
      id: cleanId,
      dayNumber,
      afterIndex,
      label: b.label.trim().slice(0, 80),
      kind:
        b.kind === 'move' ||
        b.kind === 'meal' ||
        b.kind === 'dayoff' ||
        b.kind === 'note'
          ? b.kind
          : 'note',
    });
  }
  return out;
}

export interface NormalizedStripboardSchedule {
  days: StripboardDay[];
  banners: StripboardBanner[];
  /** Maps original 1-based dayNumber -> normalized 1-based dayNumber */
  dayNumberMap: Map<number, number>;
}

/**
 * Normalizes shoot days AND remaps Banner `dayNumber`s atomically so compacting empty
 * shoot days never shifts or drops production banners (Meals, Moves, Day Off, Notes).
 *
 * By default (`preserveEmptyDaysWithBanners: true`), empty shoot days that carry at least
 * one valid banner (e.g. Day Off / Hold note) are preserved in place, while truly empty
 * banner-less days are compacted and all subsequent banners are remapped via `dayNumberMap`.
 */
export function normalizeStripboardDaysAndBanners(
  days: StripboardDay[] | undefined,
  banners: StripboardBanner[] | undefined,
  options?: {
    preserveEmptyDaysWithBanners?: boolean;
    preserveAllEmptyDays?: boolean;
  }
): NormalizedStripboardSchedule {
  const rawDays = Array.isArray(days)
    ? days.filter((d) => d && Array.isArray(d.sceneNumbers))
    : [];

  const usedOrigKeys = new Set<number>();
  const validDayEntries = rawDays.map((day, idx) => {
    const candidate =
      Number.isFinite(day.dayNumber) && day.dayNumber >= 1
        ? Math.round(day.dayNumber)
        : idx + 1;
    const origDayNum = usedOrigKeys.has(candidate) ? idx + 1 : candidate;
    usedOrigKeys.add(origDayNum);
    return { day, origDayNum };
  });
  const validOrigDayNums = new Set(validDayEntries.map((e) => e.origDayNum));

  const seenBannerIds = new Set<string>();
  const validRawBanners: StripboardBanner[] = [];
  if (Array.isArray(banners)) {
    for (const b of banners) {
      if (
        !b ||
        typeof b.id !== 'string' ||
        typeof b.label !== 'string' ||
        b.label.trim().length === 0 ||
        !Number.isFinite(b.dayNumber) ||
        !validOrigDayNums.has(Math.round(b.dayNumber))
      ) {
        continue;
      }
      const cleanId = b.id.trim().slice(0, 40);
      if (!cleanId || seenBannerIds.has(cleanId)) continue;
      seenBannerIds.add(cleanId);
      validRawBanners.push({
        id: cleanId,
        dayNumber: Math.round(b.dayNumber),
        afterIndex: Math.max(0, Math.round(Number(b.afterIndex) || 0)),
        label: b.label.trim().slice(0, 80),
        kind:
          b.kind === 'move' ||
          b.kind === 'meal' ||
          b.kind === 'dayoff' ||
          b.kind === 'note'
            ? b.kind
            : 'note',
      });
    }
  }

  const daysWithBanners = new Set(validRawBanners.map((b) => b.dayNumber));
  const preserveAllEmpty = Boolean(options?.preserveAllEmptyDays);
  const preserveEmptyWithBanners =
    options?.preserveEmptyDaysWithBanners ?? true;

  const normalizedDays: StripboardDay[] = [];
  const dayNumberMap = new Map<number, number>();

  for (const { day, origDayNum } of validDayEntries) {
    const hasScenes = day.sceneNumbers.length > 0;
    const hasBanner = daysWithBanners.has(origDayNum);
    const keep =
      preserveAllEmpty || hasScenes || (preserveEmptyWithBanners && hasBanner);
    if (!keep) continue;

    const nextDayNum = normalizedDays.length + 1;
    dayNumberMap.set(origDayNum, nextDayNum);
    normalizedDays.push({
      ...day,
      dayNumber: nextDayNum,
      label: day.label.replace(/^DAY\s+\d+/i, `DAY ${nextDayNum}`),
    });
  }

  const normalizedBanners: StripboardBanner[] = [];
  for (const b of validRawBanners) {
    const mappedDay = dayNumberMap.get(b.dayNumber);
    if (mappedDay === undefined) continue;
    const targetDay = normalizedDays[mappedDay - 1];
    const clampedAfterIndex = targetDay
      ? Math.max(0, Math.min(targetDay.sceneNumbers.length, b.afterIndex))
      : b.afterIndex;
    normalizedBanners.push({
      ...b,
      dayNumber: mappedDay,
      afterIndex: clampedAfterIndex,
    });
  }

  return {
    days: normalizedDays,
    banners: normalizedBanners,
    dayNumberMap,
  };
}

/**
 * Computes real Day Out of Days (DOOD) matrix, Cast IDs, per-day workload metrics,
 * Night->Day <12h Turnaround Violation Alerts, Cast Hold Days, and live scheduling warnings.
 */
export function calculateScheduleImpact(
  scenes: ScriptScene[],
  rawDays: StripboardDay[],
  options?: {
    pagesPerDay?: number;
    castOrder?: string[];
    banners?: StripboardBanner[];
    omittedSceneNumbers?: string[];
  }
): ScheduleImpact {
  const activeSchedule = normalizeStripboardDaysAndBanners(
    rawDays,
    options?.banners,
    { preserveEmptyDaysWithBanners: false }
  );
  const days = activeSchedule.days;
  const sanitizedBanners = activeSchedule.banners;
  // Preserve active days + empty days carrying banners (e.g. DAY OFF) in display coordinates so
  // workspace Stripboard, Call Sheet handoffs, warnings, DOOD headers, and all exports align 1:1.
  const displaySchedule = normalizeStripboardDaysAndBanners(
    rawDays,
    options?.banners,
    { preserveEmptyDaysWithBanners: true }
  );
  const activeToDisplayMap = new Map<number, number>();
  const displayToActiveMap = new Map<number, number>();
  for (const [origDay, activeDay] of activeSchedule.dayNumberMap) {
    const displayDay = displaySchedule.dayNumberMap.get(origDay);
    if (displayDay !== undefined) {
      activeToDisplayMap.set(activeDay, displayDay);
      displayToActiveMap.set(displayDay, activeDay);
    }
  }
  const activeToDisplayDay: number[] = days.map(
    (d) => activeToDisplayMap.get(d.dayNumber) ?? d.dayNumber
  );
  const dayOffDisplayDays = new Set(
    displaySchedule.banners
      .filter((b) => b.kind === 'dayoff')
      .map((b) => b.dayNumber)
  );
  const displayDaysMeta: DisplayDayMeta[] = displaySchedule.days.map((d) => {
    const activeDay = displayToActiveMap.get(d.dayNumber) ?? null;
    return {
      displayDay: d.dayNumber,
      activeDay,
      isOffDay: activeDay === null,
      sceneCount: d.sceneNumbers.length,
    };
  });
  const dayColumns: DoodDayColumn[] = displayDaysMeta.map((meta) => {
    const hasExplicitOff = dayOffDisplayDays.has(meta.displayDay);
    return {
      displayDay: meta.displayDay,
      activeDay: meta.activeDay,
      isOffDay: meta.isOffDay,
      label:
        meta.isOffDay && hasExplicitOff
          ? `D${meta.displayDay} (OFF)`
          : `D${meta.displayDay}`,
    };
  });
  const displayDayCount = displaySchedule.days.length;

  const sceneMap = new Map(scenes.map((s) => [s.sceneNumber, s]));
  const { labelBySceneNumber } = buildSceneDisplayLabelMap(
    scenes,
    options?.omittedSceneNumbers
  );
  const totalCompanyMoves = countCompanyMoves(days, sceneMap);
  const pagesPerDay = Math.max(1, Math.min(20, options?.pagesPerDay ?? 5));
  const overloadThresholdEighths = Math.max(
    Math.round(pagesPerDay * 8),
    48 // > 6 pages is a classic 1st AD overload signal
  );
  const paceThresholdEighths = Math.round(pagesPerDay * 8);
  const castIdMap = computeCastIdMap(scenes, options?.castOrder);

  const castDaysMap = new Map<
    string,
    { scenes: Set<number>; workDays: Set<number> }
  >();
  const warnings: ScheduleImpact['warnings'] = [];
  const dayMetrics: DayScheduleMetric[] = [];
  const turnaroundAlerts: TurnaroundAlert[] = [];

  for (const day of days) {
    const displayDayNum =
      activeToDisplayMap.get(day.dayNumber) ?? day.dayNumber;
    let dayEighths = 0;
    let hasNight = false;
    let hasDay = false;
    let hasExt = false;
    let hasIntCover = false;
    let prevLoc: string | null = null;
    let dayMoves = 0;

    for (const scNum of day.sceneNumbers) {
      const sc = sceneMap.get(scNum);
      if (!sc) continue;

      dayEighths += sc.eighths;
      const isNight = sc.timeOfDay === 'NIGHT' || sc.timeOfDay === 'DUSK';
      if (isNight) hasNight = true;
      else hasDay = true;
      if (sc.intExt === 'EXT' || sc.intExt === 'INT/EXT') hasExt = true;
      if (sc.intExt === 'INT') hasIntCover = true;

      const locKey = normalizeLocKey(sc.location);
      if (prevLoc && prevLoc !== locKey) dayMoves += 1;
      prevLoc = locKey;

      // Track ALL cast work days (speaking cast + non-speaking featured/minor CA elements)
      for (const castName of getSceneCastNames(sc)) {
        let rec = castDaysMap.get(castName);
        if (!rec) {
          rec = { scenes: new Set(), workDays: new Set() };
          castDaysMap.set(castName, rec);
        }
        rec.scenes.add(sc.sceneNumber);
        rec.workDays.add(day.dayNumber);
      }

      // Flag Minor scheduled in Night scene using displayDayNum so Call Sheet & Stripboard align
      const hasMinor =
        Boolean(sc.complexityTags?.includes('minor')) ||
        Object.keys(extractCharacterAgeHintsForScene(sc)).length > 0;
      if (hasMinor && isNight) {
        const scLabel =
          labelBySceneNumber.get(sc.sceneNumber) ?? String(sc.sceneNumber);
        warnings.push({
          sceneNumber: sc.sceneNumber,
          dayNumber: displayDayNum,
          kind: 'minor_night',
          message: `Scene ${scLabel} (${sc.location}) involves a minor at night on Day ${displayDayNum} — verify studio teacher & minor night-hour permits.`,
        });
      }
    }

    const overloaded =
      dayEighths > paceThresholdEighths ||
      dayEighths > overloadThresholdEighths;
    dayMetrics.push({
      dayNumber: day.dayNumber,
      displayDayNumber: displayDayNum,
      sceneCount: day.sceneNumbers.length,
      totalEighths: dayEighths,
      overloaded,
      companyMoves: dayMoves,
      hasNight,
      hasDay,
      hasExt,
      hasIntCover,
    });

    if (dayEighths > overloadThresholdEighths && day.sceneNumbers.length > 0) {
      const pgs = (dayEighths / 8).toFixed(1).replace(/\.0$/, '');
      warnings.push({
        sceneNumber: day.sceneNumbers[0],
        dayNumber: displayDayNum,
        kind: 'overload',
        message: `Day ${displayDayNum} is overloaded (${pgs} pgs vs ${pagesPerDay} pgs/day target) — consider splitting into an additional shoot day.`,
      });
    }
  }

  // Detect Night -> Day <12h Turnaround Violation across consecutive active shoot days.
  // Unified 1st AD turnaround-reset contract (N35-A / P2-67):
  // A `DAY OFF` banner resets Night -> Day turnaround between active Day N and Day N+1 when EITHER:
  //   (a) an empty rest day marked with `DAY OFF` sits strictly between Day N and Day N+1, OR
  //   (b) Day N itself has a tail `DAY OFF` banner after its last scene (`afterIndex >= currDay.sceneNumbers.length`,
  //       matching the "DAY OFF / UNION TURNAROUND RESET" end-of-day banner preset).
  // Conversely, a `DAY OFF` banner placed at the top (`afterIndex === 0`) or mid-day inside an active
  // shoot day NEVER suppresses turnaround risk, and non-`dayoff` banners (`meal`/`move`/`note`) NEVER suppress it.
  for (let i = 0; i < days.length - 1; i += 1) {
    const currDay = days[i];
    const nextDay = days[i + 1];
    const currDisplay =
      activeToDisplayMap.get(currDay.dayNumber) ?? currDay.dayNumber;
    const nextDisplay =
      activeToDisplayMap.get(nextDay.dayNumber) ?? nextDay.dayNumber;
    let hasSkippedDayOffBetween = false;
    for (let d = currDisplay + 1; d < nextDisplay; d += 1) {
      if (dayOffDisplayDays.has(d)) {
        hasSkippedDayOffBetween = true;
        break;
      }
    }
    const hasDayOffBetween =
      hasSkippedDayOffBetween ||
      sanitizedBanners.some(
        (b) =>
          b.kind === 'dayoff' &&
          b.dayNumber === currDay.dayNumber &&
          b.afterIndex >= currDay.sceneNumbers.length
      );
    if (hasDayOffBetween) continue;

    const lastSc = sceneMap.get(
      currDay.sceneNumbers[currDay.sceneNumbers.length - 1]
    );
    const firstNextSc = sceneMap.get(nextDay.sceneNumbers[0]);
    const currMetric = dayMetrics[i];
    const nextMetric = dayMetrics[i + 1];

    const currEndsNight =
      Boolean(
        lastSc && (lastSc.timeOfDay === 'NIGHT' || lastSc.timeOfDay === 'DUSK')
      ) || Boolean(currMetric?.hasNight && !currMetric?.hasDay);
    const nextStartsDay =
      Boolean(
        firstNextSc &&
          (firstNextSc.timeOfDay === 'DAY' || firstNextSc.timeOfDay === 'DAWN')
      ) || Boolean(nextMetric?.hasDay && !nextMetric?.hasNight);

    if (currEndsNight && nextStartsDay) {
      const msg = `Turnaround risk (Day ${currDisplay} → Day ${nextDisplay}): Night wrap into early Day call (<12h union turnaround). Consider inserting a Day Off or pushing Day ${nextDisplay} call.`;
      turnaroundAlerts.push({
        fromDay: currDay.dayNumber,
        toDay: nextDay.dayNumber,
        displayFromDay: currDisplay,
        displayToDay: nextDisplay,
        message: msg,
      });
      warnings.push({
        sceneNumber: firstNextSc?.sceneNumber ?? nextDay.sceneNumbers[0] ?? 1,
        dayNumber: nextDisplay,
        kind: 'turnaround',
        message: msg,
      });
    }
  }

  // Build authentic DOOD rows sorted by Cast ID ascending (which honors castOrder or scene count desc)
  const sortedCast = Array.from(castDaysMap.entries()).sort((a, b) => {
    const idA = castIdMap[a[0]] ?? 9999;
    const idB = castIdMap[b[0]] ?? 9999;
    return idA - idB || b[1].scenes.size - a[1].scenes.size;
  });

  const totalDayCount = days.length;
  let totalCastWorkDays = 0;
  let totalHoldDays = 0;

  const dood: DoodRow[] = sortedCast.map(([character, info], idx) => {
    const workDayNums = Array.from(info.workDays).sort((a, b) => a - b);
    const first = workDayNums[0] || 0;
    const last = workDayNums[workDayNums.length - 1] || 0;
    const dayCodes: DoodRow['dayCodes'] = {};
    let holdDays = 0;

    for (let d = 1; d <= totalDayCount; d++) {
      const works = info.workDays.has(d);
      if (works) {
        if (d === first && d === last) dayCodes[d] = 'SWF';
        else if (d === first) dayCodes[d] = 'SW';
        else if (d === last) dayCodes[d] = 'WF';
        else dayCodes[d] = 'W';
      } else if (d > first && d < last) {
        dayCodes[d] = 'H';
        holdDays += 1;
      } else {
        dayCodes[d] = '';
      }
    }

    const displayStatuses: DoodDayCode[] = [];
    const displayDayCodes: Record<number, DoodDayCode> = {};
    for (const col of dayColumns) {
      let status: DoodDayCode = '';
      if (col.activeDay !== null) {
        status = dayCodes[col.activeDay] || '';
      } else if (dayOffDisplayDays.has(col.displayDay)) {
        status = 'OFF';
      }
      displayStatuses.push(status);
      displayDayCodes[col.displayDay] = status;
    }

    totalCastWorkDays += workDayNums.length;
    totalHoldDays += holdDays;

    const sortedSceneNums = Array.from(info.scenes).sort((a, b) => a - b);
    return {
      castId: castIdMap[character] ?? idx + 1,
      character,
      sceneNumbers: sortedSceneNums,
      sceneLabels: sortedSceneNums.map(
        (n) => labelBySceneNumber.get(n) ?? String(n)
      ),
      dayCodes,
      displayStatuses,
      displayDayCodes,
      workDays: workDayNums.length,
      holdDays,
      totalDays: workDayNums.length + holdDays,
    };
  });

  return {
    totalDays: totalDayCount,
    displayDayCount,
    activeToDisplayDay,
    displayDaysMeta,
    dayColumns,
    totalCompanyMoves,
    totalCastWorkDays,
    totalHoldDays,
    turnaroundAlerts,
    dayMetrics,
    castIdMap,
    warnings,
    dood,
  };
}

const TITLE_PREFIX_RE =
  /^(?:DET\.?|DETECTIVE|DR\.?|DOCTOR|OFFICER|OFC\.?|SGT\.?|SERGEANT|LT\.?|LIEUTENANT|CAPT\.?|CAPTAIN|AGENT|SPECIAL\s+AGENT|MR\.?|MRS\.?|MS\.?|MISS|YOUNG|OLD|ELDERLY|LITTLE|PROF\.?|PROFESSOR)\s+/i;

const GENERIC_ARTICLES_RE = /^(?:THE|A|AN|HIS|HER|THEIR|MY|OUR)\s+/i;

function computeElementRootKey(code: DepartmentCode, rawName: string): string {
  let clean = rawName
    .replace(/\([^)]*\)/g, ' ')
    .replace(/（[^）]*）/g, ' ')
    .replace(/[^\p{L}\p{N}'#\-\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

  if (code === 'CA') {
    clean = clean.replace(TITLE_PREFIX_RE, '').trim();
    clean = clean
      .replace(/\b(?:V\.O\.|O\.S\.|CONT'D|CONTD|MINOR)\b/g, '')
      .trim();
  } else {
    clean = clean.replace(GENERIC_ARTICLES_RE, '').trim();
    // Normalize simple plural suffix for object matching ("revolver" vs "revolvers")
    if (clean.length > 4 && clean.endsWith('S') && !clean.endsWith('SS')) {
      clean = clean.slice(0, -1);
    }
  }
  return clean.replace(/\s+/g, ' ').trim();
}

/**
 * Automatically detects likely duplicate/variant element names within the same department
 * across scenes (e.g. "MARCUS", "DET. MARCUS", "MARCUS (40s)" or "brass revolver" / "revolver").
 */
export function findDuplicateElementGroups(
  scenes: ScriptScene[]
): DuplicateElementGroup[] {
  const byDept = new Map<
    DepartmentCode,
    Map<string, { displayName: string; scenes: Set<number> }>
  >();

  for (const sc of scenes) {
    for (const el of sc.elements) {
      const exactKey = el.name.trim().toUpperCase();
      if (!exactKey || exactKey.length < 2) continue;
      let deptMap = byDept.get(el.code);
      if (!deptMap) {
        deptMap = new Map();
        byDept.set(el.code, deptMap);
      }
      let rec = deptMap.get(exactKey);
      if (!rec) {
        rec = { displayName: el.name.trim(), scenes: new Set() };
        deptMap.set(exactKey, rec);
      }
      rec.scenes.add(sc.sceneNumber);
    }
  }

  const groups: DuplicateElementGroup[] = [];

  for (const [code, deptMap] of byDept.entries()) {
    const entries = Array.from(deptMap.values()).map((v) => ({
      name: v.displayName,
      root: computeElementRootKey(code, v.displayName),
      sceneNumbers: Array.from(v.scenes).sort((a, b) => a - b),
      sceneCount: v.scenes.size,
    }));

    // Step 1: exact root-key clustering (handles "MARCUS", "DET. MARCUS", "MARCUS (40s)")
    const rootClusters = new Map<string, typeof entries>();
    for (const item of entries) {
      if (item.root.length < 2) continue;
      const list = rootClusters.get(item.root) || [];
      list.push(item);
      rootClusters.set(item.root, list);
    }

    // Step 2: whole-word containment clustering for remaining singletons (e.g. "brass revolver" & "revolver")
    const clusterKeys = Array.from(rootClusters.keys()).sort(
      (a, b) => a.length - b.length
    );
    const mergedInto = new Map<string, string>();
    for (let i = 0; i < clusterKeys.length; i += 1) {
      const shortKey = clusterKeys[i];
      if (shortKey.length < 4 || mergedInto.has(shortKey)) continue;
      const wordRe = new RegExp(
        `(?:^|\\s)${shortKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|\\s)`
      );
      for (let j = i + 1; j < clusterKeys.length; j += 1) {
        const longKey = clusterKeys[j];
        if (mergedInto.has(longKey)) continue;
        // For Cast, avoid merging two full different names unless one is single-word match
        if (code === 'CA' && shortKey.includes(' ')) continue;
        if (wordRe.test(longKey)) {
          const target = rootClusters.get(shortKey)!;
          const source = rootClusters.get(longKey)!;
          target.push(...source);
          rootClusters.delete(longKey);
          mergedInto.set(longKey, shortKey);
        }
      }
    }

    for (const list of rootClusters.values()) {
      if (list.length < 2) continue;
      // Pick canonical name: prefer highest sceneCount, then cleaner/shorter label
      const sortedVariants = [...list].sort(
        (a, b) =>
          b.sceneCount - a.sceneCount ||
          a.name.length - b.name.length ||
          a.name.localeCompare(b.name)
      );
      groups.push({
        code,
        canonicalName: sortedVariants[0].name,
        variants: sortedVariants.map((v) => ({
          name: v.name,
          sceneCount: v.sceneCount,
          sceneNumbers: v.sceneNumbers,
        })),
      });
    }
  }

  return groups.sort(
    (a, b) =>
      (a.code === 'CA'
        ? -1
        : b.code === 'CA'
          ? 1
          : a.code.localeCompare(b.code)) ||
      b.variants.length - a.variants.length
  );
}

export interface StripboardStrategyMetrics {
  strategy: OptimizeStrategy;
  days: StripboardDay[];
  shootDays: number;
  companyMoves: number;
  mixedDayNightDays: number;
  turnaroundAlerts: number;
  overloadedDays: number;
  totalHoldDays: number;
}

export interface StripboardStrategyComparison {
  fewestMoves: StripboardStrategyMetrics;
  daylightFirst: StripboardStrategyMetrics;
  castFriendly: StripboardStrategyMetrics;
  /** Deltas of `daylight_first` relative to `fewest_moves` (negative = fewer/better). */
  daylightVsFewest: {
    shootDaysDelta: number;
    companyMovesDelta: number;
    mixedDayNightDaysDelta: number;
    turnaroundAlertsDelta: number;
    overloadedDaysDelta: number;
    holdDaysDelta: number;
    allowedMovesDelta: number;
  };
  /** True iff `daylight_first` passes all R3 zero-regression auto-selection gates. */
  daylightAutoEligible: boolean;
  /** True when `daylight_first` improves mixed D/N or turnaround but requires user confirmation (extra day or move delta). */
  recommendDaylightSwitch: boolean;
  /** Zero-regression initial strategy choice (`daylight_first` only when eligible, else `fewest_moves`). */
  recommendedStrategy: OptimizeStrategy;
  recommendationReason: string;
}

export interface InitialScheduleStrategyChoice {
  strategy: OptimizeStrategy;
  days: StripboardDay[];
  comparison: StripboardStrategyComparison;
}

function evaluateStripboardStrategy(
  scenes: ScriptScene[],
  strategy: OptimizeStrategy,
  pagesPerDay: number
): StripboardStrategyMetrics {
  const days = buildOptimizedStripboard(scenes, strategy, pagesPerDay);
  const impact = calculateScheduleImpact(scenes, days, { pagesPerDay });
  const mixedDayNightDays = impact.dayMetrics.filter(
    (m) => m.hasDay && m.hasNight
  ).length;
  const overloadedDays = impact.dayMetrics.filter((m) => m.overloaded).length;
  return {
    strategy,
    days,
    shootDays: impact.totalDays,
    companyMoves: impact.totalCompanyMoves,
    mixedDayNightDays,
    turnaroundAlerts: impact.turnaroundAlerts.length,
    overloadedDays,
    totalHoldDays: impact.totalHoldDays,
  };
}

/**
 * Evaluates all three 1st AD stripboard strategies (`fewest_moves`, `daylight_first`,
 * `cast_friendly`) side by side and checks the R3 zero-regression hard gates for
 * auto-selecting `daylight_first` vs keeping `fewest_moves` with an optional recommendation.
 */
export function compareStripboardStrategies(
  scenes: ScriptScene[],
  pagesPerDay = 5
): StripboardStrategyComparison {
  const safePace = Math.max(1, Math.min(20, pagesPerDay));
  const fewestMoves = evaluateStripboardStrategy(
    scenes,
    'fewest_moves',
    safePace
  );
  const daylightFirst = evaluateStripboardStrategy(
    scenes,
    'daylight_first',
    safePace
  );
  const castFriendly = evaluateStripboardStrategy(
    scenes,
    'cast_friendly',
    safePace
  );

  const shootDaysDelta = daylightFirst.shootDays - fewestMoves.shootDays;
  const companyMovesDelta =
    daylightFirst.companyMoves - fewestMoves.companyMoves;
  const mixedDayNightDaysDelta =
    daylightFirst.mixedDayNightDays - fewestMoves.mixedDayNightDays;
  const turnaroundAlertsDelta =
    daylightFirst.turnaroundAlerts - fewestMoves.turnaroundAlerts;
  const overloadedDaysDelta =
    daylightFirst.overloadedDays - fewestMoves.overloadedDays;
  const holdDaysDelta = daylightFirst.totalHoldDays - fewestMoves.totalHoldDays;
  const allowedMovesDelta = Math.max(
    2,
    Math.floor(fewestMoves.companyMoves * 0.1)
  );

  const improvesDayNightOrTurnaround =
    mixedDayNightDaysDelta < 0 || turnaroundAlertsDelta < 0;

  const daylightAutoEligible =
    scenes.length > 0 &&
    improvesDayNightOrTurnaround &&
    shootDaysDelta <= 0 &&
    overloadedDaysDelta <= 0 &&
    companyMovesDelta <= allowedMovesDelta;

  const recommendDaylightSwitch =
    scenes.length > 0 && !daylightAutoEligible && improvesDayNightOrTurnaround;

  const recommendedStrategy: OptimizeStrategy = daylightAutoEligible
    ? 'daylight_first'
    : 'fewest_moves';

  let recommendationReason: string;
  if (daylightAutoEligible) {
    recommendationReason = `Daylight First cuts ${Math.max(0, -mixedDayNightDaysDelta)} mixed day/night day(s) and ${Math.max(0, -turnaroundAlertsDelta)} turnaround alert(s) with no extra shoot days and minimal move impact (${companyMovesDelta >= 0 ? `+${companyMovesDelta}` : companyMovesDelta} moves).`;
  } else if (recommendDaylightSwitch) {
    const tradeoffs: string[] = [];
    if (shootDaysDelta > 0) tradeoffs.push(`+${shootDaysDelta} shoot day(s)`);
    if (overloadedDaysDelta > 0)
      tradeoffs.push(`+${overloadedDaysDelta} overloaded day(s)`);
    if (companyMovesDelta > allowedMovesDelta)
      tradeoffs.push(`+${companyMovesDelta} company move(s)`);
    recommendationReason = `Daylight First can reduce ${Math.max(0, -mixedDayNightDaysDelta)} mixed day/night day(s) and ${Math.max(0, -turnaroundAlertsDelta)} turnaround alert(s), at the cost of ${tradeoffs.join(', ')}. Kept Fewest Moves as default until 1st AD confirms.`;
  } else {
    recommendationReason =
      'Fewest Moves provides the tightest company-move grouping with no day/night or turnaround advantage from switching.';
  }

  return {
    fewestMoves,
    daylightFirst,
    castFriendly,
    daylightVsFewest: {
      shootDaysDelta,
      companyMovesDelta,
      mixedDayNightDaysDelta,
      turnaroundAlertsDelta,
      overloadedDaysDelta,
      holdDaysDelta,
      allowedMovesDelta,
    },
    daylightAutoEligible,
    recommendDaylightSwitch,
    recommendedStrategy,
    recommendationReason,
  };
}

/**
 * Selects the initial stripboard strategy for a newly parsed script under the R3
 * zero-regression policy: auto-selects `daylight_first` ONLY when it strictly reduces
 * mixed D/N days or turnaround alerts, adds ZERO shoot days, adds ZERO overloaded days,
 * and keeps extra company moves within `Math.max(2, Math.floor(fewestMoves * 0.1))`.
 */
export function chooseInitialScheduleStrategy(
  scenes: ScriptScene[],
  pagesPerDay = 5
): InitialScheduleStrategyChoice {
  const comparison = compareStripboardStrategies(scenes, pagesPerDay);
  if (comparison.daylightAutoEligible) {
    return {
      strategy: 'daylight_first',
      days: comparison.daylightFirst.days,
      comparison,
    };
  }
  return {
    strategy: 'fewest_moves',
    days: comparison.fewestMoves.days,
    comparison,
  };
}

export function stripboardDaysMatchOrder(
  actual: StripboardDay[],
  expected: StripboardDay[]
): boolean {
  if (actual.length !== expected.length) return false;
  for (let i = 0; i < actual.length; i += 1) {
    const a = actual[i].sceneNumbers;
    const b = expected[i].sceneNumbers;
    if (a.length !== b.length) return false;
    for (let j = 0; j < a.length; j += 1) {
      if (a[j] !== b[j]) return false;
    }
  }
  return true;
}

/**
 * Determines whether a project's stripboard order is customized relative to the EXACT
 * `targetStrategy` that will be executed on rebalance (H6).
 * For legacy projects missing `scheduleCustomized`, compares actual `stripboardDays`
 * strictly against `buildOptimizedStripboard(scenes, targetStrategy, pagesPerDay)` so a
 * manual order matching a *different* strategy (e.g. [6,5,4,3,2,1] matching `cast_friendly`
 * while Pace rebalances with `fewest_moves`) is NEVER silently overwritten!
 */
export function isScheduleEffectivelyCustomized(
  parsed: Pick<
    ParsedScript,
    'scenes' | 'stripboardDays' | 'scheduleStrategy' | 'scheduleCustomized'
  >,
  pagesPerDay: number,
  targetStrategy?: OptimizeStrategy
): boolean {
  if (parsed.scheduleCustomized === true) return true;
  if (parsed.scheduleCustomized === false) return false;
  if (parsed.scenes.length <= 1 || parsed.stripboardDays.length === 0) {
    return false;
  }
  const effectiveStrategy =
    targetStrategy ?? parsed.scheduleStrategy ?? 'fewest_moves';
  return !stripboardDaysMatchOrder(
    parsed.stripboardDays,
    buildOptimizedStripboard(parsed.scenes, effectiveStrategy, pagesPerDay)
  );
}

export function resolveActiveStripboardStrategy(
  parsed: Pick<
    ParsedScript,
    'scenes' | 'stripboardDays' | 'scheduleStrategy' | 'scheduleCustomized'
  >,
  pagesPerDay = 5
): OptimizeStrategy | null {
  const defaultStrategy = parsed.scheduleStrategy ?? 'fewest_moves';
  if (isScheduleEffectivelyCustomized(parsed, pagesPerDay, defaultStrategy)) {
    return null;
  }
  return defaultStrategy;
}

/**
 * Builds an OSBS v1.0 compliant `StripboardDocument` from a parsed screenplay
 * using the selected deterministic 1st AD optimization strategy.
 */
export function buildStripboardDocument(
  script: Pick<
    ParsedScript,
    | 'title'
    | 'scenes'
    | 'stripboardDays'
    | 'scheduleStrategy'
    | 'banners'
    | 'castOrder'
    | 'omittedSceneNumbers'
  >,
  options?: {
    strategy?: OptimizeStrategy;
    pagesPerDay?: number;
    colorPalette?: StripColorPalette;
    useExistingDays?: boolean;
  }
): StripboardDocument {
  const strategy = options?.strategy ?? script.scheduleStrategy ?? 'fewest_moves';
  const pagesPerDay = options?.pagesPerDay ?? 5;
  const days =
    options?.useExistingDays && script.stripboardDays?.length
      ? script.stripboardDays
      : buildOptimizedStripboard(script.scenes, strategy, pagesPerDay);

  const impact = calculateScheduleImpact(script.scenes, days, {
    pagesPerDay,
    castOrder: script.castOrder,
    banners: script.banners,
    omittedSceneNumbers: script.omittedSceneNumbers,
  });

  const { labelBySceneNumber } = buildSceneDisplayLabelMap(
    script.scenes,
    script.omittedSceneNumbers
  );
  const strips: StripboardStrip[] = script.scenes.map((sc) => {
    const castIds = getSceneCastNames(sc)
      .map((name) => impact.castIdMap[name])
      .filter((id): id is number => typeof id === 'number')
      .sort((a, b) => a - b);
    return {
      sceneNumber: sc.sceneNumber,
      sceneNumberLabel: labelBySceneNumber.get(sc.sceneNumber) ?? sc.sceneNumberLabel,
      slugline: sc.slugline,
      stripType: sc.stripType,
      eighths: sc.eighths,
      location: sc.location,
      ...(sc.primaryLocation ? { primaryLocation: sc.primaryLocation } : {}),
      ...(castIds.length > 0 ? { castIds } : {}),
    };
  });

  return {
    schemaVersion: OSBS_SCHEMA_VERSION,
    title: script.title,
    strategy,
    colorPalette: options?.colorPalette ?? 'osbs',
    days,
    strips,
    ...(script.banners && script.banners.length > 0 ? { banners: script.banners } : {}),
    totalCompanyMoves: impact.totalCompanyMoves,
    turnaroundAlerts: impact.turnaroundAlerts,
    dayMetrics: impact.dayMetrics,
    warnings: impact.warnings,
  };
}

/**
 * Builds an OSBS v1.0 compliant Cast Day-Out-of-Days (`DoodDocument`) from a parsed screenplay.
 */
export function buildDoodDocument(
  script: Pick<
    ParsedScript,
    | 'title'
    | 'scenes'
    | 'stripboardDays'
    | 'scheduleStrategy'
    | 'banners'
    | 'castOrder'
    | 'omittedSceneNumbers'
  >,
  options?: {
    strategy?: OptimizeStrategy;
    pagesPerDay?: number;
    days?: StripboardDay[];
  }
): DoodDocument {
  const pagesPerDay = options?.pagesPerDay ?? 5;
  const strategy = options?.strategy ?? script.scheduleStrategy ?? 'fewest_moves';
  const days =
    options?.days ??
    (options?.strategy
      ? buildOptimizedStripboard(script.scenes, strategy, pagesPerDay)
      : script.stripboardDays?.length
        ? script.stripboardDays
        : buildOptimizedStripboard(script.scenes, strategy, pagesPerDay));

  const impact = calculateScheduleImpact(script.scenes, days, {
    pagesPerDay,
    castOrder: script.castOrder,
    banners: script.banners,
    omittedSceneNumbers: script.omittedSceneNumbers,
  });

  return {
    schemaVersion: OSBS_SCHEMA_VERSION,
    title: script.title,
    totalDays: impact.totalDays,
    displayDayCount: impact.displayDayCount,
    dayColumns: impact.dayColumns,
    rows: impact.dood,
    totalCastWorkDays: impact.totalCastWorkDays,
    totalHoldDays: impact.totalHoldDays,
  };
}
