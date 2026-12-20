import { canonicalUrl, escapeHtml, renderLayout, rootPrefix } from '../layout.mjs';

const DEPARTMENTS = [
  { code: 'CA', en: 'Cast', zh: '演员', plainEn: 'Speaking Actors', plainZh: '有台词角色 / 主演配角', famEn: 'People', famZh: '人物', dark: '#FF6B6B', paper: '#C93838', fdx: 'Cast Members' },
  { code: 'BG', en: 'Background', zh: '群演', plainEn: 'Extras / Crowd', plainZh: '群众演员 / 前景背景人群', famEn: 'People', famZh: '人物', dark: '#FFB454', paper: '#B9761A', fdx: 'Background / Extras' },
  { code: 'ST', en: 'Stunts', zh: '动作特技', plainEn: 'Stunts / Action', plainZh: '武行 / 动作替身 / 威亚', famEn: 'People', famZh: '人物', dark: '#FF8A4C', paper: '#C2561D', fdx: 'Stunts' },
  { code: 'PR', en: 'Props', zh: '道具', plainEn: 'Hand Props', plainZh: '手持道具 / 随身物品', famEn: 'Objects', famZh: '物体', dark: '#B794FF', paper: '#7448D6', fdx: 'Props' },
  { code: 'SD', en: 'Set Dressing', zh: '置景陈设', plainEn: 'Set Decor', plainZh: '场景陈设 / 家具与环境布置', famEn: 'Objects', famZh: '物体', dark: '#9A8CFF', paper: '#5B4BD1', fdx: 'Set Dressing' },
  { code: 'VH', en: 'Vehicles', zh: '车辆', plainEn: 'Cars & Vehicles', plainZh: '画面车辆 / 交通工具', famEn: 'Objects', famZh: '物体', dark: '#E58BFF', paper: '#A33FC4', fdx: 'Vehicles' },
  { code: 'WP', en: 'Weapons', zh: '枪械武器', plainEn: 'Weapons / Firearms', plainZh: '枪械 / 刀械 / 危险器械', famEn: 'Objects', famZh: '物体', dark: '#FF7AB8', paper: '#C23C7C', fdx: 'Weapons' },
  { code: 'WD', en: 'Wardrobe', zh: '服装', plainEn: 'Wardrobe / Costumes', plainZh: '角色服装 / 替换戏服', famEn: 'Look', famZh: '造型', dark: '#5CA8FF', paper: '#2468C2', fdx: 'Wardrobe' },
  { code: 'HM', en: 'Hair & Makeup', zh: '化妆发型', plainEn: 'Hair & Makeup', plainZh: '梳化 / 特效伤妆', famEn: 'Look', famZh: '造型', dark: '#8CC8FF', paper: '#3A86BF', fdx: 'Hair & Makeup' },
  { code: 'SX', en: 'SFX', zh: '物理特效', plainEn: 'Practical FX (Rain/Fire)', plainZh: '现场物理特效（烟/雨/火/爆破）', famEn: 'FX', famZh: '视听特效', dark: '#2ED3B7', paper: '#108F7A', fdx: 'SFX' },
  { code: 'VX', en: 'VFX', zh: '后期视效', plainEn: 'Visual Effects / CGI', plainZh: '绿幕 / 后期合成 / CG 特效', famEn: 'FX', famZh: '视听特效', dark: '#3CC9F0', paper: '#1586A8', fdx: 'VFX' },
  { code: 'SM', en: 'Sound & Music', zh: '声音与音乐', plainEn: 'On-Set Audio / Playback', plainZh: '现场录音 / 音乐回放 / 关键声效', famEn: 'FX', famZh: '视听特效', dark: '#7BE0C3', paper: '#2E9478', fdx: 'Sound & Music' },
  { code: 'LO', en: 'Locations', zh: '场景外联', plainEn: 'Locations / Permits', plainZh: '拍摄场地 / 外联许可', famEn: 'Place & Gear', famZh: '场地与器材', dark: '#C9D46A', paper: '#7C861F', fdx: 'Locations' },
  { code: 'AN', en: 'Animals', zh: '动物', plainEn: 'Live Animals', plainZh: '活体动物与驯兽师', famEn: 'Place & Gear', famZh: '场地与器材', dark: '#9BE15D', paper: '#4F9418', fdx: 'Animals' },
  { code: 'EQ', en: 'Special Equip', zh: '特殊器材', plainEn: 'Special Gear / Drones', plainZh: '航拍 / 摇臂 / 轨道 / 特殊摄影灯光器材', famEn: 'Place & Gear', famZh: '场地与器材', dark: '#D8BF7A', paper: '#8E742C', fdx: 'Special Equipment' },
];

