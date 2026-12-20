import { isDepartmentCode } from './departments.js';
import {
  isActiveDoodDayCode,
  isDoodDayCode,
  isStripType,
  OPTIMIZE_STRATEGIES,
} from './stripboard.js';
import {
  OSBS_SCHEMA_VERSION,
  type BreakdownDocument,
  type DoodDocument,
  type StripboardDocument,
  type ValidationIssue,
  type ValidationResult,
} from './types.js';

const SCRIPT_FORMATS = new Set(['fdx', 'fountain', 'pdf', 'txt']);
const SHOOT_TYPES = new Set(['short', 'commercial', 'mv', 'vertical', 'feature']);
const INT_EXT_VALUES = new Set(['INT', 'EXT', 'INT/EXT']);
const TIME_OF_DAY_VALUES = new Set(['DAY', 'NIGHT', 'DAWN', 'DUSK']);
const BLOCK_TYPES = new Set([
  'action',
  'character',
  'parenthetical',
  'dialogue',
  'transition',
]);
const ELEMENT_SOURCES = new Set(['rule', 'manual', 'fdx_import', 'external']);
const BANNER_KINDS = new Set(['move', 'meal', 'dayoff', 'note']);
const STRATEGY_SET = new Set<string>(OPTIMIZE_STRATEGIES);
const PALETTE_SET = new Set(['osbs', 'mms']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isIntAtLeast(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min;
}

function pushIssue(
  errors: ValidationIssue[],
  path: string,
  code: string,
  message: string
): void {
  errors.push({ path, code, message });
}

function validateStripboardDay(
  day: unknown,
  path: string,
  errors: ValidationIssue[]
): void {
  if (!isRecord(day)) {
    pushIssue(errors, path, 'type', 'Expected an object for StripboardDay.');
    return;
  }
  if (!isIntAtLeast(day.dayNumber, 1)) {
    pushIssue(
      errors,
      `${path}.dayNumber`,
      'minimum',
      'dayNumber must be an integer >= 1.'
    );
  }
  if (typeof day.label !== 'string') {
    pushIssue(errors, `${path}.label`, 'type', 'label must be a string.');
  }
  if (!Array.isArray(day.sceneNumbers)) {
    pushIssue(
      errors,
      `${path}.sceneNumbers`,
      'type',
      'sceneNumbers must be an array of integers >= 1.'
    );
  } else {
    day.sceneNumbers.forEach((sc, idx) => {
      if (!isIntAtLeast(sc, 1)) {
        pushIssue(
          errors,
          `${path}.sceneNumbers[${idx}]`,
          'minimum',
          'Scene number must be an integer >= 1.'
        );
      }
    });
  }
}

function validateStripboardBanner(
  banner: unknown,
  path: string,
  errors: ValidationIssue[]
): void {
  if (!isRecord(banner)) {
    pushIssue(errors, path, 'type', 'Expected an object for StripboardBanner.');
    return;
  }
  if (!isNonEmptyString(banner.id)) {
    pushIssue(errors, `${path}.id`, 'minLength', 'id must be a non-empty string.');
  }
  if (!isIntAtLeast(banner.dayNumber, 1)) {
    pushIssue(
      errors,
      `${path}.dayNumber`,
      'minimum',
      'dayNumber must be an integer >= 1.'
    );
  }
  if (!isIntAtLeast(banner.afterIndex, 0)) {
    pushIssue(
      errors,
      `${path}.afterIndex`,
      'minimum',
      'afterIndex must be an integer >= 0.'
    );
  }
  if (typeof banner.label !== 'string') {
    pushIssue(errors, `${path}.label`, 'type', 'label must be a string.');
  }
  if (typeof banner.kind !== 'string' || !BANNER_KINDS.has(banner.kind)) {
    pushIssue(
      errors,
      `${path}.kind`,
      'enum',
      'kind must be one of: move, meal, dayoff, note.'
    );
  }
}

function validateFdxTagOccurrence(
  occ: unknown,
  path: string,
  errors: ValidationIssue[]
): void {
  if (!isRecord(occ)) {
    pushIssue(errors, path, 'type', 'Expected an object for FdxTagOccurrence.');
    return;
  }
  if (!isIntAtLeast(occ.blockIndex, 0)) {
    pushIssue(
      errors,
      `${path}.blockIndex`,
      'minimum',
      'blockIndex must be an integer >= 0.'
    );
  }
  if (!isIntAtLeast(occ.start, 0)) {
    pushIssue(errors, `${path}.start`, 'minimum', 'start must be an integer >= 0.');
  }
  if (!isIntAtLeast(occ.end, 0)) {
    pushIssue(errors, `${path}.end`, 'minimum', 'end must be an integer >= 0.');
  } else if (typeof occ.start === 'number' && occ.end < occ.start) {
    pushIssue(
      errors,
      `${path}.end`,
      'range',
      'end offset must be greater than or equal to start offset.'
    );
  }
  if (!isNonEmptyString(occ.tagNumber)) {
    pushIssue(
      errors,
      `${path}.tagNumber`,
      'minLength',
      'tagNumber must be a non-empty string.'
    );
  }
  if (!isNonEmptyString(occ.defId)) {
    pushIssue(
      errors,
      `${path}.defId`,
      'minLength',
      'defId must be a non-empty string.'
    );
  }
  if (!isNonEmptyString(occ.textChecksum)) {
    pushIssue(
      errors,
      `${path}.textChecksum`,
      'minLength',
      'textChecksum must be a non-empty string.'
    );
  }
}

function validateBreakdownElement(
  el: unknown,
  path: string,
  errors: ValidationIssue[]
): void {
  if (!isRecord(el)) {
    pushIssue(errors, path, 'type', 'Expected an object for BreakdownElement.');
    return;
  }
  if (!isNonEmptyString(el.id)) {
    pushIssue(errors, `${path}.id`, 'minLength', 'id must be a non-empty string.');
  }
  if (!isDepartmentCode(el.code)) {
    pushIssue(
      errors,
      `${path}.code`,
      'enum',
      'code must be a valid OSBS 15-department code (CA, BG, ST, PR, SD, VH, WP, WD, HM, SX, VX, SM, LO, AN, EQ).'
    );
  }
  if (!isNonEmptyString(el.name)) {
    pushIssue(
      errors,
      `${path}.name`,
      'minLength',
      'name must be a non-empty string.'
    );
  }
  if (typeof el.source !== 'string' || !ELEMENT_SOURCES.has(el.source)) {
    pushIssue(
      errors,
      `${path}.source`,
      'enum',
      'source must be one of: rule, manual, fdx_import, external.'
    );
  }
  if (el.quantity !== undefined && !isIntAtLeast(el.quantity, 1)) {
    pushIssue(
      errors,
      `${path}.quantity`,
      'minimum',
      'quantity must be an integer >= 1.'
    );
  }
  if (el.fdxTagOccurrences !== undefined) {
    if (!Array.isArray(el.fdxTagOccurrences)) {
      pushIssue(
        errors,
        `${path}.fdxTagOccurrences`,
        'type',
        'fdxTagOccurrences must be an array.'
      );
    } else {
      el.fdxTagOccurrences.forEach((occ, idx) =>
        validateFdxTagOccurrence(occ, `${path}.fdxTagOccurrences[${idx}]`, errors)
      );
    }
  }
}

function validateScriptScene(
  scene: unknown,
  path: string,
  errors: ValidationIssue[]
): void {
  if (!isRecord(scene)) {
    pushIssue(errors, path, 'type', 'Expected an object for ScriptScene.');
    return;
  }
  if (!isIntAtLeast(scene.sceneNumber, 1)) {
    pushIssue(
      errors,
      `${path}.sceneNumber`,
      'minimum',
      'sceneNumber must be an integer >= 1.'
    );
  }
  if (!isNonEmptyString(scene.slugline)) {
    pushIssue(
      errors,
      `${path}.slugline`,
      'minLength',
      'slugline must be a non-empty string.'
    );
  }
  if (typeof scene.intExt !== 'string' || !INT_EXT_VALUES.has(scene.intExt)) {
    pushIssue(
      errors,
      `${path}.intExt`,
      'enum',
      'intExt must be one of: INT, EXT, INT/EXT.'
    );
  }
  if (typeof scene.location !== 'string') {
    pushIssue(errors, `${path}.location`, 'type', 'location must be a string.');
  }
  if (
    typeof scene.timeOfDay !== 'string' ||
    !TIME_OF_DAY_VALUES.has(scene.timeOfDay)
  ) {
    pushIssue(
      errors,
      `${path}.timeOfDay`,
      'enum',
      'timeOfDay must be one of: DAY, NIGHT, DAWN, DUSK.'
    );
  }
  if (!isStripType(scene.stripType)) {
    pushIssue(
      errors,
      `${path}.stripType`,
      'enum',
      'stripType must be one of: int-day, ext-day, int-night, ext-night.'
    );
  }
  if (!isIntAtLeast(scene.startPage, 1)) {
    pushIssue(
      errors,
      `${path}.startPage`,
      'minimum',
      'startPage must be an integer >= 1.'
    );
  }
  if (!isIntAtLeast(scene.eighths, 1)) {
    pushIssue(
      errors,
      `${path}.eighths`,
      'minimum',
      'eighths must be an integer >= 1.'
    );
  }
  if (!Array.isArray(scene.speakingCast)) {
    pushIssue(
      errors,
      `${path}.speakingCast`,
      'type',
      'speakingCast must be an array of strings.'
    );
  } else {
    scene.speakingCast.forEach((c, idx) => {
      if (typeof c !== 'string') {
        pushIssue(
          errors,
          `${path}.speakingCast[${idx}]`,
          'type',
          'speakingCast items must be strings.'
        );
      }
    });
  }
  if (!Array.isArray(scene.blocks)) {
    pushIssue(errors, `${path}.blocks`, 'type', 'blocks must be an array.');
  } else {
    scene.blocks.forEach((block, idx) => {
      const bPath = `${path}.blocks[${idx}]`;
      if (!isRecord(block)) {
        pushIssue(errors, bPath, 'type', 'ScriptBlock must be an object.');
        return;
      }
      if (typeof block.type !== 'string' || !BLOCK_TYPES.has(block.type)) {
        pushIssue(
          errors,
          `${bPath}.type`,
          'enum',
          'block.type must be one of: action, character, parenthetical, dialogue, transition.'
        );
      }
      if (typeof block.text !== 'string') {
        pushIssue(errors, `${bPath}.text`, 'type', 'block.text must be a string.');
      }
    });
  }
  if (!Array.isArray(scene.elements)) {
    pushIssue(errors, `${path}.elements`, 'type', 'elements must be an array.');
  } else {
    scene.elements.forEach((el, idx) =>
      validateBreakdownElement(el, `${path}.elements[${idx}]`, errors)
    );
  }
  if (
    scene.complexityScore !== undefined &&
    (typeof scene.complexityScore !== 'number' ||
      !Number.isFinite(scene.complexityScore) ||
      scene.complexityScore < 0 ||
      scene.complexityScore > 100)
  ) {
    pushIssue(
      errors,
      `${path}.complexityScore`,
      'range',
      'complexityScore must be a finite number between 0 and 100.'
    );
  }
}

export function validateBreakdownDocument(
  input: unknown
): ValidationResult<BreakdownDocument> {
  const errors: ValidationIssue[] = [];
  if (!isRecord(input)) {
    pushIssue(errors, '$', 'type', 'BreakdownDocument must be a JSON object.');
    return { valid: false, errors };
  }

  if (
    input.schemaVersion !== undefined &&
    input.schemaVersion !== OSBS_SCHEMA_VERSION
  ) {
    pushIssue(
      errors,
      '$.schemaVersion',
      'const',
      `schemaVersion must be "${OSBS_SCHEMA_VERSION}".`
    );
  }
  if (!isNonEmptyString(input.title)) {
    pushIssue(
      errors,
      '$.title',
      'minLength',
      'title must be a non-empty string.'
    );
  }
  if (typeof input.format !== 'string' || !SCRIPT_FORMATS.has(input.format)) {
    pushIssue(
      errors,
      '$.format',
      'enum',
      'format must be one of: fdx, fountain, pdf, txt.'
    );
  }
  if (
    input.shootType !== undefined &&
    (typeof input.shootType !== 'string' || !SHOOT_TYPES.has(input.shootType))
  ) {
    pushIssue(
      errors,
      '$.shootType',
      'enum',
      'shootType must be one of: short, commercial, mv, vertical, feature.'
    );
  }
  if (!isIntAtLeast(input.totalEighths, 0)) {
    pushIssue(
      errors,
      '$.totalEighths',
      'minimum',
      'totalEighths must be an integer >= 0.'
    );
  }
  if (!Array.isArray(input.scenes)) {
    pushIssue(errors, '$.scenes', 'type', 'scenes must be an array.');
  } else {
    input.scenes.forEach((sc, idx) =>
      validateScriptScene(sc, `$.scenes[${idx}]`, errors)
    );
  }

  if (input.stripboardDays !== undefined) {
    if (!Array.isArray(input.stripboardDays)) {
      pushIssue(
        errors,
        '$.stripboardDays',
        'type',
        'stripboardDays must be an array.'
      );
    } else {
      input.stripboardDays.forEach((day, idx) =>
        validateStripboardDay(day, `$.stripboardDays[${idx}]`, errors)
      );
    }
  }

  if (
    input.scheduleStrategy !== undefined &&
    (typeof input.scheduleStrategy !== 'string' ||
      !STRATEGY_SET.has(input.scheduleStrategy))
  ) {
    pushIssue(
      errors,
      '$.scheduleStrategy',
      'enum',
      'scheduleStrategy must be one of: fewest_moves, cast_friendly, daylight_first.'
    );
  }

  if (input.banners !== undefined) {
    if (!Array.isArray(input.banners)) {
      pushIssue(errors, '$.banners', 'type', 'banners must be an array.');
    } else {
      input.banners.forEach((banner, idx) =>
        validateStripboardBanner(banner, `$.banners[${idx}]`, errors)
      );
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }
  return { valid: true, data: input as unknown as BreakdownDocument, errors: [] };
}

export function validateStripboard(
  input: unknown
): ValidationResult<StripboardDocument> {
  const errors: ValidationIssue[] = [];
  if (!isRecord(input)) {
    pushIssue(errors, '$', 'type', 'StripboardDocument must be a JSON object.');
    return { valid: false, errors };
  }

  if (
    input.schemaVersion !== undefined &&
    input.schemaVersion !== OSBS_SCHEMA_VERSION
  ) {
    pushIssue(
      errors,
      '$.schemaVersion',
      'const',
      `schemaVersion must be "${OSBS_SCHEMA_VERSION}".`
    );
  }
  if (typeof input.strategy !== 'string' || !STRATEGY_SET.has(input.strategy)) {
    pushIssue(
      errors,
      '$.strategy',
      'enum',
      'strategy must be one of: fewest_moves, cast_friendly, daylight_first.'
    );
  }
  if (
    input.colorPalette !== undefined &&
    (typeof input.colorPalette !== 'string' ||
      !PALETTE_SET.has(input.colorPalette))
  ) {
    pushIssue(
      errors,
      '$.colorPalette',
      'enum',
      'colorPalette must be one of: osbs, mms.'
    );
  }
  if (!Array.isArray(input.days)) {
    pushIssue(errors, '$.days', 'type', 'days must be an array.');
  } else {
    input.days.forEach((day, idx) =>
      validateStripboardDay(day, `$.days[${idx}]`, errors)
    );
  }

  if (input.strips !== undefined) {
    if (!Array.isArray(input.strips)) {
      pushIssue(errors, '$.strips', 'type', 'strips must be an array.');
    } else {
      input.strips.forEach((strip, idx) => {
        const sPath = `$.strips[${idx}]`;
        if (!isRecord(strip)) {
          pushIssue(errors, sPath, 'type', 'StripboardStrip must be an object.');
          return;
        }
        if (!isIntAtLeast(strip.sceneNumber, 1)) {
          pushIssue(
            errors,
            `${sPath}.sceneNumber`,
            'minimum',
            'sceneNumber must be an integer >= 1.'
          );
        }
        if (typeof strip.slugline !== 'string') {
          pushIssue(
            errors,
            `${sPath}.slugline`,
            'type',
            'slugline must be a string.'
          );
        }
        if (!isStripType(strip.stripType)) {
          pushIssue(
            errors,
            `${sPath}.stripType`,
            'enum',
            'stripType must be one of: int-day, ext-day, int-night, ext-night.'
          );
        }
        if (!isIntAtLeast(strip.eighths, 1)) {
          pushIssue(
            errors,
            `${sPath}.eighths`,
            'minimum',
            'eighths must be an integer >= 1.'
          );
        }
        if (typeof strip.location !== 'string') {
          pushIssue(
            errors,
            `${sPath}.location`,
            'type',
            'location must be a string.'
          );
        }
      });
    }
  }

  if (input.banners !== undefined) {
    if (!Array.isArray(input.banners)) {
      pushIssue(errors, '$.banners', 'type', 'banners must be an array.');
    } else {
      input.banners.forEach((banner, idx) =>
        validateStripboardBanner(banner, `$.banners[${idx}]`, errors)
      );
    }
  }

  if (
    input.totalCompanyMoves !== undefined &&
    !isIntAtLeast(input.totalCompanyMoves, 0)
  ) {
    pushIssue(
      errors,
      '$.totalCompanyMoves',
      'minimum',
      'totalCompanyMoves must be an integer >= 0.'
    );
  }

  if (input.turnaroundAlerts !== undefined) {
    if (!Array.isArray(input.turnaroundAlerts)) {
      pushIssue(
        errors,
        '$.turnaroundAlerts',
        'type',
        'turnaroundAlerts must be an array.'
      );
    } else {
      input.turnaroundAlerts.forEach((alert, idx) => {
        const aPath = `$.turnaroundAlerts[${idx}]`;
        if (!isRecord(alert)) {
          pushIssue(errors, aPath, 'type', 'TurnaroundAlert must be an object.');
          return;
        }
        if (!isIntAtLeast(alert.fromDay, 1)) {
          pushIssue(
            errors,
            `${aPath}.fromDay`,
            'minimum',
            'fromDay must be an integer >= 1.'
          );
        }
        if (!isIntAtLeast(alert.toDay, 1)) {
          pushIssue(
            errors,
            `${aPath}.toDay`,
            'minimum',
            'toDay must be an integer >= 1.'
          );
        }
        if (typeof alert.message !== 'string') {
          pushIssue(
            errors,
            `${aPath}.message`,
            'type',
            'message must be a string.'
          );
        }
      });
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }
  return {
    valid: true,
    data: input as unknown as StripboardDocument,
    errors: [],
  };
}

export function validateDood(input: unknown): ValidationResult<DoodDocument> {
  const errors: ValidationIssue[] = [];
  if (!isRecord(input)) {
    pushIssue(errors, '$', 'type', 'DoodDocument must be a JSON object.');
    return { valid: false, errors };
  }

  if (
    input.schemaVersion !== undefined &&
    input.schemaVersion !== OSBS_SCHEMA_VERSION
  ) {
    pushIssue(
      errors,
      '$.schemaVersion',
      'const',
      `schemaVersion must be "${OSBS_SCHEMA_VERSION}".`
    );
  }
  if (!isIntAtLeast(input.totalDays, 0)) {
    pushIssue(
      errors,
      '$.totalDays',
      'minimum',
      'totalDays must be an integer >= 0.'
    );
  }
  if (!isIntAtLeast(input.displayDayCount, 0)) {
    pushIssue(
      errors,
      '$.displayDayCount',
      'minimum',
      'displayDayCount must be an integer >= 0.'
    );
  }

  let dayColCount = -1;
  if (!Array.isArray(input.dayColumns)) {
    pushIssue(errors, '$.dayColumns', 'type', 'dayColumns must be an array.');
  } else {
    dayColCount = input.dayColumns.length;
    input.dayColumns.forEach((col, idx) => {
      const cPath = `$.dayColumns[${idx}]`;
      if (!isRecord(col)) {
        pushIssue(errors, cPath, 'type', 'DoodDayColumn must be an object.');
        return;
      }
      if (!isIntAtLeast(col.displayDay, 1)) {
        pushIssue(
          errors,
          `${cPath}.displayDay`,
          'minimum',
          'displayDay must be an integer >= 1.'
        );
      }
      if (col.activeDay !== null && !isIntAtLeast(col.activeDay, 1)) {
        pushIssue(
          errors,
          `${cPath}.activeDay`,
          'type',
          'activeDay must be null or an integer >= 1.'
        );
      }
      if (typeof col.isOffDay !== 'boolean') {
        pushIssue(
          errors,
          `${cPath}.isOffDay`,
          'type',
          'isOffDay must be a boolean.'
        );
      }
      if (typeof col.label !== 'string') {
        pushIssue(errors, `${cPath}.label`, 'type', 'label must be a string.');
      }
    });
  }

  if (!Array.isArray(input.rows)) {
    pushIssue(errors, '$.rows', 'type', 'rows must be an array.');
  } else {
    input.rows.forEach((row, idx) => {
      const rPath = `$.rows[${idx}]`;
      if (!isRecord(row)) {
        pushIssue(errors, rPath, 'type', 'DoodRow must be an object.');
        return;
      }
      if (!isIntAtLeast(row.castId, 1)) {
        pushIssue(
          errors,
          `${rPath}.castId`,
          'minimum',
          'castId must be an integer >= 1.'
        );
      }
      if (!isNonEmptyString(row.character)) {
        pushIssue(
          errors,
          `${rPath}.character`,
          'minLength',
          'character must be a non-empty string.'
        );
      }
      if (!Array.isArray(row.sceneNumbers)) {
        pushIssue(
          errors,
          `${rPath}.sceneNumbers`,
          'type',
          'sceneNumbers must be an array.'
        );
      } else {
        row.sceneNumbers.forEach((sc, sIdx) => {
          if (!isIntAtLeast(sc, 1)) {
            pushIssue(
              errors,
              `${rPath}.sceneNumbers[${sIdx}]`,
              'minimum',
              'sceneNumbers items must be integers >= 1.'
            );
          }
        });
      }
      if (!isRecord(row.dayCodes)) {
        pushIssue(
          errors,
          `${rPath}.dayCodes`,
          'type',
          'dayCodes must be an object map.'
        );
      } else {
        for (const [dayKey, code] of Object.entries(row.dayCodes)) {
          if (!isActiveDoodDayCode(code)) {
            pushIssue(
              errors,
              `${rPath}.dayCodes.${dayKey}`,
              'enum',
              'dayCodes values must be one of: SW, W, H, WF, SWF, or empty string.'
            );
          }
        }
      }
      if (!Array.isArray(row.displayStatuses)) {
        pushIssue(
          errors,
          `${rPath}.displayStatuses`,
          'type',
          'displayStatuses must be an array.'
        );
      } else {
        row.displayStatuses.forEach((st, stIdx) => {
          if (!isDoodDayCode(st)) {
            pushIssue(
              errors,
              `${rPath}.displayStatuses[${stIdx}]`,
              'enum',
              'displayStatuses values must be one of: SW, W, H, WF, SWF, OFF, or empty string.'
            );
          }
        });
        if (dayColCount > 0 && row.displayStatuses.length !== dayColCount) {
          pushIssue(
            errors,
            `${rPath}.displayStatuses`,
            'length',
            `displayStatuses length (${row.displayStatuses.length}) must match dayColumns length (${dayColCount}).`
          );
        }
      }
      if (!isRecord(row.displayDayCodes)) {
        pushIssue(
          errors,
          `${rPath}.displayDayCodes`,
          'type',
          'displayDayCodes must be an object map.'
        );
      } else {
        for (const [dayKey, code] of Object.entries(row.displayDayCodes)) {
          if (!isDoodDayCode(code)) {
            pushIssue(
              errors,
              `${rPath}.displayDayCodes.${dayKey}`,
              'enum',
              'displayDayCodes values must be one of: SW, W, H, WF, SWF, OFF, or empty string.'
            );
          }
        }
      }
      if (!isIntAtLeast(row.workDays, 0)) {
        pushIssue(
          errors,
          `${rPath}.workDays`,
          'minimum',
          'workDays must be an integer >= 0.'
        );
      }
      if (!isIntAtLeast(row.holdDays, 0)) {
        pushIssue(
          errors,
          `${rPath}.holdDays`,
          'minimum',
          'holdDays must be an integer >= 0.'
        );
      }
      if (!isIntAtLeast(row.totalDays, 0)) {
        pushIssue(
          errors,
          `${rPath}.totalDays`,
          'minimum',
          'totalDays must be an integer >= 0.'
        );
      }
    });
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }
  return { valid: true, data: input as unknown as DoodDocument, errors: [] };
}
