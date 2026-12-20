import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildDoodCsv,
  buildSceneSkeletonCsv,
  buildStripboardCsv,
  convertScreenplay,
  formatRoughScript,
  parseScreenplay,
  sanitizeSpreadsheetCell,
  scriptToFountain,
} from '../src/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURES = resolve(__dirname, '../../../benchmarks/fixtures');

describe('Deterministic formatters, converters, and formula-safe CSV', () => {
  it('round-trips Night Pursuit FDX -> Courier 12pt PDF -> FDX cleanly', async () => {
    const fdx = readFileSync(resolve(FIXTURES, 'night-pursuit.fdx'), 'utf8');

    const toPdf = await convertScreenplay({
      fileName: 'night-pursuit.fdx',
      text: fdx,
      to: 'pdf',
    });
    expect(toPdf.content).toBeInstanceOf(Uint8Array);
    expect((toPdf.content as Uint8Array).byteLength).toBeGreaterThan(2000);

    const backToFdx = await convertScreenplay({
      fileName: 'night-pursuit-roundtrip.pdf',
      pdfBuffer: toPdf.content as Uint8Array,
      to: 'fdx',
    });
    expect(typeof backToFdx.content).toBe('string');
    expect(backToFdx.script.scenes).toHaveLength(6);
    expect(backToFdx.script.scenes[0].slugline).toBe(
      'EXT. RAINY ALLEYWAY - NIGHT'
    );
  });

  it('converts Fountain <-> FDX for both EN and ZH scripts', async () => {
    const zhFountain = readFileSync(
      resolve(FIXTURES, 'zh-short-drama.fountain'),
      'utf8'
    );
    const toFdx = await convertScreenplay({
      fileName: 'zh-short-drama.fountain',
      text: zhFountain,
      to: 'fdx',
    });
    expect(typeof toFdx.content).toBe('string');
    expect(toFdx.content).toContain('<FinalDraft');
    expect(toFdx.content).toContain('内景. 地下车库 - 夜');

    const reparsed = await parseScreenplay({
      fileName: 'zh-short-drama.fdx',
      text: toFdx.content as string,
    });
    expect(reparsed.scenes).toHaveLength(5);

    const backToFountain = scriptToFountain(reparsed, {
      includeSceneNumbers: true,
    });
    expect(backToFountain).toContain('#2A#');
    expect(backToFountain).toContain('午夜充电桩');
  });

  it('formats rough draft text into structured blocks and Fountain', () => {
    const rough = `int. dark cellar - night
Rain leaks through the ceiling.
MARCUS (whispering): Stay behind the crates.
CUT TO:`;
    const formatted = formatRoughScript(rough);
    expect(formatted.sceneCount).toBe(1);
    expect(formatted.lines.map((l) => l.type)).toEqual([
      'slugline',
      'action',
      'character',
      'parenthetical',
      'dialogue',
      'transition',
    ]);
    expect(formatted.fountainText).toContain('INT. DARK CELLAR - NIGHT');
  });

  it('neutralizes CSV spreadsheet formula injection while preserving numbers', async () => {
    expect(sanitizeSpreadsheetCell('=CMD|"/C calc"!A0')).toBe(
      `'=CMD|"/C calc"!A0`
    );
    expect(sanitizeSpreadsheetCell('+SUM(A1:A5)')).toBe(`'+SUM(A1:A5)`);
    expect(sanitizeSpreadsheetCell('-HYPERLINK("http://evil")')).toBe(
      `'-HYPERLINK("http://evil")`
    );
    expect(sanitizeSpreadsheetCell('@IMPORTXML')).toBe(`'@IMPORTXML`);
    expect(sanitizeSpreadsheetCell('-15.5')).toBe('-15.5');
    expect(sanitizeSpreadsheetCell(42)).toBe(42);

    const fdx = readFileSync(resolve(FIXTURES, 'night-pursuit.fdx'), 'utf8');
    const script = await parseScreenplay({
      fileName: 'night-pursuit.fdx',
      text: fdx,
    });
    const skeletonCsv = buildSceneSkeletonCsv(script);
    const stripboardCsv = buildStripboardCsv(script);
    const doodCsv = buildDoodCsv(script);

    expect(skeletonCsv).toContain('Scene #,INT/EXT,Location');
    expect(stripboardCsv).toContain('Shoot Day,Scene #,Strip Type');
    expect(doodCsv).toContain('Cast ID,Character,Scenes');
  });
});
