import { canonicalUrl, escapeHtml, renderLayout, rootPrefix } from '../layout.mjs';

export function renderHomePage({ brand, lang, routeDir, bench }) {
  const isZh = lang === 'zh';
  const prefix = rootPrefix(routeDir);
  const relAttr = brand.linkPolicy?.rel || 'noopener';
  const links = brand.links;
  const labels = brand.linkLabels[isZh ? 'zh' : 'en'];

  const title = isZh
    ? 'Screenplay Kit — 开源确定性剧本解析、1/8 页计算、4 色顺场表与零 Token MCP 套件'
    : 'Screenplay Kit — Deterministic Screenplay Parser, 1/8th-Page Engine, Stripboard & MCP';

  const description = isZh
    ? 'MIT 开源影视前期制片 TypeScript 套件：支持中英文 .fdx/.fountain/.pdf 剧本解析、PDF↔FDX 互转、好莱坞 1/8 页计算、4 色顺场表、Cast DOOD 与零 Token MCP Server。'
    : 'MIT-licensed deterministic TypeScript toolkit for film pre-production: parse .fdx/.fountain/.pdf scripts (EN & CJK), convert PDF↔FDX, compute 1/8th pages, build 4-color stripboards & Cast DOOD, plus CLI & MCP server.';

  const benchHeadline = bench?.summaryLabel || (isZh ? '见公开评测基准' : 'See Public Benchmark');

  const faqs = isZh
    ? [
        {
          q: 'screenplay-kit 会调用大模型 API 或上传我的剧本吗？',
          a: '不会。screenplay-kit 100% 在本地确定性运行，不依赖任何 LLM API，也不上传任何剧本数据。即使在浏览器本地校验台中使用，所有解析与排期也完全在浏览器内存内完成。',
        },
        {
          q: '支持哪些电影与短剧剧本格式？',
          a: '支持 Final Draft (.fdx，含安全有界 XML 与 <TagData> 读写)、Fountain (.fountain)、文本型剧本 PDF (.pdf) 与纯文本 (.txt)，同时原生支持英文 INT./EXT. 与中文 内景/外景 场头。',
        },
        {
          q: '什么是开放剧本拆解规范（OSBS v1.0）？',
          a: 'OSBS v1.0 是一套中英双语、MIT 开源的影视前期 JSON Schema 规范，统一定义了 15 部门分类代码、4 色顺场表（含 Movie Magic 色板映射）、1/8 页折行计数与 Cast DOOD 状态码。',
        },
        {
          q: 'screenplay-kit 与 ScriptBreakdown.app 有什么区别？',
          a: 'screenplay-kit 是由 ScriptBreakdown.app 开源维护的确定性底层引擎、CLI、MCP Server 与开放标准；若剧组需要全剧本 15 部门 AI 深度拆解、对白误报审计、E&O 清权辅助或剧组级多表 Excel/PDF 交付包，可在 ScriptBreakdown.app 中直接基于同一 OSBS 标准继续工作。',
        },
      ]
    : [
        {
          q: 'Does screenplay-kit call any LLM API or upload scripts to a server?',
          a: 'No. screenplay-kit is 100% local and deterministic with zero AI API calls. Both the CLI/MCP server and the static browser Inspector run completely locally without transmitting screenplay text.',
        },
        {
          q: 'Which screenplay formats and languages are supported?',
          a: 'It parses Final Draft (.fdx with XXE-hardened XML and <TagData> round-trip), Fountain (.fountain), text-based screenplay PDF (.pdf), and plain text (.txt), supporting both English (INT./EXT.) and Chinese (内景/外景) scene headings.',
        },
        {
          q: 'What is the Open Script Breakdown Standard (OSBS v1.0)?',
          a: 'OSBS v1.0 is an MIT-licensed JSON Schema specification defining a canonical 15-department breakdown taxonomy, 4-color Hollywood stripboard colors (including Movie Magic Scheduling equivalents), 1/8th-page calculation rules, and Cast Day-Out-of-Days (DOOD) codes.',
        },
        {
          q: 'How does screenplay-kit relate to ScriptBreakdown.app?',
          a: 'ScriptBreakdown.app maintains screenplay-kit as its open-source deterministic core and OSBS v1.0 reference implementation. screenplay-kit handles parsing, format conversion, 1/8th-page math, stripboard scheduling, and DOOD locally; ScriptBreakdown.app builds full 15-department AI tagging, E&O clearance clues, and crew Excel/PDF packs on top of the same open schema.',
        },
      ];

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareSourceCode',
      name: brand.project.name,
      alternateName: brand.project.displayName,
      description: brand.project[isZh ? 'zh' : 'en'].description,
      version: brand.project.version,
      license: 'https://opensource.org/licenses/MIT',
      codeRepository: brand.project.githubUrl,
      programmingLanguage: ['TypeScript', 'JavaScript'],
      runtimePlatform: 'Node.js >= 20',
      url: canonicalUrl(brand, isZh ? '/zh/' : '/en/'),
      ...(brand.jsonLdMaintainer ? { maintainer: brand.jsonLdMaintainer } : {}),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faqs.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: { '@type': 'Answer', text: item.a },
      })),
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
      ],
    },
  ];

  const comparisonHtml = brand.placements?.comparisonTable
    ? `<section class="section">
        <h2>${isZh ? '客观能力对比：开源确定性引擎 vs 常见解析库 vs 全流程 AI 平台' : 'Objective Capability Comparison'}</h2>
        <p class="section-intro">${
          isZh
            ? '清晰区分确定性开源工具与全流程 AI 制片平台的职责边界，方便开发者与剧组按需选型。'
            : 'Clear architectural separation between deterministic open-source tooling, legacy parsers, and full AI production suites.'
        }</p>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>${isZh ? '能力维度' : 'Capability'}</th>
                <th><code>screenplay-kit</code> (MIT)</th>
                <th>${isZh ? '常见开源解析库' : 'Typical OSS Parsers'}</th>
                <th><a href="${escapeHtml(links.home)}" rel="${escapeHtml(relAttr)}">${escapeHtml(brand.maintainer.name)}</a></th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>${isZh ? '.fdx / .fountain / .pdf / .txt 多格式解析' : '.fdx / .fountain / .pdf / .txt parsing'}</td>
                <td>${isZh ? '完整支持（中英场头）' : 'Full (EN + CJK headers)'}</td>
                <td>${isZh ? '多为单一格式（仅 Fountain 或 FDX）' : 'Single-format (often Fountain only)'}</td>
                <td>${isZh ? '完整支持（同源确定性内核）' : 'Full (same deterministic core)'}</td>
              </tr>
              <tr>
                <td>${isZh ? '安全有界 FDX XML 与 <TagData> 读写' : 'XXE-hardened FDX XML & <TagData>'}</td>
                <td>${isZh ? '支持（深度/节点硬限）' : 'Yes (bounded depth & nodes)'}</td>
                <td>${isZh ? '极少支持' : 'Rare'}</td>
                <td>${isZh ? '支持' : 'Yes'}</td>
              </tr>
              <tr>
                <td>${isZh ? '好莱坞 1/8 页数与时长估算' : 'Hollywood 1/8th-page & runtime math'}</td>
                <td>${isZh ? '支持（OSBS v1.0）' : 'Yes (OSBS v1.0)'}</td>
                <td>${isZh ? '极少支持' : 'Rare'}</td>
                <td><a href="${escapeHtml(links.methodology)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.methodology)}</a></td>
              </tr>
              <tr>
                <td>${isZh ? '4 色顺场表三策略排期 + 演员 DOOD' : '4-color Stripboard (3 strategies) + Cast DOOD'}</td>
                <td>${isZh ? '支持（本地 CLI / SDK / 校验台）' : 'Yes (CLI / SDK / Local Inspector)'}</td>
                <td>${isZh ? '不支持' : 'No'}</td>
                <td><a href="${escapeHtml(links.shootingSchedule)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.shootingSchedule)}</a></td>
              </tr>
              <tr>
                <td>${isZh ? 'CLI 与零 Token 消耗 MCP Server' : 'CLI + Zero-Token MCP Server'}</td>
                <td><code>@screenplay-kit/cli</code> &amp; <code>/mcp</code></td>
                <td>${isZh ? '极少支持' : 'Rare'}</td>
                <td>${isZh ? '开源配套工具' : 'Maintained OSS companion'}</td>
              </tr>
              <tr>
                <td>${isZh ? '全剧本 15 部门 AI 深度拆解与对白误报审计' : 'Full 15-department AI breakdown & dialogue audit'}</td>
                <td>${isZh ? '不含（坚持零 AI 确定性）' : 'Not included (deterministic only)'}</td>
                <td>${isZh ? '不支持' : 'No'}</td>
                <td><a href="${escapeHtml(links.breakdownSheet)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.breakdownSheet)}</a></td>
              </tr>
              <tr>
                <td>${isZh ? 'E&O 清权辅助与剧组级多表 Excel / 审批 PDF 交付包' : 'E&O clearance clues & crew Excel/PDF packs'}</td>
                <td>${isZh ? '不含' : 'Not included'}</td>
                <td>${isZh ? '不支持' : 'No'}</td>
                <td><a href="${escapeHtml(links.sampleBreakdown)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.sampleBreakdown)}</a></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>`
    : '';

  const bodyHtml = `
  <section class="hero">
    <div class="container">
      <div class="hero-eyebrow">MIT Open Source · OSBS v${escapeHtml(brand.project.specVersion)} · Zero LLM Cost</div>
      <h1>${
        isZh
          ? '确定性剧本解析、1/8 页计算、4 色顺场表与零 Token MCP 套件'
          : 'Deterministic Screenplay Parser, 1/8th-Page Engine, Stripboard & Zero-Token MCP'
      }</h1>
      <p class="hero-lead">${escapeHtml(brand.project[isZh ? 'zh' : 'en'].description)}</p>
      <div class="hero-cta-row">
        <a class="btn btn-primary" href="${prefix}${isZh ? 'zh' : 'en'}/inspector/">${isZh ? '打开浏览器本地校验台' : 'Open Local Inspector'}</a>
        <a class="btn btn-secondary" href="${prefix}${isZh ? 'zh' : 'en'}/spec/">${isZh ? '阅读 OSBS v1.0 开放规范' : 'Read OSBS v1.0 Spec'}</a>
        <a class="btn btn-secondary" href="${prefix}${isZh ? 'zh' : 'en'}/mcp/">${isZh ? '接入 CLI / MCP Server' : 'Setup CLI & MCP'}</a>
      </div>
      <div class="strip-ribbon" aria-label="${isZh ? '4 色顺场表图例' : '4-color Hollywood stripboard legend'}">
        <div class="strip-chip int-day"><span>INT / DAY</span><span>#EDEDE8</span></div>
        <div class="strip-chip ext-day"><span>EXT / DAY</span><span>#F3DC6B</span></div>
        <div class="strip-chip int-night"><span>INT / NIGHT</span><span>#86A8F0</span></div>
        <div class="strip-chip ext-night"><span>EXT / NIGHT</span><span>#74CF9C</span></div>
      </div>
    </div>
  </section>

  <main>
    <div class="container">
      <section class="section">
        <div class="grid-4">
          <div class="stat-card">
            <div class="stat-label">${isZh ? '输入格式' : 'Formats'}</div>
            <div class="stat-value">4</div>
            <div class="stat-sub">.fdx · .fountain · .pdf · .txt</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">${isZh ? '开放规范' : 'Open Standard'}</div>
            <div class="stat-value">OSBS v${escapeHtml(brand.project.specVersion)}</div>
            <div class="stat-sub">${isZh ? '15 部门 · 4 色顺场 · DOOD' : '15 Depts · 4-Color · DOOD'}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">${isZh ? '公开评测基准' : 'Public Benchmark'}</div>
            <div class="stat-value">${escapeHtml(benchHeadline)}</div>
            <div class="stat-sub"><a href="${prefix}${isZh ? 'zh' : 'en'}/benchmark/">${isZh ? '查看可复现报告 →' : 'View reproducible report →'}</a></div>
          </div>
          <div class="stat-card">
            <div class="stat-label">${isZh ? 'AI Token 成本' : 'AI Token Cost'}</div>
            <div class="stat-value">$0</div>
            <div class="stat-sub">${isZh ? '100% 本地确定性运行' : '100% local deterministic'}</div>
          </div>
        </div>
      </section>

      <section class="section">
        <h2>${isZh ? '四大核心包架构（Monorepo）' : 'Four Modular Packages (TypeScript Monorepo)'}</h2>
        <div class="grid-2">
          <article class="card">
            <h3><code>@screenplay-kit/schema</code></h3>
            <p>${
              isZh
                ? '开放剧本拆解规范（OSBS v1.0）JSON Schema（Draft 2020-12）、15 部门双语分类表、4 色顺场表与 MMS 色值、DOOD 状态码、FDX <TagData> 映射与零依赖运行时校验器。'
                : 'Open Script Breakdown Standard (OSBS v1.0) JSON Schemas (Draft 2020-12), 15-department bilingual taxonomy, 4-color stripboard & MMS codes, Cast DOOD states, FDX <TagData> mappings, and runtime validators.'
            }</p>
          </article>
          <article class="card">
            <h3><code>@screenplay-kit/core</code></h3>
            <p>${
              isZh
                ? '多格式确定性解析器（含中英场头、PDF 几何版面画像、字距拆分场号恢复）、XXE 防护 FDX XML 读写、好莱坞 1/8 页数引擎、三策略顺场表排期、DOOD 与 Fountain↔FDX↔Courier 12pt PDF 互转。'
                : 'Multi-format deterministic parser (EN/CJK headers, two-pass PDF geometry profiling, split scene-number recovery), XXE-hardened FDX XML, Hollywood 1/8th-page engine, 3-strategy stripboard scheduler, Cast DOOD, and Fountain↔FDX↔Courier 12pt PDF converters.'
            }</p>
          </article>
          <article class="card">
            <h3><code>@screenplay-kit/cli</code></h3>
            <p>${
              isZh
                ? '命令行工具（parse / convert / eighths / schedule / dood / validate / info），支持 JSON、防公式注入 CSV 与表格输出，方便集成到剧组脚本与 CI 流水线。'
                : 'Command-line toolkit (parse, convert, eighths, schedule, dood, validate, info) with JSON, formula-safe CSV, and table outputs for production pipelines and film-school workflows.'
            }</p>
          </article>
          <article class="card">
            <h3><code>@screenplay-kit/mcp</code></h3>
            <p>${
              isZh
                ? '面向 Claude Desktop、Claude Code、Cursor 与 Codex 的 stdio MCP Server：无需把百页 XML 塞进上下文，零 Token 消耗即可精准解析剧本、算 1/8 页与排顺场表。'
                : 'Zero-token stdio MCP server for Claude Desktop, Claude Code, Cursor, and Codex. Offload screenplay parsing, 1/8th-page math, stripboard optimization, and DOOD to deterministic local tools.'
            }</p>
          </article>
        </div>
      </section>

      <section class="section">
        <h2>${isZh ? '30 秒快速开始' : '30-Second Quickstart'}</h2>
        <pre><code># 1. Inspect scenes, 1/8th pages, 4-color stripboard, or Cast DOOD via CLI
npx -y @screenplay-kit/cli eighths screenplay.fdx
npx -y @screenplay-kit/cli schedule screenplay.fdx --strategy fewest_moves
npx -y @screenplay-kit/cli dood screenplay.fdx --format csv

# 2. Convert formats locally (Fountain ↔ FDX ↔ Courier 12pt PDF)
npx -y @screenplay-kit/cli convert screenplay.pdf --to fdx

# 3. Attach the zero-token MCP server to Claude Code / Cursor / Codex
npx -y @screenplay-kit/mcp</code></pre>
        <p>${
          isZh
            ? `需要无需安装的网页端格式转换参考，可查看维护方工具：<a href="${escapeHtml(links.pdfToFdx)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.pdfToFdx)}</a> 与 <a href="${escapeHtml(links.fdxToPdf)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.fdxToPdf)}</a>。`
            : `Need a zero-install hosted format converter reference? See the maintainer's <a href="${escapeHtml(links.pdfToFdx)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.pdfToFdx)}</a> and <a href="${escapeHtml(links.fdxToPdf)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.fdxToPdf)}</a>.`
        }</p>
      </section>

      ${comparisonHtml}

      <section class="section">
        <h2>${isZh ? '常见问题（FAQ）' : 'Frequently Asked Questions'}</h2>
        <div class="faq-list">
          ${faqs
            .map(
              (item) => `<article class="faq-item">
            <h3>${escapeHtml(item.q)}</h3>
            <p>${escapeHtml(item.a)}</p>
          </article>`
            )
            .join('\n          ')}
        </div>
      </section>
    </div>
  </main>`;

  return renderLayout({
    brand,
    lang,
    routeDir,
    sectionKey: 'home',
    canonicalRoute: isZh ? '/zh/' : '/en/',
    enRoute: '/en/',
    zhRoute: '/zh/',
    title,
    description,
    jsonLd,
    bodyHtml,
  });
}
