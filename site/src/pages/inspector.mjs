import { canonicalUrl, escapeHtml, renderLayout, rootPrefix } from '../layout.mjs';

export function renderInspectorPage({ brand, lang, presets }) {
  const isZh = lang === 'zh';
  const routeDir = isZh ? 'zh/inspector/' : 'en/inspector/';
  const prefix = rootPrefix(routeDir);
  const relAttr = brand.linkPolicy?.rel || 'noopener';
  const links = brand.links;
  const labels = brand.linkLabels[isZh ? 'zh' : 'en'];

  const title = isZh
    ? '浏览器本地剧本校验台 — 1/8 页数计算、4 色顺场表、Cast DOOD 与 OSBS v1.0 AST'
    : 'Local Browser Screenplay Inspector — 1/8th-Page Calculator, 4-Color Stripboard & Cast DOOD';

  const description = isZh
    ? '100% 浏览器本地运行的开源剧本校验台（零上传、零 AI 成本）：粘贴 Fountain、纯文本或 .fdx 剧本，实时查看场次 AST、1/8 页数、4 色顺场表三策略排期与演员 DOOD。'
    : '100% browser-local deterministic screenplay inspector (zero uploads, zero AI cost): paste Fountain, text, or .fdx XML to inspect OSBS v1.0 scene AST, 1/8th-page counts, 4-color stripboards, and Cast DOOD.';

  const faqs = isZh
    ? [
        {
          q: '粘贴的剧本会被上传到服务器吗？',
          a: '完全不会。本校验台是纯静态 HTML + JavaScript 页面，所有解析、1/8 页折行计算、4 色顺场排期、DOOD 矩阵与 CSV/JSON 导出均在您的浏览器本地内存中完成，断网也可运行。',
        },
        {
          q: '支持哪些剧本输入格式？',
          a: '支持直接粘贴或本地选择 .fountain、.txt（英文 INT./EXT. 与中文 内景/外景 场头）以及 .fdx（Final Draft XML，含 XXE 安全拦截）。如需解析二进制文本型 PDF，可使用本地 CLI（npx @screenplay-kit/cli parse script.pdf）或访问维护方 PDF 转 FDX 工具。',
        },
      ]
    : [
        {
          q: 'Is my screenplay uploaded to any server?',
          a: 'Never. This inspector is pure static HTML and client-side JavaScript. Every calculation—scene parsing, 1/8th-page math, stripboard scheduling, DOOD matrix, and JSON/CSV export—runs locally inside your browser tab.',
        },
        {
          q: 'Which formats work in the browser inspector vs. the CLI?',
          a: 'The browser inspector supports Fountain (.fountain), plain text (.txt in English or Chinese), and Final Draft XML (.fdx with DOCTYPE/XXE blocking). For text-based screenplay PDFs, use the local CLI (npx @screenplay-kit/cli parse script.pdf) or the hosted PDF to FDX tool.',
        },
      ];

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: isZh ? 'Screenplay Kit 浏览器本地剧本校验台' : 'Screenplay Kit Local Browser Inspector',
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'Any (Browser-local static app)',
      isAccessibleForFree: true,
      description,
      url: canonicalUrl(brand, isZh ? '/zh/inspector/' : '/en/inspector/'),
      ...(brand.jsonLdMaintainer ? { creator: brand.jsonLdMaintainer } : {}),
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
        { '@type': 'ListItem', position: 1, name: brand.project.displayName, item: canonicalUrl(brand, isZh ? '/zh/' : '/en/') },
        { '@type': 'ListItem', position: 2, name: isZh ? '本地校验台' : 'Local Inspector', item: canonicalUrl(brand, isZh ? '/zh/inspector/' : '/en/inspector/') },
      ],
    },
  ];

  const serializedPresets = JSON.stringify(presets).replace(/</g, '\\u003c');

  const bodyHtml = `
  <section class="hero" style="padding:2.2rem 0 1.9rem">
    <div class="container">
      <div class="hero-eyebrow">100% Client-Side · Zero Uploads · MIT Open Source</div>
      <h1>${isZh ? '浏览器本地剧本校验台（AST · 1/8 页 · 4 色顺场表 · DOOD）' : 'Browser-Local Screenplay Inspector (AST · 1/8th-Page · Stripboard · DOOD)'}</h1>
      <p class="hero-lead">${escapeHtml(description)}</p>
    </div>
  </section>

  <main>
    <div class="container">
      <section class="section" id="inspector-app" data-lang="${isZh ? 'zh' : 'en'}">
        <div id="inspector-stats" class="grid-4" style="margin-bottom:1.15rem">
          <div class="stat-card"><div class="stat-label">${isZh ? '场次数' : 'Scenes'}</div><div class="stat-value">6</div><div class="stat-sub">Night Pursuit (MIT)</div></div>
          <div class="stat-card"><div class="stat-label">${isZh ? '1/8 页标准' : '1/8th-Page Spec'}</div><div class="stat-value">55 ln/pg</div><div class="stat-sub">Courier 12pt Reflow</div></div>
          <div class="stat-card"><div class="stat-label">${isZh ? '排期策略' : 'Strategies'}</div><div class="stat-value">3</div><div class="stat-sub">Moves · Cast · Daylight</div></div>
          <div class="stat-card"><div class="stat-label">${isZh ? '隐私模式' : 'Privacy'}</div><div class="stat-value">Local</div><div class="stat-sub">${isZh ? '零网络传输' : 'Zero network upload'}</div></div>
        </div>

        <div class="inspector-shell">
          <div class="inspector-pane">
            <div class="inspector-toolbar">
              <label for="preset-select" style="font-size:0.84rem;font-weight:700">${isZh ? '示例剧本：' : 'Preset:'}</label>
              <select id="preset-select" class="inspector-select">
                <option value="night-pursuit">${isZh ? 'Night Pursuit（原创英文 6 场短片）' : 'Night Pursuit (Original EN 6-Scene Short)'}</option>
                <option value="zh-short-drama">${isZh ? '午夜充电桩（原创中文 5 场短剧）' : 'Midnight Charger / 午夜充电桩 (Original ZH 5-Scene Drama)'}</option>
                <option value="edge-cases">${isZh ? '边界测试（1A / FB3C / A12 / OMITTED）' : 'Edge Cases (1A / FB3C / A12 / OMITTED)'}</option>
              </select>
              <label class="btn btn-light" style="padding:0.36rem 0.7rem;font-size:0.82rem">
                ${isZh ? '打开本地文件' : 'Open Local File'}
                <input id="file-input" type="file" accept=".fountain,.txt,.fdx,.xml" hidden>
              </label>
            </div>
            <textarea id="script-input" class="inspector-textarea" spellcheck="false" aria-label="${isZh ? '剧本输入框' : 'Screenplay source input'}"></textarea>
            <div class="inspector-toolbar" style="margin-top:0.75rem;margin-bottom:0;justify-content:space-between">
              <div style="display:flex;align-items:center;gap:0.45rem">
                <label for="strategy-select" style="font-size:0.84rem;font-weight:700">${isZh ? '排期策略：' : 'Strategy:'}</label>
                <select id="strategy-select" class="inspector-select">
                  <option value="fewest_moves">fewest_moves (${isZh ? '最少转场' : 'Fewest Moves'})</option>
                  <option value="cast_friendly">cast_friendly (${isZh ? '演员省档期' : 'Cast Friendly'})</option>
                  <option value="daylight_first">daylight_first (${isZh ? '日夜分块' : 'Daylight First'})</option>
                </select>
              </div>
              <div style="display:flex;gap:0.45rem">
                <button id="btn-download-csv" type="button" class="btn btn-light" style="padding:0.38rem 0.72rem;font-size:0.82rem">${isZh ? '导出 CSV' : 'Export CSV'}</button>
                <button id="btn-download-json" type="button" class="btn btn-light" style="padding:0.38rem 0.72rem;font-size:0.82rem">${isZh ? '导出 OSBS JSON' : 'Export OSBS JSON'}</button>
              </div>
            </div>
          </div>

          <div class="inspector-pane">
            <div class="tab-bar" role="tablist">
              <button type="button" class="tab-btn active" data-tab="scenes">${isZh ? '场次与 1/8 页' : 'Scenes & 1/8ths'}</button>
              <button type="button" class="tab-btn" data-tab="stripboard">${isZh ? '4 色顺场表' : '4-Color Stripboard'}</button>
              <button type="button" class="tab-btn" data-tab="dood">${isZh ? '演员 DOOD' : 'Cast DOOD'}</button>
              <button type="button" class="tab-btn" data-tab="json">OSBS v1.0 JSON</button>
            </div>
            <div id="inspector-output">
              <noscript>
                <p>${
                  isZh
                    ? '请启用 JavaScript 以使用实时交互校验台，或通过 CLI 在终端运行 npx @screenplay-kit/cli eighths screenplay.fdx。'
                    : 'Enable JavaScript for interactive browser inspection, or run npx @screenplay-kit/cli eighths screenplay.fdx in your terminal.'
                }</p>
              </noscript>
            </div>
          </div>
        </div>
      </section>

      <section class="section">
        <h2>${isZh ? '本校验台如何工作（静态预渲染说明）' : 'How This Local Inspector Works'}</h2>
        <div class="grid-3">
          <article class="card">
            <h3>${isZh ? '1. 多语言场头解析' : '1. Bilingual Slugline Parsing'}</h3>
            <p>${
              isZh
                ? '确定性识别英文 INT./EXT./INT./EXT. 与中文 内景/外景/内外景 场头、生产场号（1A/10A）、PDF 字距拆分场号（1 0 INT.）以及自动剥离 OMITTED 废场。'
                : 'Deterministically parses English INT./EXT. and Chinese 内景/外景 sluglines, production numbers (1A/10A), split PDF scene numbers (1 0 INT.), and strips OMITTED scenes.'
            }</p>
          </article>
          <article class="card">
            <h3>${isZh ? '2. 4 色顺场与 12h 倒休告警' : '2. 4-Color Strips & Turnaround Alerts'}</h3>
            <p>${
              isZh
                ? '按 OSBS v1.0 标准将每场映射至 4 色条，并提供最少转场、演员省档期、日夜分块 3 种 1st AD 策略，自动检测夜戏紧接次日日戏的 12 小时倒休冲突。'
                : 'Maps every scene to OSBS v1.0 strip colors, runs 3 deterministic 1st AD strategies, and flags night-to-day 12-hour turnaround conflicts automatically.'
            }</p>
          </article>
          <article class="card">
            <h3>${isZh ? '3. 需要完整 AI 15 部门拆解？' : '3. Need Full 15-Dept AI Breakdown?'}</h3>
            <p>${
              isZh
                ? `本工具仅做确定性结构校验。如需全剧本 15 部门 AI 自动标注、对白误报审计与剧组级多表 Excel/PDF 交付包，请使用维护方平台 <a href="${escapeHtml(links.home)}" rel="${escapeHtml(relAttr)}">${escapeHtml(brand.maintainer.name)}</a> 或查看 <a href="${escapeHtml(links.sampleBreakdown)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.sampleBreakdown)}</a>。`
                : `This inspector runs pure deterministic rules only. For full 15-department AI element tagging, excluded-dialogue audits, and multi-sheet crew Excel/PDF delivery packs, see <a href="${escapeHtml(links.home)}" rel="${escapeHtml(relAttr)}">${escapeHtml(brand.maintainer.name)}</a> or <a href="${escapeHtml(links.sampleBreakdown)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.sampleBreakdown)}</a>.`
            }</p>
          </article>
        </div>
      </section>

      <section class="section">
        <h2>${isZh ? '常见问题' : 'Inspector FAQ'}</h2>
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

  const extraScripts = `<script id="inspector-presets" type="application/json">${serializedPresets}</script>
  <script src="${prefix}assets/inspector.js" defer></script>`;

  return renderLayout({
    brand,
    lang,
    routeDir,
    sectionKey: 'inspector',
    canonicalRoute: isZh ? '/zh/inspector/' : '/en/inspector/',
    enRoute: '/en/inspector/',
    zhRoute: '/zh/inspector/',
    title,
    description,
    jsonLd,
    bodyHtml,
    extraScripts,
  });
}
