import { formatEighthsWithUnit } from './eighths.js';
import {
  buildOptimizedStripboard,
  buildSceneDisplayLabelMap,
  calculateScheduleImpact,
  compareStripboardStrategies,
  computeCastIdMap,
  countCompanyMoves,
  extractCharacterAgeHints,
  getPrimaryLocationKey,
  getSceneCastNames,
  normalizeCastName,
  normalizeLocKey,
  type StripboardStrategyComparison,
} from './stripboard.js';
import type {
  OptimizeStrategy,
  ParsedScript,
  ShootReport,
} from './types.js';

const EXPLICIT_MINOR_ROLE_RE = /\b(?:CHILD|KID|INFANT|TODDLER|MINOR)\b/i;

export interface ActiveScheduleMetrics {
  strategy: OptimizeStrategy;
  customized: boolean;
  shootDays: number;
  companyMoves: number;
  mixedDayNightDays: number;
  turnaroundAlerts: number;
  overloadedDays: number;
  totalHoldDays: number;
}

export interface RecommendedAlternativeStrategy {
  strategy: OptimizeStrategy;
  shootDays: number;
  companyMoves: number;
  mixedDayNightDays: number;
  turnaroundAlerts: number;
  overloadedDays: number;
  totalHoldDays: number;
  deltas: {
    shootDaysDelta: number;
    companyMovesDelta: number;
    mixedDayNightDaysDelta: number;
    turnaroundAlertsDelta: number;
    overloadedDaysDelta: number;
    holdDaysDelta: number;
  };
  reason: string;
}

export interface ShootReportWithSchedule extends ShootReport {
  /** Deterministic production complexity drivers tallied from parsed scene tags. */
  complexityDrivers: Array<{ label: string; count: number }>;
  /** Metrics computed strictly from the script's actual `stripboardDays`. */
  activeSchedule: ActiveScheduleMetrics;
  /** Non-null when an alternative strategy offers a concrete improvement over `activeSchedule`. */
  recommendedAlternative: RecommendedAlternativeStrategy | null;
  /** Full side-by-side algorithmic comparison across all three 1st AD strategies. */
  strategyComparison: StripboardStrategyComparison;
}

/**
 * Generates a deterministic Production Shoot Report from parsed scenes, 1/8th-page counts,
 * locations, cast footprint, complexity signals, and 1st AD scheduling strategy comparison.
 */
