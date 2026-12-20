import fs from 'node:fs';
import path from 'node:path';
import {
  DEPARTMENTS,
  OPTIMIZE_STRATEGIES,
  OSBS_SCHEMA_VERSION,
  STRIP_META,
  buildDoodCsv,
  buildDoodDocument,
  buildSceneSkeletonCsv,
  buildShootReport,
  buildStripboardCsv,
  buildStripboardDocument,
  convertScreenplay,
  parseScreenplay,
  type ConvertTargetFormat,
  type OptimizeStrategy,
  type ParsedScript,
  type StripColorPalette,
} from '@screenplay-kit/core';
import {
  validateBreakdownDocument,
  validateDood,
  validateStripboard,
  type ValidationResult,
} from '@screenplay-kit/schema';
import {
  getCliHelpFooter,
  loadBrandConfig,
  type BrandConfig,
  type CliLocale,
} from './brand.js';
import {
  buildEighthsSummary,
  formatDoodTable,
  formatEighthsCsv,
  formatEighthsTable,
  formatInfoTable,
  formatParseTable,
  formatScheduleTable,
  formatValidationTable,
} from './formatters.js';

export interface CliIo {
  stdout: (chunk: string | Uint8Array) => void;
  stderr: (chunk: string) => void;
}

export interface RunCliOptions {
  io?: CliIo;
  brandConfigPath?: string;
}

interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

const VALUE_FLAGS = new Set([
  'format',
  'f',
  'to',
  't',
  'output',
  'o',
  'strategy',
  's',
  'pages-per-day',
  'palette',
  'type',
  'lang',
  'l',
]);

function parseArgv(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx);
        const value = token.slice(eqIdx + 1);
        flags[key] = value;
      } else {
        const key = token.slice(2);
        if (VALUE_FLAGS.has(key) && i + 1 < argv.length && !argv[i + 1].startsWith('-')) {
          flags[key] = argv[i + 1];
          i += 1;
        } else {
          flags[key] = true;
        }
      }
      continue;
    }
    if (token.startsWith('-') && token.length === 2) {
      const key = token.slice(1);
      if (VALUE_FLAGS.has(key) && i + 1 < argv.length && !argv[i + 1].startsWith('-')) {
        flags[key] = argv[i + 1];
        i += 1;
      } else {
        flags[key] = true;
      }
      continue;
    }
    positionals.push(token);
  }

  return { positionals, flags };
}

function getStringFlag(
  flags: Record<string, string | boolean>,
  ...names: string[]
): string | undefined {
  for (const name of names) {
    const v = flags[name];
    if (typeof v === 'string' && v.trim() !== '') {
      return v.trim();
    }
  }
  return undefined;
}

function getBoolFlag(
  flags: Record<string, string | boolean>,
  ...names: string[]
): boolean {
  for (const name of names) {
    if (flags[name] === true) return true;
  }
  return false;
}

function resolveLocale(flags: Record<string, string | boolean>): CliLocale {
  const raw = getStringFlag(flags, 'lang', 'l')?.toLowerCase();
  if (raw === 'zh' || raw === 'zh-cn' || raw === 'cn') return 'zh';
  return 'en';
}

