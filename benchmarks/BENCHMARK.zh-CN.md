# screenplay-kit 公开评测基准（MIT 原创语料）

> [English Version](./BENCHMARK.md) · 机器可读结果：[`results.json`](./results.json) · 评测脚本：[`score.mjs`](./score.mjs)

`screenplay-kit` 内置一套 **100% 可复现、零第三方版权风险** 的公开确定性评测基准，用于验证多格式剧本解析、`PDF ↔ FDX / Fountain` 段落级往返还原精度、FDX `<TagData>` 无损读写、中英双语场头与数量词识别，以及 Open Script Breakdown Standard（OSBS v1.0）Schema 合规性。

---

## 1. 版权与语料原则

- 本仓库**严禁提交任何第三方版权剧本**。
- [`benchmarks/fixtures/`](./fixtures/) 中的全部样本均为 MIT 协议原创或合成测试夹具：
  - `night-pursuit.fdx` / `night-pursuit.pdf` — 原创 6 场黑色惊悚短片《Night Pursuit》（181 段，`6 6/8 pgs`）。
  - `zh-short-drama.fountain` — 原创 5 场中文短剧《午夜充电桩》（覆盖 `内景.`/`外景.` 场头、制作场号 `#2A#`、全角括号台词提示与中文精确数量词）。
  - `edge-dual-dialogue.fountain` — 双对白（`^`）、`(CONT'D)`、括号提示、转场与 Fountain 强调符（`*斜体*`、`**粗体**`、`_下划线_`）。
  - `edge-production-numbers-omitted.fountain` — 字母数字混合场号（`1A`、`2`、`FB3C`、`A12`）、`OMITTED #3#` 剥离与闪回故事日隔离。
  - `edge-split-scene-numbers.txt` — PDF 字距拆分场号恢复（`1 0 INT.` → `10`）。
  - `edge-fdx-tagdata.fdx` — Final Draft `<TagData>` 内联 `<Text TagNumber="N">`、多 `<DefId>` 共享跨度、`<SceneNumber>` 场级标签、`Quantity`、`LinkedCast` 及自定义分类回退。
  - `edge-cjk-mixed.txt` — 中英混合场头（`内景`、`EXT.`、`外景`）。

---

## 2. 评测口径

段落级往返精度采用严格 `(Paragraph Type, Normalized Text)` 最长公共子序列（LCS）对齐算法，仅对 `<Content>` 主体段落评分：

1. **规范段落类型**：`Scene Heading`、`Action`、`Character`、`Parenthetical`、`Dialogue`、`Transition`（`General` / `Shot` / `Summary` 归并至 `Action`）。
2. **文本归一化**：Unicode `NFKC`、弯引号/破折号统一（`‘’` → `'`、`“”` → `"`、`–—` → `-`）、连续空白合并、忽略大小写。
3. **核心指标**：
   - **Exact Match %**：段落类型与归一化文本同时完全一致的覆盖率。
   - **Text Match %**：仅比对文本序列与边界的一致率。
   - **Precision %**：精确匹配段落数 / 输出总段落数（用于检测重复行或幻觉行）。

---

## 3. MIT 公开语料实测结果

在本地随时一键复现：

```bash
pnpm build && pnpm bench
```

### 格式往返还原精度

| 样本 | 转换链路 | 基准段落数 | 精确匹配 `(Type, Text)` | 文本匹配 | 精确率 | 场数还原 | 耗时 |
| :--- | :--- | ---: | ---: | ---: | ---: | :---: | ---: |
| `night-pursuit.fdx` | `FDX → Courier PDF → FDX` | 181 | **100.00%** (181/181) | 100.00% | 100.00% | 6 → 6 | 83.7 ms |
| `night-pursuit.pdf` | `PDF → FDX`（对比原版 FDX） | 181 | **100.00%** (181/181) | 100.00% | 100.00% | 6 → 6 | 11.9 ms |
| `edge-fdx-tagdata.fdx` | `FDX → Courier PDF → FDX` | 6 | **100.00%** (6/6) | 100.00% | 100.00% | 2 → 2 | 5.4 ms |
| `edge-dual-dialogue.fountain` | `Fountain → Courier PDF → FDX` | 25 | **100.00%** (25/25) | 100.00% | 100.00% | 3 → 3 | 6.5 ms |
| `edge-production-numbers-omitted.fountain` | `Fountain → Courier PDF → FDX` | 15 | **100.00%** (15/15) | 100.00% | 100.00% | 4 → 4 | 4.4 ms |
| `zh-short-drama.fountain` | `中文 Fountain → FDX → Fountain → FDX` | 34 | **100.00%** (34/34) | 100.00% | 100.00% | 5 → 5 | 6.7 ms |
| **合计（6 份 MIT 样本）** | **全部链路** | **442** | **100.00% Micro / 100.00% Macro** | **100.00%** | **100.00%** | **26 → 26** | **118.6 ms** |

### 确定性边界测试套件（`6 / 6` 全部通过）

| 测试项 ID | 验证能力 | 状态 | 实测结论 |
| :--- | :--- | :---: | :--- |
| `split-scene-numbers` | PDF 字距拆分场号恢复（`1 0 INT.` → `10`） | PASS | 3/3 精准还原（`10, 11, 12`） |
| `omitted-and-production-numbers` | 字母场号（`1A`/`FB3C`/`A12`）、`OMITTED` 剥离与闪回故事日隔离 | PASS | 4 个有效场次，跳过 `OMITTED #3`，闪回后准确衔接 `DAY 2` |
| `cjk-scene-headers-and-quantities` | 中英双语场头（`内景`/`外景`）与精确数量词解析 | PASS | 8/8 中英场头分类正确；精确数量词（`2`、`3`、`36`）全部命中 |
| `fdx-tagdata-roundtrip` | 安全有界 FDX `<TagData>` 导入与无损内联 `TagNumber` 往返导出 | PASS | 10/10 元素往返零丢失 |
| `xxe-dtd-blocked` | XXE / DTD 实体注入硬拦截 | PASS | 扫描前直接抛出 `CorruptedFdxError` |
| `osbs-schema-and-stripboard-dood` | OSBS v1.0 三大 Schema 校验与 3 策略顺场表优化 | PASS | 3/3 Schema 校验通过；*Night Pursuit* 6 场 `6 6/8 pgs`，转场次数由 `5` 降至 `3` |

---

## 4. 自带私有语料评测（BYO-Corpus）

如需在本地用您自己的 `.fdx`、`.fountain` 或文本型 `.pdf` 拍摄稿测试精度（完全离线，无需上传或提交任何剧本）：

```bash
# 将 --byo 指向本地存放 .fdx / .fountain / .pdf 剧本的目录
node benchmarks/score.mjs --byo /path/to/your/private-scripts
```

- 对 `.fdx` 自动执行 `FDX → Courier 12pt PDF → FDX` 并输出精确 `(Type, Text)` LCS 还原率；
- 对 `.fountain` 自动对比 `Fountain → PDF → FDX` 与 `Fountain → FDX` 基准；
- 对 `.pdf` 自动执行 `PDF → FDX → 二次导回` 并校验场次一致率与单本耗时。
