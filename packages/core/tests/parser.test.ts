import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateBreakdownDocument } from '@screenplay-kit/schema';
import { describe, expect, it } from 'vitest';
import {
  CorruptedFdxError,
  classifySlugline,
  parseFdxText,
  parsePlainOrFountainText,
  parseScreenplay,
} from '../src/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURES = resolve(__dirname, '../../../benchmarks/fixtures');

describe('Multi-format deterministic parser', () => {
  it('parses Night Pursuit .fdx and validates against OSBS v1.0 schema', async () => {
    const fdx = readFileSync(resolve(FIXTURES, 'night-pursuit.fdx'), 'utf8');
    const parsed = await parseScreenplay({
      fileName: 'night-pursuit.fdx',
      text: fdx,
    });

    expect(parsed.format).toBe('fdx');
    expect(parsed.title).toBe('Night Pursuit');
    expect(parsed.scenes).toHaveLength(6);
    expect(parsed.totalEighths).toBeGreaterThan(0);
    expect(parsed.scenes[0].slugline).toBe('EXT. RAINY ALLEYWAY - NIGHT');
    expect(parsed.scenes[0].stripType).toBe('ext-night');
    expect(parsed.scenes[0].speakingCast).toContain('MARCUS');
    expect(parsed.characterAgeHints?.LILY).toBe(8);

    const validation = validateBreakdownDocument(parsed);
    expect(validation.valid).toBe(true);
  });

  it('parses Night Pursuit .pdf with matching scene count and OSBS schema validity', async () => {
    const pdfBytes = new Uint8Array(
      readFileSync(resolve(FIXTURES, 'night-pursuit.pdf'))
    );
    const parsed = await parseScreenplay({
      fileName: 'night-pursuit.pdf',
      pdfBuffer: pdfBytes,
      forFdxConversion: true,
    });

    expect(parsed.format).toBe('pdf');
    expect(parsed.scenes).toHaveLength(6);
    expect(parsed.scenes[0].intExt).toBe('EXT');
    expect(parsed.scenes[0].timeOfDay).toBe('NIGHT');
    expect(parsed.scenes[2].intExt).toBe('EXT');
    expect(parsed.scenes[2].timeOfDay).toBe('DAY');

    const validation = validateBreakdownDocument(parsed);
    expect(validation.valid).toBe(true);
  });

  it('parses Chinese short-drama Fountain script with CJK headers and scene numbers', async () => {
    const text = readFileSync(
      resolve(FIXTURES, 'zh-short-drama.fountain'),
      'utf8'
    );
    const parsed = await parseScreenplay({
      fileName: 'zh-short-drama.fountain',
      text,
    });

    expect(parsed.title).toBe('午夜充电桩');
    expect(parsed.scenes).toHaveLength(5);
    expect(parsed.scenes.map((s) => s.sceneNumberLabel)).toEqual([
      '1',
      '2A',
      '3',
      '4',
      '5',
    ]);
    expect(parsed.scenes[0].intExt).toBe('INT');
    expect(parsed.scenes[0].timeOfDay).toBe('NIGHT');
    expect(parsed.scenes[0].stripType).toBe('int-night');
    expect(parsed.scenes[1].intExt).toBe('EXT');
    expect(parsed.scenes[1].timeOfDay).toBe('NIGHT');
    expect(parsed.scenes[2].timeOfDay).toBe('DAWN');
    expect(parsed.scenes[3].stripType).toBe('ext-day');
    expect(parsed.scenes[4].stripType).toBe('int-day');

    const validation = validateBreakdownDocument(parsed);
    expect(validation.valid).toBe(true);
  });

  it('handles production scene numbers, OMITTED scenes, and flashback story days', async () => {
    const text = readFileSync(
      resolve(FIXTURES, 'edge-production-numbers-omitted.fountain'),
      'utf8'
    );
    const parsed = await parseScreenplay({
      fileName: 'edge-production-numbers-omitted.fountain',
      text,
    });

    expect(parsed.scenes).toHaveLength(4);
    expect(parsed.scenes.map((s) => s.sceneNumberLabel)).toEqual([
      '1A',
      '2',
      'FB3C',
      'A12',
    ]);
    expect(parsed.omittedSceneNumbers).toContain('3');
    expect(parsed.scenes[2].scriptDay).toContain('FLASHBACK');
    expect(parsed.scenes[3].scriptDay).toBe('DAY 2');
  });

  it('recovers split PDF scene numbers like "1 0 INT." -> "10"', async () => {
    const text = readFileSync(
      resolve(FIXTURES, 'edge-split-scene-numbers.txt'),
      'utf8'
    );
    const parsed = await parseScreenplay({
      fileName: 'edge-split-scene-numbers.txt',
      text,
    });

    expect(parsed.scenes).toHaveLength(3);
    expect(parsed.scenes.map((s) => s.sceneNumberLabel)).toEqual([
      '10',
      '11',
      '12',
    ]);
  });

  it('parses dual dialogue and (CONT\'D) character cues cleanly', async () => {
    const text = readFileSync(
      resolve(FIXTURES, 'edge-dual-dialogue.fountain'),
      'utf8'
    );
    const parsed = await parseScreenplay({
      fileName: 'edge-dual-dialogue.fountain',
      text,
    });

    expect(parsed.scenes).toHaveLength(3);
    expect(parsed.scenes[1].speakingCast).toEqual(
      expect.arrayContaining(['NORA', 'DEVON'])
    );
    expect(
      parsed.scenes[0].blocks.filter((b) => b.type === 'character')
    ).toHaveLength(2);
  });

  it('classifies mixed EN & CJK sluglines accurately', () => {
    expect(classifySlugline('INT. HOSPITAL - LOBBY - NIGHT')).toMatchObject({
      intExt: 'INT',
      location: 'HOSPITAL - LOBBY',
      primaryLocation: 'HOSPITAL',
      timeOfDay: 'NIGHT',
      stripType: 'int-night',
    });
    expect(classifySlugline('外景. 老城巷口 - 黄昏')).toMatchObject({
      intExt: 'EXT',
      timeOfDay: 'DUSK',
      stripType: 'ext-night',
    });
    expect(classifySlugline('内景. 地下车库 - 日')).toMatchObject({
      intExt: 'INT',
      timeOfDay: 'DAY',
      stripType: 'int-day',
    });

    const mixed = parsePlainOrFountainText(
      readFileSync(resolve(FIXTURES, 'edge-cjk-mixed.txt'), 'utf8'),
      'edge-cjk-mixed.txt'
    );
    expect(mixed.scenes).toHaveLength(3);
    expect(mixed.scenes.map((s) => s.stripType)).toEqual([
      'int-night',
      'ext-day',
      'ext-night',
    ]);
  });

  it('blocks XXE/DTD payloads in FDX XML', () => {
    const xxe = `<?xml version="1.0"?>
<!DOCTYPE FinalDraft [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>
<FinalDraft><Content><Paragraph Type="Scene Heading"><Text>INT. ROOM - DAY &xxe;</Text></Paragraph></Content></FinalDraft>`;

    expect(() => parseFdxText(xxe, 'evil.fdx')).toThrow(CorruptedFdxError);
  });
});
