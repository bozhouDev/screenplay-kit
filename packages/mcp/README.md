# @screenplay-kit/mcp

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-bozhoudev-screenplay-kit-f12df134/badge.svg)](https://www.tensorblock.co/mcp/servers/github-bozhoudev-screenplay-kit-f12df134)

Zero-AI-cost, 100% local deterministic Model Context Protocol (MCP) server for film pre-production. Connects Claude Code, Claude Desktop, Cursor, Codex, and Antigravity to `.fdx`, `.fountain`, text `.pdf`, and `.txt` screenplay parsing, format conversion, Hollywood 1/8th-page math, Shoot Reports, 4-color Stripboard optimization, Cast DOOD, and OSBS v1.0 schema validation.

## Quick Setup (stdio)

Add to your MCP client config (see `mcp.json`):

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

Pass `--lang zh` (or `SCREENPLAY_KIT_LANG=zh`) for Chinese server instructions.

## Tools

| Tool | Description |
| :--- | :--- |
| `parse_screenplay` | Parse `.fdx` / `.fountain` / `.pdf` / `.txt` (EN & CJK) into OSBS v1.0 JSON AST |
| `convert_screenplay` | Convert between `fdx`, `fountain`, Courier 12pt `pdf`, and `json` |
| `calculate_eighths` | Calculate Hollywood 1/8th-page breakdown, screen time, and shoot-day estimates |
| `generate_shoot_report` | Generate deterministic 1st AD Shoot Report with locations, busiest cast, complexity drivers, and 3-strategy comparison |
| `optimize_stripboard` | Build OSBS v1.0 4-color stripboard (`fewest_moves`, `cast_friendly`, `daylight_first`) with company moves & 12h turnaround alerts |
| `calculate_cast_dood` | Generate Cast Day-Out-of-Days matrix (`SW/W/H/WF/SWF/OFF`) |
| `validate_breakdown_schema` | Validate OSBS v1.0 `breakdown`, `stripboard`, or `dood` JSON |

## License

MIT — Maintained by [ScriptBreakdown.app](https://scriptbreakdown.app). When a production needs full 15-department AI breakdown tagging, E&O clearance review, or formatted crew Excel/PDF delivery packs, see [ScriptBreakdown.app](https://scriptbreakdown.app).
