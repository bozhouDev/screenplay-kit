# screenplay-kit Public Benchmark (MIT Corpus)

> [中文版](./BENCHMARK.zh-CN.md) · Machine-readable output: [`results.json`](./results.json) · Scoring harness: [`score.mjs`](./score.mjs)

`screenplay-kit` ships a **100% reproducible, zero-copyright-risk** public benchmark suite evaluating deterministic screenplay parsing, `PDF ↔ FDX / Fountain` paragraph-level roundtrip fidelity, FDX `<TagData>` preservation, bilingual EN/CJK handling, and Open Script Breakdown Standard (OSBS v1.0) compliance.

---

## 1. Copyright & Corpus Policy

- **Zero third-party copyrighted scripts** are committed to this repository.
- Every fixture in [`benchmarks/fixtures/`](./fixtures/) is an original or synthetic MIT-licensed screenplay created specifically for deterministic validation:
  - `night-pursuit.fdx` / `night-pursuit.pdf` — Original 6-scene noir thriller short (*Night Pursuit*, 181 paragraphs, 6 6/8 pages).
  - `zh-short-drama.fountain` — Original 5-scene Chinese short drama (*《午夜充电桩》*, CJK `内景.`/`外景.` headers, production numbers `#2A#`, Chinese exact quantities).
  - `edge-dual-dialogue.fountain` — Dual dialogue (`^`), `(CONT'D)`, parentheticals, transitions, and Fountain emphasis (`*italic*`, `**bold**`, `_underline_`).
  - `edge-production-numbers-omitted.fountain` — Alphanumeric production scene numbers (`1A`, `2`, `FB3C`, `A12`), `OMITTED #3#` stripping, and flashback Story Day isolation.
  - `edge-split-scene-numbers.txt` — PDF-kerned split scene numbers (`1 0 INT.` → `10`).
  - `edge-fdx-tagdata.fdx` — Final Draft `<TagData>` with inline `<Text TagNumber="N">` spans, multi-`<DefId>` tags, `<SceneNumber>` off-text tags, `Quantity`, `LinkedCast`, and custom category fallback.
  - `edge-cjk-mixed.txt` — Mixed English & Chinese scene headings (`内景`, `EXT.`, `外景`).

---

## 2. Methodology

Paragraph-level roundtrip accuracy follows strict `(Paragraph Type, Normalized Text)` Longest Common Subsequence (LCS) alignment over `<Content>` paragraphs:

1. **Canonical types**: `Scene Heading`, `Action`, `Character`, `Parenthetical`, `Dialogue`, `Transition` (`General`, `Shot`, `Summary` fold into `Action`).
2. **Normalization**: Unicode `NFKC`, smart quotes/dashes unified (`‘’` → `'`, `“”` → `"`, `–—` → `-`), whitespace collapsed, case-insensitive comparison.
3. **Metrics**:
   - **Exact Match %**: Both `Type` and normalized `Text` match identically in sequence order.
   - **Text Match %**: Normalized `Text` matches regardless of paragraph type.
   - **Precision %**: Matched exact paragraphs divided by output paragraph count (detects duplicate/phantom lines).

---

## 3. Reproducible MIT Corpus Results

Reproduce locally at any time with:

```bash
pnpm build && pnpm bench
```

### Format Roundtrip Fidelity

| Fixture | Pipeline | Reference Paragraphs | Exact Match `(Type, Text)` | Text Match | Precision | Scenes | Elapsed |
| :--- | :--- | ---: | ---: | ---: | ---: | :---: | ---: |
| `night-pursuit.fdx` | `FDX → Courier PDF → FDX` | 181 | **100.00%** (181/181) | 100.00% | 100.00% | 6 → 6 | 83.7 ms |
| `night-pursuit.pdf` | `PDF → FDX` (vs. original FDX) | 181 | **100.00%** (181/181) | 100.00% | 100.00% | 6 → 6 | 11.9 ms |
| `edge-fdx-tagdata.fdx` | `FDX → Courier PDF → FDX` | 6 | **100.00%** (6/6) | 100.00% | 100.00% | 2 → 2 | 5.4 ms |
| `edge-dual-dialogue.fountain` | `Fountain → Courier PDF → FDX` | 25 | **100.00%** (25/25) | 100.00% | 100.00% | 3 → 3 | 6.5 ms |
| `edge-production-numbers-omitted.fountain` | `Fountain → Courier PDF → FDX` | 15 | **100.00%** (15/15) | 100.00% | 100.00% | 4 → 4 | 4.4 ms |
| `zh-short-drama.fountain` | `CJK Fountain → FDX → Fountain → FDX` | 34 | **100.00%** (34/34) | 100.00% | 100.00% | 5 → 5 | 6.7 ms |
| **Aggregate (6 MIT fixtures)** | **All pipelines** | **442** | **100.00% Micro / 100.00% Macro** | **100.00%** | **100.00%** | **26 → 26** | **118.6 ms** |

### Deterministic Edge-Case Suite (`6 / 6` Passed)

| Check ID | Capability Verified | Status | Observed Result |
| :--- | :--- | :---: | :--- |
| `split-scene-numbers` | Split PDF scene numbers (`1 0 INT.` → `10`) | PASS | Recovered 3/3 split scene numbers (`10, 11, 12`) |
| `omitted-and-production-numbers` | Production labels (`1A`, `FB3C`, `A12`), `OMITTED` stripping, flashback Story Days | PASS | 4 active scenes, `OMITTED #3` skipped, flashback isolated (`DAY 2` preserved) |
| `cjk-scene-headers-and-quantities` | Bilingual EN/CJK scene headers (`内景`/`外景`) + exact ZH/EN quantity parsing | PASS | 8/8 EN/CJK headings classified; exact quantities (`2`, `3`, `36`) verified |
| `fdx-tagdata-roundtrip` | Safe bounded FDX `<TagData>` import & lossless inline `TagNumber` export | PASS | 10/10 elements preserved across `<TagData>` roundtrip |
| `xxe-dtd-blocked` | XXE / DTD entity expansion hard-block | PASS | `CorruptedFdxError` thrown before XML scanning |
| `osbs-schema-and-stripboard-dood` | OSBS v1.0 validation (Breakdown + Stripboard + DOOD) & 3-strategy optimizer | PASS | All 3 OSBS schemas valid; *Night Pursuit*: 6 scenes, `6 6/8 pgs`, `5 → 3` company moves |

---

## 4. Bring-Your-Own-Corpus (BYO) Benchmarking

To benchmark `screenplay-kit` on your own private shooting scripts (`.fdx`, `.fountain`, or text-based `.pdf`) without uploading or committing anything:

```bash
# Point --byo at any local directory containing .fdx, .fountain, or .pdf scripts
node benchmarks/score.mjs --byo /path/to/your/private-scripts
```

- For `.fdx` files, the harness runs `FDX → Courier 12pt PDF → FDX` and reports exact `(Type, Text)` LCS fidelity.
- For `.fountain` files, it runs `Fountain → Courier 12pt PDF → FDX` against the direct `Fountain → FDX` reference.
- For `.pdf` files, it runs `PDF → FDX → Re-parse` and reports scene recovery parity and execution latency.
- All processing runs 100% locally in Node.js with zero network calls and zero AI/LLM tokens.
