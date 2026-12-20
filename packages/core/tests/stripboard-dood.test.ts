import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validateDood,
  validateStripboard,
} from '@screenplay-kit/schema';
import { describe, expect, it } from 'vitest';
import {
  buildDoodDocument,
  buildOptimizedStripboard,
  buildShootReport,
  buildStripboardDocument,
  calculateSceneEighths,
  calculateScheduleImpact,
  compareStripboardStrategies,
  estimateScreenSeconds,
  findNormalizedSpan,
  formatDayEighths,
  formatEighths,
  formatEighthsWithUnit,
  parseScreenplay,
  stripFountainEmphasis,
  verifiedQuantity,
} from '../src/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURES = resolve(__dirname, '../../../benchmarks/fixtures');

describe('1/8th-page engine, Stripboard, DOOD, Shoot Report & helpers', () => {
  it('formats Hollywood 1/8th-pages and screen runtime accurately', () => {
    expect(formatEighths(1)).toBe('1/8');
    expect(formatEighths(8)).toBe('1');
    expect(formatEighths(13)).toBe('1 5/8');
    expect(formatEighthsWithUnit(6)).toBe('6/8 pg');
    expect(formatEighthsWithUnit(12)).toBe('1 4/8 pgs');
    expect(formatDayEighths(0)).toBe('0 pgs');
    expect(estimateScreenSeconds(4)).toBe('~30s');
    expect(estimateScreenSeconds(12)).toBe('~1m 30s');
    expect(
      calculateSceneEighths([
        { type: 'action', text: 'A quiet hallway.' },
        { type: 'character', text: 'MARCUS' },
        { type: 'dialogue', text: 'Anybody home?' },
      ])
    ).toBeGreaterThanOrEqual(1);
  });

  it('builds OSBS-valid 4-color Stripboard and Cast DOOD for Night Pursuit', async () => {
    const fdx = readFileSync(resolve(FIXTURES, 'night-pursuit.fdx'), 'utf8');
    const script = await parseScreenplay({
      fileName: 'night-pursuit.fdx',
      text: fdx,
    });

    for (const strategy of [
      'fewest_moves',
      'cast_friendly',
      'daylight_first',
    ] as const) {
      const stripboardDoc = buildStripboardDocument(script, {
        strategy,
        pagesPerDay: 2,
      });
      expect(validateStripboard(stripboardDoc).valid).toBe(true);
      expect(stripboardDoc.strips).toHaveLength(6);

      const doodDoc = buildDoodDocument(script, {
        strategy,
        pagesPerDay: 2,
      });
      expect(validateDood(doodDoc).valid).toBe(true);
      expect(doodDoc.rows.length).toBeGreaterThanOrEqual(2);
      expect(doodDoc.rows[0].castId).toBe(1);
    }

    const comparison = compareStripboardStrategies(script.scenes, 2);
    expect(comparison.fewestMoves.shootDays).toBeGreaterThanOrEqual(1);
    expect(comparison.daylightFirst.shootDays).toBeGreaterThanOrEqual(1);
    expect(comparison.castFriendly.shootDays).toBeGreaterThanOrEqual(1);
  });

  it('detects 12h Turnaround alerts and minor-at-night warnings', async () => {
    const fdx = readFileSync(resolve(FIXTURES, 'night-pursuit.fdx'), 'utf8');
    const script = await parseScreenplay({
      fileName: 'night-pursuit.fdx',
      text: fdx,
    });

    // Force Night scene on Day 1 and Day scene on Day 2 to trigger 12h Turnaround alert
    const nightScene = script.scenes.find((s) => s.timeOfDay === 'NIGHT')!;
    const dayScene = script.scenes.find((s) => s.timeOfDay === 'DAY')!;
    const impact = calculateScheduleImpact(
      script.scenes,
      [
        { dayNumber: 1, label: 'DAY 1', sceneNumbers: [nightScene.sceneNumber] },
        { dayNumber: 2, label: 'DAY 2', sceneNumbers: [dayScene.sceneNumber] },
      ],
      { pagesPerDay: 5 }
    );

    expect(impact.turnaroundAlerts.length).toBeGreaterThanOrEqual(1);
    expect(impact.warnings.some((w) => w.kind === 'minor_night')).toBe(true);
    expect(impact.warnings.some((w) => w.kind === 'turnaround')).toBe(true);

    // Check DOOD codes include SW / WF / SWF / H / W / OFF properly
    const marcusRow = impact.dood.find((r) => r.character === 'MARCUS');
    expect(marcusRow?.workDays).toBe(2);
    expect(marcusRow?.displayStatuses).toEqual(['SW', 'WF']);
  });

  it('generates deterministic Shoot Report with strategy recommendations', async () => {
    const fdx = readFileSync(resolve(FIXTURES, 'night-pursuit.fdx'), 'utf8');
    const script = await parseScreenplay({
      fileName: 'night-pursuit.fdx',
      text: fdx,
    });

    const report = buildShootReport(script, 3);
    expect(report.title).toBe('Night Pursuit');
    expect(report.sceneCount).toBe(6);
    expect(report.uniqueLocations).toBeGreaterThanOrEqual(3);
    expect(report.activeSchedule.shootDays).toBeGreaterThanOrEqual(1);
    expect(report.busiestCast[0].name).toBe('MARCUS');
    expect(buildOptimizedStripboard(script.scenes, 'fewest_moves', 3).length).toBeGreaterThanOrEqual(1);
  });

  it('parses EN and ZH exact quantities while rejecting vague or unit phrases', () => {
    expect(verifiedQuantity('VH', '3 dozen trucks')).toBe(36);
    expect(verifiedQuantity('BG', 'twelve uniformed officers')).toBe(12);
    expect(verifiedQuantity('BG', '两名保安')).toBe(2);
    expect(verifiedQuantity('PR', '三部手机')).toBe(3);
    expect(verifiedQuantity('VH', '两辆网约车')).toBe(2);

    // Reject vague counts, calibers, ages, non-countable departments
    expect(verifiedQuantity('BG', 'several guards')).toBeUndefined();
    expect(verifiedQuantity('WP', '9mm pistol')).toBeUndefined();
    expect(verifiedQuantity('BG', '十几名保安')).toBeUndefined();
    expect(verifiedQuantity('CA', '2 actors')).toBeUndefined();
    expect(
      verifiedQuantity('BG', '2 guards', undefined, ['There are 12 guards outside.'])
    ).toBeUndefined();
    expect(
      verifiedQuantity('BG', '12 guards', undefined, ['There are 12 guards outside.'])
    ).toBe(12);
  });

  it('strips Fountain emphasis without corrupting identifiers and aligns spans', () => {
    expect(stripFountainEmphasis('A *rusty* **brass** _knife_ in user_id.')).toBe(
      'A rusty brass knife in user_id.'
    );
    const match = findNormalizedSpan(
      'Marcus clutches a *battered* **brass revolver** tightly.',
      'battered brass revolver'
    );
    expect(match?.matchedRaw).toBe('*battered* **brass revolver**');
  });
});
