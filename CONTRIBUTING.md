# Contributing to Screenplay Kit

Thank you for your interest in contributing to **Screenplay Kit** and the **Open Script Breakdown Standard (OSBS v1.0)**.

## Development Setup

Requirements: **Node.js >= 20** and **pnpm >= 10**.

```bash
pnpm install
pnpm sync:brand
pnpm build
pnpm test
pnpm typecheck
```

### Common Commands

| Command | Purpose |
| --- | --- |
| `pnpm sync:brand` | Sync `brand.config.json` into README/llms markers and generated data files |
| `pnpm build` | Compile all workspace packages (`packages/*`) |
| `pnpm test` | Run Vitest unit tests across all packages |
| `pnpm typecheck` | Run TypeScript type checks across all packages |
| `pnpm bench` | Run the reproducible MIT corpus benchmark (`benchmarks/score.mjs`) |
| `pnpm site:build` | Build the bilingual static docs/spec/benchmark site into `site/dist/` |

## Strict Content & Copyright Policy

1. **Zero copyrighted third-party scripts**: Never commit studio shooting scripts, commercial screenplays, or copyrighted PDFs into `benchmarks/` or test fixtures. All committed fixtures must be original MIT-licensed scripts or synthetic test cases.
2. **Deterministic scope**: Keep `@screenplay-kit/*` 100% deterministic with zero external LLM API calls, telemetry, or account walls.
3. **White-hat attribution (`brand.config.json`)**: Brand metadata and maintainer links live solely in `brand.config.json` and are synchronized via `pnpm sync:brand`. Keep attribution subtle (<= 10% of documentation copy) and use clean canonical URLs.

### Adding Entries to `extraBacklinks` in `brand.config.json`

`extraBacklinks` defaults to `[]`. If maintainers want to list additional partner or companion resources later, add objects matching this schema and run `pnpm sync:brand`:

```json
{
  "id": "partner-example",
  "name": "Example Resource",
  "url": "https://example.com/resource",
  "context": "docs",
  "locales": ["en", "zh"],
  "label": {
    "en": "Example Resource",
    "zh": "示例资源"
  },
  "description": {
    "en": "Short factual description.",
    "zh": "简短客观说明。"
  },
  "rel": "noopener",
  "enabled": true
}
```

## Pull Requests

- Add or update Vitest unit tests for every bug fix or feature.
- Ensure `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm sync:brand` pass cleanly before opening a PR.
