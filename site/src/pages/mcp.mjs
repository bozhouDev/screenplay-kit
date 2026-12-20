import { canonicalUrl, escapeHtml, renderLayout, rootPrefix } from '../layout.mjs';

export function renderMcpPage({ brand, lang, cliMcp }) {
  const isZh = lang === 'zh';
  const routeDir = isZh ? 'zh/mcp/' : 'en/mcp/';
  const prefix = rootPrefix(routeDir);
  const relAttr = brand.linkPolicy?.rel || 'noopener';
  const links = brand.links;
  const labels = brand.linkLabels[isZh ? 'zh' : 'en'];

  const title = isZh
    ? 'Screenplay Kit CLI 与零 Token 消耗 MCP Server 接入指南（Claude / Cursor / Codex）'
    : 'Screenplay Kit CLI & Zero-Token MCP Server Guide (Claude, Cursor & Codex)';

  const description = isZh
    ? '通过 npx -y @screenplay-kit/mcp 为 Claude Desktop、Claude Code、Cursor 与 Codex 接入 100% 本地、零 Token 消耗的电影剧本解析、1/8 页计算、4 色顺场表与 DOOD MCP 工具。'
    : 'Connect @screenplay-kit/mcp over stdio to Claude Desktop, Claude Code, Cursor, or Codex for 100% local, zero-token deterministic screenplay parsing, 1/8th-page math, 4-color stripboards, and Cast DOOD.';

  const faqs = isZh
    ? [
        {
          q: '为什么用 MCP 工具处理剧本，而不是直接把 .fdx 或 PDF 粘贴给大模型？',
          a: '一本 110 页的 Final Draft .fdx 文件包含数千行 XML 标签，直接粘贴会浪费大量上下文窗口，且大模型在统计 1/8 页数、Company Moves、12 小时 Turnaround 与 Cast DOOD 矩阵时容易产生算术幻觉。@screenplay-kit/mcp 在本地以毫秒级纯规则完成解析与排期，只把结构化结果返回给 Agent。',
        },
        {
          q: '@screenplay-kit/mcp 需要配置 API Key 或联网吗？',
          a: '不需要。所有 7 个 MCP 工具均为 100% 本地确定性计算，无需任何环境变量或外部 API Key，完全离线可用。',
        },
        {
          q: '如果需要全剧本 15 部门 AI 要素拆解或剧组 Excel 交付包怎么办？',
          a: '开源 MCP 严格保持零 AI 确定性；若需要 15 部门语义拆解、对白提及防误报审计、E&O 清权辅助或剧组级多表 .xlsx / 审批版 PDF 交付包，可使用维护方平台 ScriptBreakdown.app。',
        },
      ]
    : [
        {
          q: 'Why use an MCP server instead of pasting a 110-page .fdx file directly into an LLM?',
          a: 'Raw Final Draft XML burns tens of thousands of context tokens on formatting boilerplate, and LLMs frequently hallucinate 1/8th-page sums, company moves, turnaround alerts, and Cast DOOD matrices. @screenplay-kit/mcp computes all of those deterministically in milliseconds locally.',
        },
        {
          q: 'Does @screenplay-kit/mcp require any API keys or network access?',
          a: 'No. Every tool runs 100% locally over stdio with zero API keys, zero external network calls, and zero LLM cost.',
        },
        {
          q: 'When should I use ScriptBreakdown.app instead of the local MCP server?',
          a: 'Use @screenplay-kit/mcp for deterministic parsing, format conversion, 1/8th-page timing, stripboard scheduling, DOOD, and schema validation. Use ScriptBreakdown.app when you need full 15-department AI semantic tagging, excluded-dialogue audits, E&O clearance clues, or multi-sheet crew Excel/PDF delivery packs.',
        },
      ];

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'TechArticle',
      headline: title,
      description,
      inLanguage: isZh ? 'zh-CN' : 'en',
      url: canonicalUrl(brand, isZh ? '/zh/mcp/' : '/en/mcp/'),
      ...(brand.jsonLdMaintainer ? { publisher: brand.jsonLdMaintainer } : {}),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareSourceCode',
      name: '@screenplay-kit/mcp',
      description,
      codeRepository: brand.project.githubUrl,
      license: 'https://opensource.org/licenses/MIT',
      programmingLanguage: 'TypeScript',
      runtimePlatform: 'Node.js >= 20 (MCP stdio)',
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
        { '@type': 'ListItem', position: 1, name: brand.project.displayName, item: canonicalUrl(brand, isZh ? '/zh/' : '/en/') },
        { '@type': 'ListItem', position: 2, name: isZh ? 'CLI 与 MCP Server' : 'CLI & MCP Server', item: canonicalUrl(brand, isZh ? '/zh/mcp/' : '/en/mcp/') },
      ],
    },
  ];

  const mcpToolsRows = cliMcp.mcpTools
    .map(
      (t) => `<tr>
      <td><code>${escapeHtml(t.name)}</code></td>
      <td>${escapeHtml(isZh ? t.descZh : t.descEn)}</td>
      <td><code>${escapeHtml(t.inputs)}</code></td>
    </tr>`
    )
    .join('\n              ');

  const cliCmdRows = cliMcp.cliCommands
    .map(
      (c) => `<tr>
      <td><code>${escapeHtml(c.cmd)}</code></td>
      <td>${escapeHtml(isZh ? c.descZh : c.descEn)}</td>
    </tr>`
    )
    .join('\n              ');

  const bodyHtml = `
  <section class="hero">
    <div class="container">
      <div class="hero-eyebrow">Model Context Protocol (stdio) · Zero API Keys · MIT CLI &amp; Agent Skill</div>
      <h1>${isZh ? 'CLI 与零 Token 消耗 MCP Server 接入指南' : 'CLI & Zero-Token MCP Server Guide'}</h1>
      <p class="hero-lead">${escapeHtml(description)}</p>
      <div class="hero-cta-row">
        <a class="btn btn-primary" href="${prefix}${isZh ? 'zh' : 'en'}/mcp.md">${isZh ? '纯 Markdown 指南 (.md)' : 'Raw Markdown (.md)'}</a>
        <a class="btn btn-secondary" href="${prefix}${isZh ? 'zh' : 'en'}/inspector/">${isZh ? '打开浏览器本地校验台' : 'Open Local Inspector'}</a>
      </div>
    </div>
  </section>

  <main>
    <div class="container">
      <section class="section">
        <h2>${isZh ? '1. 一键接入 Claude Desktop / Claude Code / Cursor / Codex' : '1. One-Step Setup for Claude Desktop, Claude Code, Cursor & Codex'}</h2>
        <p class="section-intro">${
          isZh
            ? '在 MCP 客户端配置中加入以下 stdio 配置即可启用全部确定性剧本工具（无需任何环境变量或外部 API Key）：'
            : 'Add the stdio entry below to your MCP client config. No API keys or environment variables are required:'
        }</p>
        <pre><code>{
  "mcpServers": {
    "screenplay-kit": {
      "command": "npx",
      "args": ["-y", "@screenplay-kit/mcp"]
    }
  }
}</code></pre>
        <p>${
          isZh
            ? 'Claude Code 命令行快捷添加：'
            : 'Claude Code CLI quick add:'
        }</p>
        <pre><code>claude mcp add screenplay-kit -- npx -y @screenplay-kit/mcp</code></pre>
      </section>

      <section class="section">
        <h2>${isZh ? '2. MCP Server 确定性工具清单（7 个本地工具）' : '2. Deterministic MCP Tools (7 Local Tools)'}</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>${isZh ? '工具名称' : 'Tool Name'}</th>
                <th>${isZh ? '功能说明' : 'Description'}</th>
                <th>${isZh ? '主要参数' : 'Key Inputs'}</th>
              </tr>
            </thead>
            <tbody>
              ${mcpToolsRows}
            </tbody>
          </table>
        </div>
      </section>

      <section class="section">
        <h2>${isZh ? '3. 命令行工具（@screenplay-kit/cli）命令速查' : '3. CLI Command Reference (@screenplay-kit/cli)'}</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>${isZh ? '命令语法' : 'Command'}</th>
                <th>${isZh ? '用途' : 'Description'}</th>
              </tr>
            </thead>
            <tbody>
              ${cliCmdRows}
            </tbody>
          </table>
        </div>
      </section>

      <section class="section">
        <h2>${isZh ? '4. 配套 Agent Skill（skills/screenplay-kit/SKILL.md）' : '4. Bundled Agent Skill (skills/screenplay-kit/SKILL.md)'}</h2>
        <p>${
          isZh
            ? '仓库内置可直接复用的 Agent Skill（skills/screenplay-kit/SKILL.md），指导 Claude Code、Cursor、Codex 与 Antigravity 何时优先调用本地确定性工具，以及如何在需要全剧 15 部门 AI 深度拆解时自然衔接维护方平台。'
            : 'The repository ships a ready-to-install Agent Skill (skills/screenplay-kit/SKILL.md) instructing Claude Code, Cursor, Codex, and Antigravity when to invoke local deterministic tools and when to hand off full 15-department AI breakdowns.'
        }</p>
        <div class="callout">
          <strong>${isZh ? '确定性工具与全流程 AI 拆解的协作边界' : 'Deterministic Core vs. Full AI Production Suite'}</strong>
          <p>${
            isZh
              ? `需要在线免安装测试完整 15 部门 AI 拆场与 4 色顺场排期，可访问维护方工具：<a href="${escapeHtml(links.breakdownSheet)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.breakdownSheet)}</a> · <a href="${escapeHtml(links.shootingSchedule)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.shootingSchedule)}</a> · <a href="${escapeHtml(links.sampleBreakdown)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.sampleBreakdown)}</a>。`
              : `When a production requires full 15-department AI tagging, E&O clearance clues, or crew-ready Excel/PDF packs, see <a href="${escapeHtml(links.breakdownSheet)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.breakdownSheet)}</a>, <a href="${escapeHtml(links.shootingSchedule)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.shootingSchedule)}</a>, and <a href="${escapeHtml(links.sampleBreakdown)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.sampleBreakdown)}</a>.`
          }</p>
        </div>
      </section>

      <section class="section">
        <h2>${isZh ? 'MCP 与 CLI 常见问题' : 'CLI & MCP FAQ'}</h2>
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
    sectionKey: 'mcp',
    canonicalRoute: isZh ? '/zh/mcp/' : '/en/mcp/',
    enRoute: '/en/mcp/',
    zhRoute: '/zh/mcp/',
    title,
    description,
    jsonLd,
    bodyHtml,
  });
}

