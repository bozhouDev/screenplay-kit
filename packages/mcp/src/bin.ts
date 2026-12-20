#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { BrandLocale } from './brand.generated.js';
import { createScreenplayMcpServer } from './server.js';

function resolveLocale(): BrandLocale {
  const args = process.argv.slice(2);
  const langIdx = args.findIndex((a) => a === '--lang' || a === '-l');
  const cliLang =
    langIdx !== -1 && args[langIdx + 1]
      ? args[langIdx + 1]
      : args.find((a) => a.startsWith('--lang='))?.split('=')[1];
  const raw = (cliLang ?? process.env.SCREENPLAY_KIT_LANG ?? 'en').toLowerCase();
  return raw === 'zh' || raw === 'zh-cn' ? 'zh' : 'en';
}

async function main(): Promise<void> {
  const server = createScreenplayMcpServer({ locale: resolveLocale() });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error(
    'Fatal error starting screenplay-kit-mcp:',
    error instanceof Error ? error.message : String(error)
  );
  process.exit(1);
});
