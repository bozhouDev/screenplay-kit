import {
  DEPARTMENTS,
  DOOD_CODE_META,
  OSBS_SCHEMA_VERSION,
  STRIP_META,
  buildSceneDisplayLabelMap,
  csvEscape,
  estimateScreenSeconds,
  formatEighths,
  formatEighthsWithUnit,
  formatSceneDisplayLabel,
  type DoodDocument,
  type ParsedScript,
  type ShootReportWithSchedule,
  type StripboardDocument,
} from '@screenplay-kit/core';
import type { ValidationIssue } from '@screenplay-kit/schema';
import type { BrandConfig, CliLocale } from './brand.js';

function displayWidth(str: string): number {
  let width = 0;
  for (const ch of str) {
    const code = ch.codePointAt(0) ?? 0;
    // Basic CJK / fullwidth character width estimate for clean terminal columns
    if (
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe10 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6)
    ) {
      width += 2;
    } else {
      width += 1;
    }
  }
  return width;
}

function padRight(str: string, targetWidth: number): string {
  const w = displayWidth(str);
  if (w >= targetWidth) return str;
  return str + ' '.repeat(targetWidth - w);
}

function truncateCell(str: string, maxWidth: number): string {
  if (displayWidth(str) <= maxWidth) return str;
  let out = '';
  let w = 0;
  for (const ch of str) {
    const cw = displayWidth(ch);
    if (w + cw > maxWidth - 1) break;
    out += ch;
    w += cw;
  }
  return `${out}…`;
}

export function renderTable(
  headers: string[],
  rows: Array<Array<string | number>>,
  maxColWidths?: number[]
): string {
  const stringRows = rows.map((row) =>
    headers.map((_, idx) => {
      const raw = String(row[idx] ?? '');
      const limit = maxColWidths?.[idx];
      return limit ? truncateCell(raw, limit) : raw;
    })
  );

  const widths = headers.map((h, idx) => {
    let max = displayWidth(h);
    for (const r of stringRows) {
      const w = displayWidth(r[idx]);
      if (w > max) max = w;
    }
    return max;
  });

  const headerLine = headers.map((h, idx) => padRight(h, widths[idx])).join('  ');
  const sepLine = widths.map((w) => '-'.repeat(w)).join('  ');
  const bodyLines = stringRows.map((row) =>
    row.map((cell, idx) => padRight(cell, widths[idx])).join('  ')
  );

  return [headerLine, sepLine, ...bodyLines].join('\n');
}

export function formatParseTable(script: ParsedScript, lang: CliLocale): string {
  const { labelBySceneNumber } = buildSceneDisplayLabelMap(
    script.scenes,
    script.omittedSceneNumbers
  );
  const headers =
    lang === 'zh'
      ? ['场号', '内外', '时段', '色条', '页数', '时长', '演员数', '场头']
      : ['Scene', 'I/E', 'Time', 'Strip', 'Pages', 'Est.', 'Cast', 'Slugline'];

  const rows = script.scenes.map((sc) => [
    formatSceneDisplayLabel(sc, labelBySceneNumber),
    sc.intExt,
    sc.timeOfDay,
    STRIP_META[sc.stripType].shortCode,
    formatEighths(sc.eighths),
    estimateScreenSeconds(sc.eighths),
    sc.speakingCast.length,
    sc.slugline,
  ]);

  const titleLine =
    lang === 'zh'
      ? `${script.title} (${script.format.toUpperCase()}) · ${script.scenes.length} 场 · ${formatEighthsWithUnit(script.totalEighths)}`
      : `${script.title} (${script.format.toUpperCase()}) · ${script.scenes.length} scenes · ${formatEighthsWithUnit(script.totalEighths)}`;

  return `${titleLine}\n\n${renderTable(headers, rows, [8, 8, 6, 5, 7, 9, 6, 48])}`;
}

export interface EighthsSceneEntry {
  sceneNumber: number;
  sceneNumberLabel: string;
  slugline: string;
  intExt: string;
  timeOfDay: string;
  stripType: string;
  startPage: number;
  eighths: number;
  pagesFormatted: string;
  estimatedScreenTime: string;
}

