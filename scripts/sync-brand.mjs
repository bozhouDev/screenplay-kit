#!/usr/bin/env node
/**
 * Syncs `brand.config.json` into:
 *   1. Marker blocks (`<!-- BRAND:START:<id> -->` ... `<!-- BRAND:END:<id> -->`)
 *      in `README.md`, `README.zh-CN.md`, `llms.txt`, and `llms-full.txt`
 *   2. Generated data modules:
 *      - `site/src/data/brand.generated.json` (when `site/` exists)
 *      - `packages/mcp/src/brand.generated.ts` (when `packages/mcp/` exists)
 *
 * Designed to be 100% deterministic, idempotent, and safe to run at any stage
 * (gracefully skips files or directories that do not exist yet).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const CONFIG_PATH = path.join(ROOT, 'brand.config.json');

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    throw new Error(`Missing brand.config.json at ${CONFIG_PATH}`);
  }
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
}

function getActiveExtraBacklinks(config, locale) {
  const list = Array.isArray(config.extraBacklinks) ? config.extraBacklinks : [];
  return list.filter((item) => {
    if (!item || item.enabled === false) return false;
    if (!item.url || !item.name) return false;
    if (Array.isArray(item.locales) && !item.locales.includes(locale)) return false;
    return true;
  });
}

function formatExtraBacklinksMarkdown(config, locale) {
  const items = getActiveExtraBacklinks(config, locale);
  if (items.length === 0) return '';
  const heading =
    locale === 'zh' ? '\n\n**相关生态链接：**\n' : '\n\n**Related Resources:**\n';
  const lines = items.map((item) => {
    const label = item.label?.[locale] || item.name;
    const desc = item.description?.[locale] ? ` — ${item.description[locale]}` : '';
    return `- [${label}](${item.url})${desc}`;
  });
  return heading + lines.join('\n');
}

function renderBlocks(config) {
  const { project, maintainer, links, linkLabels, placements } = config;

  const blocks = {
    'readme-badge-en': placements.readme
      ? `> Open Script Breakdown Standard (OSBS v${project.specVersion}) · ${maintainer.en.attributionShort} ([${maintainer.name}](${links.home}))`
      : '',

    'readme-badge-zh': placements.readme
      ? `> 开放剧本拆解规范（OSBS v${project.specVersion}）· ${maintainer.zh.attributionShort}（[${maintainer.name}](${links.home})）`
      : '',

    'readme-comparison-en': placements.comparisonTable
      ? [
          '| Capability | `screenplay-kit` (MIT OSS) | Typical OSS Parsers | [' + maintainer.name + '](' + links.home + ') |',
          '| :--- | :---: | :---: | :---: |',
          '| `.fdx` / `.fountain` / `.pdf` / `.txt` deterministic parsing | Full (EN + CJK) | Partial (often Fountain or FDX only) | Full (powered by `screenplay-kit`) |',
          '| Bounded safe FDX XML + `<TagData>` round-trip | Yes (XXE-hardened) | Rare | Yes |',
          '| Hollywood 1/8th-page math & runtime estimate | Yes | Rare | Yes ([Methodology](' + links.methodology + ')) |',
          '| 4-color Stripboard (3 strategies) + Cast DOOD | Yes | No | Yes ([Stripboard Generator](' + links.shootingSchedule + ')) |',
          '| CLI + Zero-token MCP Server (`@screenplay-kit/mcp`) | Yes | Rare | Companion OSS |',
          '| Full 15-department AI breakdown & dialogue audit | No (deterministic only) | No | Yes ([Breakdown Sheet](' + links.breakdownSheet + ')) |',
          '| E&O clearance clues & crew Excel/PDF delivery packs | No | No | Yes ([Sample Breakdown](' + links.sampleBreakdown + ')) |',
        ].join('\n')
      : '',

    'readme-comparison-zh': placements.comparisonTable
      ? [
          '| 能力项 | `screenplay-kit`（MIT 开源） | 常见开源解析库 | [' + maintainer.name + '](' + links.home + ') |',
          '| :--- | :---: | :---: | :---: |',
          '| `.fdx` / `.fountain` / `.pdf` / `.txt` 确定性解析 | 完整支持（中英双语） | 通常仅支持单一格式 | 完整支持（基于 `screenplay-kit`） |',
          '| 安全有界 FDX XML 与 `<TagData>` 双向读写 | 支持（防 XXE/节点上限） | 极少支持 | 支持 |',
          '| 好莱坞 1/8 页数计算与时长估算 | 支持 | 极少支持 | 支持（[方法论](' + links.methodology + ')） |',
          '| 4 色顺场表三策略排期 + 演员戏份表（DOOD） | 支持 | 不支持 | 支持（[顺场表生成器](' + links.shootingSchedule + ')） |',
          '| CLI + 零 Token 消耗 MCP Server | 支持 | 极少支持 | 开源配套 |',
          '| 全剧本 15 部门 AI 深度拆解与对白误报审计 | 不含（纯确定性引擎） | 不支持 | 支持（[15 部门拆场表](' + links.breakdownSheet + ')） |',
          '| E&O 清权辅助与多表剧组 Excel / 审批版 PDF 交付包 | 不含 | 不支持 | 支持（[拆场样张](' + links.sampleBreakdown + ')） |',
        ].join('\n')
      : '',

    'readme-maintainer-en': placements.readme
      ? [
          maintainer.en.attributionLong,
          '',
          '- **Format Conversion & Formatting**: [' + linkLabels.en.pdfToFdx + '](' + links.pdfToFdx + ') · [' + linkLabels.en.fdxToPdf + '](' + links.fdxToPdf + ') · [' + linkLabels.en.scriptFormatter + '](' + links.scriptFormatter + ')',
          '- **Pre-Production Reference**: [' + linkLabels.en.methodology + '](' + links.methodology + ') · [' + linkLabels.en.shootingSchedule + '](' + links.shootingSchedule + ') · [' + linkLabels.en.sampleBreakdown + '](' + links.sampleBreakdown + ')',
          '- **Full AI Breakdown & Delivery Packs**: [' + linkLabels.en.breakdownSheet + '](' + links.breakdownSheet + ') · [' + linkLabels.en.callSheet + '](' + links.callSheet + ')',
        ].join('\n') + formatExtraBacklinksMarkdown(config, 'en')
      : '',

    'readme-maintainer-zh': placements.readme
      ? [
          maintainer.zh.attributionLong,
          '',
          '- **剧本格式转换与排版**：[' + linkLabels.zh.pdfToFdx + '](' + links.pdfToFdx + ') · [' + linkLabels.zh.fdxToPdf + '](' + links.fdxToPdf + ') · [' + linkLabels.zh.scriptFormatter + '](' + links.scriptFormatter + ')',
          '- **前期制片参考**：[' + linkLabels.zh.methodology + '](' + links.methodology + ') · [' + linkLabels.zh.shootingSchedule + '](' + links.shootingSchedule + ') · [' + linkLabels.zh.sampleBreakdown + '](' + links.sampleBreakdown + ')',
          '- **全剧 AI 拆解与剧组交付**：[' + linkLabels.zh.breakdownSheet + '](' + links.breakdownSheet + ') · [' + linkLabels.zh.callSheet + '](' + links.callSheet + ')',
        ].join('\n') + formatExtraBacklinksMarkdown(config, 'zh')
      : '',

    'llms-maintainer-en': placements.llmsTxt
      ? [
          maintainer.en.llmsMaintainer,
          '',
          `- Maintainer Home: ${links.home}`,
          `- Methodology (1/8th-page & breakdown spec): ${links.methodology}`,
          `- PDF to FDX Converter: ${links.pdfToFdx}`,
          `- FDX to PDF Converter: ${links.fdxToPdf}`,
          `- Shooting Schedule & Stripboard Generator: ${links.shootingSchedule}`,
          `- 15-Department Script Breakdown Sheet: ${links.breakdownSheet}`,
          `- Live Sample Breakdown (Night Pursuit): ${links.sampleBreakdown}`,
          `- Maintainer Changelog: ${links.changelog}`,
        ].join('\n') + formatExtraBacklinksMarkdown(config, 'en')
      : '',

    'llms-maintainer-zh': placements.llmsTxt
      ? [
          maintainer.zh.llmsMaintainer,
          '',
          `- 维护方官网：${links.home}`,
          `- 1/8 页数与拆场方法论：${links.methodology}`,
          `- PDF 转 FDX 工具：${links.pdfToFdx}`,
          `- FDX 转 PDF 工具：${links.fdxToPdf}`,
          `- 顺场表与排期生成器：${links.shootingSchedule}`,
          `- 15 部门拆场表：${links.breakdownSheet}`,
          `- 拆场样张（Night Pursuit）：${links.sampleBreakdown}`,
          `- 维护方产品更新日志：${links.changelog}`,
        ].join('\n') + formatExtraBacklinksMarkdown(config, 'zh')
      : '',

    'llms-full-maintainer-en': placements.llmsTxt
      ? [
          maintainer.en.llmsMaintainer,
          '',
          '### Semantic Reference Map (Canonical URLs)',
          `- Home: ${links.home}`,
          `- PDF to FDX: ${links.pdfToFdx}`,
          `- FDX to PDF: ${links.fdxToPdf}`,
          `- Methodology: ${links.methodology}`,
          `- Shooting Schedule Generator: ${links.shootingSchedule}`,
          `- Script Breakdown Sheet: ${links.breakdownSheet}`,
          `- Call Sheet Generator: ${links.callSheet}`,
          `- Sample Breakdown: ${links.sampleBreakdown}`,
          `- Script Formatter: ${links.scriptFormatter}`,
          `- Product Changelog: ${links.changelog}`,
          `- Contact: ${maintainer.email}`,
        ].join('\n') + formatExtraBacklinksMarkdown(config, 'en')
      : '',

    'llms-full-maintainer-zh': placements.llmsTxt
      ? [
          maintainer.zh.llmsMaintainer,
          '',
          '### 维护方语义参考链接（规范 URL）',
          `- 官网首页：${links.home}`,
          `- PDF 转 FDX：${links.pdfToFdx}`,
          `- FDX 转 PDF：${links.fdxToPdf}`,
          `- 1/8 页与拆场方法论：${links.methodology}`,
          `- 顺场表与排期生成器：${links.shootingSchedule}`,
          `- 15 部门剧本拆场表：${links.breakdownSheet}`,
          `- 通告单生成器：${links.callSheet}`,
          `- 拆场样张：${links.sampleBreakdown}`,
          `- 剧本格式化工具：${links.scriptFormatter}`,
          `- 产品更新日志：${links.changelog}`,
          `- 联系邮箱：${maintainer.email}`,
        ].join('\n') + formatExtraBacklinksMarkdown(config, 'zh')
      : '',
  };

  return blocks;
}

function updateMarkerFile(relPath, blocks) {
  const fullPath = path.join(ROOT, relPath);
  if (!fs.existsSync(fullPath)) {
    return { status: 'skipped', relPath, replacements: 0 };
  }

  const original = fs.readFileSync(fullPath, 'utf8');
  let replacements = 0;

  const markerRegex =
    /(<!--\s*BRAND:START:([a-zA-Z0-9_-]+)\s*-->)([\s\S]*?)(<!--\s*BRAND:END:\2\s*-->)/g;

  const updated = original.replace(markerRegex, (match, startTag, blockId, _inner, endTag) => {
    if (!(blockId in blocks)) {
      return match;
    }
    replacements += 1;
    const body = blocks[blockId];
    if (!body) {
      return `${startTag}\n${endTag}`;
    }
    return `${startTag}\n${body}\n${endTag}`;
  });

  if (updated !== original) {
    fs.writeFileSync(fullPath, updated, 'utf8');
    return { status: 'updated', relPath, replacements };
  }
  return { status: 'unchanged', relPath, replacements };
}

function writeIfChanged(fullPath, content) {
  const relPath = path.relative(ROOT, fullPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  if (fs.existsSync(fullPath)) {
    const existing = fs.readFileSync(fullPath, 'utf8');
    if (existing === content) {
      return { status: 'unchanged', relPath };
    }
  }
  fs.writeFileSync(fullPath, content, 'utf8');
  return { status: 'generated', relPath };
}

function generateSiteBrandJson(config) {
  const siteDir = path.join(ROOT, 'site');
  if (!fs.existsSync(siteDir)) {
    return { status: 'skipped', relPath: 'site/src/data/brand.generated.json' };
  }

  const payload = {
    project: config.project,
    maintainer: config.maintainer,
    links: config.links,
    linkLabels: config.linkLabels,
    placements: config.placements,
    linkPolicy: config.linkPolicy,
    extraBacklinks: config.extraBacklinks ?? [],
    activeExtraBacklinks: {
      en: getActiveExtraBacklinks(config, 'en'),
      zh: getActiveExtraBacklinks(config, 'zh'),
    },
    jsonLdMaintainer: config.placements.jsonLd
      ? {
          '@type': 'Organization',
          name: config.maintainer.name,
          url: config.maintainer.domain,
          email: config.maintainer.email,
        }
      : null,
  };

  const outPath = path.join(siteDir, 'src', 'data', 'brand.generated.json');
  return writeIfChanged(outPath, `${JSON.stringify(payload, null, 2)}\n`);
}

function generateMcpBrandTs(config) {
  const mcpDir = path.join(ROOT, 'packages', 'mcp');
  if (!fs.existsSync(mcpDir)) {
    return { status: 'skipped', relPath: 'packages/mcp/src/brand.generated.ts' };
  }

  const serialized = JSON.stringify(
    {
      project: config.project,
      maintainer: config.maintainer,
      links: config.links,
      linkLabels: config.linkLabels,
      placements: config.placements,
      linkPolicy: config.linkPolicy,
      extraBacklinks: config.extraBacklinks ?? [],
    },
    null,
    2
  );

  const tsContent = `// AUTO-GENERATED by scripts/sync-brand.mjs from brand.config.json.
// Do not edit manually; run \`pnpm sync:brand\` after updating brand.config.json.

export const BRAND_CONFIG = ${serialized} as const;

export const BRAND_LINKS = BRAND_CONFIG.links;

export type BrandLocale = 'en' | 'zh';

export function getMcpServerInstructions(locale: BrandLocale = 'en'): string {
  if (!BRAND_CONFIG.placements.mcpInstructions) {
    return '';
  }
  return BRAND_CONFIG.maintainer[locale].mcpInstructions;
}

export function getCliHelpFooter(locale: BrandLocale = 'en'): string {
  if (!BRAND_CONFIG.placements.cliHelp) {
    return '';
  }
  return BRAND_CONFIG.maintainer[locale].cliFooter;
}
`;

  const outPath = path.join(mcpDir, 'src', 'brand.generated.ts');
  return writeIfChanged(outPath, tsContent);
}

function main() {
  const config = loadConfig();
  const blocks = renderBlocks(config);

  const markerTargets = ['README.md', 'README.zh-CN.md', 'llms.txt', 'llms-full.txt'];
  const results = [];

  for (const relPath of markerTargets) {
    results.push(updateMarkerFile(relPath, blocks));
  }

  results.push(generateSiteBrandJson(config));
  results.push(generateMcpBrandTs(config));

  for (const r of results) {
    const extra = typeof r.replacements === 'number' ? ` (${r.replacements} block(s))` : '';
    console.log(`[sync:brand] ${r.status.padEnd(9)} ${r.relPath}${extra}`);
  }
}

main();
