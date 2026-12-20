/**
 * Shared semantic HTML layout, SEO/hreflang head tags, JSON-LD renderer,
 * and brand-config-driven Graphite Desk header & footer.
 */

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function serializeJsonLd(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}

/**
 * Computes relative path prefix from a route directory (e.g. '' for '/', 'en/' for '/en/', 'en/spec/' for '/en/spec/')
 * to the site root so built HTML works cleanly on both GitHub Pages subpaths (/screenplay-kit/)
 * and Cloudflare Pages / local root (/).
 */
export function rootPrefix(routeDir) {
  if (!routeDir || routeDir === '/') return './';
  const depth = routeDir.replace(/^\/|\/$/g, '').split('/').filter(Boolean).length;
  return '../'.repeat(depth);
}

export function canonicalUrl(brand, routePath) {
  const base = brand.project.docsUrl.replace(/\/+$/, '');
  if (!routePath || routePath === '/') return `${base}/`;
  const normalized = routePath.startsWith('/') ? routePath : `/${routePath}`;
  return `${base}${normalized}`;
}

export function renderLayout({
  brand,
  lang,
  routeDir,
  sectionKey, // 'home' | 'spec' | 'benchmark' | 'mcp' | 'inspector' | 'changelog'
  canonicalRoute,
  enRoute,
  zhRoute,
  title,
  description,
  jsonLd = [],
  bodyHtml,
  extraScripts = '',
}) {
  const isZh = lang === 'zh';
  const prefix = rootPrefix(routeDir);
  const canon = canonicalUrl(brand, canonicalRoute);
  const enHref = canonicalUrl(brand, enRoute);
  const zhHref = canonicalUrl(brand, zhRoute);
  const relAttr = brand.linkPolicy?.rel || 'noopener';
  const links = brand.links;
  const labels = brand.linkLabels[isZh ? 'zh' : 'en'];

  const navItems = [
    { key: 'home', href: `${prefix}${isZh ? 'zh' : 'en'}/`, label: isZh ? '概览' : 'Overview' },
    { key: 'spec', href: `${prefix}${isZh ? 'zh' : 'en'}/spec/`, label: isZh ? 'OSBS v1.0 规范' : 'OSBS v1.0 Spec' },
    { key: 'benchmark', href: `${prefix}${isZh ? 'zh' : 'en'}/benchmark/`, label: isZh ? '公开评测' : 'Benchmark' },
    { key: 'mcp', href: `${prefix}${isZh ? 'zh' : 'en'}/mcp/`, label: isZh ? 'CLI 与 MCP' : 'CLI & MCP' },
    { key: 'inspector', href: `${prefix}${isZh ? 'zh' : 'en'}/inspector/`, label: isZh ? '本地校验台' : 'Local Inspector' },
    { key: 'changelog', href: `${prefix}${isZh ? 'zh' : 'en'}/changelog/`, label: isZh ? '更新日志' : 'Changelog' },
  ];

  const altLangHref = isZh
    ? `${prefix}${enRoute.replace(/^\//, '')}`
    : `${prefix}${zhRoute.replace(/^\//, '')}`;
  const altLangLabel = isZh ? 'English' : '中文';

  const jsonLdScripts = jsonLd
    .map((block) => `<script type="application/ld+json">${serializeJsonLd(block)}</script>`)
    .join('\n  ');

  const headerMaintainerHtml = brand.placements?.docsHeader
    ? `<a class="header-pill" href="${escapeHtml(links.home)}" rel="${escapeHtml(relAttr)}">${escapeHtml(brand.maintainer.name)}</a>`
    : '';

  const extraBacklinks = brand.activeExtraBacklinks?.[isZh ? 'zh' : 'en'] || [];
  const extraBacklinksHtml = extraBacklinks.length
    ? extraBacklinks
        .map(
          (item) =>
            `<li><a href="${escapeHtml(item.url)}" rel="${escapeHtml(item.rel || relAttr)}">${escapeHtml(item.label?.[isZh ? 'zh' : 'en'] || item.name)}</a></li>`
        )
        .join('')
    : '';

  const footerMaintainerCol = brand.placements?.docsFooter
    ? `<div>
        <h4>${isZh ? '维护方与参考' : 'Maintainer &amp; Ecosystem'}</h4>
        <ul>
          <li><a href="${escapeHtml(links.home)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.home)}</a></li>
          <li><a href="${escapeHtml(links.methodology)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.methodology)}</a></li>
          <li><a href="${escapeHtml(links.changelog)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.changelog)}</a></li>
          ${extraBacklinksHtml}
        </ul>
      </div>`
    : '';

  return `<!doctype html>
<html lang="${isZh ? 'zh-CN' : 'en'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="${escapeHtml(canon)}">
  <link rel="alternate" hreflang="en" href="${escapeHtml(enHref)}">
  <link rel="alternate" hreflang="zh" href="${escapeHtml(zhHref)}">
  <link rel="alternate" hreflang="x-default" href="${escapeHtml(enHref)}">
  <meta property="og:type" content="${sectionKey === 'home' ? 'website' : 'article'}">
  <meta property="og:site_name" content="${escapeHtml(brand.project.displayName)}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(canon)}">
  <meta property="og:locale" content="${isZh ? 'zh_CN' : 'en_US'}">
  <meta property="og:locale:alternate" content="${isZh ? 'en_US' : 'zh_CN'}">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <link rel="stylesheet" href="${prefix}assets/styles.css">
  ${jsonLdScripts}
</head>
<body>
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand-mark" href="${prefix}${isZh ? 'zh' : 'en'}/">
        <span class="slate-icon" aria-hidden="true"><span></span><span></span><span></span><span></span></span>
        <span>${escapeHtml(brand.project.name)}</span>
        <span class="brand-badge">OSBS v${escapeHtml(brand.project.specVersion)}</span>
      </a>
      <nav class="site-nav" aria-label="${isZh ? '主导航' : 'Primary navigation'}">
        ${navItems
          .map(
            (item) =>
              `<a href="${item.href}"${item.key === sectionKey ? ' class="active" aria-current="page"' : ''}>${escapeHtml(item.label)}</a>`
          )
          .join('\n        ')}
        <a href="${escapeHtml(brand.project.githubUrl)}" rel="noopener">GitHub</a>
      </nav>
      <div class="header-actions">
        <a class="lang-switch" href="${altLangHref}" hreflang="${isZh ? 'en' : 'zh'}">${altLangLabel}</a>
        ${headerMaintainerHtml}
      </div>
    </div>
  </header>

  ${bodyHtml}

  <footer class="site-footer">
    <div class="container">
      <div class="footer-grid">
        <div>
          <h4>${escapeHtml(brand.project.name)}</h4>
          <p style="margin:0 0 0.7rem">${escapeHtml(brand.project[isZh ? 'zh' : 'en'].tagline)}</p>
          <p style="margin:0;font-size:0.82rem">${escapeHtml(brand.maintainer[isZh ? 'zh' : 'en'].attributionShort)} · MIT License</p>
        </div>
        <div>
          <h4>${isZh ? '文档与工具' : 'Documentation'}</h4>
          <ul>
            <li><a href="${prefix}${isZh ? 'zh' : 'en'}/">${isZh ? '项目概览' : 'Overview'}</a></li>
            <li><a href="${prefix}${isZh ? 'zh' : 'en'}/spec/">${isZh ? 'OSBS v1.0 开放规范' : 'OSBS v1.0 Open Spec'}</a></li>
            <li><a href="${prefix}${isZh ? 'zh' : 'en'}/benchmark/">${isZh ? '公开评测基准' : 'Public Benchmark'}</a></li>
            <li><a href="${prefix}${isZh ? 'zh' : 'en'}/mcp/">${isZh ? 'CLI 与 MCP Server' : 'CLI &amp; MCP Server'}</a></li>
            <li><a href="${prefix}${isZh ? 'zh' : 'en'}/inspector/">${isZh ? '浏览器本地校验台' : 'Local Browser Inspector'}</a></li>
            <li><a href="${prefix}${isZh ? 'zh' : 'en'}/changelog/">${isZh ? '更新日志（Changelog）' : 'Changelog'}</a></li>
          </ul>
        </div>
        <div>
          <h4>${isZh ? '规范文件与 GEO 入口' : 'Schemas &amp; Machine Index'}</h4>
          <ul>
            <li><a href="${prefix}schemas/breakdown-document.schema.json">breakdown-document.schema.json</a></li>
            <li><a href="${prefix}schemas/stripboard.schema.json">stripboard.schema.json</a></li>
            <li><a href="${prefix}schemas/dood.schema.json">dood.schema.json</a></li>
            <li><a href="${prefix}llms.txt">llms.txt</a> · <a href="${prefix}llms-full.txt">llms-full.txt</a></li>
            <li><a href="${prefix}${isZh ? 'zh' : 'en'}/spec.md">spec.md</a> · <a href="${prefix}${isZh ? 'zh' : 'en'}/benchmark.md">benchmark.md</a> · <a href="${prefix}${isZh ? 'zh' : 'en'}/mcp.md">mcp.md</a> · <a href="${prefix}${isZh ? 'zh' : 'en'}/changelog.md">changelog.md</a></li>
          </ul>
        </div>
        ${footerMaintainerCol}
      </div>
      <div class="footer-bottom">
        <span>© ${new Date().getUTCFullYear()} ${escapeHtml(brand.project.displayName)} contributors · ${escapeHtml(brand.project.license)} License · v${escapeHtml(brand.project.version)}</span>
        <span>
          <a href="${prefix}en/">English</a> · <a href="${prefix}zh/">中文</a> ·
          <a href="${escapeHtml(brand.project.githubUrl)}" rel="noopener">GitHub</a> ·
          <a href="${prefix}sitemap.xml">Sitemap</a>
        </span>
      </div>
    </div>
  </footer>
  ${extraScripts}
</body>
</html>
`;
}