export interface EighthsSummaryResult {
  title: string;
  format: string;
  sceneCount: number;
  totalEighths: number;
  totalPagesFormatted: string;
  estimatedRuntimeMinutes: number;
  pagesPerDay: number;
  estimatedShootDaysMin: number;
  estimatedShootDaysMax: number;
  dayScenes: number;
  nightScenes: number;
  intScenes: number;
  extScenes: number;
  scenes: EighthsSceneEntry[];
}

export function buildEighthsSummary(
  script: ParsedScript,
  report: ShootReportWithSchedule,
  pagesPerDay: number
): EighthsSummaryResult {
  const { labelBySceneNumber } = buildSceneDisplayLabelMap(
    script.scenes,
    script.omittedSceneNumbers
  );

  return {
    title: script.title,
    format: script.format,
    sceneCount: script.scenes.length,
    totalEighths: script.totalEighths,
    totalPagesFormatted: formatEighthsWithUnit(script.totalEighths),
    estimatedRuntimeMinutes: report.estimatedRuntimeMinutes,
    pagesPerDay,
    estimatedShootDaysMin: report.estimatedDaysMin,
    estimatedShootDaysMax: report.estimatedDaysMax,
    dayScenes:
      report.dayScenes ?? Math.max(0, report.sceneCount - report.nightScenes),
    nightScenes: report.nightScenes,
    intScenes:
      report.intScenes ?? Math.max(0, report.sceneCount - report.extScenes),
    extScenes: report.extScenes,
    scenes: script.scenes.map((sc) => ({
      sceneNumber: sc.sceneNumber,
      sceneNumberLabel: formatSceneDisplayLabel(sc, labelBySceneNumber),
      slugline: sc.slugline,
      intExt: sc.intExt,
      timeOfDay: sc.timeOfDay,
      stripType: sc.stripType,
      startPage: sc.startPage,
      eighths: sc.eighths,
      pagesFormatted: formatEighths(sc.eighths),
      estimatedScreenTime: estimateScreenSeconds(sc.eighths),
    })),
  };
}

export function formatEighthsTable(
  summary: EighthsSummaryResult,
  lang: CliLocale
): string {
  const header =
    lang === 'zh'
      ? [
          `剧本: ${summary.title}`,
          `总页数: ${summary.totalPagesFormatted} (${summary.totalEighths}/8) | 预估片长: ~${summary.estimatedRuntimeMinutes} 分钟 | 场次: ${summary.sceneCount}`,
          `内/外景: ${summary.intScenes} 内 / ${summary.extScenes} 外 | 日/夜戏: ${summary.dayScenes} 日 / ${summary.nightScenes} 夜`,
          `预估拍摄天数 (${summary.pagesPerDay} 页/天): ${summary.estimatedShootDaysMin}-${summary.estimatedShootDaysMax} 天`,
        ].join('\n')
      : [
          `Title: ${summary.title}`,
          `Total Pages: ${summary.totalPagesFormatted} (${summary.totalEighths} eighths) | Est. Runtime: ~${summary.estimatedRuntimeMinutes} min | Scenes: ${summary.sceneCount}`,
          `INT/EXT: ${summary.intScenes} INT / ${summary.extScenes} EXT | DAY/NIGHT: ${summary.dayScenes} DAY / ${summary.nightScenes} NIGHT`,
          `Est. Shoot Days (@ ${summary.pagesPerDay} pgs/day): ${summary.estimatedShootDaysMin}-${summary.estimatedShootDaysMax} days`,
        ].join('\n');

  const cols =
    lang === 'zh'
      ? ['场号', '起始页', '1/8页', '格式化', '预估时长', '场头']
      : ['Scene', 'Start Pg', 'Eighths', 'Pages', 'Est. Time', 'Slugline'];

  const rows = summary.scenes.map((s) => [
    s.sceneNumberLabel,
    s.startPage,
    s.eighths,
    s.pagesFormatted,
    s.estimatedScreenTime,
    s.slugline,
  ]);

  return `${header}\n\n${renderTable(cols, rows, [8, 8, 8, 8, 10, 52])}`;
}

