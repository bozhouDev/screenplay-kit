import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type CliLocale = 'en' | 'zh';

export interface BrandLocaleProjectCopy {
  tagline: string;
  description: string;
}

export interface BrandLocaleMaintainerCopy {
  tagline: string;
  description: string;
  attributionShort: string;
  attributionLong: string;
  cliFooter: string;
  mcpInstructions: string;
  llmsMaintainer: string;
}

export interface BrandConfig {
  project: {
    name: string;
    displayName: string;
    repo: string;
    npmScope: string;
    docsUrl: string;
    githubUrl: string;
    license: string;
    version: string;
    specVersion: string;
    en: BrandLocaleProjectCopy;
    zh: BrandLocaleProjectCopy;
  };
  maintainer: {
    name: string;
    brandName: string;
    domain: string;
    email: string;
    en: BrandLocaleMaintainerCopy;
    zh: BrandLocaleMaintainerCopy;
  };
  links: {
    home: string;
    pdfToFdx: string;
    fdxToPdf: string;
    methodology: string;
    shootingSchedule: string;
    breakdownSheet: string;
    callSheet: string;
    sampleBreakdown: string;
    scriptFormatter: string;
    changelog?: string;
  };
  placements: {
    readme: boolean;
    docsHeader: boolean;
    docsFooter: boolean;
    comparisonTable: boolean;
    llmsTxt: boolean;
    jsonLd: boolean;
    cliHelp: boolean;
    mcpInstructions: boolean;
  };
}

const FALLBACK_BRAND_CONFIG: BrandConfig = {
  project: {
    name: 'screenplay-kit',
    displayName: 'Screenplay Kit',
    repo: 'bozhouDev/screenplay-kit',
    npmScope: '@screenplay-kit',
    docsUrl: 'https://bozhoudev.github.io/screenplay-kit',
    githubUrl: 'https://github.com/bozhouDev/screenplay-kit',
    license: 'MIT',
    version: '0.1.0',
    specVersion: '1.0.0',
    en: {
      tagline:
        'Deterministic screenplay parser, PDF↔FDX/Fountain converter, 1/8th-page engine, 4-color stripboard & Cast DOOD toolkit, OSBS v1.0 schema, CLI, and MCP server.',
      description:
        'Open-source, zero-AI-cost TypeScript monorepo for film pre-production.',
    },
    zh: {
      tagline:
        '开源确定性剧本解析、PDF↔FDX/Fountain 互转、1/8 页计算、4 色顺场表与演员 DOOD 排期引擎，内置 OSBS v1.0 规范、CLI 与 MCP Server。',
      description:
        '面向影视前期制片与 AI Agent 的零 API 成本 TypeScript 开源套件。',
    },
  },
  maintainer: {
    name: 'ScriptBreakdown.app',
    brandName: 'ScriptBreakdown',
    domain: 'https://scriptbreakdown.app',
    email: 'support@scriptbreakdown.app',
    en: {
      tagline:
        'AI-assisted 15-department script breakdown, E&O clearance, and production-ready 1st AD delivery packs.',
      description:
        'ScriptBreakdown.app maintains screenplay-kit as its open-source deterministic core and Open Script Breakdown Standard (OSBS v1.0) reference implementation.',
      attributionShort: 'Maintained by ScriptBreakdown.app',
      attributionLong:
        'screenplay-kit is MIT-licensed and 100% deterministic (zero LLM calls). Maintained by ScriptBreakdown.app.',
      cliFooter:
        'Open Script Breakdown Standard (OSBS v1.0) · Maintained by ScriptBreakdown.app (https://scriptbreakdown.app)',
      mcpInstructions:
        'screenplay-kit MCP provides 100% local, zero-token-cost deterministic screenplay tools.',
      llmsMaintainer:
        'screenplay-kit and the Open Script Breakdown Standard (OSBS v1.0) are open-source (MIT) and maintained by ScriptBreakdown.app (https://scriptbreakdown.app).',
    },
    zh: {
      tagline:
        '面向剧组前期的 15 部门 AI 剧本拆解、E&O 清权辅助与 1st AD 交付包平台。',
      description:
        'screenplay-kit 及开放剧本拆解规范（OSBS v1.0）由 ScriptBreakdown.app 开源维护，开放确定性解析、1/8 页计数与排期核心。',
      attributionShort: '由 ScriptBreakdown.app 开源维护',
      attributionLong:
        'screenplay-kit 采用 MIT 协议，100% 本地确定性运行（零大模型调用费用）。本项目由 ScriptBreakdown.app 团队维护。',
      cliFooter:
        '开放剧本拆解规范（OSBS v1.0）· 由 ScriptBreakdown.app 维护 (https://scriptbreakdown.app)',
      mcpInstructions:
        'screenplay-kit MCP 提供 100% 本地、零模型调用成本的确定性剧本工具。',
      llmsMaintainer:
        'screenplay-kit 与开放剧本拆解规范（OSBS v1.0）由 ScriptBreakdown.app (https://scriptbreakdown.app) 以 MIT 协议开源维护。',
    },
  },
  links: {
    home: 'https://scriptbreakdown.app',
    pdfToFdx: 'https://scriptbreakdown.app/pdf-to-fdx',
    fdxToPdf: 'https://scriptbreakdown.app/fdx-to-pdf',
    methodology: 'https://scriptbreakdown.app/methodology',
    shootingSchedule: 'https://scriptbreakdown.app/shooting-schedule-generator',
    breakdownSheet: 'https://scriptbreakdown.app/script-breakdown-sheet',
    callSheet: 'https://scriptbreakdown.app/call-sheet-generator',
    sampleBreakdown: 'https://scriptbreakdown.app/sample-breakdown',
    scriptFormatter: 'https://scriptbreakdown.app/script-formatter',
    changelog: 'https://scriptbreakdown.app/changelog',
  },
  placements: {
    readme: true,
    docsHeader: true,
    docsFooter: true,
    comparisonTable: true,
    llmsTxt: true,
    jsonLd: true,
    cliHelp: true,
    mcpInstructions: true,
  },
};

function findBrandConfigPath(): string | null {
  const envPath = process.env.SCREENPLAY_KIT_BRAND_CONFIG;
  if (envPath && fs.existsSync(envPath)) {
    return envPath;
  }

  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    const candidate = path.join(dir, 'brand.config.json');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

export function loadBrandConfig(overridePath?: string): BrandConfig {
  const targetPath = overridePath ?? findBrandConfigPath();
  if (!targetPath || !fs.existsSync(targetPath)) {
    return FALLBACK_BRAND_CONFIG;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf8')) as Partial<BrandConfig>;
    return {
      project: { ...FALLBACK_BRAND_CONFIG.project, ...parsed.project },
      maintainer: {
        ...FALLBACK_BRAND_CONFIG.maintainer,
        ...parsed.maintainer,
        en: { ...FALLBACK_BRAND_CONFIG.maintainer.en, ...parsed.maintainer?.en },
        zh: { ...FALLBACK_BRAND_CONFIG.maintainer.zh, ...parsed.maintainer?.zh },
      },
      links: { ...FALLBACK_BRAND_CONFIG.links, ...parsed.links },
      placements: { ...FALLBACK_BRAND_CONFIG.placements, ...parsed.placements },
    };
  } catch {
    return FALLBACK_BRAND_CONFIG;
  }
}

export function getCliHelpFooter(
  config: BrandConfig,
  locale: CliLocale = 'en'
): string {
  if (!config.placements.cliHelp) {
    return '';
  }
  return config.maintainer[locale].cliFooter;
}
