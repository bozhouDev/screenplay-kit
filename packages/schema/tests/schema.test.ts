import { describe, expect, it } from 'vitest';
import {
  BREAKDOWN_DOCUMENT_SCHEMA,
  DEPARTMENT_CODES,
  DEPARTMENT_FAMILIES,
  DEPARTMENTS,
  DEPT_TO_FDX_CATEGORY,
  DOOD_CODE_META,
  DOOD_DAY_CODES,
  DOOD_SCHEMA,
  FDX_CATEGORY_TO_DEPT,
  FDX_XML_LIMITS,
  getDepartmentMeta,
  getDepartmentsByFamily,
  isDepartmentCode,
  isDoodDayCode,
  isStripType,
  mapFdxCategoryNameToDepartment,
  OSBS_SCHEMA_VERSION,
  resolveStripType,
  STRIP_META,
  STRIP_TYPES,
  STRIPBOARD_SCHEMA,
  validateBreakdownDocument,
  validateDood,
  validateStripboard,
  type BreakdownDocument,
  type DoodDocument,
  type StripboardDocument,
} from '../src/index.js';

describe('@screenplay-kit/schema — OSBS v1.0 constants & taxonomy', () => {
  it('defines exactly 15 departments across 5 families with complete bilingual metadata', () => {
    expect(DEPARTMENT_CODES).toHaveLength(15);
    expect(Object.keys(DEPARTMENTS)).toHaveLength(15);
    expect(DEPARTMENT_FAMILIES).toHaveLength(5);

    const covered = DEPARTMENT_FAMILIES.flatMap((f) => [...f.codes]);
    expect(new Set(covered)).toEqual(new Set(DEPARTMENT_CODES));

    for (const code of DEPARTMENT_CODES) {
      const meta = getDepartmentMeta(code);
      expect(meta.code).toBe(code);
      expect(meta.name.length).toBeGreaterThan(0);
      expect(meta.nameZh.length).toBeGreaterThan(0);
      expect(meta.paperHex).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(meta.darkHex).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(isDepartmentCode(code)).toBe(true);
    }
    expect(isDepartmentCode('INVALID')).toBe(false);
    expect(getDepartmentsByFamily('PEOPLE').map((d) => d.code)).toEqual([
      'CA',
      'BG',
      'ST',
    ]);
  });

  it('defines the 4-color stripboard standard with OSBS and MMS color palettes', () => {
    expect(STRIP_TYPES).toEqual([
      'int-day',
      'ext-day',
      'int-night',
      'ext-night',
    ]);
    expect(STRIP_META['int-day'].bg).toBe('#EDEDE8');
    expect(STRIP_META['ext-day'].bg).toBe('#F3DC6B');
    expect(STRIP_META['int-night'].bg).toBe('#86A8F0');
    expect(STRIP_META['ext-night'].bg).toBe('#74CF9C');

    // MMS swaps blue/green for INT NIGHT and EXT NIGHT
    expect(STRIP_META['int-night'].mmsBg).toBe('#74CF9C');
    expect(STRIP_META['ext-night'].mmsBg).toBe('#86A8F0');

    expect(resolveStripType('INT', 'DAY')).toBe('int-day');
    expect(resolveStripType('EXT', 'DAY')).toBe('ext-day');
    expect(resolveStripType('INT', 'NIGHT')).toBe('int-night');
    expect(resolveStripType('EXT', 'NIGHT')).toBe('ext-night');
    expect(resolveStripType('INT/EXT', 'DAWN')).toBe('ext-day');
    expect(resolveStripType('INT/EXT', 'NIGHT')).toBe('ext-night');
    expect(isStripType('int-day')).toBe(true);
    expect(isStripType('int-dusk')).toBe(false);
  });

  it('defines complete DOOD status codes and bilingual metadata', () => {
    expect(DOOD_DAY_CODES).toEqual(['SW', 'W', 'H', 'WF', 'SWF', 'OFF', '']);
    for (const code of ['SW', 'W', 'H', 'WF', 'SWF', 'OFF'] as const) {
      expect(DOOD_CODE_META[code].name.length).toBeGreaterThan(0);
      expect(DOOD_CODE_META[code].nameZh.length).toBeGreaterThan(0);
      expect(isDoodDayCode(code)).toBe(true);
    }
    expect(isDoodDayCode('X')).toBe(false);
  });

  it('maps Final Draft <TagCategory> names bidirectionally across all 15 departments', () => {
    expect(FDX_XML_LIMITS.maxDepth).toBe(32);
    expect(FDX_XML_LIMITS.maxNodes).toBe(100_000);
    expect(Object.keys(FDX_CATEGORY_TO_DEPT).length).toBeGreaterThanOrEqual(50);

    for (const code of DEPARTMENT_CODES) {
      const fdxName = DEPT_TO_FDX_CATEGORY[code];
      expect(mapFdxCategoryNameToDepartment(fdxName)).toEqual({ code });
    }

    expect(mapFdxCategoryNameToDepartment('Picture Vehicles')).toEqual({
      code: 'VH',
    });
    expect(mapFdxCategoryNameToDepartment('Costumes')).toEqual({ code: 'WD' });
    expect(mapFdxCategoryNameToDepartment('Makeup/Hair')).toEqual({
      code: 'HM',
    });
    expect(mapFdxCategoryNameToDepartment('Custom Drone Vendor')).toEqual({
      code: 'PR',
      unrecognizedCategory: 'Custom Drone Vendor',
    });
  });

  it('exposes valid JSON Schema Draft 2020-12 documents', () => {
    expect(BREAKDOWN_DOCUMENT_SCHEMA.$schema).toBe(
      'https://json-schema.org/draft/2020-12/schema'
    );
    expect(STRIPBOARD_SCHEMA.$schema).toBe(
      'https://json-schema.org/draft/2020-12/schema'
    );
    expect(DOOD_SCHEMA.$schema).toBe(
      'https://json-schema.org/draft/2020-12/schema'
    );
    expect(BREAKDOWN_DOCUMENT_SCHEMA.$defs.DepartmentCode.enum).toEqual([
      ...DEPARTMENT_CODES,
    ]);
  });
});

