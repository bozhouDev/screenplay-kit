import type { DepartmentCode } from './types.js';

/**
 * Hard safety bounds enforced when parsing untrusted Final Draft `.fdx` XML payloads.
 * Prevents XXE, billion-laughs entity expansion, deep nesting DoS, and runaway tag graphs.
 */
export const FDX_XML_LIMITS = {
  maxDepth: 32,
  maxNodes: 100_000,
  maxAttrLength: 1_024,
  maxDecodedChars: 1_500_000,
  maxTagCategories: 64,
  maxTagDefinitions: 2_000,
  maxTags: 10_000,
  maxDefIdsPerTag: 8,
  maxTotalDefIdRefs: 20_000,
  maxImportsPerScene: 100,
  maxImportsTotal: 3_000,
} as const;

/**
 * Canonical Final Draft `<TagCategory Name="...">` export names for the 15 OSBS departments.
 */
export const DEPT_TO_FDX_CATEGORY: Record<DepartmentCode, string> = {
  CA: 'Cast Members',
  BG: 'Background / Extras',
  ST: 'Stunts',
  PR: 'Props',
  SD: 'Set Dressing',
  VH: 'Vehicles',
  WP: 'Weapons',
  WD: 'Wardrobe',
  HM: 'Hair & Makeup',
  SX: 'SFX',
  VX: 'VFX',
  SM: 'Sound & Music',
  LO: 'Locations',
  AN: 'Animals',
  EQ: 'Special Equipment',
};

/**
 * Bidirectional Final Draft Tagger / Movie Magic Scheduling category name -> OSBS 15-department code map.
 * Keys are lowercase, single-space normalized.
 */
export const FDX_CATEGORY_TO_DEPT: Readonly<Record<string, DepartmentCode>> = {
  // Canonical OSBS v1.0 / Final Draft exported category names
  'cast members': 'CA',
  'background / extras': 'BG',
  stunts: 'ST',
  props: 'PR',
  'set dressing': 'SD',
  vehicles: 'VH',
  weapons: 'WP',
  wardrobe: 'WD',
  'hair & makeup': 'HM',
  sfx: 'SX',
  vfx: 'VX',
  'sound & music': 'SM',
  locations: 'LO',
  animals: 'AN',
  'special equip': 'EQ',
  'special equipment': 'EQ',

  // Standard Final Draft Tagger / Movie Magic category names & common aliases
  cast: 'CA',
  actors: 'CA',
  speaking: 'CA',
  'speaking cast': 'CA',
  background: 'BG',
  extras: 'BG',
  'background actors': 'BG',
  'silent bits': 'BG',
  atmosphere: 'BG',
  stunt: 'ST',
  'stunt coordinator': 'ST',
  prop: 'PR',
  'hand props': 'PR',
  'set decor': 'SD',
  'art department': 'SD',
  greenery: 'SD',
  vehicle: 'VH',
  'picture vehicles': 'VH',
  weapon: 'WP',
  firearms: 'WP',
  armory: 'WP',
  costumes: 'WD',
  costume: 'WD',
  'makeup/hair': 'HM',
  makeup: 'HM',
  hair: 'HM',
  'hair and makeup': 'HM',
  'special effects': 'SX',
  'mechanical effects': 'SX',
  'practical fx': 'SX',
  'visual effects': 'VX',
  'optical fx': 'VX',
  cgi: 'VX',
  sound: 'SM',
  music: 'SM',
  'sound effects': 'SM',
  playback: 'SM',
  location: 'LO',
  'locations / permits': 'LO',
  animal: 'AN',
  livestock: 'AN',
  'animal handler': 'AN',
  'animal wrangler': 'AN',
  equipment: 'EQ',
  camera: 'EQ',
  grip: 'EQ',
  lighting: 'EQ',
  'camera / grip': 'EQ',
  security: 'EQ',
};

export interface FdxCategoryMappingResult {
  code: DepartmentCode;
  unrecognizedCategory?: string;
}

/**
 * Maps any Final Draft `<TagCategory Name="...">` string to an OSBS v1.0 15-department code.
 * Unrecognized custom categories safely fall back to `'PR'` (Props) while preserving the original label.
 */
export function mapFdxCategoryNameToDepartment(
  categoryName: string
): FdxCategoryMappingResult {
  const cleaned = categoryName.trim();
  const normalized = cleaned.toLowerCase().replace(/\s+/g, ' ');
  const mapped = FDX_CATEGORY_TO_DEPT[normalized];
  if (mapped) {
    return { code: mapped };
  }
  return {
    code: 'PR',
    unrecognizedCategory: cleaned || 'Unknown',
  };
}
