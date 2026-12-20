import { canonicalUrl, escapeHtml, renderLayout, rootPrefix } from '../layout.mjs';

export const CHANGELOG_RELEASES = [
  {
    id: 'v0.1.0',
    version: '0.1.0',
    date: '2026-12-20',
    tagUrl: 'https://github.com/bozhouDev/screenplay-kit/releases/tag/v0.1.0',
    categoryEn: 'Initial Release',
    categoryZh: '首个开源版本',
    titleEn: 'v0.1.0 — OSBS v1.0 Schema, Deterministic Core, CLI, Zero-Token MCP & MIT Benchmark',
    titleZh: 'v0.1.0 — OSBS v1.0 规范、确定性内核、CLI、零 Token MCP Server 与 MIT 公开基准',
    summaryEn:
      'First public MIT open-source release of screenplay-kit, shipping all four scoped npm packages (@screenplay-kit/{schema,core,cli,mcp}), Official MCP Registry registration (io.github.bozhouDev/screenplay-kit), a 100% reproducible MIT benchmark, and bilingual static documentation with a browser-local Inspector.',
    summaryZh:
      'screenplay-kit 首个 MIT 开源公开版本，正式发布 4 个 npm 作用域包（@screenplay-kit/{schema,core,cli,mcp}）、完成 Official MCP Registry 官方注册（io.github.bozhouDev/screenplay-kit），同步上线 100% 可复现 MIT 评测基准、中英双语文档与纯浏览器本地校验台。',
    highlightsEn: [
      {
        label: '@screenplay-kit/schema (OSBS v1.0)',
        text: 'Published Draft 2020-12 JSON Schemas (BreakdownDocument, StripboardDocument, DoodDocument), 15-department bilingual taxonomy (CA..EQ), 4-color Hollywood & classic MMS stripboard palettes, Cast DOOD codes, bounded FDX_XML_LIMITS, 50+ Final Draft/MMS category aliases, and zero-dependency runtime validators.',
      },
      {
        label: '@screenplay-kit/core',
        text: 'Deterministic parser for .fdx, .fountain, text-based .pdf (two-pass column geometry profiling), and .txt (EN & CJK scene headers, split PDF scene numbers, OMITTED stripping), XXE-hardened FDX XML & <TagData> round-trip, Hollywood 1/8th-page engine (55 lines/page), 3-strategy Stripboard optimizer with 12h turnaround alerts, Cast DOOD, Story Days, Shoot Report, and Fountain ↔ FDX ↔ Courier 12pt PDF converters.',
      },
      {
        label: '@screenplay-kit/cli & @screenplay-kit/mcp',
        text: 'Published screenplay-kit CLI (parse, convert, eighths, schedule, dood, validate, info) and zero-token stdio MCP Server with 7 deterministic tools, registered in the Official MCP Registry as io.github.bozhouDev/screenplay-kit alongside the bundled Agent Skill (skills/screenplay-kit/SKILL.md).',
      },
      {
        label: 'MIT Benchmark & Bilingual GEO Docs',
        text: 'Verified 100.00% micro exact match (442/442 paragraphs across 6 round-trip fixtures) and 6/6 edge-case & security checks with --byo offline mode; deployed pre-rendered EN/ZH docs, raw .md mirrors, llms.txt, and zero-upload Local Browser Inspector to GitHub Pages.',
      },
      {
        label: 'Package Distribution',
        text: 'Published @screenplay-kit/schema@0.1.0, @screenplay-kit/core@0.1.0, @screenplay-kit/cli@0.1.0, and @screenplay-kit/mcp@0.1.0 under the @screenplay-kit npm organization.',
      },
    ],
    highlightsZh: [
      {
        label: '@screenplay-kit/schema（OSBS v1.0）',
        text: '发布 Draft 2020-12 JSON Schema（拆场文档、顺场表、演员 DOOD）、15 部门中英双语分类表（CA..EQ）、4 色顺场表（OSBS 与经典 MMS 双色板）、Cast DOOD 状态码、FDX_XML_LIMITS 安全硬限、50+ Final Draft/MMS 别名映射与零依赖运行时校验器。',
      },
      {
        label: '@screenplay-kit/core',
        text: '实现 .fdx / .fountain / 文本型 .pdf（两遍几何版面画像）/ .txt 确定性解析器（支持中英文场头、字距拆分场号恢复、OMITTED 剥离）、防 XXE 的 FDX XML 与 <TagData> 无损双向同步、好莱坞 1/8 页数引擎（55 行/页）、三策略 4 色顺场表与 12 小时倒休告警、Cast DOOD、Story Days、Shoot Report 及 Fountain ↔ FDX ↔ Courier 12pt PDF 互转。',
      },
      {
        label: '@screenplay-kit/cli 与 @screenplay-kit/mcp',
        text: '发布 screenplay-kit 命令行工具（parse / convert / eighths / schedule / dood / validate / info）与零 Token 消耗本地 stdio MCP Server（7 个确定性工具），完成 Official MCP Registry 官方注册（io.github.bozhouDev/screenplay-kit）并内置 Agent Skill（skills/screenplay-kit/SKILL.md）。',
      },
      {
        label: 'MIT 公开评测与双语 GEO 文档站',
        text: '纯 MIT 原创语料实测 100.00% 段落级精确匹配（442/442 段落、6 组往返夹具全通过）与 6/6 边界及安全专项核验，支持 --byo 自备本地语料评测；上线中英双语静态文档、纯 Markdown 镜像、llms.txt 与零上传浏览器本地校验台。',
      },
      {
        label: 'npm 正式包发布',
        text: '于 @screenplay-kit npm 组织正式发布 @screenplay-kit/schema@0.1.0、@screenplay-kit/core@0.1.0、@screenplay-kit/cli@0.1.0 与 @screenplay-kit/mcp@0.1.0。',
      },
    ],
  },
];