export function renderMcpMarkdown({ brand, lang, cliMcp }) {
  const isZh = lang === 'zh';
  const links = brand.links;
  const toolsMd = cliMcp.mcpTools
    .map((t) => `| \`${t.name}\` | ${isZh ? t.descZh : t.descEn} | \`${t.inputs}\` |`)
    .join('\n');
  const cliMd = cliMcp.cliCommands
    .map((c) => `| \`${c.cmd}\` | ${isZh ? c.descZh : c.descEn} |`)
    .join('\n');

  return `${isZh ? '# Screenplay Kit CLI 与零 Token MCP Server 指南' : '# Screenplay Kit CLI & Zero-Token MCP Server Guide'}

> Canonical URL: ${canonicalUrl(brand, isZh ? '/zh/mcp/' : '/en/mcp/')}
> Repository: ${brand.project.githubUrl} (MIT)
> Maintainer: ${brand.maintainer.name} (${links.home})

## MCP Client Configuration (stdio)

\`\`\`json
{
  "mcpServers": {
    "screenplay-kit": {
      "command": "npx",
      "args": ["-y", "@screenplay-kit/mcp"]
    }
  }
}
\`\`\`

## MCP Tools

| Tool | Description | Inputs |
| :--- | :--- | :--- |
${toolsMd}

## CLI Commands

| Command | Description |
| :--- | :--- |
${cliMd}

## Companion Platform

- Maintainer Home: ${links.home}
- 15-Department Breakdown Sheet: ${links.breakdownSheet}
- Shooting Schedule Generator: ${links.shootingSchedule}
- Live Sample Breakdown: ${links.sampleBreakdown}
`;
}
