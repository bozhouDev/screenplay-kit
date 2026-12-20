import fs from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  OPTIMIZE_STRATEGIES,
  OSBS_SCHEMA_VERSION,
  STRIP_META,
  buildDoodCsv,
  buildDoodDocument,
  buildSceneDisplayLabelMap,
  buildShootReport,
  buildStripboardCsv,
  buildStripboardDocument,
  compareStripboardStrategies,
  convertScreenplay,
  estimateScreenSeconds,
  formatEighths,
  formatEighthsWithUnit,
  formatSceneDisplayLabel,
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
import { z } from 'zod';
import {
  BRAND_CONFIG,
  BRAND_LINKS,
  getMcpServerInstructions,
  type BrandLocale,
} from './brand.generated.js';

export const MCP_TOOL_NAMES = [
  'parse_screenplay',
  'convert_screenplay',
  'calculate_eighths',
  'generate_shoot_report',
  'optimize_stripboard',
  'calculate_cast_dood',
  'validate_breakdown_schema',
] as const;

export type McpToolName = (typeof MCP_TOOL_NAMES)[number];

export interface CreateServerOptions {
  locale?: BrandLocale;
  includeBrandInstructions?: boolean;
}

interface ScriptSourceParams {
  file_path?: string;
  content?: string;
  content_base64?: string;
  file_name?: string;
}

const SCRIPT_SOURCE_FIELDS = {
  file_path: z
    .string()
    .optional()
    .describe(
      'Path to a local .fdx, .fountain, text-based .pdf, or .txt screenplay file.'
    ),
  content: z
    .string()
    .optional()
    .describe(
      'Inline screenplay text (.fdx XML, .fountain, or .txt). Use instead of file_path when pasting text.'
    ),
  content_base64: z
    .string()
    .optional()
    .describe(
      'Base64-encoded binary screenplay bytes (for example, a text-based .pdf passed inline).'
    ),
  file_name: z
    .string()
    .optional()
    .describe(
      'Filename hint with extension when using inline content (e.g. "script.fdx", "draft.fountain", "script.pdf"). Defaults to "script.fountain".'
    ),
};

function resolveRawScriptInput(params: ScriptSourceParams): {
  fileName: string;
  text?: string;
  bytes?: Uint8Array;
} {
  if (params.file_path) {
    const resolved = path.resolve(params.file_path);
    if (!fs.existsSync(resolved)) {
      throw new Error(`File not found: ${params.file_path}`);
    }
    const fileName = path.basename(resolved);
    const ext = path.extname(fileName).toLowerCase();
    if (ext === '.pdf') {
      const buf = fs.readFileSync(resolved);
      return {
        fileName,
        bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
      };
    }
    return {
      fileName,
      text: fs.readFileSync(resolved, 'utf8'),
    };
  }

  if (params.content_base64) {
    const buf = Buffer.from(params.content_base64, 'base64');
    const fileName = params.file_name?.trim() || 'script.pdf';
    return {
      fileName,
      bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
    };
  }

  if (typeof params.content === 'string' && params.content.trim().length > 0) {
    const trimmed = params.content.trim();
    const inferredName =
      params.file_name?.trim() ||
      (trimmed.startsWith('<?xml') || trimmed.includes('<FinalDraft')
        ? 'script.fdx'
        : 'script.fountain');
    return {
      fileName: inferredName,
      text: params.content,
    };
  }

  throw new Error(
    'Provide either `file_path`, inline `content`, or `content_base64`.'
  );
}

async function loadParsedScreenplay(
  params: ScriptSourceParams
): Promise<ParsedScript> {
  const input = resolveRawScriptInput(params);
  return parseScreenplay(input);
}

function detectOsbsType(
  data: unknown
): 'breakdown' | 'stripboard' | 'dood' {
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(obj.rows) && Array.isArray(obj.dayColumns)) {
      return 'dood';
    }
    if (
      Array.isArray(obj.days) &&
      typeof obj.strategy === 'string' &&
      !Array.isArray(obj.scenes)
    ) {
      return 'stripboard';
    }
  }
  return 'breakdown';
}

function buildToolError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `Error: ${message}` }],
  };
}