export function renderChangelogPage({ brand, lang }) {
  const isZh = lang === 'zh';
  const routeDir = isZh ? 'zh/changelog/' : 'en/changelog/';
  const prefix = rootPrefix(routeDir);
  const relAttr = brand.linkPolicy?.rel || 'noopener';
  const links = brand.links;
  const labels = brand.linkLabels[isZh ? 'zh' : 'en'];

  const title = isZh
    ? 'Screenplay Kit 更新日志（Changelog）— 版本发布与开源里程碑'
    : 'Screenplay Kit Changelog — Releases, npm Packages & OSBS Milestones';

  const description = isZh
    ? '追踪 screenplay-kit 开源套件的版本发布记录：@screenplay-kit/{schema,core,cli,mcp} npm 发版、OSBS v1.0 规范演进、MIT 评测基准与 Official MCP Registry 更新。'
    : 'Release history for screenplay-kit: @screenplay-kit/{schema,core,cli,mcp} npm releases, OSBS v1.0 schema milestones, reproducible MIT benchmarks, and Official MCP Registry updates.';

  const pageUrl = canonicalUrl(brand, isZh ? '/zh/changelog/' : '/en/changelog/');

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      description,
      inLanguage: isZh ? 'zh-CN' : 'en',
      url: pageUrl,
      ...(brand.jsonLdMaintainer ? { publisher: brand.jsonLdMaintainer } : {}),
      mainEntity: {
        '@type': 'ItemList',
        itemListOrder: 'https://schema.org/ItemListOrderDescending',
        numberOfItems: CHANGELOG_RELEASES.length,
        itemListElement: CHANGELOG_RELEASES.map((entry, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          name: isZh ? entry.titleZh : entry.titleEn,
          url: `${pageUrl}#${entry.id}`,
        })),
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: brand.project.displayName,
          item: canonicalUrl(brand, isZh ? '/zh/' : '/en/'),
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: isZh ? '更新日志' : 'Changelog',
          item: pageUrl,
        },
      ],
    },
  ];

  const entriesHtml = CHANGELOG_RELEASES.map((entry) => {
    const highlights = isZh ? entry.highlightsZh : entry.highlightsEn;
    return `<article class="card" id="${escapeHtml(entry.id)}" style="margin-bottom:1.25rem">
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.55rem;margin-bottom:0.65rem">
          <span class="pill">v${escapeHtml(entry.version)}</span>
          <span class="pill" style="background:var(--surface-muted);color:var(--ink)">${escapeHtml(isZh ? entry.categoryZh : entry.categoryEn)}</span>
          <time datetime="${escapeHtml(entry.date)}" class="mono" style="font-size:0.86rem;color:var(--ink-muted)">${escapeHtml(entry.date)}</time>
        </div>
        <h2 style="margin-top:0;font-size:1.35rem">${escapeHtml(isZh ? entry.titleZh : entry.titleEn)}</h2>
        <p>${escapeHtml(isZh ? entry.summaryZh : entry.summaryEn)}</p>
        <ul>
          ${highlights
            .map(
              (item) =>
                `<li><strong>${escapeHtml(item.label)}</strong>: ${escapeHtml(item.text)}</li>`
            )
            .join('\n          ')}
        </ul>
        <p style="margin-bottom:0;font-size:0.9rem">
          <a href="${escapeHtml(entry.tagUrl)}" rel="noopener">${isZh ? '查看 GitHub Release v' : 'View GitHub Release v'}${escapeHtml(entry.version)} →</a>
          · <a href="https://www.npmjs.com/org/screenplay-kit" rel="noopener">npm (@screenplay-kit)</a>
          · <a href="${prefix}${isZh ? 'zh' : 'en'}/benchmark/">${isZh ? 'MIT 公开评测基准' : 'MIT Benchmark'}</a>
        </p>
      </article>`;
  }).join('\n      ');

  const bodyHtml = `
  <section class="hero">
    <div class="container">
      <div class="hero-eyebrow">Keep a Changelog · SemVer · MIT Open Source</div>
      <h1>${isZh ? 'Screenplay Kit 更新日志（Changelog）' : 'Screenplay Kit Changelog'}</h1>
      <p class="hero-lead">${escapeHtml(description)}</p>
      <div class="hero-cta-row">
        <a class="btn btn-primary" href="${prefix}${isZh ? 'zh' : 'en'}/changelog.md">${isZh ? '纯 Markdown 更新日志 (.md)' : 'Raw Markdown (.md)'}</a>
        <a class="btn btn-secondary" href="${escapeHtml(brand.project.githubUrl)}/blob/main/CHANGELOG.md" rel="noopener">GitHub CHANGELOG.md</a>
        <a class="btn btn-secondary" href="${escapeHtml(brand.project.githubUrl)}/releases" rel="noopener">${isZh ? 'GitHub Releases' : 'GitHub Releases'}</a>
      </div>
    </div>
  </section>

  <main>
    <div class="container">
      <section class="section">
        ${entriesHtml}
      </section>

      <section class="section">
        <div class="callout">
          <strong>${isZh ? '相关平台更新日志（维护方）' : 'Maintainer Platform Changelog'}</strong>
          <p>${
            isZh
              ? `本页仅记录 <code>screenplay-kit</code> 开源确定性套件、OSBS v1.0 规范与 MCP Server 的版本更新。若需查看维护方平台的全剧本 15 部门 AI 拆解、E&O 清权辅助与剧组交付包更新，请访问 <a href="${escapeHtml(links.changelog)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.changelog)}</a> 或 <a href="${escapeHtml(links.home)}" rel="${escapeHtml(relAttr)}">${escapeHtml(brand.maintainer.name)}</a>。`
              : `This changelog tracks releases of the open-source <code>screenplay-kit</code> deterministic toolkit, OSBS v1.0 schema, and MCP server. For updates to full 15-department AI breakdown, E&O clearance clues, and crew delivery packs on the maintainer platform, see the <a href="${escapeHtml(links.changelog)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.changelog)}</a> on <a href="${escapeHtml(links.home)}" rel="${escapeHtml(relAttr)}">${escapeHtml(brand.maintainer.name)}</a>.`
          }</p>
        </div>
      </section>
    </div>
  </main>`;

  return renderLayout({
    brand,
    lang,
    routeDir,
    sectionKey: 'changelog',
    canonicalRoute: isZh ? '/zh/changelog/' : '/en/changelog/',
    enRoute: '/en/changelog/',
    zhRoute: '/zh/changelog/',
    title,
    description,
    jsonLd,
    bodyHtml,
  });
}

export function renderChangelogMarkdown({ brand, lang }) {
  const isZh = lang === 'zh';
  const links = brand.links;
  const pageUrl = canonicalUrl(brand, isZh ? '/zh/changelog/' : '/en/changelog/');

  const sections = CHANGELOG_RELEASES.map((entry) => {
    const highlights = isZh ? entry.highlightsZh : entry.highlightsEn;
    const bullets = highlights.map((h) => `- **${h.label}**: ${h.text}`).join('\n');
    return `## [${entry.version}] - ${entry.date}

${isZh ? entry.summaryZh : entry.summaryEn}

${bullets}

- GitHub Release: ${entry.tagUrl}
- npm Scope: https://www.npmjs.com/org/screenplay-kit`;
  }).join('\n\n');

  return `${isZh ? '# Screenplay Kit 更新日志（Changelog）' : '# Screenplay Kit Changelog'}

> Canonical URL: ${pageUrl}
> Repository: ${brand.project.githubUrl} (MIT)
> Source CHANGELOG.md: ${brand.project.githubUrl}/blob/main/CHANGELOG.md
> Maintainer Platform Changelog: ${links.changelog} (${brand.maintainer.name})

${sections}
`;
}