export function buildShootReport(
  script: ParsedScript,
  pagesPerDay = 5
): ShootReportWithSchedule {
  const scenes = script.scenes;
  const sceneMap = new Map(scenes.map((s) => [s.sceneNumber, s]));
  const totalPages = script.totalEighths / 8;
  const safePace = Math.max(1, Math.min(15, pagesPerDay));
  const rawDays = Math.max(1, Math.ceil(totalPages / safePace));
  const estimatedDaysMin = rawDays;
  const estimatedDaysMax = totalPages > safePace ? rawDays + 1 : rawDays;

  const nightScenes = scenes.filter(
    (s) => s.timeOfDay === 'NIGHT' || s.timeOfDay === 'DUSK'
  ).length;
  const dayScenes = Math.max(0, scenes.length - nightScenes);
  const extScenes = scenes.filter(
    (s) => s.intExt === 'EXT' || s.intExt === 'INT/EXT'
  ).length;
  const intScenes = Math.max(0, scenes.length - extScenes);

  const locStats = new Map<
    string,
    { primaryLocation: string; sceneCount: number; totalEighths: number }
  >();
  for (const s of scenes) {
    const key = normalizeLocKey(s.location);
    const primary = getPrimaryLocationKey(s);
    const existing = locStats.get(key);
    if (existing) {
      existing.sceneCount += 1;
      existing.totalEighths += s.eighths;
    } else {
      locStats.set(key, {
        primaryLocation: primary,
        sceneCount: 1,
        totalEighths: s.eighths,
      });
    }
  }

  const topLocations = Array.from(locStats.entries())
    .sort(
      (a, b) =>
        b[1].sceneCount - a[1].sceneCount ||
        b[1].totalEighths - a[1].totalEighths
    )
    .slice(0, 8)
    .map(([name, info]) => ({
      name,
      primaryLocation: info.primaryLocation,
      sceneCount: info.sceneCount,
      totalEighths: info.totalEighths,
    }));

  const scriptOrderDays = [
    {
      dayNumber: 1,
      label: 'SCRIPT ORDER',
      sceneNumbers: scenes.map((s) => s.sceneNumber),
    },
  ];
  const scriptOrderMoves = countCompanyMoves(scriptOrderDays, sceneMap);
  const activeStrategy: OptimizeStrategy =
    script.scheduleStrategy ?? 'fewest_moves';
  const hasUsableActualDays =
    Array.isArray(script.stripboardDays) &&
    script.stripboardDays.some((d) =>
      d.sceneNumbers?.some((scNum) => sceneMap.has(scNum))
    );
  const activeDays = hasUsableActualDays
    ? script.stripboardDays
    : buildOptimizedStripboard(scenes, activeStrategy, safePace);

  const actualImpact = calculateScheduleImpact(scenes, activeDays, {
    pagesPerDay: safePace,
    castOrder: script.castOrder,
    banners: script.banners,
    omittedSceneNumbers: script.omittedSceneNumbers,
  });
  const activeSchedule: ActiveScheduleMetrics = {
    strategy: activeStrategy,
    customized: Boolean(script.scheduleCustomized),
    shootDays: actualImpact.totalDays,
    companyMoves: actualImpact.totalCompanyMoves,
    mixedDayNightDays: actualImpact.dayMetrics.filter(
      (m) => m.hasDay && m.hasNight
    ).length,
    turnaroundAlerts: actualImpact.turnaroundAlerts.length,
    overloadedDays: actualImpact.dayMetrics.filter((m) => m.overloaded).length,
    totalHoldDays: actualImpact.totalHoldDays,
  };
  const optimizedMoves = activeSchedule.companyMoves;
  const movesSaved = Math.max(0, scriptOrderMoves - optimizedMoves);

  const strategyComparison = compareStripboardStrategies(scenes, safePace);
  let recommendedAlternative: RecommendedAlternativeStrategy | null = null;
  if (scenes.length > 0) {
    const candidate =
      activeStrategy === 'fewest_moves' &&
      (strategyComparison.daylightAutoEligible ||
        strategyComparison.recommendDaylightSwitch)
        ? strategyComparison.daylightFirst
        : activeStrategy !== strategyComparison.recommendedStrategy
          ? strategyComparison.recommendedStrategy === 'daylight_first'
            ? strategyComparison.daylightFirst
            : strategyComparison.fewestMoves
          : null;
    if (candidate) {
      const mixedDelta =
        candidate.mixedDayNightDays - activeSchedule.mixedDayNightDays;
      const turnaroundDelta =
        candidate.turnaroundAlerts - activeSchedule.turnaroundAlerts;
      const movesDelta = candidate.companyMoves - activeSchedule.companyMoves;
      const improvesActive =
        candidate.strategy === 'daylight_first'
          ? mixedDelta < 0 || turnaroundDelta < 0
          : movesDelta < 0 ||
            candidate.shootDays < activeSchedule.shootDays ||
            mixedDelta < 0 ||
            turnaroundDelta < 0;
      if (improvesActive) {
        recommendedAlternative = {
          strategy: candidate.strategy,
          shootDays: candidate.shootDays,
          companyMoves: candidate.companyMoves,
          mixedDayNightDays: candidate.mixedDayNightDays,
          turnaroundAlerts: candidate.turnaroundAlerts,
          overloadedDays: candidate.overloadedDays,
          totalHoldDays: candidate.totalHoldDays,
          deltas: {
            shootDaysDelta: candidate.shootDays - activeSchedule.shootDays,
            companyMovesDelta: movesDelta,
            mixedDayNightDaysDelta: mixedDelta,
            turnaroundAlertsDelta: turnaroundDelta,
            overloadedDaysDelta:
              candidate.overloadedDays - activeSchedule.overloadedDays,
            holdDaysDelta:
              candidate.totalHoldDays - activeSchedule.totalHoldDays,
          },
          reason: strategyComparison.recommendationReason,
        };
      }
    }
  }

  const mergedAgeHints: Record<string, number> = {
    ...extractCharacterAgeHints(scenes),
  };
  if (script.characterAgeHints) {
    for (const [rawName, age] of Object.entries(script.characterAgeHints)) {
      if (
        typeof age !== 'number' ||
        !Number.isFinite(age) ||
        age < 1 ||
        age >= 18
      ) {
        continue;
      }
      const norm = normalizeCastName(rawName);
      if (!norm) continue;
      const prev = mergedAgeHints[norm];
      if (prev === undefined || age < prev) {
        mergedAgeHints[norm] = age;
      }
    }
  }

  const castIdMap = computeCastIdMap(scenes, script.castOrder);
  const castCounts = new Map<string, number>();
  for (const s of scenes) {
    for (const c of getSceneCastNames(s)) {
      castCounts.set(c, (castCounts.get(c) || 0) + 1);
    }
  }
  const busiestCast = Array.from(castCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([name, sceneCount]) => {
      const hintedAge = mergedAgeHints[name];
      const isMinorHint =
        (typeof hintedAge === 'number' && hintedAge > 0 && hintedAge < 18) ||
        EXPLICIT_MINOR_ROLE_RE.test(name);
      return {
        name,
        sceneCount,
        castId: castIdMap[name],
        isMinorHint,
      };
    });

  const driverCounts = new Map<string, number>();
  const bump = (label: string) =>
    driverCounts.set(label, (driverCounts.get(label) || 0) + 1);

  for (const s of scenes) {
    const tags = s.complexityTags ?? [];
    const sceneHasMinor = tags.includes('minor');
    const isNightScene = s.timeOfDay === 'NIGHT' || s.timeOfDay === 'DUSK';
    if (sceneHasMinor && isNightScene) {
      bump('Minor at night');
    } else if (sceneHasMinor) {
      bump('Minor on set');
    }
    if (tags.includes('weapon')) bump('Weapon / Armorer');
    if (tags.includes('flame/pyro')) bump('Live flame / Pyro');
    if (tags.includes('rain/water')) bump('Rain / Water');
    if (tags.includes('vehicle/stunt')) bump('Picture vehicle / Stunt');
    if (tags.includes('crowd')) bump('Background crowd');
  }

  const complexityDrivers = Array.from(driverCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([label, count]) => ({ label, count }));

  const { labelBySceneNumber } = buildSceneDisplayLabelMap(
    scenes,
    script.omittedSceneNumbers
  );
  const toughestScenes = [...scenes]
    .sort(
      (a, b) =>
        (b.complexityScore ?? 0) - (a.complexityScore ?? 0) ||
        a.sceneNumber - b.sceneNumber
    )
    .slice(0, 3)
    .map((s) => {
      const displayLabel = labelBySceneNumber.get(s.sceneNumber);
      const effectiveLabel =
        displayLabel &&
        (s.sceneNumberLabel || displayLabel !== String(s.sceneNumber))
          ? displayLabel
          : s.sceneNumberLabel;
      return {
        sceneNumber: s.sceneNumber,
        ...(effectiveLabel ? { sceneNumberLabel: effectiveLabel } : {}),
        location: s.location,
        tags: s.complexityTags ?? [],
        complexityScore: s.complexityScore ?? 0,
      };
    });

  return {
    title: script.title,
    estimatedDaysMin,
    estimatedDaysMax,
    pagesPerDay: safePace,
    totalPagesFormatted: formatEighthsWithUnit(script.totalEighths),
    estimatedRuntimeMinutes: Math.max(1, Math.round(totalPages)),
    sceneCount: scenes.length,
    nightScenes,
    nightPct: scenes.length
      ? Math.round((nightScenes / scenes.length) * 100)
      : 0,
    dayScenes,
    dayPct: scenes.length ? Math.round((dayScenes / scenes.length) * 100) : 0,
    extScenes,
    extPct: scenes.length ? Math.round((extScenes / scenes.length) * 100) : 0,
    intScenes,
    intPct: scenes.length ? Math.round((intScenes / scenes.length) * 100) : 0,
    uniqueLocations: locStats.size,
    topLocations,
    scriptOrderMoves,
    optimizedMoves,
    movesSaved,
    busiestCast,
    complexityDrivers,
    toughestScenes,
    activeSchedule,
    recommendedAlternative,
    strategyComparison,
  };
}
