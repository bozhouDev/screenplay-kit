# Changelog

All notable changes to `screenplay-kit` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

- **Web Changelog (EN / ZH)**: [English](https://bozhoudev.github.io/screenplay-kit/en/changelog/) · [中文](https://bozhoudev.github.io/screenplay-kit/zh/changelog/)
- **Maintainer Platform Changelog**: [ScriptBreakdown.app Changelog](https://scriptbreakdown.app/changelog)

---

## [0.1.0] - 2026-12-20

Initial public MIT open-source release of `screenplay-kit` — a 100% local, zero-LLM-cost TypeScript monorepo for deterministic film pre-production.

### Added

- **Open Script Breakdown Standard (`@screenplay-kit/schema@0.1.0`)**
  - Published JSON Schema Draft 2020-12 definitions for `BreakdownDocument`, `StripboardDocument`, and `DoodDocument` (OSBS v1.0.0).
  - Defined the canonical 15-department bilingual taxonomy (`CA`..`EQ` across 5 families), dark-UI and print-paper hex palettes, and 50+ bidirectional Final Draft `<TagCategory>` / Movie Magic Scheduling aliases.
  - Defined the 4-color Hollywood stripboard standard (`int-day`, `ext-day`, `int-night`, `ext-night`) with both OSBS and classic MMS color palettes, Cast Day-Out-of-Days (`SW`, `W`, `H`, `WF`, `SWF`, `OFF`) status codes, and strict `FDX_XML_LIMITS`.
  - Shipped zero-dependency runtime validators (`validateBreakdownDocument`, `validateStripboard`, `validateDood`).
- **Deterministic Core Engine (`@screenplay-kit/core@0.1.0`)**
  - Multi-format screenplay parser supporting `.fdx`, `.fountain`, text-based `.pdf` (two-pass column geometry profiling), and `.txt` with both English (`INT.`/`EXT.`) and Chinese (`内景`/`外景`) scene heading support, production scene numbers (`1A`, `A12`, `FB3C`), split PDF scene-number recovery (`1 0 INT.`), and `OMITTED` stripping.
  - XXE-hardened FDX XML parser & writer blocking `<!DOCTYPE>` / `<!ENTITY>` declarations with depth/node/character bounds and lossless `<TagData>` round-trip.
  - Hollywood 1/8th-page & runtime reflow engine (US Letter Courier 12pt, 55 lines/page baseline, Action 60 chars, Dialogue 35 chars, Parenthetical 25 chars; preserves native `<SceneProperties Length>` when present).
  - 4-color Stripboard scheduler implementing 3 deterministic 1st AD strategies (`fewest_moves`, `cast_friendly`, `daylight_first`), company-move metrics, 12-hour night-to-day turnaround conflict detection, Story Days inference, Shoot Report summary, and Cast DOOD matrix with formula-safe CSV export.
  - Pure deterministic converters: `Fountain ↔ FDX`, `PDF → FDX / Fountain`, `FDX / Fountain → Courier 12pt PDF`, and OSBS JSON.
- **CLI (`@screenplay-kit/cli@0.1.0`)**
  - `screenplay-kit` command-line tool (`parse`, `convert`, `eighths`, `schedule`, `dood`, `validate`, `info`) with table, JSON, and formula-safe CSV output formats and bilingual (`--lang en|zh`) help/output.
- **Zero-Token MCP Server (`@screenplay-kit/mcp@0.1.0`) & Agent Skill**
  - Local stdio MCP server exposing 7 deterministic screenplay tools (`parse_screenplay`, `convert_screenplay`, `calculate_eighths`, `generate_shoot_report`, `optimize_stripboard`, `calculate_cast_dood`, `validate_breakdown_schema`) for Claude Desktop, Claude Code, Cursor, and Codex.
  - Registered in the **Official MCP Registry** as `io.github.bozhouDev/screenplay-kit` (`v0.1.0`).
  - Bundled reusable Agent Skill at `skills/screenplay-kit/SKILL.md`.
- **Reproducible MIT Benchmark Suite (`benchmarks/`)**
  - Verified **100.00% micro exact match (`442/442` paragraphs across 6 round-trip fixtures, `26/26` scenes recovered)** and **6/6 edge-case & security checks** using 100% MIT-licensed original & synthetic fixtures (zero copyrighted studio PDFs).
  - Added `--byo <dir>` offline evaluation mode for private local script corpora.
- **Bilingual Documentation, Open Spec & Browser-Local Inspector (`site/`)**
  - Deployed pre-rendered EN/ZH static site to GitHub Pages (`https://bozhoudev.github.io/screenplay-kit/`) with OSBS v1.0 spec, reproducible benchmark tables, CLI & MCP setup guide, and a 100% client-side Browser Inspector (zero uploads).
  - Published GEO machine indexes (`llms.txt`, `llms-full.txt`, `.md` page mirrors, `sitemap.xml` with `hreflang`, `robots.txt` welcoming search & AI crawlers, JSON-LD).
- **Package Distribution**
  - Published all 4 scoped packages under the `@screenplay-kit` npm organization on `https://registry.npmjs.org/`: `@screenplay-kit/schema@0.1.0`, `@screenplay-kit/core@0.1.0`, `@screenplay-kit/cli@0.1.0`, and `@screenplay-kit/mcp@0.1.0`.

[0.1.0]: https://github.com/bozhouDev/screenplay-kit/releases/tag/v0.1.0
