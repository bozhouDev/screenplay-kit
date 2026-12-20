import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildTaggedFdxXml,
  hasForbiddenFdxXmlDeclaration,
  makeFdxTagBaselineKey,
  parseScreenplay,
  scanFdxDocumentBounded,
  syncFdxImportTagsOnUnchangedScene,
} from '../src/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURES = resolve(__dirname, '../../../benchmarks/fixtures');

describe('Safe bounded FDX XML & <TagData> roundtrip', () => {
  it('blocks DTD and ENTITY declarations', () => {
    expect(
      hasForbiddenFdxXmlDeclaration('<!DOCTYPE foo><FinalDraft/>')
    ).toBe(true);
    expect(
      hasForbiddenFdxXmlDeclaration('<!ENTITY lol "lol"><FinalDraft/>')
    ).toBe(true);
    expect(
      hasForbiddenFdxXmlDeclaration('<FinalDraft Version="5"></FinalDraft>')
    ).toBe(false);
  });

  it('imports inline <Text TagNumber>, multi-DefId, Quantity, LinkedCast, custom categories, and <SceneNumber> tags', async () => {
    const xml = readFileSync(resolve(FIXTURES, 'edge-fdx-tagdata.fdx'), 'utf8');
    const scan = scanFdxDocumentBounded(xml);
    expect(scan.categories.size).toBe(6);
    expect(scan.definitions.size).toBe(7);
    expect(scan.tags.size).toBe(6);

    const parsed = await parseScreenplay({
      fileName: 'edge-fdx-tagdata.fdx',
      text: xml,
    });

    expect(parsed.scenes).toHaveLength(2);
    const sc1 = parsed.scenes[0];
    const sc2 = parsed.scenes[1];

    const watch = sc1.elements.find((e) => e.name === 'Brass pocket watch');
    const horology = sc1.elements.find((e) => e.name === 'Antique escapement');
    const lamps = sc1.elements.find((e) => e.name === 'Magnifying lamps');
    const van = sc1.elements.find((e) => e.name === 'Vintage delivery van');

    expect(watch).toMatchObject({ code: 'PR', source: 'fdx_import' });
    expect(watch?.fdxTagOccurrences).toHaveLength(1);
    expect(horology).toMatchObject({ code: 'PR', source: 'fdx_import' });
    expect(horology?.reason).toContain('[FDX: Custom Horology]');
    expect(lamps).toMatchObject({ code: 'EQ', quantity: 2 });
    expect(van).toMatchObject({ code: 'VH' });

    const rain = sc2.elements.find((e) => e.name === 'Practical rain');
    const coat = sc2.elements.find((e) => e.name === 'Wool overcoat');
    const parcel = sc2.elements.find((e) => e.name === 'Wax-sealed parcel');

    expect(rain).toMatchObject({ code: 'SX' });
    expect(coat).toMatchObject({ code: 'WD', linkedCast: 'ARTHUR' });
    expect(parcel).toMatchObject({ code: 'PR', source: 'fdx_import' });
  });

  it('round-trips <TagData> through buildTaggedFdxXml and re-parse losslessly', async () => {
    const xml = readFileSync(resolve(FIXTURES, 'edge-fdx-tagdata.fdx'), 'utf8');
    const original = await parseScreenplay({
      fileName: 'edge-fdx-tagdata.fdx',
      text: xml,
    });

    const exported = buildTaggedFdxXml(original, { includeTagData: true });
    expect(exported).toContain('<TagData>');
    expect(exported).toContain('TagNumber=');
    expect(exported).toContain('Quantity="2"');
    expect(exported).toContain('LinkedCast="ARTHUR"');

    const reparsed = await parseScreenplay({
      fileName: 'roundtrip.fdx',
      text: exported,
    });

    expect(reparsed.scenes).toHaveLength(2);
    const origKeysSc1 = new Set(
      original.scenes[0].elements.map((e) => makeFdxTagBaselineKey(e.code, e.name))
    );
    const reKeysSc1 = new Set(
      reparsed.scenes[0].elements.map((e) => makeFdxTagBaselineKey(e.code, e.name))
    );
    expect(reKeysSc1).toEqual(origKeysSc1);

    const origKeysSc2 = new Set(
      original.scenes[1].elements.map((e) => makeFdxTagBaselineKey(e.code, e.name))
    );
    const reKeysSc2 = new Set(
      reparsed.scenes[1].elements.map((e) => makeFdxTagBaselineKey(e.code, e.name))
    );
    expect(reKeysSc2).toEqual(origKeysSc2);
  });

  it('syncs updated FDX tags on unchanged scenes while keeping manual elements', async () => {
    const xml = readFileSync(resolve(FIXTURES, 'edge-fdx-tagdata.fdx'), 'utf8');
    const parsed = await parseScreenplay({
      fileName: 'edge-fdx-tagdata.fdx',
      text: xml,
    });

    const prevScene = {
      ...parsed.scenes[0],
      elements: [
        ...parsed.scenes[0].elements,
        {
          id: 'manual-1',
          code: 'SM' as const,
          name: 'Ticking clock playback',
          source: 'manual' as const,
        },
      ],
    };

    const newScene = {
      ...parsed.scenes[0],
      elements: parsed.scenes[0].elements.filter(
        (e) => e.name !== 'Vintage delivery van'
      ),
    };

    const synced = syncFdxImportTagsOnUnchangedScene({
      prevScene,
      newScene,
      prevBaselineKeys: [
        makeFdxTagBaselineKey('PR', 'Brass pocket watch'),
        makeFdxTagBaselineKey('VH', 'Vintage delivery van'),
      ],
      newBaselineKeys: [makeFdxTagBaselineKey('PR', 'Brass pocket watch')],
      dismissedKeys: [],
    });

    expect(synced.elements.some((e) => e.name === 'Ticking clock playback')).toBe(
      true
    );
    expect(synced.elements.some((e) => e.name === 'Vintage delivery van')).toBe(
      false
    );
    expect(synced.elements.some((e) => e.name === 'Brass pocket watch')).toBe(
      true
    );
  });
});