describe('@screenplay-kit/schema — runtime validators', () => {
  const validDoc: BreakdownDocument = {
    schemaVersion: OSBS_SCHEMA_VERSION,
    title: 'NIGHT PURSUIT',
    author: 'Original Sample',
    fileName: 'night-pursuit.fdx',
    format: 'fdx',
    shootType: 'short',
    totalEighths: 14,
    scenes: [
      {
        sceneNumber: 1,
        sceneNumberLabel: '1',
        slugline: 'EXT. RAINY ALLEY - NIGHT',
        intExt: 'EXT',
        location: 'RAINY ALLEY',
        primaryLocation: 'RAINY ALLEY',
        timeOfDay: 'NIGHT',
        stripType: 'ext-night',
        scriptDay: 'N1',
        startPage: 1,
        eighths: 6,
        speakingCast: ['ELENA'],
        blocks: [
          { type: 'action', text: 'Rain hammers the pavement. ELENA runs.' },
          { type: 'character', text: 'ELENA' },
          { type: 'dialogue', text: 'Keep moving!' },
        ],
        elements: [
          {
            id: 'el-1',
            code: 'CA',
            name: 'ELENA',
            source: 'rule',
          },
          {
            id: 'el-2',
            code: 'SX',
            name: 'Rain Towers',
            source: 'fdx_import',
            quantity: 2,
            fdxTagOccurrences: [
              {
                blockIndex: 0,
                start: 0,
                end: 4,
                tagNumber: '1',
                defId: 'def-rain',
                textChecksum: 'a1b2c3d4e5f6',
              },
            ],
          },
        ],
      },
    ],
    stripboardDays: [{ dayNumber: 1, label: 'Day 1', sceneNumbers: [1] }],
    scheduleStrategy: 'fewest_moves',
    banners: [
      {
        id: 'b-1',
        dayNumber: 1,
        afterIndex: 0,
        label: 'Crew Call',
        kind: 'note',
      },
    ],
  };

  it('validates a conformant BreakdownDocument', () => {
    const res = validateBreakdownDocument(validDoc);
    expect(res.valid).toBe(true);
    if (res.valid) {
      expect(res.data.title).toBe('NIGHT PURSUIT');
      expect(res.errors).toEqual([]);
    }
  });

  it('rejects invalid BreakdownDocument fields with clear paths', () => {
    const broken = {
      schemaVersion: '2.0.0',
      title: '',
      format: 'docx',
      totalEighths: -3,
      scenes: [
        {
          sceneNumber: 0,
          slugline: '',
          intExt: 'OUTDOOR',
          location: 'STREET',
          timeOfDay: 'NOON',
          stripType: 'invalid',
          startPage: 0,
          eighths: 0,
          speakingCast: [123],
          blocks: [{ type: 'unknown', text: 42 }],
          elements: [
            {
              id: '',
              code: 'ZZ',
              name: '',
              source: 'ai',
              fdxTagOccurrences: [
                {
                  blockIndex: -1,
                  start: 10,
                  end: 4,
                  tagNumber: '',
                  defId: '',
                  textChecksum: '',
                },
              ],
            },
          ],
        },
      ],
    };

    const res = validateBreakdownDocument(broken);
    expect(res.valid).toBe(false);
    if (!res.valid) {
      const paths = res.errors.map((e) => e.path);
      expect(paths).toContain('$.schemaVersion');
      expect(paths).toContain('$.title');
      expect(paths).toContain('$.format');
      expect(paths).toContain('$.totalEighths');
      expect(paths).toContain('$.scenes[0].code'.replace('.code', '.sceneNumber'));
      expect(paths).toContain('$.scenes[0].elements[0].code');
      expect(paths).toContain('$.scenes[0].elements[0].source');
      expect(paths).toContain('$.scenes[0].elements[0].fdxTagOccurrences[0].end');
    }
  });

  it('validates a conformant StripboardDocument and rejects invalid ones', () => {
    const validStripboard: StripboardDocument = {
      schemaVersion: OSBS_SCHEMA_VERSION,
      title: 'NIGHT PURSUIT',
      strategy: 'fewest_moves',
      colorPalette: 'osbs',
      days: [{ dayNumber: 1, label: 'Day 1', sceneNumbers: [1, 2] }],
      strips: [
        {
          sceneNumber: 1,
          slugline: 'EXT. ALLEY - NIGHT',
          stripType: 'ext-night',
          eighths: 6,
          location: 'ALLEY',
        },
      ],
      totalCompanyMoves: 0,
      turnaroundAlerts: [],
    };
    expect(validateStripboard(validStripboard).valid).toBe(true);

    const invalid = validateStripboard({
      strategy: 'random_order',
      colorPalette: 'neon',
      days: [{ dayNumber: 0, label: 'Day 0', sceneNumbers: [-1] }],
    });
    expect(invalid.valid).toBe(false);
    if (!invalid.valid) {
      const paths = invalid.errors.map((e) => e.path);
      expect(paths).toContain('$.strategy');
      expect(paths).toContain('$.colorPalette');
      expect(paths).toContain('$.days[0].dayNumber');
      expect(paths).toContain('$.days[0].sceneNumbers[0]');
    }
  });

  it('validates a conformant DoodDocument and enforces column/status alignment', () => {
    const validDood: DoodDocument = {
      schemaVersion: OSBS_SCHEMA_VERSION,
      title: 'NIGHT PURSUIT',
      totalDays: 2,
      displayDayCount: 3,
      dayColumns: [
        { displayDay: 1, activeDay: 1, isOffDay: false, label: 'D1' },
        { displayDay: 2, activeDay: null, isOffDay: true, label: 'D2 (OFF)' },
        { displayDay: 3, activeDay: 2, isOffDay: false, label: 'D3' },
      ],
      rows: [
        {
          castId: 1,
          character: 'ELENA',
          sceneNumbers: [1, 4],
          dayCodes: { 1: 'SW', 2: 'WF' },
          displayStatuses: ['SW', 'OFF', 'WF'],
          displayDayCodes: { 1: 'SW', 2: 'OFF', 3: 'WF' },
          workDays: 2,
          holdDays: 0,
          totalDays: 2,
        },
      ],
      totalCastWorkDays: 2,
      totalHoldDays: 0,
    };
    expect(validateDood(validDood).valid).toBe(true);

    const misaligned = validateDood({
      ...validDood,
      rows: [
        {
          ...validDood.rows[0],
          displayStatuses: ['SW', 'WF'], // mismatched length vs 3 dayColumns
        },
      ],
    });
    expect(misaligned.valid).toBe(false);
    if (!misaligned.valid) {
      expect(misaligned.errors.some((e) => e.path === '$.rows[0].displayStatuses')).toBe(
        true
      );
    }
  });
});