function renderMainHelp(config: BrandConfig, lang: CliLocale): string {
  const footer = getCliHelpFooter(config, lang);
  const body =
    lang === 'zh'
      ? [
          `screenplay-kit v${config.project.version} — 开源确定性剧本解析、格式互转、1/8 页与顺场表 CLI`,
          '',
          '用法:',
          '  screenplay-kit <命令> [参数] [选项]',
          '',
          '命令:',
          '  parse <file>       解析 .fdx / .fountain / .pdf / .txt 剧本为 OSBS v1.0 AST',
          '  convert <file>     无损/确定性格式互转 (--to fdx|fountain|pdf|json)',
          '  eighths <file>     计算好莱坞 1/8 页数、预估片长与拍摄天数',
          '  schedule <file>    生成 4 色顺场表、转场次数与 12h 间隔告警',
          '  dood <file>        生成演员戏份表 Cast Day-Out-of-Days (SW/W/H/WF/SWF/OFF)',
          '  validate <json>    按 OSBS v1.0 规范校验 breakdown / stripboard / dood JSON',
          '  info               打印 OSBS 规范信息、15 部门编码与维护方信息',
          '',
          '常用选项:',
          '  --format <json|csv|table>                        输出格式',
          '  --strategy <fewest_moves|cast_friendly|daylight_first>  排期策略',
          '  --pages-per-day <n>                              每日拍摄页数 (默认: 5)',
          '  --output, -o <path>                              写入输出文件路径',
          '  --lang <en|zh>                                   界面语言 (默认: en)',
          '  --help, -h                                       显示帮助信息',
          '  --version, -v                                    显示版本号',
          '',
          '示例:',
          '  screenplay-kit parse script.fdx --format json',
          '  screenplay-kit convert script.pdf --to fdx -o script.fdx',
          '  screenplay-kit eighths script.fountain --format table --lang zh',
          '  screenplay-kit schedule script.fdx --strategy daylight_first --format csv',
          '  screenplay-kit dood script.fdx --format table',
          '  screenplay-kit validate breakdown.json',
        ]
      : [
          `screenplay-kit v${config.project.version} — Deterministic screenplay parser, converter, 1/8th-page & stripboard CLI`,
          '',
          'Usage:',
          '  screenplay-kit <command> [arguments] [options]',
          '',
          'Commands:',
          '  parse <file>       Parse .fdx / .fountain / .pdf / .txt screenplay into OSBS v1.0 AST',
          '  convert <file>     Convert screenplay between formats (--to fdx|fountain|pdf|json)',
          '  eighths <file>     Calculate Hollywood 1/8th-page breakdown & estimated runtime',
          '  schedule <file>    Build 4-color stripboard with company moves & 12h turnaround alerts',
          '  dood <file>        Generate Cast Day-Out-of-Days (SW/W/H/WF/SWF/OFF)',
          '  validate <json>    Validate JSON against OSBS v1.0 (breakdown / stripboard / dood)',
          '  info               Show OSBS v1.0 specification & maintainer info from brand.config.json',
          '',
          'Options:',
          '  --format <json|csv|table>                              Output format',
          '  --strategy <fewest_moves|cast_friendly|daylight_first> Stripboard strategy (default: fewest_moves)',
          '  --pages-per-day <n>                                    Target pages/day (default: 5)',
          '  --output, -o <path>                                    Write output to file',
          '  --lang <en|zh>                                         Output language (default: en)',
          '  --help, -h                                             Show help',
          '  --version, -v                                          Show version',
          '',
          'Examples:',
          '  screenplay-kit parse script.fdx --format json',
          '  screenplay-kit convert script.pdf --to fdx -o script.fdx',
          '  screenplay-kit eighths script.fountain --format table',
          '  screenplay-kit schedule script.fdx --strategy daylight_first --format csv',
          '  screenplay-kit dood script.fdx --format json',
          '  screenplay-kit validate breakdown.json',
        ];

  if (footer) {
    body.push('', footer);
  }
  return `${body.join('\n')}\n`;
}