const STRIPS = [
  { type: 'int-day', short: 'ID', pro: 'INT / DAY', zh: '内景 · 日', osbs: '#EDEDE8', mms: '#EDEDE8', ruleEn: 'Interior, daytime / dawn / dusk', ruleZh: '内景且非夜戏（日/清晨/黄昏）' },
  { type: 'ext-day', short: 'ED', pro: 'EXT / DAY', zh: '外景 · 日', osbs: '#F3DC6B', mms: '#F3DC6B', ruleEn: 'Exterior or INT/EXT, daytime / dawn / dusk', ruleZh: '外景或内外景且非夜戏' },
  { type: 'int-night', short: 'IN', pro: 'INT / NIGHT', zh: '内景 · 夜', osbs: '#86A8F0', mms: '#74CF9C', ruleEn: 'Interior, night', ruleZh: '内景夜戏' },
  { type: 'ext-night', short: 'EN', pro: 'EXT / NIGHT', zh: '外景 · 夜', osbs: '#74CF9C', mms: '#86A8F0', ruleEn: 'Exterior or INT/EXT, night', ruleZh: '外景或内外景夜戏' },
];

const DOOD_CODES = [
  { code: 'SW', en: 'Start / Work', zh: '进组开拍日', descEn: 'First shooting day for this cast member (followed by more work days).', descZh: '该演员的首个拍摄日（后续仍有戏份）。' },
  { code: 'W', en: 'Work', zh: '拍摄日', descEn: 'Active shooting day between Start and Finish.', descZh: '首尾拍摄日之间的正常拍摄日。' },
  { code: 'H', en: 'Hold', zh: '待命日（Hold）', descEn: 'Non-working day falling between a cast member’s first and last shooting day.', descZh: '演员首拍与杀青之间未拍但需留档的待命日。' },
  { code: 'WF', en: 'Work / Finish', zh: '杀青日', descEn: 'Final shooting day for this cast member (started on an earlier day).', descZh: '该演员的最后一个拍摄日（非单日完成）。' },
  { code: 'SWF', en: 'Start / Work / Finish', zh: '单日进组并杀青', descEn: 'Cast member starts and finishes all scenes on a single shooting day.', descZh: '该演员全部戏份在单日内完成进组与杀青。' },
  { code: 'OFF', en: 'Day Off', zh: '剧组休息日', descEn: 'Preserved non-shooting schedule day (rest day / turnaround buffer).', descZh: '排期中保留的剧组休息日或倒时差缓冲日。' },
];

const XML_LIMITS = [
  ['maxDepth', '32', 'Maximum XML nesting depth / 最大 XML 嵌套层级'],
  ['maxNodes', '100,000', 'Maximum XML nodes parsed / 最大 XML 节点数'],
  ['maxAttrLength', '1,024', 'Maximum single attribute length / 单属性最大字符数'],
  ['maxDecodedChars', '1,500,000', 'Maximum decoded document size / 最大解码字符总数'],
  ['maxTagCategories', '64', 'Maximum FDX <TagCategory> entries / 最大标签分类数'],
  ['maxTagDefinitions', '2,000', 'Maximum <TagDefinition> entries / 最大标签定义数'],
  ['maxTags', '10,000', 'Maximum <Tag> occurrence entries / 最大标签引用数'],
  ['maxImportsTotal', '3,000', 'Maximum imported breakdown tags / 单剧本最大导入标签数'],
];