export function formatEighthsCsv(summary: EighthsSummaryResult): string {
  const headers = [
    'Scene #',
    'Start Page',
    'Eighths',
    'Pages (1/8ths)',
    'Est. Screen Time',
    'INT/EXT',
    'Time of Day',
    'Strip Type',
    'Slugline',
  ];
  const rows = summary.scenes.map((s) => [
    s.sceneNumberLabel,
    s.startPage,
    s.eighths,
    s.pagesFormatted,
    s.estimatedScreenTime,
    s.intExt,
    s.timeOfDay,
    s.stripType,
    s.slugline,
  ]);
  return [headers, ...rows]
    .map((r) => r.map(csvEscape).join(','))
    .join('\r\n');
}

export function formatScheduleTable(
  doc: StripboardDocument,
  lang: CliLocale
): string {
  const stripMap = new Map((doc.strips ?? []).map((s) => [s.sceneNumber, s]));
  const palette = doc.colorPalette ?? 'osbs';
  const lines: string[] = [];

  if (lang === 'zh') {
    lines.push(
      `顺场表: ${doc.title ?? 'Untitled'} | 策略: ${doc.strategy} | 色板: ${palette.toUpperCase()}`
    );
    lines.push(
      `拍摄天数: ${doc.days.length} | 转场次数 (Company Moves): ${doc.totalCompanyMoves ?? 0} | 12h 间隔告警: ${doc.turnaroundAlerts?.length ?? 0}`
    );
  } else {
    lines.push(
      `Stripboard: ${doc.title ?? 'Untitled'} | Strategy: ${doc.strategy} | Palette: ${palette.toUpperCase()}`
    );
    lines.push(
      `Shoot Days: ${doc.days.length} | Company Moves: ${doc.totalCompanyMoves ?? 0} | 12h Turnaround Alerts: ${doc.turnaroundAlerts?.length ?? 0}`
    );
  }

  const headers =
    lang === 'zh'
      ? ['拍摄日', '场号', '色条', '色值', '页数', '演员ID', '场头']
      : ['Day', 'Scene', 'Strip', 'Color', 'Pages', 'Cast IDs', 'Slugline'];

  const rows: Array<Array<string | number>> = [];
  for (const day of doc.days) {
    if (day.sceneNumbers.length === 0) {
      rows.push([day.label || `DAY ${day.dayNumber}`, '-', 'OFF', '-', '0', '-', '']);
      continue;
    }
    for (const scNum of day.sceneNumbers) {
      const strip = stripMap.get(scNum);
      if (!strip) continue;
      const meta = STRIP_META[strip.stripType];
      const hex = palette === 'mms' ? meta.mmsBg : meta.bg;
      rows.push([
        day.label || `DAY ${day.dayNumber}`,
        strip.sceneNumberLabel ?? String(strip.sceneNumber),
        lang === 'zh' ? meta.plainLabelZh : meta.shortCode,
        hex,
        formatEighths(strip.eighths),
        strip.castIds?.join(',') || '-',
        strip.slugline,
      ]);
    }
  }

  lines.push('');
  lines.push(renderTable(headers, rows, [10, 8, 12, 9, 8, 12, 46]));

  if (doc.turnaroundAlerts && doc.turnaroundAlerts.length > 0) {
    lines.push('');
    lines.push(lang === 'zh' ? '12 小时转场/间隔告警:' : '12h Turnaround Alerts:');
    for (const alert of doc.turnaroundAlerts) {
      lines.push(`  - Day ${alert.fromDay} -> Day ${alert.toDay}: ${alert.message}`);
    }
  }

  if (doc.warnings && doc.warnings.length > 0) {
    lines.push('');
    lines.push(lang === 'zh' ? '排期提示:' : 'Schedule Warnings:');
    for (const warn of doc.warnings) {
      const label = (warn.kind ?? 'warning').toUpperCase();
      lines.push(`  - [${label}] ${warn.message}`);
    }
  }

  return lines.join('\n');
}