function renderCommandHelp(
  command: string,
  config: BrandConfig,
  lang: CliLocale
): string {
  const footer = getCliHelpFooter(config, lang);
  const helpMap: Record<string, string[]> = {
    parse: [
      'Usage: screenplay-kit parse <file> [--format json|csv|table] [-o <path>] [--compact] [--lang en|zh]',
      '',
      'Parses a .fdx, .fountain, text .pdf, or .txt screenplay deterministically into OSBS v1.0 JSON AST, scene skeleton CSV, or a summary table.',
    ],
    convert: [
      'Usage: screenplay-kit convert <file> --to <fdx|fountain|pdf|json> [-o <path>] [--no-title-page] [--scene-numbers] [--tag-data] [--lang en|zh]',
      '',
      'Converts a screenplay deterministically between FDX, Fountain, Courier 12pt PDF, and OSBS JSON.',
    ],
    eighths: [
      'Usage: screenplay-kit eighths <file> [--format table|json|csv] [--pages-per-day <n>] [-o <path>] [--lang en|zh]',
      '',
      'Calculates Hollywood 1/8th-page breakdown, screen time estimates, INT/EXT and DAY/NIGHT ratios, and estimated shoot days.',
    ],
    schedule: [
      'Usage: screenplay-kit schedule <file> [--strategy fewest_moves|cast_friendly|daylight_first] [--pages-per-day <n>] [--palette osbs|mms] [--format table|json|csv] [-o <path>] [--lang en|zh]',
      '',
      'Builds an optimized 4-color stripboard with company move counts, 12-hour turnaround warnings, and day metrics.',
    ],
    dood: [
      'Usage: screenplay-kit dood <file> [--strategy fewest_moves|cast_friendly|daylight_first] [--pages-per-day <n>] [--format table|json|csv] [-o <path>] [--lang en|zh]',
      '',
      'Calculates Cast Day-Out-of-Days (SW, W, H, WF, SWF, OFF) from the optimized shooting schedule.',
    ],
    validate: [
      'Usage: screenplay-kit validate <json-file> [--type auto|breakdown|stripboard|dood] [--format table|json] [--lang en|zh]',
      '',
      'Validates a JSON file against the Open Script Breakdown Standard (OSBS v1.0). Exits 0 if valid, 1 if invalid.',
    ],
    info: [
      'Usage: screenplay-kit info [--format table|json] [--lang en|zh]',
      '',
      'Prints Open Script Breakdown Standard (OSBS v1.0) metadata, 15 department codes, 4-color stripboard palette, and maintainer info.',
    ],
  };

  const lines = helpMap[command];
  if (!lines) {
    return renderMainHelp(config, lang);
  }
  if (footer) {
    lines.push('', footer);
  }
  return `${lines.join('\n')}\n`;
}

async function readAndParseScreenplayFile(filePath: string): Promise<{
  script: ParsedScript;
  fileName: string;
  rawBytes?: Uint8Array;
  rawText?: string;
}> {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`File not found: ${filePath}`);
  }
  const fileName = path.basename(resolved);
  const ext = path.extname(fileName).toLowerCase();

  if (ext === '.pdf') {
    const buf = fs.readFileSync(resolved);
    const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    const script = await parseScreenplay({ fileName, bytes });
    return { script, fileName, rawBytes: bytes };
  }

  const text = fs.readFileSync(resolved, 'utf8');
  const script = await parseScreenplay({ fileName, text });
  return { script, fileName, rawText: text };
}

function parsePagesPerDay(flags: Record<string, string | boolean>): number {
  const raw = getStringFlag(flags, 'pages-per-day');
  if (!raw) return 5;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 1 || num > 20) {
    throw new Error(`Invalid --pages-per-day value "${raw}". Expected a number between 1 and 20.`);
  }
  return num;
}

function parseStrategy(flags: Record<string, string | boolean>): OptimizeStrategy {
  const raw = getStringFlag(flags, 'strategy', 's');
  if (!raw) return 'fewest_moves';
  if ((OPTIMIZE_STRATEGIES as readonly string[]).includes(raw)) {
    return raw as OptimizeStrategy;
  }
  throw new Error(
    `Invalid --strategy "${raw}". Expected one of: ${OPTIMIZE_STRATEGIES.join(', ')}.`
  );
}

function parsePalette(flags: Record<string, string | boolean>): StripColorPalette {
  const raw = getStringFlag(flags, 'palette')?.toLowerCase();
  if (!raw || raw === 'osbs') return 'osbs';
  if (raw === 'mms') return 'mms';
  throw new Error(`Invalid --palette "${raw}". Expected one of: osbs, mms.`);
}