export function renderSpecPage({ brand, lang }) {
  const isZh = lang === 'zh';
  const routeDir = isZh ? 'zh/spec/' : 'en/spec/';
  const prefix = rootPrefix(routeDir);
  const relAttr = brand.linkPolicy?.rel || 'noopener';
  const links = brand.links;
  const labels = brand.linkLabels[isZh ? 'zh' : 'en'];

  const title = isZh
    ? '开放剧本拆解规范（OSBS v1.0）— 15 部门、1/8 页数、4 色顺场表、DOOD 与 FDX TagData 标准'
    : 'Open Script Breakdown Standard (OSBS v1.0) — 15 Departments, 1/8th-Page, 4-Color Stripboard & DOOD Spec';

  const description = isZh
    ? 'MIT 开源影视前期数据规范 OSBS v1.0：完整定义 15 部门分类码、好莱坞 1/8 页折行公式、4 色顺场表与 MMS 色板、演员 DOOD 状态码与安全 FDX XML TagData 映射。'
    : 'MIT-licensed Open Script Breakdown Standard (OSBS v1.0): canonical 15-department taxonomy, Hollywood 1/8th-page reflow formula, 4-color stripboard & MMS colors, Cast DOOD codes, and bounded FDX <TagData> mapping.';

  const faqs = isZh
    ? [
        {
          q: '好莱坞 1/8 页（1/8th-page）在程序里如何精确计算？',
          a: '标准美国 Letter 纸 Courier 12pt 剧本每页约为 54–56 行（OSBS 默认 55 行/页），Action 按 60 字符折行、Dialogue 按 35 字符折行、Parenthetical 按 25 字符折行。每场总行数除以 55 再乘以 8 四舍五入（最小 1/8 页），每 1 页约合 60 秒成片时长（每 1/8 页约 7.5 秒）。若 FDX 原文件包含 <SceneProperties Length>，优先直读锁定值以实现 0.00p 误差。',
        },
        {
          q: '为什么 4 色顺场表同时提供 OSBS 色值与 Movie Magic（MMS）色值？',
          a: '好莱坞传统纸质顺场条与 Movie Magic Scheduling 对 INT/NIGHT 与 EXT/NIGHT 的蓝/绿约定存在地区与软件习惯差异。OSBS v1.0 明确以语义枚举（int-day / ext-day / int-night / ext-night）作为唯一数据真相，并同时提供 OSBS 与 MMS 双色板映射，消除团队歧义。',
        },
        {
          q: '如何验证我生成的 JSON 是否符合 OSBS v1.0 规范？',
          a: '可使用 npm 包 @screenplay-kit/schema 导出的 validateBreakdownDocument / validateStripboard / validateDood 函数，或执行 CLI 命令 npx @screenplay-kit/cli validate <file.json>，也可直接加载公开的 Draft 2020-12 JSON Schema 文件。',
        },
      ]
    : [
        {
          q: 'How are Hollywood 1/8th-page counts calculated programmatically?',
          a: 'On standard US Letter Courier 12pt screenplays (~54–56 lines/page; OSBS uses 55 lines/page), Action wraps at 60 characters, Dialogue at 35 characters, and Parentheticals at 25 characters. Scene line count is converted via Math.max(1, Math.round((lines / 55) * 8)), where 1 page ≈ 60 seconds (1/8th ≈ 7.5s). When a Final Draft .fdx file carries <SceneProperties Length>, the native value is preserved directly.',
        },
        {
          q: 'Why does OSBS v1.0 publish both OSBS hex values and Movie Magic Scheduling (MMS) colors?',
          a: 'Because production teams differ on whether blue or green represents INT/NIGHT vs EXT/NIGHT. OSBS stores the semantic enum (int-day, ext-day, int-night, ext-night) as the source of truth and provides both OSBS and classic MMS color hexes for interoperable rendering.',
        },
        {
          q: 'How do I validate JSON documents against OSBS v1.0?',
          a: 'Use validateBreakdownDocument, validateStripboard, and validateDood from @screenplay-kit/schema, run npx @screenplay-kit/cli validate <file.json>, or validate directly against the published Draft 2020-12 JSON Schemas.',
        },
      ];

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'TechArticle',
      headline: title,
      description,
      inLanguage: isZh ? 'zh-CN' : 'en',
      version: brand.project.specVersion,
      url: canonicalUrl(brand, isZh ? '/zh/spec/' : '/en/spec/'),
      license: 'https://opensource.org/licenses/MIT',
      ...(brand.jsonLdMaintainer ? { publisher: brand.jsonLdMaintainer } : {}),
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
        { '@type': 'ListItem', position: 2, name: isZh ? 'OSBS v1.0 开放规范' : 'OSBS v1.0 Open Spec', item: canonicalUrl(brand, isZh ? '/zh/spec/' : '/en/spec/') },
      ],
    },
  ];

  const bodyHtml = `
  <section class="hero">
    <div class="container">
      <div class="hero-eyebrow">Open Script Breakdown Standard · v${escapeHtml(brand.project.specVersion)} · JSON Schema Draft 2020-12</div>
      <h1>${isZh ? '开放剧本拆解规范（OSBS v1.0）' : 'Open Script Breakdown Standard (OSBS v1.0)'}</h1>
      <p class="hero-lead">${escapeHtml(description)}</p>
      <div class="hero-cta-row">
        <a class="btn btn-primary" href="${prefix}schemas/breakdown-document.schema.json">breakdown-document.schema.json</a>
        <a class="btn btn-secondary" href="${prefix}schemas/stripboard.schema.json">stripboard.schema.json</a>
        <a class="btn btn-secondary" href="${prefix}schemas/dood.schema.json">dood.schema.json</a>
        <a class="btn btn-secondary" href="${prefix}${isZh ? 'zh' : 'en'}/spec.md">${isZh ? '纯 Markdown 规范 (GEO)' : 'Raw Markdown (.md)'}</a>
      </div>
    </div>
  </section>

  <main>
    <div class="container">
      <section class="section" id="departments">
        <h2>${isZh ? '1. 15 部门标准分类体系与色值（5 大族 × 15 部门）' : '1. Canonical 15-Department Taxonomy (5 Families)'}</h2>
        <p class="section-intro">${
          isZh
            ? 'OSBS v1.0 为每类前期制片要素定义唯一的 2 字母规范码（CA–EQ）、暗色/纸质打印双色值以及 Final Draft <TagCategory> 规范导出名。'
            : 'OSBS v1.0 assigns every production element a canonical 2-letter department code (CA–EQ), dual dark-UI and print-paper hex colors, and a canonical Final Draft <TagCategory> export name.'
        }</p>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>${isZh ? '代码' : 'Code'}</th>
                <th>${isZh ? '部门（英 / 中）' : 'Department (EN / ZH)'}</th>
                <th>${isZh ? '大类' : 'Family'}</th>
                <th>${isZh ? '适用范围' : 'Scope'}</th>
                <th>Dark / Paper Hex</th>
                <th>FDX <code>&lt;TagCategory&gt;</code></th>
              </tr>
            </thead>
            <tbody>
              ${DEPARTMENTS.map(
                (d) => `<tr>
                <td><span class="pill">${d.code}</span></td>
                <td><strong>${escapeHtml(d.en)}</strong> / ${escapeHtml(d.zh)}</td>
                <td>${escapeHtml(isZh ? d.famZh : d.famEn)}</td>
                <td>${escapeHtml(isZh ? d.plainZh : d.plainEn)}</td>
                <td class="mono"><span class="swatch" style="background:${d.dark}"></span>${d.dark} · <span class="swatch" style="background:${d.paper}"></span>${d.paper}</td>
                <td><code>${escapeHtml(d.fdx)}</code></td>
              </tr>`
              ).join('\n              ')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="section" id="eighths">
        <h2>${isZh ? '2. 好莱坞 1/8 页数与时长折行公式' : '2. Hollywood 1/8th-Page & Runtime Formula'}</h2>
        <div class="callout">
          <strong>${isZh ? '核心公式（US Letter · Courier 12pt）' : 'Canonical Formula (US Letter · Courier 12pt)'}</strong>
          <p>${
            isZh
              ? '页高约 54–56 行（OSBS 确定性基准为 55 行/页）；Action 行宽 60 字符、Dialogue 行宽 35 字符、Parenthetical 行宽 25 字符。单场页数 = max(1, round(场次行数 / 55 × 8)) 个 1/8 页；预估成片秒数 = round((eighths / 8) × 60)。'
              : 'Standard page height is 54–56 lines (OSBS deterministic baseline: 55 lines/page), Action wraps at 60 chars, Dialogue at 35 chars, Parenthetical at 25 chars. Scene eighths = max(1, round(sceneLines / 55 * 8)); estimated screen seconds = round((eighths / 8) * 60).'
          }</p>
        </div>
        <p>${
          isZh
            ? `完整 1/8 页折行边界条件与实拍校准说明，另见维护方方法论文档：<a href="${escapeHtml(links.methodology)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.methodology)}</a>。`
            : `For extended pre-production timing notes and locked-draft verification guidance, see <a href="${escapeHtml(links.methodology)}" rel="${escapeHtml(relAttr)}">${escapeHtml(labels.methodology)}</a>.`
        }</p>
      </section>

      <section class="section" id="stripboard">
        <h2>${isZh ? '3. 4 色顺场表标准（Stripboard）与三策略排期' : '3. 4-Color Stripboard Standard & Scheduling Strategies'}</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th><code>StripType</code></th>
                <th>${isZh ? '缩写' : 'Code'}</th>
                <th>${isZh ? '标准色（OSBS）' : 'OSBS Color'}</th>
                <th>${isZh ? '经典 MMS 色' : 'Classic MMS'}</th>
                <th>${isZh ? '判定规则' : 'Resolution Rule'}</th>
              </tr>
            </thead>
            <tbody>
              ${STRIPS.map(
                (s) => `<tr>
                <td><code>${s.type}</code> (${escapeHtml(isZh ? s.zh : s.pro)})</td>
                <td class="mono">${s.short}</td>
                <td class="mono"><span class="swatch" style="background:${s.osbs}"></span>${s.osbs}</td>
                <td class="mono"><span class="swatch" style="background:${s.mms}"></span>${s.mms}</td>
                <td>${escapeHtml(isZh ? s.ruleZh : s.ruleEn)}</td>
              </tr>`
              ).join('\n              ')}
            </tbody>
          </table>
        </div>
        <ul>
          <li><code>fewest_moves</code> — ${isZh ? '最少转场优先：按场景地频次聚类，显著降低 Company Moves 与转场耗时。' : 'Minimizes company moves by clustering scenes sharing the same location.'}</li>
          <li><code>cast_friendly</code> — ${isZh ? '演员档期最省优先：压缩主要角色的首拍到杀青跨度，减少 Hold 待命日费用。' : 'Compacts actor spans to minimize costly Cast DOOD Hold (H) days.'}</li>
          <li><code>daylight_first</code> — ${isZh ? '日夜分块优先：优先集中拍摄外景/内景日戏，再切入夜戏组块，降低 12 小时 Turnaround 倒休冲突。' : 'Groups exterior/interior day scenes before night blocks to prevent 12h turnaround violations.'}</li>
        </ul>
      </section>

      <section class="section" id="dood">
        <h2>${isZh ? '4. 演员戏份表（Cast Day-Out-of-Days / DOOD）状态码' : '4. Cast Day-Out-of-Days (DOOD) Status Codes'}</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>${isZh ? '状态码' : 'Code'}</th>
                <th>${isZh ? '名称' : 'Name'}</th>
                <th>${isZh ? '语义定义' : 'Definition'}</th>
              </tr>
            </thead>
            <tbody>
              ${DOOD_CODES.map(
                (c) => `<tr>
                <td><span class="dood-badge dood-${c.code}">${c.code}</span></td>
                <td><strong>${escapeHtml(isZh ? c.zh : c.en)}</strong></td>
                <td>${escapeHtml(isZh ? c.descZh : c.descEn)}</td>
              </tr>`
              ).join('\n              ')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="section" id="fdx-xml">
        <h2>${isZh ? '5. 安全有界 Final Draft (.fdx) XML 防护与 <TagData> 映射' : '5. Hardened Final Draft (.fdx) XML Limits & <TagData> Mapping'}</h2>
        <p class="section-intro">${
          isZh
            ? '所有不可信 .fdx XML 输入必须拦截 <!DOCTYPE> / <!ENTITY>（防 XXE 与亿笑攻击），并强制执行以下硬限（FDX_XML_LIMITS）；超过 50 个 Final Draft Tagger / Movie Magic 别名自动映射回 15 部门规范码，未识别自定义分类安全回退至 PR 并保留原始标签名。'
            : 'All untrusted .fdx XML inputs must reject <!DOCTYPE> / <!ENTITY> declarations (preventing XXE and billion-laughs DoS) and enforce FDX_XML_LIMITS below. Over 50 Final Draft Tagger / Movie Magic category aliases map bidirectionally to OSBS codes; unknown categories fall back safely to PR while preserving the original label.'
        }</p>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>${isZh ? '限制项' : 'Limit Key'}</th>
                <th class="num">${isZh ? '硬上限' : 'Max Value'}</th>
                <th>${isZh ? '说明' : 'Purpose'}</th>
              </tr>
            </thead>
            <tbody>
              ${XML_LIMITS.map(
                ([k, v, desc]) => `<tr><td><code>${k}</code></td><td class="num">${v}</td><td>${escapeHtml(desc)}</td></tr>`
              ).join('\n              ')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="section">
        <h2>${isZh ? '规范常见问题' : 'Specification FAQ'}</h2>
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
    sectionKey: 'spec',
    canonicalRoute: isZh ? '/zh/spec/' : '/en/spec/',
    enRoute: '/en/spec/',
    zhRoute: '/zh/spec/',
    title,
    description,
    jsonLd,
    bodyHtml,
  });
}