export function formatDoodTable(doc: DoodDocument, lang: CliLocale): string {
  const headerLine =
    lang === 'zh'
      ? `演员戏份表 (DOOD): ${doc.title ?? 'Untitled'} | 拍摄日: ${doc.totalDays} | 总工作人日: ${doc.totalCastWorkDays ?? 0} | 等候日 (H): ${doc.totalHoldDays ?? 0}`
      : `Cast Day-Out-of-Days (DOOD): ${doc.title ?? 'Untitled'} | Shoot Days: ${doc.totalDays} | Work Days: ${doc.totalCastWorkDays ?? 0} | Hold Days: ${doc.totalHoldDays ?? 0}`;

  const dayLabels = doc.dayColumns.map((col) =>
    col.isOffDay ? `${col.label}*` : `D${col.activeDay ?? col.displayDay}`
  );
  const cols =
    lang === 'zh'
      ? ['ID', '角色', ...dayLabels, '工作', '等候', '总计']
      : ['ID', 'Character', ...dayLabels, 'Work', 'Hold', 'Total'];

  const rows = doc.rows.map((row) => [
    row.castId,
    row.character,
    ...row.displayStatuses.map((s) => s || '.'),
    row.workDays,
    row.holdDays,
    row.totalDays,
  ]);

  const legend =
    lang === 'zh'
      ? `状态码: ${Object.entries(DOOD_CODE_META)
          .map(([k, v]) => `${k}=${v.nameZh}`)
          .join(' | ')}`
      : `Legend: ${Object.entries(DOOD_CODE_META)
          .map(([k, v]) => `${k}=${v.name}`)
          .join(' | ')}`;

  return `${headerLine}\n\n${renderTable(cols, rows)}\n\n${legend}`;
}

export function formatValidationTable(
  filePath: string,
  docType: string,
  valid: boolean,
  errors: ValidationIssue[],
  lang: CliLocale
): string {
  if (valid) {
    return lang === 'zh'
      ? `✓ 校验通过 (${docType}, OSBS v${OSBS_SCHEMA_VERSION}): ${filePath}`
      : `✓ Valid OSBS v${OSBS_SCHEMA_VERSION} ${docType} document: ${filePath}`;
  }

  const title =
    lang === 'zh'
      ? `✗ 校验失败 (${docType}, OSBS v${OSBS_SCHEMA_VERSION}): ${filePath} (${errors.length} 处错误)`
      : `✗ Invalid OSBS v${OSBS_SCHEMA_VERSION} ${docType} document: ${filePath} (${errors.length} error(s))`;

  const headers = lang === 'zh' ? ['路径', '错误码', '说明'] : ['Path', 'Code', 'Message'];
  const rows = errors.map((e) => [e.path, e.code, e.message]);
  return `${title}\n\n${renderTable(headers, rows)}`;
}

export function formatInfoTable(config: BrandConfig, lang: CliLocale): string {
  const deptCodes = Object.keys(DEPARTMENTS).join(', ');
  const stripSummary = Object.entries(STRIP_META)
    .map(([k, v]) => `${k} (${v.bg} / MMS ${v.mmsBg})`)
    .join(', ');

  if (lang === 'zh') {
    return [
      `${config.project.displayName} v${config.project.version} (${config.project.license})`,
      config.project.zh.tagline,
      '',
      `开放规范:      Open Script Breakdown Standard (OSBS v${config.project.specVersion})`,
      `支持输入格式:  .fdx, .fountain, .pdf (文本型), .txt`,
      `支持输出格式:  fdx, fountain, pdf (Courier 12pt), json, csv`,
      `15 部门编码:   ${deptCodes}`,
      `4 色顺场表:    ${stripSummary}`,
      `源码仓库:      ${config.project.githubUrl}`,
      `在线文档:      ${config.project.docsUrl}/zh/`,
      `维护方:        ${config.maintainer.name} (${config.links.home})`,
      `说明:          ${config.maintainer.zh.description}`,
    ].join('\n');
  }

  return [
    `${config.project.displayName} v${config.project.version} (${config.project.license})`,
    config.project.en.tagline,
    '',
    `Specification: Open Script Breakdown Standard (OSBS v${config.project.specVersion})`,
    `Input Formats: .fdx, .fountain, .pdf (text-based), .txt`,
    `Output Formats: fdx, fountain, pdf (Courier 12pt), json, csv`,
    `15 Departments: ${deptCodes}`,
    `4-Color Strips: ${stripSummary}`,
    `Repository:    ${config.project.githubUrl}`,
    `Documentation: ${config.project.docsUrl}/en/`,
    `Maintainer:    ${config.maintainer.name} (${config.links.home})`,
    `About:         ${config.maintainer.en.description}`,
  ].join('\n');
}