function writeOutput(
  content: string | Uint8Array,
  outputPath: string | undefined,
  io: CliIo,
  lang: CliLocale
): void {
  if (outputPath) {
    const resolved = path.resolve(outputPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    if (typeof content === 'string') {
      fs.writeFileSync(resolved, content, 'utf8');
    } else {
      fs.writeFileSync(resolved, content);
    }
    io.stdout(
      lang === 'zh' ? `已写入: ${resolved}\n` : `Wrote output to ${resolved}\n`
    );
    return;
  }

  if (typeof content === 'string') {
    io.stdout(content.endsWith('\n') ? content : `${content}\n`);
  } else {
    io.stdout(content);
  }
}

function detectOsbsType(
  data: unknown
): 'breakdown' | 'stripboard' | 'dood' {
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(obj.rows) && Array.isArray(obj.dayColumns)) {
      return 'dood';
    }
    if (Array.isArray(obj.days) && typeof obj.strategy === 'string' && !Array.isArray(obj.scenes)) {
      return 'stripboard';
    }
  }
  return 'breakdown';
}

export async function runCli(
  argv: string[],
  options: RunCliOptions = {}
): Promise<number> {
  const io: CliIo = options.io ?? {
    stdout: (chunk) => {
      process.stdout.write(chunk);
    },
    stderr: (chunk) => {
      process.stderr.write(chunk);
    },
  };

  const config = loadBrandConfig(options.brandConfigPath);
  const { positionals, flags } = parseArgv(argv);
  const lang = resolveLocale(flags);
  const command = positionals[0];

  if (getBoolFlag(flags, 'version', 'v') && !command) {
    io.stdout(`${config.project.version}\n`);
    return 0;
  }

  if (!command || (getBoolFlag(flags, 'help', 'h') && !command)) {
    io.stdout(renderMainHelp(config, lang));
    return 0;
  }

  if (command === 'help') {
    const targetCmd = positionals[1];
    io.stdout(
      targetCmd
        ? renderCommandHelp(targetCmd, config, lang)
        : renderMainHelp(config, lang)
    );
    return 0;
  }

  if (getBoolFlag(flags, 'help', 'h')) {
    io.stdout(renderCommandHelp(command, config, lang));
    return 0;
  }

  try {
    switch (command) {
      case 'parse': {
        const filePath = positionals[1];
        if (!filePath) {
          io.stderr('Error: missing <file> argument. Run `screenplay-kit parse --help`.\n');
          return 1;
        }
        const format = (getStringFlag(flags, 'format', 'f') ?? 'json').toLowerCase();
        if (!['json', 'csv', 'table'].includes(format)) {
          throw new Error(`Invalid --format "${format}". Expected: json, csv, table.`);
        }
        const { script } = await readAndParseScreenplayFile(filePath);
        const outputPath = getStringFlag(flags, 'output', 'o');
        const compact = getBoolFlag(flags, 'compact');

        let rendered: string;
        if (format === 'csv') {
          rendered = buildSceneSkeletonCsv(script);
        } else if (format === 'table') {
          rendered = formatParseTable(script, lang);
        } else {
          rendered = JSON.stringify(script, null, compact ? 0 : 2);
        }
        writeOutput(rendered, outputPath, io, lang);
        return 0;
      }

      case 'convert': {
        const filePath = positionals[1];
        if (!filePath) {
          io.stderr('Error: missing <file> argument. Run `screenplay-kit convert --help`.\n');
          return 1;
        }
        const toRaw = getStringFlag(flags, 'to', 't')?.toLowerCase();
        if (!toRaw || !['fdx', 'fountain', 'pdf', 'json'].includes(toRaw)) {
          throw new Error(
            'Missing or invalid --to <fdx|fountain|pdf|json> flag.'
          );
        }
        const to = toRaw as ConvertTargetFormat;
        const resolved = path.resolve(filePath);
        if (!fs.existsSync(resolved)) {
          throw new Error(`File not found: ${filePath}`);
        }
        const fileName = path.basename(resolved);
        const ext = path.extname(fileName).toLowerCase();
        const isPdf = ext === '.pdf';

        const result = await convertScreenplay({
          fileName,
          ...(isPdf
            ? {
                bytes: (() => {
                  const buf = fs.readFileSync(resolved);
                  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
                })(),
              }
            : { text: fs.readFileSync(resolved, 'utf8') }),
          to,
          includeTitlePage: !getBoolFlag(flags, 'no-title-page'),
          includeSceneNumbers: getBoolFlag(flags, 'scene-numbers'),
          includeTagData: getBoolFlag(flags, 'tag-data'),
        });

        const outputPath = getStringFlag(flags, 'output', 'o');
        writeOutput(result.content, outputPath, io, lang);
        return 0;
      }

      case 'eighths': {
        const filePath = positionals[1];
        if (!filePath) {
          io.stderr('Error: missing <file> argument. Run `screenplay-kit eighths --help`.\n');
          return 1;
        }
        const format = (getStringFlag(flags, 'format', 'f') ?? 'table').toLowerCase();
        if (!['table', 'json', 'csv'].includes(format)) {
          throw new Error(`Invalid --format "${format}". Expected: table, json, csv.`);
        }
        const pagesPerDay = parsePagesPerDay(flags);
        const { script } = await readAndParseScreenplayFile(filePath);
        const report = buildShootReport(script, pagesPerDay);
        const summary = buildEighthsSummary(script, report, pagesPerDay);
        const outputPath = getStringFlag(flags, 'output', 'o');

        let rendered: string;
        if (format === 'json') {
          rendered = JSON.stringify(summary, null, 2);
        } else if (format === 'csv') {
          rendered = formatEighthsCsv(summary);
        } else {
          rendered = formatEighthsTable(summary, lang);
        }
        writeOutput(rendered, outputPath, io, lang);
        return 0;
      }

      case 'schedule': {
        const filePath = positionals[1];
        if (!filePath) {
          io.stderr('Error: missing <file> argument. Run `screenplay-kit schedule --help`.\n');
          return 1;
        }
        const format = (getStringFlag(flags, 'format', 'f') ?? 'table').toLowerCase();
        if (!['table', 'json', 'csv'].includes(format)) {
          throw new Error(`Invalid --format "${format}". Expected: table, json, csv.`);
        }
        const strategy = parseStrategy(flags);
        const pagesPerDay = parsePagesPerDay(flags);
        const colorPalette = parsePalette(flags);
        const { script } = await readAndParseScreenplayFile(filePath);
        const doc = buildStripboardDocument(script, {
          strategy,
          pagesPerDay,
          colorPalette,
        });
        const outputPath = getStringFlag(flags, 'output', 'o');

        let rendered: string;
        if (format === 'json') {
          rendered = JSON.stringify(doc, null, 2);
        } else if (format === 'csv') {
          rendered = buildStripboardCsv(doc);
        } else {
          rendered = formatScheduleTable(doc, lang);
        }
        writeOutput(rendered, outputPath, io, lang);
        return 0;
      }

      case 'dood': {
        const filePath = positionals[1];
        if (!filePath) {
          io.stderr('Error: missing <file> argument. Run `screenplay-kit dood --help`.\n');
          return 1;
        }
        const format = (getStringFlag(flags, 'format', 'f') ?? 'table').toLowerCase();
        if (!['table', 'json', 'csv'].includes(format)) {
          throw new Error(`Invalid --format "${format}". Expected: table, json, csv.`);
        }
        const strategy = parseStrategy(flags);
        const pagesPerDay = parsePagesPerDay(flags);
        const { script } = await readAndParseScreenplayFile(filePath);
        const doc = buildDoodDocument(script, { strategy, pagesPerDay });
        const outputPath = getStringFlag(flags, 'output', 'o');

        let rendered: string;
        if (format === 'json') {
          rendered = JSON.stringify(doc, null, 2);
        } else if (format === 'csv') {
          rendered = buildDoodCsv(doc);
        } else {
          rendered = formatDoodTable(doc, lang);
        }
        writeOutput(rendered, outputPath, io, lang);
        return 0;
      }

      case 'validate': {
        const filePath = positionals[1];
        if (!filePath) {
          io.stderr('Error: missing <json-file> argument. Run `screenplay-kit validate --help`.\n');
          return 1;
        }
        const format = (getStringFlag(flags, 'format', 'f') ?? 'table').toLowerCase();
        if (!['table', 'json'].includes(format)) {
          throw new Error(`Invalid --format "${format}". Expected: table, json.`);
        }
        const typeFlag = (getStringFlag(flags, 'type') ?? 'auto').toLowerCase();
        if (!['auto', 'breakdown', 'stripboard', 'dood'].includes(typeFlag)) {
          throw new Error(
            `Invalid --type "${typeFlag}". Expected: auto, breakdown, stripboard, dood.`
          );
        }

        const resolved = path.resolve(filePath);
        if (!fs.existsSync(resolved)) {
          throw new Error(`File not found: ${filePath}`);
        }
        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(fs.readFileSync(resolved, 'utf8'));
        } catch (err) {
          throw new Error(
            `Invalid JSON in ${filePath}: ${err instanceof Error ? err.message : String(err)}`
          );
        }

        const docType =
          typeFlag === 'auto'
            ? detectOsbsType(parsedJson)
            : (typeFlag as 'breakdown' | 'stripboard' | 'dood');

        let result: ValidationResult<unknown>;
        if (docType === 'stripboard') {
          result = validateStripboard(parsedJson);
        } else if (docType === 'dood') {
          result = validateDood(parsedJson);
        } else {
          result = validateBreakdownDocument(parsedJson);
        }

        if (format === 'json') {
          io.stdout(
            `${JSON.stringify(
              {
                valid: result.valid,
                documentType: docType,
                schemaVersion: OSBS_SCHEMA_VERSION,
                file: filePath,
                errorCount: result.errors.length,
                errors: result.errors,
              },
              null,
              2
            )}\n`
          );
        } else {
          io.stdout(
            `${formatValidationTable(filePath, docType, result.valid, result.errors, lang)}\n`
          );
        }

        return result.valid ? 0 : 1;
      }

      case 'info': {
        const format = (getStringFlag(flags, 'format', 'f') ?? 'table').toLowerCase();
        if (!['table', 'json'].includes(format)) {
          throw new Error(`Invalid --format "${format}". Expected: table, json.`);
        }

        if (format === 'json') {
          const payload = {
            project: {
              name: config.project.name,
              displayName: config.project.displayName,
              version: config.project.version,
              license: config.project.license,
              specVersion: config.project.specVersion,
              repo: config.project.repo,
              githubUrl: config.project.githubUrl,
              docsUrl: config.project.docsUrl,
              tagline: config.project[lang].tagline,
            },
            specification: {
              name: 'Open Script Breakdown Standard (OSBS)',
              version: OSBS_SCHEMA_VERSION,
              departments: Object.keys(DEPARTMENTS),
              stripColors: STRIP_META,
              strategies: OPTIMIZE_STRATEGIES,
            },
            maintainer: {
              name: config.maintainer.name,
              domain: config.maintainer.domain,
              email: config.maintainer.email,
              description: config.maintainer[lang].description,
              links: config.links,
            },
          };
          io.stdout(`${JSON.stringify(payload, null, 2)}\n`);
        } else {
          io.stdout(`${formatInfoTable(config, lang)}\n`);
        }
        return 0;
      }

      default: {
        io.stderr(
          `Error: unknown command "${command}". Run \`screenplay-kit --help\` to see available commands.\n`
        );
        return 1;
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    io.stderr(`Error: ${message}\n`);
    return 1;
  }
}