export function renderSpecMarkdown({ brand, lang }) {
  const isZh = lang === 'zh';
  const links = brand.links;
  const header = isZh
    ? `# 开放剧本拆解规范（OSBS v${brand.project.specVersion}）\n\n> 规范 URL：${canonicalUrl(brand, '/zh/spec/')}\n> 开源仓库：${brand.project.githubUrl}（MIT）\n> 维护方：${brand.maintainer.name} (${links.home})\n\n`
    : `# Open Script Breakdown Standard (OSBS v${brand.project.specVersion})\n\n> Canonical URL: ${canonicalUrl(brand, '/en/spec/')}\n> Repository: ${brand.project.githubUrl} (MIT)\n> Maintainer: ${brand.maintainer.name} (${links.home})\n\n`;

  const deptRows = DEPARTMENTS.map(
    (d) => `| \`${d.code}\` | ${d.en} / ${d.zh} | ${isZh ? d.famZh : d.famEn} | \`${d.dark}\` / \`${d.paper}\` | \`${d.fdx}\` |`
  ).join('\n');

  const stripRows = STRIPS.map(
    (s) => `| \`${s.type}\` | \`${s.short}\` | \`${s.osbs}\` | \`${s.mms}\` | ${isZh ? s.ruleZh : s.ruleEn} |`
  ).join('\n');

  const doodRows = DOOD_CODES.map(
    (c) => `| \`${c.code}\` | ${isZh ? c.zh : c.en} | ${isZh ? c.descZh : c.descEn} |`
  ).join('\n');

  return `${header}## 1. 15-Department Taxonomy

| Code | Department | Family | Dark / Paper Hex | FDX TagCategory |
| :--- | :--- | :--- | :--- | :--- |
${deptRows}

## 2. Hollywood 1/8th-Page Formula

- Standard baseline: US Letter, Courier 12pt, 55 lines/page (54–56 lines range)
- Line wrap widths: Action = 60 chars, Dialogue = 35 chars, Parenthetical = 25 chars
- Scene eighths: \`Math.max(1, Math.round((sceneLines / 55) * 8))\`
- Estimated runtime: \`Math.round((eighths / 8) * 60)\` seconds (1 page ≈ 60s, 1/8th ≈ 7.5s)
- Reference methodology: ${links.methodology}

## 3. 4-Color Stripboard Standard

| StripType | Short | OSBS Hex | Classic MMS Hex | Rule |
| :--- | :---: | :---: | :---: | :--- |
${stripRows}

## 4. Cast Day-Out-of-Days (DOOD) Codes

| Code | Name | Meaning |
| :---: | :--- | :--- |
${doodRows}

## 5. JSON Schemas (Draft 2020-12)

- Breakdown Document: ${canonicalUrl(brand, '/schemas/breakdown-document.schema.json')}
- Stripboard: ${canonicalUrl(brand, '/schemas/stripboard.schema.json')}
- Cast DOOD: ${canonicalUrl(brand, '/schemas/dood.schema.json')}
`;
}
