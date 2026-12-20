# @screenplay-kit/cli

Deterministic, zero-AI-cost command-line tool for film pre-production: parse `.fdx`, `.fountain`, text `.pdf`, and `.txt` screenplays (English & Chinese/CJK), convert formats, calculate Hollywood 1/8th-page counts, build 4-color stripboards, generate Cast Day-Out-of-Days (DOOD), and validate Open Script Breakdown Standard (OSBS v1.0) JSON.

## Usage

```bash
npx -y @screenplay-kit/cli parse script.fdx --format json
npx -y @screenplay-kit/cli convert script.pdf --to fdx -o script.fdx
npx -y @screenplay-kit/cli eighths script.fountain --format table
npx -y @screenplay-kit/cli schedule script.fdx --strategy daylight_first --format csv
npx -y @screenplay-kit/cli dood script.fdx --format table
npx -y @screenplay-kit/cli validate breakdown.json
npx -y @screenplay-kit/cli info --lang zh
```

## Commands

| Command | Description |
| :--- | :--- |
| `parse <file>` | Parse `.fdx` / `.fountain` / `.pdf` / `.txt` into OSBS v1.0 JSON AST (`--format json\|csv\|table`) |
| `convert <file> --to <fdx\|fountain\|pdf\|json>` | Convert screenplay formats deterministically (`-o <path>`, `--no-title-page`, `--scene-numbers`, `--tag-data`) |
| `eighths <file>` | Compute Hollywood 1/8th-page counts, screen time, and shoot-day estimates (`--format table\|json\|csv`, `--pages-per-day <n>`) |
| `schedule <file>` | Build 4-color stripboard with company moves & 12h turnaround warnings (`--strategy fewest_moves\|cast_friendly\|daylight_first`, `--palette osbs\|mms`) |
| `dood <file>` | Generate Cast Day-Out-of-Days (`SW/W/H/WF/SWF/OFF`) (`--format table\|json\|csv`) |
| `validate <json-file>` | Validate JSON against OSBS v1.0 (`--type auto\|breakdown\|stripboard\|dood`) |
| `info` | Show OSBS v1.0 spec info, 15 department codes, 4-color stripboard palette, and maintainer info |

All commands support `--lang en|zh` where applicable.

## License

MIT — Maintained by [ScriptBreakdown.app](https://scriptbreakdown.app).
