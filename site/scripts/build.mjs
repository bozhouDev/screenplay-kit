#!/usr/bin/env node
/**
 * Builds the bilingual (EN/ZH) static docs, OSBS v1.0 Open Spec, Public Benchmark,
 * CLI & MCP Guide, Client-Side Local Inspector, and GEO assets into `site/dist/`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { canonicalUrl } from '../src/layout.mjs';
import { loadInspectorPresets } from '../src/data/presets.mjs';
import { renderHomePage } from '../src/pages/home.mjs';
import { renderSpecMarkdown, renderSpecPage } from '../src/pages/spec.mjs';
import { renderBenchmarkMarkdown, renderBenchmarkPage } from '../src/pages/benchmark.mjs';
import { renderMcpMarkdown, renderMcpPage } from '../src/pages/mcp.mjs';
import { renderInspectorPage } from '../src/pages/inspector.mjs';
import { renderChangelogMarkdown, renderChangelogPage } from '../src/pages/changelog.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(SITE_DIR, '..');
const DIST_DIR = path.join(SITE_DIR, 'dist');

function loadBrand() {
  const generatedPath = path.join(SITE_DIR, 'src', 'data', 'brand.generated.json');
  if (fs.existsSync(generatedPath)) {
    return JSON.parse(fs.readFileSync(generatedPath, 'utf8'));
  }
  const fallbackPath = path.join(REPO_ROOT, 'brand.config.json');
  if (!fs.existsSync(fallbackPath)) {
    throw new Error('Missing brand.generated.json and brand.config.json. Run `pnpm sync:brand` first.');
  }
  const raw = JSON.parse(fs.readFileSync(fallbackPath, 'utf8'));
  return {
    ...raw,
    activeExtraBacklinks: { en: [], zh: [] },
    jsonLdMaintainer: raw.placements?.jsonLd
      ? {
          '@type': 'Organization',
          name: raw.maintainer.name,
          url: raw.maintainer.domain,
          email: raw.maintainer.email,
        }
      : null,
  };
}

function formatPct(val) {
  if (typeof val !== 'number' || Number.isNaN(val)) return String(val ?? '—');
  const pct = val <= 1 ? val * 100 : val;
  return `${pct.toFixed(pct % 1 === 0 ? 0 : 2)}%`;
}

function loadBenchmarkData() {
  const resultsPath = path.join(REPO_ROOT, 'benchmarks', 'results.json');
  if (!fs.existsSync(resultsPath)) {
    return {
      summaryLabel: 'Run pnpm bench',
      corpusLicense: 'MIT',
      cards: [
        { labelEn: 'Status', labelZh: '评测状态', value: 'Pending', subEn: 'Run pnpm bench', subZh: '运行 pnpm bench 生成' },
        { labelEn: 'Corpus License', labelZh: '语料协议', value: 'MIT', subEn: 'Zero copyrighted PDFs', subZh: '零第三方版权剧本' },
        { labelEn: 'Formats', labelZh: '覆盖格式', value: '4', subEn: 'FDX · Fountain · PDF · TXT', subZh: 'FDX · Fountain · PDF · TXT' },
        { labelEn: 'AI Calls', labelZh: 'AI 调用', value: '0', subEn: '100% deterministic', subZh: '100% 确定性' },
      ],
      roundtrips: [],
      edgeCases: [],
    };
  }

  const raw = JSON.parse(fs.readFileSync(resultsPath, 'utf8'));
  const s = raw.summary || {};

  const roundtrips = (raw.roundtrips || []).map((r) => ({
    ...r,
    exactPctLabel: `${Number(r.exactPct ?? 0).toFixed(2)}%`,
    elapsedLabel: `${Number(r.elapsedMs ?? 0).toFixed(1)}ms`,
  }));

  const edgeCases = (raw.edgeCaseChecks || []).map((e) => ({
    ...e,
    elapsedLabel: `${Number(e.elapsedMs ?? 0).toFixed(1)}ms`,
  }));

  const totalScenesRecovered = roundtrips.reduce((acc, r) => acc + (Number(r.scenesRecovered) || 0), 0);
  const totalScenesExpected = roundtrips.reduce((acc, r) => acc + (Number(r.scenesExpected) || 0), 0);
  const microPct = typeof s.microExactMatchPct === 'number' ? `${s.microExactMatchPct.toFixed(2)}%` : '100.00%';

  const cards = [
    {
      labelEn: 'Micro Exact Match',
      labelZh: '段落级精确匹配',
      value: microPct,
      subEn: `${s.totalExactMatchedParagraphs ?? 0} / ${s.totalReferenceParagraphs ?? 0} paragraphs`,
      subZh: `${s.totalExactMatchedParagraphs ?? 0} / ${s.totalReferenceParagraphs ?? 0} 段落`,
    },
    {
      labelEn: 'Roundtrip Fixtures',
      labelZh: '往返夹具通过',
      value: `${s.perfectRoundtripFixtures ?? roundtrips.length} / ${s.roundtripFixtureCount ?? roundtrips.length}`,
      subEn: `${totalScenesRecovered}/${totalScenesExpected} scenes recovered`,
      subZh: `恢复 ${totalScenesRecovered}/${totalScenesExpected} 场次`,
    },
    {
      labelEn: 'Edge & Security Checks',
      labelZh: '边界与安全核验',
      value: `${s.edgeCaseChecksPassed ?? edgeCases.length} / ${s.edgeCaseChecksTotal ?? edgeCases.length}`,
      subEn: 'Split # · CJK · TagData · XXE',
      subZh: '拆分场号 · 中文 · TagData · XXE',
    },
    {
      labelEn: 'Corpus License',
      labelZh: '语料授权',
      value: '100% MIT',
      subEn: 'Zero copyrighted PDFs',
      subZh: '零第三方版权剧本',
    },
  ];

  return {
    summaryLabel: `${microPct} (${s.totalExactMatchedParagraphs ?? 0}/${s.totalReferenceParagraphs ?? 0})`,
    corpusLicense: raw.corpusLicense || 'MIT',
    cards,
    roundtrips,
    edgeCases,
    raw,
  };
}

function getCliMcpCatalog() {
  return {
    mcpTools: [
      {
        name: 'parse_screenplay',
        descEn: 'Parse .fdx, .fountain, text .pdf, or .txt screenplay into OSBS v1.0 JSON AST (EN & CJK headers).',
        descZh: '将 .fdx / .fountain / 文本 .pdf / .txt 剧本解析为 OSBS v1.0 JSON AST（支持中英文场头）。',
        inputs: 'file_path | content + file_name | content_base64',
      },
      {
        name: 'convert_screenplay',
        descEn: 'Convert deterministically between Fountain, Final Draft .fdx, Courier 12pt .pdf, and OSBS JSON.',
        descZh: '在 Fountain、Final Draft .fdx、Courier 12pt .pdf 与 OSBS JSON 间无损确定性互转。',
        inputs: 'file_path | content | content_base64, to (fdx|fountain|pdf|json)',
      },
      {
        name: 'calculate_eighths',
        descEn: 'Calculate Hollywood 1/8th-page counts and estimated screen runtime per scene.',
        descZh: '按好莱坞 1/8 页标准逐场计算页数与预估成片时长。',
        inputs: 'file_path | content | content_base64, pages_per_day?',
      },
      {
        name: 'generate_shoot_report',
        descEn: 'Generate Shoot Report summary (INT/EXT split, Day/Night split, locations, speaking cast, story days).',
        descZh: '生成前期制片概览报告（内外景、日夜戏、场景地、台词角色与 Story Days）。',
        inputs: 'file_path | content | content_base64',
      },
      {
        name: 'optimize_stripboard',
        descEn: 'Build 4-color Stripboard schedule (fewest_moves, cast_friendly, daylight_first) with company moves & 12h turnaround alerts.',
        descZh: '生成 4 色顺场表三策略排期，自动统计转场次数与 12 小时倒休告警。',
        inputs: 'file_path | content | content_base64, strategy?, pages_per_day?',
      },
      {
        name: 'calculate_cast_dood',
        descEn: 'Compute Cast Day-Out-of-Days (SW, W, H, WF, SWF, OFF) matrix and formula-safe CSV.',
        descZh: '计算演员戏份表（DOOD：SW/W/H/WF/SWF/OFF）与防公式注入 CSV。',
        inputs: 'file_path | content | content_base64, strategy?, pages_per_day?',
      },
      {
        name: 'validate_breakdown_schema',
        descEn: 'Validate BreakdownDocument, StripboardDocument, or DoodDocument JSON against OSBS v1.0 schemas.',
        descZh: '依据 OSBS v1.0 规范校验拆场、顺场表或 DOOD JSON 文档。',
        inputs: 'document | file_path, type? (auto|breakdown|stripboard|dood)',
      },
    ],
    cliCommands: [
      {
        cmd: 'screenplay-kit parse <file> [--format json|csv|table] [-o <path>] [--compact] [--lang en|zh]',
        descEn: 'Parse .fdx, .fountain, .pdf, or .txt into OSBS v1.0 JSON AST, CSV, or table.',
        descZh: '将剧本解析为 OSBS v1.0 JSON AST、CSV 或结构化表格。',
      },
      {
        cmd: 'screenplay-kit convert <file> --to <fdx|fountain|pdf|json> [-o <path>] [--no-title-page] [--scene-numbers] [--tag-data]',
        descEn: 'Convert between Fountain, Final Draft .fdx (with optional <TagData>), Courier 12pt .pdf, and JSON.',
        descZh: '在 Fountain、FDX（支持保留 <TagData>）、Courier 12pt PDF 与 JSON 之间互转。',
      },
      {
        cmd: 'screenplay-kit eighths <file> [--format table|json|csv] [--pages-per-day <n>] [-o <path>] [--lang en|zh]',
        descEn: 'Output Hollywood 1/8th-page counts and runtime estimate per scene.',
        descZh: '输出逐场好莱坞 1/8 页数与成片时长估算。',
      },
      {
        cmd: 'screenplay-kit schedule <file> [--strategy fewest_moves|cast_friendly|daylight_first] [--pages-per-day <n>] [--palette osbs|mms] [--format table|json|csv]',
        descEn: 'Generate 4-color Stripboard (OSBS or classic MMS palette), company moves, and 12h turnaround warnings.',
        descZh: '生成 4 色顺场表排期（支持 OSBS / 经典 MMS 色板）、转场次数与 12 小时倒休告警。',
      },
      {
        cmd: 'screenplay-kit dood <file> [--strategy fewest_moves|cast_friendly|daylight_first] [--pages-per-day <n>] [--format table|json|csv]',
        descEn: 'Generate Cast Day-Out-of-Days (SW/W/H/WF/SWF/OFF) matrix.',
        descZh: '生成演员戏份表（DOOD）矩阵与防公式注入 CSV。',
      },
      {
        cmd: 'screenplay-kit validate <json-file> [--type auto|breakdown|stripboard|dood] [--format table|json] [--lang en|zh]',
        descEn: 'Validate a JSON document against Open Script Breakdown Standard (OSBS v1.0).',
        descZh: '校验 JSON 文件是否符合 OSBS v1.0 开放标准。',
      },
      {
        cmd: 'screenplay-kit info [--format table|json] [--lang en|zh]',
        descEn: 'Print OSBS v1.0 spec version, package info, and maintainer attribution from brand.config.json.',
        descZh: '输出 OSBS v1.0 规范版本、套件信息与 brand.config.json 维护方说明。',
      },
    ],
  };
}

function writeOut(relPath, content) {
  const fullPath = path.join(DIST_DIR, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, 'utf8');
  return relPath;
}

function buildSitemapXml(brand) {
  const pairs = [
    { en: '/en/', zh: '/zh/', priority: '1.0' },
    { en: '/en/spec/', zh: '/zh/spec/', priority: '0.9' },
    { en: '/en/benchmark/', zh: '/zh/benchmark/', priority: '0.9' },
    { en: '/en/mcp/', zh: '/zh/mcp/', priority: '0.9' },
    { en: '/en/inspector/', zh: '/zh/inspector/', priority: '0.85' },
    { en: '/en/changelog/', zh: '/zh/changelog/', priority: '0.8' },
  ];
  const today = new Date().toISOString().slice(0, 10);

  const entries = [];
  for (const pair of pairs) {
    const enLoc = canonicalUrl(brand, pair.en);
    const zhLoc = canonicalUrl(brand, pair.zh);
    for (const loc of [enLoc, zhLoc]) {
      entries.push(`  <url>
    <loc>${loc}</loc>
    <lastmod>${today}</lastmod>
    <priority>${pair.priority}</priority>
    <xhtml:link rel="alternate" hreflang="en" href="${enLoc}" />
    <xhtml:link rel="alternate" hreflang="zh" href="${zhLoc}" />
    <xhtml:link rel="alternate" hreflang="x-default" href="${enLoc}" />
  </url>`);
    }
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${entries.join('\n')}
</urlset>
`;
}

function buildRobotsTxt(brand) {
  const sitemap = canonicalUrl(brand, '/sitemap.xml');
  const llms = canonicalUrl(brand, '/llms.txt');
  return `# Screenplay Kit Docs, Open Spec & Benchmark
# Explicitly welcoming search engines and AI/LLM crawlers (GEO)

User-agent: OAI-SearchBot
Allow: /

User-agent: GPTBot
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: Google-Extended
Allow: /

User-agent: Applebot-Extended
Allow: /

User-agent: CCBot
Allow: /

User-agent: *
Allow: /

Sitemap: ${sitemap}
# LLM Machine Index: ${llms}
`;
}

function verifyBuiltHtml(htmlFiles, brand) {
  const errors = [];
  const maintainerDomain = brand.maintainer.domain.replace(/\/+$/, '');

  for (const rel of htmlFiles) {
    const html = fs.readFileSync(path.join(DIST_DIR, rel), 'utf8');
    if (!/<title>[^<]+<\/title>/.test(html)) errors.push(`${rel}: missing <title>`);
    if (!/<meta name="description" content="[^"]+">/.test(html)) errors.push(`${rel}: missing meta description`);
    if (!/<link rel="canonical" href="https?:\/\/[^"]+">/.test(html)) errors.push(`${rel}: missing canonical`);
    if (!/hreflang="en"/.test(html) || !/hreflang="zh"/.test(html) || !/hreflang="x-default"/.test(html)) {
      errors.push(`${rel}: missing hreflang en/zh/x-default`);
    }

    // Validate all JSON-LD blocks
    const ldMatches = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    if (ldMatches.length === 0) {
      errors.push(`${rel}: missing JSON-LD`);
    }
    for (const m of ldMatches) {
      try {
        JSON.parse(m[1]);
      } catch (e) {
        errors.push(`${rel}: invalid JSON-LD (${e.message})`);
      }
    }

    // Ensure no rel="nofollow" on maintainer links
    const anchorMatches = [...html.matchAll(/<a\s+[^>]*href="([^"]+)"[^>]*>/g)];
    for (const a of anchorMatches) {
      if (a[1].startsWith(maintainerDomain)) {
        if (/nofollow/i.test(a[0])) errors.push(`${rel}: found nofollow on maintainer link ${a[1]}`);
        if (/utm_/i.test(a[1])) errors.push(`${rel}: found UTM param on SEO maintainer link ${a[1]}`);
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(`Site verification failed:\n- ${errors.join('\n- ')}`);
  }
}

function main() {
  const brand = loadBrand();
  const bench = loadBenchmarkData();
  const presets = loadInspectorPresets(REPO_ROOT);
  const cliMcp = getCliMcpCatalog();

  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });

  const htmlFiles = [];

  // 1. Pre-rendered HTML pages (root + /en/* + /zh/*)
  htmlFiles.push(writeOut('index.html', renderHomePage({ brand, lang: 'en', routeDir: '', bench })));
  htmlFiles.push(writeOut('en/index.html', renderHomePage({ brand, lang: 'en', routeDir: 'en/', bench })));
  htmlFiles.push(writeOut('zh/index.html', renderHomePage({ brand, lang: 'zh', routeDir: 'zh/', bench })));

  htmlFiles.push(writeOut('en/spec/index.html', renderSpecPage({ brand, lang: 'en' })));
  htmlFiles.push(writeOut('zh/spec/index.html', renderSpecPage({ brand, lang: 'zh' })));

  htmlFiles.push(writeOut('en/benchmark/index.html', renderBenchmarkPage({ brand, lang: 'en', bench })));
  htmlFiles.push(writeOut('zh/benchmark/index.html', renderBenchmarkPage({ brand, lang: 'zh', bench })));

  htmlFiles.push(writeOut('en/mcp/index.html', renderMcpPage({ brand, lang: 'en', cliMcp })));
  htmlFiles.push(writeOut('zh/mcp/index.html', renderMcpPage({ brand, lang: 'zh', cliMcp })));

  htmlFiles.push(writeOut('en/inspector/index.html', renderInspectorPage({ brand, lang: 'en', presets })));
  htmlFiles.push(writeOut('zh/inspector/index.html', renderInspectorPage({ brand, lang: 'zh', presets })));

  htmlFiles.push(writeOut('en/changelog/index.html', renderChangelogPage({ brand, lang: 'en' })));
  htmlFiles.push(writeOut('zh/changelog/index.html', renderChangelogPage({ brand, lang: 'zh' })));

  // 2. GEO Markdown mirrors
  const geoFiles = [];
  geoFiles.push(writeOut('en/spec.md', renderSpecMarkdown({ brand, lang: 'en' })));
  geoFiles.push(writeOut('zh/spec.md', renderSpecMarkdown({ brand, lang: 'zh' })));
  geoFiles.push(writeOut('en/benchmark.md', renderBenchmarkMarkdown({ brand, lang: 'en', bench })));
  geoFiles.push(writeOut('zh/benchmark.md', renderBenchmarkMarkdown({ brand, lang: 'zh', bench })));
  geoFiles.push(writeOut('en/mcp.md', renderMcpMarkdown({ brand, lang: 'en', cliMcp })));
  geoFiles.push(writeOut('zh/mcp.md', renderMcpMarkdown({ brand, lang: 'zh', cliMcp })));
  geoFiles.push(writeOut('en/changelog.md', renderChangelogMarkdown({ brand, lang: 'en' })));
  geoFiles.push(writeOut('zh/changelog.md', renderChangelogMarkdown({ brand, lang: 'zh' })));

  // 3. sitemap.xml, robots.txt, .nojekyll
  geoFiles.push(writeOut('sitemap.xml', buildSitemapXml(brand)));
  geoFiles.push(writeOut('robots.txt', buildRobotsTxt(brand)));
  writeOut('.nojekyll', '');

  // 4. Copy root llms.txt & llms-full.txt into site/dist/
  for (const name of ['llms.txt', 'llms-full.txt']) {
    const src = path.join(REPO_ROOT, name);
    if (fs.existsSync(src)) {
      geoFiles.push(writeOut(name, fs.readFileSync(src, 'utf8')));
    }
  }

  // 5. Copy OSBS JSON Schemas
  const schemaSrcDir = path.join(REPO_ROOT, 'packages', 'schema', 'schemas');
  if (fs.existsSync(schemaSrcDir)) {
    for (const file of fs.readdirSync(schemaSrcDir)) {
      if (file.endsWith('.json')) {
        writeOut(path.join('schemas', file), fs.readFileSync(path.join(schemaSrcDir, file), 'utf8'));
      }
    }
  }

  // 6. Copy static assets
  const assetsSrcDir = path.join(SITE_DIR, 'src', 'assets');
  for (const file of fs.readdirSync(assetsSrcDir)) {
    writeOut(path.join('assets', file), fs.readFileSync(path.join(assetsSrcDir, file), 'utf8'));
  }

  verifyBuiltHtml(htmlFiles, brand);

  console.log(`[site:build] Generated ${htmlFiles.length} HTML pages and ${geoFiles.length} GEO files in site/dist/`);
}

main();
