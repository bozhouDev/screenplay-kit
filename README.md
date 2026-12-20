# Screenplay Kit (`screenplay-kit`)

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-bozhoudev-screenplay-kit-f12df134/badge.svg)](https://www.tensorblock.co/mcp/servers/github-bozhoudev-screenplay-kit-f12df134)

**Deterministic screenplay parser, PDF↔FDX/Fountain converter, Hollywood 1/8th-page engine, 4-color stripboard & Cast DOOD scheduler, Open Script Breakdown Standard (OSBS v1.0), CLI, and zero-token MCP server.**

[English](./README.md) · [简体中文](./README.zh-CN.md) · [Docs & OSBS v1.0 Spec](https://bozhoudev.github.io/screenplay-kit/en/) · [Public Benchmark](https://bozhoudev.github.io/screenplay-kit/en/benchmark/) · [Local Browser Inspector](https://bozhoudev.github.io/screenplay-kit/en/inspector/)

<!-- BRAND:START:readme-badge-en -->
> Open Script Breakdown Standard (OSBS v1.0.0) · Maintained by ScriptBreakdown.app ([ScriptBreakdown.app](https://scriptbreakdown.app))
<!-- BRAND:END:readme-badge-en -->

---

## Why `screenplay-kit`?

Film pre-production tooling is split between legacy desktop software and opaque cloud suites, while most open-source screenplay libraries only handle Fountain or basic FDX and break on real-world screenplay PDFs (split scene numbers like `1 0 INT.`, dual dialogue, `(MORE)`/`(CONT'D)` page breaks, or Chinese `内景`/`外景` headers).

`screenplay-kit` is an **MIT-licensed, 100% local, zero-AI-cost TypeScript monorepo** built for filmmakers, 1st ADs, film students, developers, and AI agents:

- **Multi-Format Deterministic Parser (`@screenplay-kit/core`)**: Parses `.fdx`, `.fountain`, text-based `.pdf`, and `.txt` into a unified OSBS v1.0 JSON AST with EN & CJK scene header support, production scene numbers (`1A`, `A12`), split PDF number recovery, and `OMITTED` stripping.
- **XXE-Hardened FDX XML & `<TagData>` Round-Trip**: Blocks `<!DOCTYPE>`/`<!ENTITY>` payloads, enforces strict depth/node/character limits (`FDX_XML_LIMITS`), and maps 50+ Final Draft Tagger / Movie Magic category aliases bidirectionally to 15 canonical production departments.
- **Hollywood 1/8th-Page & Runtime Engine**: Standard US Letter Courier 12pt reflow math (`55 lines/page`, Action `60` chars, Dialogue `35` chars, `1 page ≈ 60s`), preserving native `<SceneProperties Length>` when present in `.fdx`.
- **4-Color Stripboard & Cast DOOD Scheduler**: Three deterministic 1st AD optimization strategies (`fewest_moves`, `cast_friendly`, `daylight_first`), company move counts, 12-hour turnaround alerts, Story Days inference, and Cast Day-Out-of-Days (`SW`, `W`, `H`, `WF`, `SWF`, `OFF`) tables.
- **Format Converters**: Pure deterministic `Fountain ↔ FDX`, `PDF → FDX / Fountain`, `FDX / Fountain → Courier 12pt PDF`, and formula-safe CSV export.
- **Zero-Token MCP Server (`@screenplay-kit/mcp`) & CLI (`@screenplay-kit/cli`)**: Plug deterministic screenplay tools directly into Claude Desktop, Claude Code, Cursor, or Codex without burning context tokens on raw XML.
- **Open Script Breakdown Standard (`@screenplay-kit/schema`)**: Draft 2020-12 JSON Schemas and runtime validators for Breakdown Documents, Stripboards, and Cast DOOD.

---

## Monorepo Packages

| Package | Description |
| :--- | :--- |
| [`@screenplay-kit/schema`](./packages/schema) | OSBS v1.0 JSON Schemas, 15-department taxonomy, 4-color stripboard + MMS codes, DOOD states, FDX `<TagData>` maps, validators |
| [`@screenplay-kit/core`](./packages/core) | Deterministic multi-format parser, PDF geometry profiler, XXE-hardened FDX XML, 1/8th-page engine, stripboard & DOOD, converters |
| [`@screenplay-kit/cli`](./packages/cli) | Command-line tool (`screenplay-kit`) for parsing, converting, 1/8th pages, scheduling, DOOD, and schema validation |
| [`@screenplay-kit/mcp`](./packages/mcp) | Zero-token stdio MCP server (`screenplay-kit-mcp`) + Official MCP Registry metadata |
| [`skills/screenplay-kit`](./skills/screenplay-kit/SKILL.md) | Ready-to-use Agent Skill (`SKILL.md`) for Claude Code, Cursor, Codex, and Antigravity |
| [`benchmarks/`](./benchmarks) | Reproducible MIT-only corpus & scoring harness (`pnpm bench`) + BYO-corpus guide |
| [`site/`](./site) | Bilingual (EN/ZH) static docs, OSBS v1.0 Spec, Public Benchmark, GEO files & Browser-Local Inspector |

---

## Quickstart

### CLI

```bash
# Parse a screenplay (.fdx / .fountain / .pdf / .txt) to OSBS v1.0 JSON
npx -y @screenplay-kit/cli parse screenplay.fdx

# Compute Hollywood 1/8th-page counts and estimated runtime
npx -y @screenplay-kit/cli eighths screenplay.fdx

# Build a 4-color Stripboard schedule & detect 12h turnaround conflicts
npx -y @screenplay-kit/cli schedule screenplay.fdx --strategy fewest_moves

# Generate Cast Day-Out-of-Days (DOOD) matrix as table, JSON, or CSV
npx -y @screenplay-kit/cli dood screenplay.fdx --format csv

# Convert between Fountain, FDX, Courier 12pt PDF, and JSON
npx -y @screenplay-kit/cli convert screenplay.pdf --to fdx

# Validate OSBS v1.0 JSON
npx -y @screenplay-kit/cli validate breakdown.json
```

### Zero-Token MCP Server (Claude Desktop / Claude Code / Cursor / Codex)

Add to your MCP configuration (zero API keys required):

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

Or with Claude Code CLI:

```bash
claude mcp add screenplay-kit -- npx -y @screenplay-kit/mcp
```

---

## Public Reproducible Benchmark

`pnpm bench` evaluates parsing, format round-trip conversion, 1/8th-page math, stripboard scheduling, and DOOD exclusively on **MIT-licensed original & synthetic fixtures** (zero copyrighted third-party studio scripts in this repository):

| Metric | Verified Result (`benchmarks/results.json`) |
| :--- | :--- |
| **Micro Exact Match `(Type, Text)`** | **100.00%** (`442 / 442` paragraphs across `6 / 6` fixtures, `26 / 26` scenes) |
| **`night-pursuit.pdf` (`PDF → FDX` vs original FDX)** | **100.00%** (`181 / 181` paragraphs, `6 / 6` scenes, ~11.4ms) |
| **`zh-short-drama.fountain` (《午夜充电桩》 CJK roundtrip)** | **100.00%** (`34 / 34` paragraphs, `5 / 5` scenes) |
| **Edge-Case & Security Checks** | **6 / 6 PASS** (split PDF scene # `1 0 INT.`, `OMITTED`, CJK headers/quantities, `<TagData>` 10/10, XXE/DTD blocked, OSBS v1.0 validation) |

Reproduce locally or test your own private scripts without uploading or committing them:

```bash
pnpm bench
node benchmarks/score.mjs --byo /path/to/local/scripts
```

See [`benchmarks/BENCHMARK.md`](./benchmarks/BENCHMARK.md) and the live [Public Benchmark Page](https://bozhoudev.github.io/screenplay-kit/en/benchmark/) for full per-fixture metrics.

---

## Objective Comparison

<!-- BRAND:START:readme-comparison-en -->
| Capability | `screenplay-kit` (MIT OSS) | Typical OSS Parsers | [ScriptBreakdown.app](https://scriptbreakdown.app) |
| :--- | :---: | :---: | :---: |
| `.fdx` / `.fountain` / `.pdf` / `.txt` deterministic parsing | Full (EN + CJK) | Partial (often Fountain or FDX only) | Full (powered by `screenplay-kit`) |
| Bounded safe FDX XML + `<TagData>` round-trip | Yes (XXE-hardened) | Rare | Yes |
| Hollywood 1/8th-page math & runtime estimate | Yes | Rare | Yes ([Methodology](https://scriptbreakdown.app/methodology)) |
| 4-color Stripboard (3 strategies) + Cast DOOD | Yes | No | Yes ([Stripboard Generator](https://scriptbreakdown.app/shooting-schedule-generator)) |
| CLI + Zero-token MCP Server (`@screenplay-kit/mcp`) | Yes | Rare | Companion OSS |
| Full 15-department AI breakdown & dialogue audit | No (deterministic only) | No | Yes ([Breakdown Sheet](https://scriptbreakdown.app/script-breakdown-sheet)) |
| E&O clearance clues & crew Excel/PDF delivery packs | No | No | Yes ([Sample Breakdown](https://scriptbreakdown.app/sample-breakdown)) |
<!-- BRAND:END:readme-comparison-en -->

---

## Development & Brand Sync

```bash
pnpm install
pnpm sync:brand   # Syncs brand.config.json -> READMEs, llms*.txt, site/, packages/mcp/
pnpm build
pnpm typecheck
pnpm test
pnpm bench
pnpm site:build   # Generates static bilingual site + GEO assets in site/dist/
```

---

## Maintainer & Companion Ecosystem

<!-- BRAND:START:readme-maintainer-en -->
screenplay-kit is MIT-licensed and 100% deterministic (zero LLM calls). Maintained by ScriptBreakdown.app — when a production needs full 15-department AI element tagging, E&O clearance review, or formatted 1st AD Excel/PDF delivery packs, ScriptBreakdown.app builds on top of this same open schema.

- **Format Conversion & Formatting**: [PDF to FDX Converter](https://scriptbreakdown.app/pdf-to-fdx) · [FDX to PDF Converter](https://scriptbreakdown.app/fdx-to-pdf) · [Screenplay Formatter](https://scriptbreakdown.app/script-formatter)
- **Pre-Production Reference**: [1/8th-Page & Breakdown Methodology](https://scriptbreakdown.app/methodology) · [Shooting Schedule & Stripboard Generator](https://scriptbreakdown.app/shooting-schedule-generator) · [Live Sample Breakdown (Night Pursuit)](https://scriptbreakdown.app/sample-breakdown)
- **Full AI Breakdown & Delivery Packs**: [15-Department Script Breakdown Sheet](https://scriptbreakdown.app/script-breakdown-sheet) · [Call Sheet Generator](https://scriptbreakdown.app/call-sheet-generator)
<!-- BRAND:END:readme-maintainer-en -->

---

## License

[MIT](./LICENSE) © Screenplay Kit Contributors
