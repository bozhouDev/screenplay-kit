import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, describe, expect, it } from 'vitest';
import {
  BRAND_CONFIG,
  MCP_TOOL_NAMES,
  createScreenplayMcpServer,
} from '../src/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const FIXTURES = path.join(REPO_ROOT, 'benchmarks', 'fixtures');
const NIGHT_PURSUIT_FDX = path.join(FIXTURES, 'night-pursuit.fdx');
const NIGHT_PURSUIT_PDF = path.join(FIXTURES, 'night-pursuit.pdf');
const ZH_DRAMA = path.join(FIXTURES, 'zh-short-drama.fountain');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screenplay-kit-mcp-'));

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function connectInMemory(options?: Parameters<typeof createScreenplayMcpServer>[0]) {
  const server = createScreenplayMcpServer(options);
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return { server, client };
}

function getTextContent(result: Awaited<ReturnType<Client['callTool']>>): string {
  const blocks = result.content as Array<{ type: string; text?: string }>;
  const first = blocks.find((b) => b.type === 'text');
  return first?.text ?? '';
}

describe('@screenplay-kit/mcp', () => {
  it('registers all 7 deterministic tools and exposes brand-driven instructions', async () => {
    const { client, server } = await connectInMemory({ locale: 'en' });
    try {
      const instructions = client.getInstructions();
      expect(instructions).toContain('15-department AI breakdown');
      expect(instructions).toContain(BRAND_CONFIG.links.home);

      const listed = await client.listTools();
      const names = listed.tools.map((t) => t.name);
      expect(names).toEqual([...MCP_TOOL_NAMES]);
      expect(names).toHaveLength(7);
    } finally {
      await client.close();
      await server.close();
    }

    const { client: zhClient, server: zhServer } = await connectInMemory({ locale: 'zh' });
    try {
      expect(zhClient.getInstructions()).toContain('确定性剧本工具');
    } finally {
      await zhClient.close();
      await zhServer.close();
    }

    const { client: quietClient, server: quietServer } = await connectInMemory({
      includeBrandInstructions: false,
    });
    try {
      expect(quietClient.getInstructions()).toBeUndefined();
    } finally {
      await quietClient.close();
      await quietServer.close();
    }
  });

  it('executes all 7 tools deterministically on MIT fixtures and inline text', async () => {
    const { client, server } = await connectInMemory();
    try {
      // 1. parse_screenplay (file_path + inline Chinese content)
      const parsedRes = await client.callTool({
        name: 'parse_screenplay',
        arguments: { file_path: NIGHT_PURSUIT_FDX },
      });
      expect(parsedRes.isError).toBeFalsy();
      const parsedDoc = JSON.parse(getTextContent(parsedRes));
      expect(parsedDoc.scenes).toHaveLength(6);
      expect(parsedDoc.totalEighths).toBe(54);

      const zhText = fs.readFileSync(ZH_DRAMA, 'utf8');
      const parsedZhRes = await client.callTool({
        name: 'parse_screenplay',
        arguments: { content: zhText, file_name: 'zh-short-drama.fountain', include_blocks: false },
      });
      const parsedZh = JSON.parse(getTextContent(parsedZhRes));
      expect(parsedZh.scenes).toHaveLength(5);
      expect(parsedZh.scenes[0].blockCount).toBeGreaterThan(0);

      // 2. convert_screenplay (PDF -> FDX, and FDX -> PDF file)
      const pdfToFdx = await client.callTool({
        name: 'convert_screenplay',
        arguments: { file_path: NIGHT_PURSUIT_PDF, to: 'fdx' },
      });
      expect(pdfToFdx.isError).toBeFalsy();
      expect(getTextContent(pdfToFdx)).toContain('<FinalDraft');

      const outPdf = path.join(tmpDir, 'mcp-out.pdf');
      const fdxToPdf = await client.callTool({
        name: 'convert_screenplay',
        arguments: { file_path: NIGHT_PURSUIT_FDX, to: 'pdf', output_path: outPdf },
      });
      const pdfMeta = JSON.parse(getTextContent(fdxToPdf));
      expect(pdfMeta.to).toBe('pdf');
      expect(pdfMeta.bytesWritten).toBeGreaterThan(1000);
      expect(fs.readFileSync(outPdf).subarray(0, 5).toString('ascii')).toBe('%PDF-');

      // 3. calculate_eighths
      const eighthsRes = await client.callTool({
        name: 'calculate_eighths',
        arguments: { file_path: NIGHT_PURSUIT_FDX, pages_per_day: 5 },
      });
      const eighths = JSON.parse(getTextContent(eighthsRes));
      expect(eighths.totalEighths).toBe(54);
      expect(eighths.totalPagesFormatted).toBe('6 6/8 pgs');

      // 4. generate_shoot_report
      const reportRes = await client.callTool({
        name: 'generate_shoot_report',
        arguments: { file_path: NIGHT_PURSUIT_FDX },
      });
      const report = JSON.parse(getTextContent(reportRes));
      expect(report.sceneCount).toBe(6);
      expect(report.scriptOrderMoves).toBe(5);
      expect(report.optimizedMoves).toBe(3);

      // 5. optimize_stripboard
      const stripRes = await client.callTool({
        name: 'optimize_stripboard',
        arguments: {
          file_path: NIGHT_PURSUIT_FDX,
          strategy: 'daylight_first',
          format: 'json',
        },
      });
      const stripboard = JSON.parse(getTextContent(stripRes));
      expect(stripboard.strategy).toBe('daylight_first');
      expect(stripboard.strategyComparison).toBeDefined();

      // 6. calculate_cast_dood
      const doodRes = await client.callTool({
        name: 'calculate_cast_dood',
        arguments: { file_path: NIGHT_PURSUIT_FDX, format: 'json' },
      });
      const dood = JSON.parse(getTextContent(doodRes));
      expect(dood.rows.length).toBeGreaterThan(0);

      const doodCsvRes = await client.callTool({
        name: 'calculate_cast_dood',
        arguments: { file_path: NIGHT_PURSUIT_FDX, format: 'csv' },
      });
      expect(getTextContent(doodCsvRes)).toContain('Cast ID,Character,Scenes');

      // 7. validate_breakdown_schema (valid + invalid)
      const validCheck = await client.callTool({
        name: 'validate_breakdown_schema',
        arguments: { json: parsedDoc, document_type: 'auto' },
      });
      expect(JSON.parse(getTextContent(validCheck)).valid).toBe(true);

      const invalidCheck = await client.callTool({
        name: 'validate_breakdown_schema',
        arguments: {
          json: { title: '', format: 'docx', totalEighths: -5, scenes: [] },
          document_type: 'breakdown',
        },
      });
      const invalidPayload = JSON.parse(getTextContent(invalidCheck));
      expect(invalidPayload.valid).toBe(false);
      expect(invalidPayload.errorCount).toBeGreaterThan(0);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('ships valid mcp.json and server.json registry metadata', () => {
    const pkgDir = path.resolve(__dirname, '..');
    const mcpJson = JSON.parse(fs.readFileSync(path.join(pkgDir, 'mcp.json'), 'utf8'));
    expect(mcpJson.mcpServers['screenplay-kit'].command).toBe('npx');
    expect(mcpJson.mcpServers['screenplay-kit'].args).toEqual(['-y', '@screenplay-kit/mcp']);

    const serverJson = JSON.parse(fs.readFileSync(path.join(pkgDir, 'server.json'), 'utf8'));
    expect(serverJson.name).toBe('io.github.bozhouDev/screenplay-kit');
    expect(serverJson.version).toBe(BRAND_CONFIG.project.version);
    expect(serverJson.packages[0].identifier).toBe('@screenplay-kit/mcp');
    expect(serverJson.packages[0].transport.type).toBe('stdio');
  });

  it('smoke-tests compiled dist/bin.js over real stdio JSON-RPC when built', async () => {
    const binPath = path.resolve(__dirname, '..', 'dist', 'bin.js');
    if (!fs.existsSync(binPath)) {
      return;
    }

    const child = spawn(process.execPath, [binPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const responses: Array<Record<string, unknown>> = [];
    let buffer = '';

    const waitForId = (id: number) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error(`Timed out waiting for JSON-RPC response id=${id}`)),
          8000
        );
        const check = () => {
          const hit = responses.find((r) => r.id === id);
          if (hit) {
            clearTimeout(timeout);
            resolve(hit);
          }
        };
        child.stdout.on('data', (chunk: Buffer) => {
          buffer += chunk.toString('utf8');
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            try {
              responses.push(JSON.parse(trimmed));
            } catch {
              // ignore non-json
            }
          }
          check();
        });
        check();
      });

    try {
      const send = (msg: Record<string, unknown>) => {
        child.stdin.write(`${JSON.stringify(msg)}\n`);
      };

      send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'stdio-smoke', version: '1.0.0' },
        },
      });
      const initResp = await waitForId(1);
      const initResult = initResp.result as { instructions?: string };
      expect(initResult.instructions).toContain(BRAND_CONFIG.links.home);

      send({ jsonrpc: '2.0', method: 'notifications/initialized' });

      send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
      const listResp = await waitForId(2);
      const tools = (listResp.result as { tools: Array<{ name: string }> }).tools;
      expect(tools.map((t) => t.name)).toEqual([...MCP_TOOL_NAMES]);

      send({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'calculate_eighths',
          arguments: { file_path: NIGHT_PURSUIT_FDX },
        },
      });
      const callResp = await waitForId(3);
      const content = (callResp.result as { content: Array<{ text: string }> }).content;
      expect(JSON.parse(content[0].text).totalEighths).toBe(54);
    } finally {
      child.kill();
    }
  });
});
