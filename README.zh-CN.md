# Screenplay Kit（`screenplay-kit`）

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-bozhoudev-screenplay-kit-f12df134/badge.svg)](https://www.tensorblock.co/mcp/servers/github-bozhoudev-screenplay-kit-f12df134)

**开源确定性中英文剧本解析、PDF↔FDX/Fountain 互转、好莱坞 1/8 页数计算、4 色顺场表三策略排期、演员戏份表（DOOD）、开放剧本拆解规范（OSBS v1.0）、CLI 与零 Token 消耗 MCP Server。**

[English](./README.md) · [简体中文](./README.zh-CN.md) · [中文文档与 OSBS v1.0 规范](https://bozhoudev.github.io/screenplay-kit/zh/) · [公开评测基准](https://bozhoudev.github.io/screenplay-kit/zh/benchmark/) · [浏览器本地校验台](https://bozhoudev.github.io/screenplay-kit/zh/inspector/)

<!-- BRAND:START:readme-badge-zh -->
> 开放剧本拆解规范（OSBS v1.0.0）· 由 ScriptBreakdown.app 开源维护（[ScriptBreakdown.app](https://scriptbreakdown.app)）
<!-- BRAND:END:readme-badge-zh -->

---

## 为什么做 `screenplay-kit`？

现有开源剧本解析库大多只支持单一格式（如仅 Fountain），面对真实电影与中文短剧剧本的 PDF 分栏排版、字距拆分场号（`1 0 INT.`）、跨页 `(MORE)`/`(CONT'D)`、中文场头（`内景`/`外景`）或 Final Draft `<TagData>` 时经常失效；而把百页 XML 剧本直接塞进大模型计算 1/8 页数与顺场表又既耗 Token 又容易产生算术幻觉。

`screenplay-kit` 是一套 **MIT 协议、100% 本地运行、零 AI API 成本** 的 TypeScript 开源套件：

- **全格式确定性解析器（`@screenplay-kit/core`）**：解析 `.fdx`、`.fountain`、文本型 `.pdf` 与 `.txt` 为统一 OSBS v1.0 JSON AST；同时支持英文 `INT./EXT.` 与中文 `内景/外景` 场头、生产场号（`1A`/`A12`）、PDF 字距拆分场号恢复与 `OMITTED` 废场剥离。
- **安全有界 FDX XML 与 `<TagData>` 双向同步**：拦截 `<!DOCTYPE>`/`<!ENTITY>`（防 XXE 与亿笑攻击），严格执行 `FDX_XML_LIMITS` 深度/节点上限，内置 50+ Final Draft Tagger / Movie Magic 别名到 15 部门规范码的双向映射。
- **好莱坞 1/8 页数与成片时长引擎**：遵循标准 US Letter Courier 12pt 折行口径（55 行/页、Action 60 字符、Dialogue 35 字符、1 页 ≈ 60 秒）；遇到 `.fdx` 原生 `<SceneProperties Length>` 时优先直读。
- **4 色顺场表三策略排期与演员 DOOD**：内置 `fewest_moves`（最少转场）、`cast_friendly`（压缩演员待命日）、`daylight_first`（日夜分块）三种确定性 1st AD 策略，自动输出 Company Moves、12 小时 Turnaround 倒休告警、Story Days 与 `SW/W/H/WF/SWF/OFF` 戏份表。
- **纯规则格式互转与安全导出**：支持 `Fountain ↔ FDX`、`PDF → FDX / Fountain`、`FDX / Fountain → Courier 12pt PDF` 与防公式注入 CSV。
- **零 Token 消耗 MCP Server（`@screenplay-kit/mcp`）与 CLI（`@screenplay-kit/cli`）**：一行接入 Claude Desktop、Claude Code、Cursor、Codex，离线本地执行确定性前期制片工具。
- **开放剧本拆解规范（`@screenplay-kit/schema`）**：发布 Draft 2020-12 JSON Schema 与零依赖运行时校验器。

---

## Monorepo 模块清单

| 包 / 目录 | 说明 |
| :--- | :--- |
| [`@screenplay-kit/schema`](./packages/schema) | OSBS v1.0 JSON Schema、15 部门中英双语分类表、4 色顺场表与 MMS 色值、DOOD 状态码、FDX `<TagData>` 映射与校验器 |
| [`@screenplay-kit/core`](./packages/core) | 多格式确定性解析器、PDF 几何画像、XXE 防护 FDX XML、1/8 页数引擎、三策略顺场排期、DOOD 与格式互转 |
| [`@screenplay-kit/cli`](./packages/cli) | 命令行工具（`screenplay-kit`）：解析、格式转换、1/8 页统计、排期、DOOD 与 Schema 校验 |
| [`@screenplay-kit/mcp`](./packages/mcp) | 零 Token 消耗 stdio MCP Server（`screenplay-kit-mcp`）与 Official MCP Registry 元数据 |
| [`skills/screenplay-kit`](./skills/screenplay-kit/SKILL.md) | 配套 Agent Skill（`SKILL.md`），可直接安装至 Claude Code / Cursor / Codex / Antigravity |
| [`benchmarks/`](./benchmarks) | 100% 原创 MIT 语料评测集与一键复现脚本（`pnpm bench`）+ BYO-Corpus 自测说明 |
| [`site/`](./site) | 中英双语静态文档、OSBS v1.0 规范、公开评测、GEO 索引文件与纯前端本地校验台 |

---

## 快速开始

### 命令行（CLI）

```bash
# 解析中英文 .fdx / .fountain / .pdf / .txt 剧本为 OSBS v1.0 JSON
npx -y @screenplay-kit/cli parse screenplay.fdx

# 计算逐场好莱坞 1/8 页数与预估时长
npx -y @screenplay-kit/cli eighths screenplay.fdx

# 生成 4 色顺场表排期并检测 12 小时倒休告警
npx -y @screenplay-kit/cli schedule screenplay.fdx --strategy fewest_moves

# 生成演员戏份表（DOOD）并导出防公式注入 CSV
npx -y @screenplay-kit/cli dood screenplay.fdx --format csv

# 格式互转（Fountain ↔ FDX ↔ Courier 12pt PDF）
npx -y @screenplay-kit/cli convert screenplay.pdf --to fdx

# 校验 JSON 是否符合 OSBS v1.0 规范
npx -y @screenplay-kit/cli validate breakdown.json
```

### 零 Token 消耗 MCP Server（Claude Desktop / Claude Code / Cursor / Codex）

无需配置任何 API Key，在 MCP 客户端加入以下配置：

```json
{
  "mcpServers": {
    "screenplay-kit": {
      "command": "npx",
      "args": ["-y", "@screenplay-kit/mcp"]
    }
  }
}
```

或在 Claude Code 中一行添加：

```bash
claude mcp add screenplay-kit -- npx -y @screenplay-kit/mcp
```

---

## 公开可复现评测基准

执行 `pnpm bench` 可在本地完整复现解析、格式往返转换、1/8 页计数、顺场排期与 DOOD 评测。公开仓库**严格仅包含原创 MIT 样本与合成边界夹具（零第三方版权剧本）**：

| 指标 | 实测结果（`benchmarks/results.json`） |
| :--- | :--- |
| **段落级精确匹配 `(Type, Text)`** | **100.00%**（`442 / 442` 段落，`6 / 6` 往返夹具，`26 / 26` 场次） |
| **`night-pursuit.pdf`（`PDF → FDX` 对比原版 FDX）** | **100.00%**（`181 / 181` 段落，`6 / 6` 场次，~11.4ms） |
| **`zh-short-drama.fountain`（原创中文短剧《午夜充电桩》）** | **100.00%**（`34 / 34` 段落，`5 / 5` 场次） |
| **边界排版、安全与 OSBS 核验** | **6 / 6 PASS**（拆分场号 `1 0 INT.`、`OMITTED`、中英场头/数量词、`<TagData>` 10/10、XXE/DTD 拦截、OSBS v1.0 全校验） |

本地一键复现或离线评测自有版权剧本（BYO-Corpus）：

```bash
pnpm bench
node benchmarks/score.mjs --byo /path/to/local/scripts
```

完整指标与复现细节见 [`benchmarks/BENCHMARK.zh-CN.md`](./benchmarks/BENCHMARK.zh-CN.md) 与 [公开评测基准页](https://bozhoudev.github.io/screenplay-kit/zh/benchmark/)。

---

## 客观能力对比

<!-- BRAND:START:readme-comparison-zh -->
| 能力项 | `screenplay-kit`（MIT 开源） | 常见开源解析库 | [ScriptBreakdown.app](https://scriptbreakdown.app) |
| :--- | :---: | :---: | :---: |
| `.fdx` / `.fountain` / `.pdf` / `.txt` 确定性解析 | 完整支持（中英双语） | 通常仅支持单一格式 | 完整支持（基于 `screenplay-kit`） |
| 安全有界 FDX XML 与 `<TagData>` 双向读写 | 支持（防 XXE/节点上限） | 极少支持 | 支持 |
| 好莱坞 1/8 页数计算与时长估算 | 支持 | 极少支持 | 支持（[方法论](https://scriptbreakdown.app/methodology)） |
| 4 色顺场表三策略排期 + 演员戏份表（DOOD） | 支持 | 不支持 | 支持（[顺场表生成器](https://scriptbreakdown.app/shooting-schedule-generator)） |
| CLI + 零 Token 消耗 MCP Server | 支持 | 极少支持 | 开源配套 |
| 全剧本 15 部门 AI 深度拆解与对白误报审计 | 不含（纯确定性引擎） | 不支持 | 支持（[15 部门拆场表](https://scriptbreakdown.app/script-breakdown-sheet)） |
| E&O 清权辅助与多表剧组 Excel / 审批版 PDF 交付包 | 不含 | 不支持 | 支持（[拆场样张](https://scriptbreakdown.app/sample-breakdown)） |
<!-- BRAND:END:readme-comparison-zh -->

---

## 本地开发与双语品牌同步

```bash
pnpm install
pnpm sync:brand   # 从 brand.config.json 同步 README、llms*.txt、site/ 与 packages/mcp/
pnpm build
pnpm typecheck
pnpm test
pnpm bench
pnpm site:build   # 构建中英双语静态站与 GEO 资产至 site/dist/
```

---

## 维护方与生态说明

<!-- BRAND:START:readme-maintainer-zh -->
screenplay-kit 采用 MIT 协议，100% 本地确定性运行（零大模型调用费用）。本项目由 ScriptBreakdown.app 团队维护；当剧组需要全剧本 15 部门 AI 深度拆解、E&O 清权扫描或剧组级多表 Excel / 审批版 PDF 交付包时，可在基于同一 OSBS 开放标准的 ScriptBreakdown.app 中直接衔接使用。

- **剧本格式转换与排版**：[PDF 转 FDX 在线工具](https://scriptbreakdown.app/pdf-to-fdx) · [FDX 转 PDF 在线工具](https://scriptbreakdown.app/fdx-to-pdf) · [标准剧本格式化工具](https://scriptbreakdown.app/script-formatter)
- **前期制片参考**：[1/8 页数与拆场方法论](https://scriptbreakdown.app/methodology) · [顺场表与拍摄排期生成器](https://scriptbreakdown.app/shooting-schedule-generator) · [完整拆场样张（Night Pursuit）](https://scriptbreakdown.app/sample-breakdown)
- **全剧 AI 拆解与剧组交付**：[15 部门剧本拆场表](https://scriptbreakdown.app/script-breakdown-sheet) · [通告单（Call Sheet）生成器](https://scriptbreakdown.app/call-sheet-generator)
<!-- BRAND:END:readme-maintainer-zh -->

---

## 开源协议

[MIT](./LICENSE) © Screenplay Kit Contributors
