# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| `0.1.x` | Yes |

## Security Design Principles

`screenplay-kit` parses untrusted screenplay files (`.fdx` XML, `.fountain`, `.pdf`, `.txt`) locally. Key hardening guarantees include:

- **XML / XXE Defense**: Final Draft `.fdx` parsing rejects `<!DOCTYPE>` and `<!ENTITY>` declarations and enforces hard bounds on nesting depth, node count, attribute length, decoded character count, and tag counts (`FDX_XML_LIMITS`).
- **Spreadsheet Formula Injection Protection**: CSV exports neutralize leading `=`, `+`, `-`, `@`, tab, and carriage-return characters.
- **Zero Network Exfiltration**: Core parsing, scheduling, DOOD, schema validation, CLI, and MCP tools execute locally without outbound API calls.

## Reporting a Vulnerability

Please report security issues privately by emailing **support@scriptbreakdown.app** with:

1. Affected package (`@screenplay-kit/schema`, `@screenplay-kit/core`, `@screenplay-kit/cli`, `@screenplay-kit/mcp`, or `site`).
2. Minimal reproduction input or steps.
3. Expected vs. observed behavior.

We aim to acknowledge reports within 48 hours and coordinate a fix before public disclosure.