function getAttributionMeta(includeBrand: boolean) {
  if (!includeBrand || !BRAND_CONFIG.placements.mcpInstructions) {
    return undefined;
  }
  return {
    spec: `OSBS v${OSBS_SCHEMA_VERSION}`,
    maintainer: BRAND_CONFIG.maintainer.name,
    url: BRAND_LINKS.home,
  };
}

export function createScreenplayMcpServer(
  options: CreateServerOptions = {}
): McpServer {
  const locale: BrandLocale = options.locale ?? 'en';
  const includeBrand = options.includeBrandInstructions ?? true;
  const instructions = includeBrand ? getMcpServerInstructions(locale) : '';

  const server = new McpServer(
    {
      name: 'screenplay-kit-mcp',
      version: BRAND_CONFIG.project.version,
    },
    instructions ? { instructions } : undefined
  );

  const readOnlyAnnotations = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  };

  // 1. parse_screenplay
  server.registerTool(
    'parse_screenplay',
    {
      title: 'Parse Screenplay (OSBS v1.0 AST)',
      description:
        'Deterministically parse a .fdx, .fountain, text-based .pdf, or .txt screenplay (English & Chinese/CJK) into an Open Script Breakdown Standard (OSBS v1.0) JSON AST with scene headings, 1/8th-page counts, speaking cast, FDX <TagData> elements, and initial stripboard days. Runs 100% locally with zero LLM API cost.',
      inputSchema: {
        ...SCRIPT_SOURCE_FIELDS,
        include_blocks: z
          .boolean()
          .optional()
          .default(true)
          .describe(
            'Include full paragraph blocks per scene (default: true). Set false for a compact scene metadata summary.'
          ),
      },
      annotations: readOnlyAnnotations,
    },
    async (params) => {
      try {
        const script = await loadParsedScreenplay(params);
        const payload =
          params.include_blocks === false
            ? {
                ...script,
                scenes: script.scenes.map(({ blocks: _blocks, ...rest }) => ({
                  ...rest,
                  blockCount: _blocks.length,
                })),
              }
            : script;

        return {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        };
      } catch (error) {
        return buildToolError(error);
      }
    }
  );

  // 2. convert_screenplay
  server.registerTool(
    'convert_screenplay',
    {
      title: 'Convert Screenplay Format',
      description:
        'Deterministically convert between .fdx (Final Draft XML), .fountain, Courier 12pt US Letter .pdf, and OSBS v1.0 JSON. Preserves scene numbers, dual dialogue, CJK headings, and optional FDX <TagData>. Zero LLM cost.',
      inputSchema: {
        ...SCRIPT_SOURCE_FIELDS,
        to: z
          .enum(['fdx', 'fountain', 'pdf', 'json'])
          .describe('Target output format: fdx, fountain, pdf, or json.'),
        include_title_page: z
          .boolean()
          .optional()
          .default(true)
          .describe('Include title page in Fountain/PDF output (default: true).'),
        include_scene_numbers: z
          .boolean()
          .optional()
          .default(false)
          .describe('Emit production scene numbers in Fountain/PDF output.'),
        include_tag_data: z
          .boolean()
          .optional()
          .default(false)
          .describe('Include Final Draft <TagData> XML when converting to fdx.'),
        output_path: z
          .string()
          .optional()
          .describe(
            'Optional local file path to write the converted output (recommended for PDF output).'
          ),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params) => {
      try {
        const raw = resolveRawScriptInput(params);
        const result = await convertScreenplay({
          ...raw,
          to: params.to as ConvertTargetFormat,
          includeTitlePage: params.include_title_page,
          includeSceneNumbers: params.include_scene_numbers,
          includeTagData: params.include_tag_data,
        });

        if (params.output_path) {
          const resolvedOut = path.resolve(params.output_path);
          fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
          if (typeof result.content === 'string') {
            fs.writeFileSync(resolvedOut, result.content, 'utf8');
          } else {
            fs.writeFileSync(resolvedOut, result.content);
          }
          const meta = {
            to: result.to,
            outputPath: resolvedOut,
            bytesWritten:
              typeof result.content === 'string'
                ? Buffer.byteLength(result.content, 'utf8')
                : result.content.byteLength,
            title: result.script.title,
            sceneCount: result.script.scenes.length,
            totalEighths: result.script.totalEighths,
          };
          return {
            content: [{ type: 'text', text: JSON.stringify(meta, null, 2) }],
          };
        }

        if (result.content instanceof Uint8Array) {
          const payload = {
            to: 'pdf',
            encoding: 'base64',
            byteLength: result.content.byteLength,
            title: result.script.title,
            sceneCount: result.script.scenes.length,
            contentBase64: Buffer.from(result.content).toString('base64'),
          };
          return {
            content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
          };
        }

        return {
          content: [{ type: 'text', text: result.content }],
        };
      } catch (error) {
        return buildToolError(error);
      }
    }
  );

  // 3. calculate_eighths
  server.registerTool(
    'calculate_eighths',
    {
      title: 'Calculate Hollywood 1/8th-Page Breakdown',
      description:
        'Compute exact Hollywood 1/8th-page counts per scene, total pages, estimated screen runtime (~1 min/page), INT/EXT and DAY/NIGHT distribution, and estimated shoot days. Follows standard 54-56 lines/page (7 lines = 1/8th) and FDX <SceneProperties Length> rules.',
      inputSchema: {
        ...SCRIPT_SOURCE_FIELDS,
        pages_per_day: z
          .number()
          .min(1)
          .max(20)
          .optional()
          .default(5)
          .describe('Target pages per shoot day (default: 5).'),
        format: z
          .enum(['json', 'markdown'])
          .optional()
          .default('json')
          .describe('Response format: json (default) or markdown.'),
      },
      annotations: readOnlyAnnotations,
    },
    async (params) => {
      try {
        const script = await loadParsedScreenplay(params);
        const report = buildShootReport(script, params.pages_per_day);
        const { labelBySceneNumber } = buildSceneDisplayLabelMap(
          script.scenes,
          script.omittedSceneNumbers
        );
        const scenes = script.scenes.map((sc) => ({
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
        }));

        const payload = {
          title: script.title,
          format: script.format,
          sceneCount: script.scenes.length,
          totalEighths: script.totalEighths,
          totalPagesFormatted: formatEighthsWithUnit(script.totalEighths),
          estimatedRuntimeMinutes: report.estimatedRuntimeMinutes,
          pagesPerDay: params.pages_per_day,
          estimatedShootDaysMin: report.estimatedDaysMin,
          estimatedShootDaysMax: report.estimatedDaysMax,
          dayScenes:
            report.dayScenes ??
            Math.max(0, report.sceneCount - report.nightScenes),
          nightScenes: report.nightScenes,
          intScenes:
            report.intScenes ??
            Math.max(0, report.sceneCount - report.extScenes),
          extScenes: report.extScenes,
          scenes,
          ...(includeBrand && BRAND_CONFIG.placements.mcpInstructions
            ? { methodologyReference: BRAND_LINKS.methodology }
            : {}),
        };

        if (params.format === 'markdown') {
          const lines = [
            `# 1/8th-Page Breakdown: ${payload.title}`,
            '',
            `- **Total Pages**: ${payload.totalPagesFormatted} (${payload.totalEighths} eighths)`,
            `- **Est. Runtime**: ~${payload.estimatedRuntimeMinutes} min`,
            `- **Scenes**: ${payload.sceneCount} (${payload.intScenes} INT / ${payload.extScenes} EXT · ${payload.dayScenes} DAY / ${payload.nightScenes} NIGHT)`,
            `- **Est. Shoot Days (@ ${payload.pagesPerDay} pgs/day)**: ${payload.estimatedShootDaysMin}–${payload.estimatedShootDaysMax}`,
            '',
            '| Scene | Start Pg | Eighths | Pages | Est. Time | Slugline |',
            '| :--- | :---: | :---: | :---: | :---: | :--- |',
            ...scenes.map(
              (s) =>
                `| ${s.sceneNumberLabel} | ${s.startPage} | ${s.eighths} | ${s.pagesFormatted} | ${s.estimatedScreenTime} | ${s.slugline} |`
            ),
          ];
          return { content: [{ type: 'text', text: lines.join('\n') }] };
        }

        return {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        };
      } catch (error) {
        return buildToolError(error);
      }
    }
  );

  // 4. generate_shoot_report
  server.registerTool(
    'generate_shoot_report',
    {
      title: 'Generate Production Shoot Report',
      description:
        'Generate a deterministic 1st AD Production Shoot Report: page & scene counts, INT/EXT and DAY/NIGHT split, top locations, busiest cast (with minor age hints), production complexity drivers, toughest scenes, company moves saved vs script order, and 3-strategy scheduling comparison.',
      inputSchema: {
        ...SCRIPT_SOURCE_FIELDS,
        pages_per_day: z
          .number()
          .min(1)
          .max(20)
          .optional()
          .default(5)
          .describe('Target pages per shoot day (default: 5).'),
        format: z
          .enum(['json', 'markdown'])
          .optional()
          .default('json')
          .describe('Response format: json (default) or markdown.'),
      },
      annotations: readOnlyAnnotations,
    },
    async (params) => {
      try {
        const script = await loadParsedScreenplay(params);
        const report = buildShootReport(script, params.pages_per_day);
        const meta = getAttributionMeta(includeBrand);
        const payload = meta ? { ...report, _meta: meta } : report;

        if (params.format === 'markdown') {
          const lines = [
            `# Production Shoot Report: ${report.title}`,
            '',
            `- **Total Length**: ${report.totalPagesFormatted} (~${report.estimatedRuntimeMinutes} min) across ${report.sceneCount} scenes`,
            `- **Estimated Shoot Days (@ ${report.pagesPerDay} pgs/day)**: ${report.estimatedDaysMin}–${report.estimatedDaysMax}`,
            `- **Day / Night**: ${report.dayScenes} DAY (${report.dayPct}%) / ${report.nightScenes} NIGHT (${report.nightPct}%)`,
            `- **INT / EXT**: ${report.intScenes} INT (${report.intPct}%) / ${report.extScenes} EXT (${report.extPct}%)`,
            `- **Unique Locations**: ${report.uniqueLocations}`,
            `- **Company Moves**: ${report.scriptOrderMoves} (script order) → ${report.optimizedMoves} (optimized, ${report.movesSaved} saved)`,
            '',
            '## Top Locations',
            ...(report.topLocations ?? []).map(
              (l) =>
                `- **${l.name}**: ${l.sceneCount} scene(s), ${formatEighths(l.totalEighths)} pgs`
            ),
            '',
            '## Busiest Cast',
            ...report.busiestCast.map(
              (c) =>
                `- **${c.name}** (ID #${c.castId ?? '-'}): ${c.sceneCount} scene(s)${c.isMinorHint ? ' [Minor hint]' : ''}`
            ),
            '',
            '## Strategy Recommendation',
            `- Recommended: \`${report.strategyComparison.recommendedStrategy}\` — ${report.strategyComparison.recommendationReason}`,
          ];
          return { content: [{ type: 'text', text: lines.join('\n') }] };
        }

        return {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        };
      } catch (error) {
        return buildToolError(error);
      }
    }
  );

  // 5. optimize_stripboard
  server.registerTool(
    'optimize_stripboard',
    {
      title: 'Optimize 4-Color Stripboard Schedule',
      description:
        'Build an OSBS v1.0 4-color shooting stripboard (INT-DAY White, EXT-DAY Yellow, INT-NIGHT Blue, EXT-NIGHT Green) using one of three deterministic 1st AD strategies (fewest_moves, cast_friendly, daylight_first), complete with company moves, 12-hour turnaround alerts, day metrics, and strategy comparison.',
      inputSchema: {
        ...SCRIPT_SOURCE_FIELDS,
        strategy: z
          .enum(OPTIMIZE_STRATEGIES as unknown as [OptimizeStrategy, ...OptimizeStrategy[]])
          .optional()
          .default('fewest_moves')
          .describe(
            'Scheduling strategy: fewest_moves (default), cast_friendly, or daylight_first.'
          ),
        pages_per_day: z
          .number()
          .min(1)
          .max(20)
          .optional()
          .default(5)
          .describe('Target pages per shoot day (default: 5).'),
        color_palette: z
          .enum(['osbs', 'mms'])
          .optional()
          .default('osbs')
          .describe('Color palette standard: osbs (default) or mms (Movie Magic Scheduling).'),
        format: z
          .enum(['json', 'csv', 'markdown'])
          .optional()
          .default('json')
          .describe('Output format: json (default), csv, or markdown.'),
      },
      annotations: readOnlyAnnotations,
    },
    async (params) => {
      try {
        const script = await loadParsedScreenplay(params);
        const doc = buildStripboardDocument(script, {
          strategy: params.strategy,
          pagesPerDay: params.pages_per_day,
          colorPalette: params.color_palette as StripColorPalette,
        });

        if (params.format === 'csv') {
          return { content: [{ type: 'text', text: buildStripboardCsv(doc) }] };
        }

        const comparison = compareStripboardStrategies(
          script.scenes,
          params.pages_per_day
        );

        if (params.format === 'markdown') {
          const stripMap = new Map(
            (doc.strips ?? []).map((s) => [s.sceneNumber, s])
          );
          const palette = doc.colorPalette ?? 'osbs';
          const lines = [
            `# 4-Color Stripboard: ${doc.title ?? script.title}`,
            '',
            `- **Strategy**: \`${doc.strategy}\` | **Shoot Days**: ${doc.days.length} | **Company Moves**: ${doc.totalCompanyMoves ?? 0} | **12h Turnaround Alerts**: ${doc.turnaroundAlerts?.length ?? 0}`,
            '',
            '| Day | Scene | Strip | Color | Pages | Cast IDs | Slugline |',
            '| :--- | :--- | :--- | :--- | :---: | :--- | :--- |',
          ];
          for (const day of doc.days) {
            for (const scNum of day.sceneNumbers) {
              const strip = stripMap.get(scNum);
              if (!strip) continue;
              const meta = STRIP_META[strip.stripType];
              const hex = palette === 'mms' ? meta.mmsBg : meta.bg;
              lines.push(
                `| ${day.label} | ${strip.sceneNumberLabel ?? strip.sceneNumber} | ${meta.proLabel} | \`${hex}\` | ${formatEighths(strip.eighths)} | ${strip.castIds?.join(', ') || '-'} | ${strip.slugline} |`
              );
            }
          }
          if (doc.turnaroundAlerts?.length) {
            lines.push('', '## 12h Turnaround Alerts');
            for (const a of doc.turnaroundAlerts) {
              lines.push(`- Day ${a.fromDay} → Day ${a.toDay}: ${a.message}`);
            }
          }
          return { content: [{ type: 'text', text: lines.join('\n') }] };
        }

        const payload = {
          ...doc,
          strategyComparison: {
            recommendedStrategy: comparison.recommendedStrategy,
            recommendationReason: comparison.recommendationReason,
            fewestMoves: {
              shootDays: comparison.fewestMoves.shootDays,
              companyMoves: comparison.fewestMoves.companyMoves,
              mixedDayNightDays: comparison.fewestMoves.mixedDayNightDays,
              turnaroundAlerts: comparison.fewestMoves.turnaroundAlerts,
              totalHoldDays: comparison.fewestMoves.totalHoldDays,
            },
            daylightFirst: {
              shootDays: comparison.daylightFirst.shootDays,
              companyMoves: comparison.daylightFirst.companyMoves,
              mixedDayNightDays: comparison.daylightFirst.mixedDayNightDays,
              turnaroundAlerts: comparison.daylightFirst.turnaroundAlerts,
              totalHoldDays: comparison.daylightFirst.totalHoldDays,
            },
            castFriendly: {
              shootDays: comparison.castFriendly.shootDays,
              companyMoves: comparison.castFriendly.companyMoves,
              mixedDayNightDays: comparison.castFriendly.mixedDayNightDays,
              turnaroundAlerts: comparison.castFriendly.turnaroundAlerts,
              totalHoldDays: comparison.castFriendly.totalHoldDays,
            },
          },
        };

        return {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        };
      } catch (error) {
        return buildToolError(error);
      }
    }
  );

  // 6. calculate_cast_dood
  server.registerTool(
    'calculate_cast_dood',
    {
      title: 'Calculate Cast Day-Out-of-Days (DOOD)',
      description:
        'Generate an OSBS v1.0 Cast Day-Out-of-Days matrix (SW = Start/Work, W = Work, H = Hold, WF = Work/Finish, SWF = Start/Work/Finish, OFF) with per-character work days, hold days, and total days.',
      inputSchema: {
        ...SCRIPT_SOURCE_FIELDS,
        strategy: z
          .enum(OPTIMIZE_STRATEGIES as unknown as [OptimizeStrategy, ...OptimizeStrategy[]])
          .optional()
          .default('fewest_moves')
          .describe('Stripboard strategy used to compute cast days (default: fewest_moves).'),
        pages_per_day: z
          .number()
          .min(1)
          .max(20)
          .optional()
          .default(5)
          .describe('Target pages per shoot day (default: 5).'),
        format: z
          .enum(['json', 'csv', 'markdown'])
          .optional()
          .default('json')
          .describe('Output format: json (default), csv, or markdown.'),
      },
      annotations: readOnlyAnnotations,
    },
    async (params) => {
      try {
        const script = await loadParsedScreenplay(params);
        const doc = buildDoodDocument(script, {
          strategy: params.strategy,
          pagesPerDay: params.pages_per_day,
        });

        if (params.format === 'csv') {
          return { content: [{ type: 'text', text: buildDoodCsv(doc) }] };
        }

        if (params.format === 'markdown') {
          const dayHeaders = doc.dayColumns.map((c) => c.label);
          const lines = [
            `# Cast Day-Out-of-Days (DOOD): ${doc.title ?? script.title}`,
            '',
            `- **Shoot Days**: ${doc.totalDays} | **Total Cast Work Days**: ${doc.totalCastWorkDays ?? 0} | **Total Hold Days**: ${doc.totalHoldDays ?? 0}`,
            '',
            `| ID | Character | ${dayHeaders.join(' | ')} | Work | Hold | Total |`,
            `| :---: | :--- | ${dayHeaders.map(() => ':---:').join(' | ')} | :---: | :---: | :---: |`,
            ...doc.rows.map(
              (r) =>
                `| ${r.castId} | ${r.character} | ${r.displayStatuses.map((s) => s || '.').join(' | ')} | ${r.workDays} | ${r.holdDays} | ${r.totalDays} |`
            ),
          ];
          return { content: [{ type: 'text', text: lines.join('\n') }] };
        }

        return {
          content: [{ type: 'text', text: JSON.stringify(doc, null, 2) }],
        };
      } catch (error) {
        return buildToolError(error);
      }
    }
  );

  // 7. validate_breakdown_schema
  server.registerTool(
    'validate_breakdown_schema',
    {
      title: 'Validate OSBS v1.0 Breakdown / Stripboard / DOOD JSON',
      description:
        'Validate a JSON document or file against the Open Script Breakdown Standard (OSBS v1.0) schemas: breakdown-document, stripboard, or dood.',
      inputSchema: {
        file_path: z
          .string()
          .optional()
          .describe('Path to a local JSON file to validate against OSBS v1.0.'),
        json: z
          .union([z.string(), z.record(z.unknown())])
          .optional()
          .describe('Inline JSON object or JSON string to validate.'),
        document_type: z
          .enum(['auto', 'breakdown', 'stripboard', 'dood'])
          .optional()
          .default('auto')
          .describe('OSBS schema type to validate against (default: auto).'),
      },
      annotations: readOnlyAnnotations,
    },
    async (params) => {
      try {
        let data: unknown;
        if (params.file_path) {
          const resolved = path.resolve(params.file_path);
          if (!fs.existsSync(resolved)) {
            throw new Error(`File not found: ${params.file_path}`);
          }
          data = JSON.parse(fs.readFileSync(resolved, 'utf8'));
        } else if (typeof params.json === 'string') {
          data = JSON.parse(params.json);
        } else if (params.json && typeof params.json === 'object') {
          data = params.json;
        } else {
          throw new Error('Provide either `file_path` or `json` to validate.');
        }

        const docType =
          params.document_type === 'auto'
            ? detectOsbsType(data)
            : params.document_type;

        let result: ValidationResult<unknown>;
        if (docType === 'stripboard') {
          result = validateStripboard(data);
        } else if (docType === 'dood') {
          result = validateDood(data);
        } else {
          result = validateBreakdownDocument(data);
        }

        const payload = {
          valid: result.valid,
          documentType: docType,
          schemaVersion: OSBS_SCHEMA_VERSION,
          errorCount: result.errors.length,
          errors: result.errors,
        };

        return {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        };
      } catch (error) {
        return buildToolError(error);
      }
    }
  );

  return server;
}
