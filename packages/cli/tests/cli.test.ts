import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validateBreakdownDocument,
  validateDood,
  validateStripboard,
} from '@screenplay-kit/schema';
import { afterAll, describe, expect, it } from 'vitest';
import { runCli } from '../src/cli.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const FIXTURES = path.join(REPO_ROOT, 'benchmarks', 'fixtures');
const NIGHT_PURSUIT_FDX = path.join(FIXTURES, 'night-pursuit.fdx');
const NIGHT_PURSUIT_PDF = path.join(FIXTURES, 'night-pursuit.pdf');
const TAGDATA_FDX = path.join(FIXTURES, 'edge-fdx-tagdata.fdx');
const ZH_DRAMA = path.join(FIXTURES, 'zh-short-drama.fountain');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screenplay-kit-cli-'));

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function execInProcess(argv: string[], brandConfigPath?: string) {
  let stdout = '';
  let stderr = '';
  const binaryChunks: Uint8Array[] = [];
  const exitCode = await runCli(argv, {
    brandConfigPath,
    io: {
      stdout: (chunk) => {
        if (typeof chunk === 'string') stdout += chunk;
        else binaryChunks.push(chunk);
      },
      stderr: (chunk) => {
        stderr += chunk;
      },
    },
  });
  return {
    exitCode,
    stdout,
    stderr,
    binary: binaryChunks.length > 0 ? Buffer.concat(binaryChunks) : undefined,
  };
}

describe('@screenplay-kit/cli', () => {
  it('renders --help with brand footer and respects placements.cliHelp=false', async () => {
    const enHelp = await execInProcess(['--help']);
    expect(enHelp.exitCode).toBe(0);
    expect(enHelp.stdout).toContain('screenplay-kit');
    expect(enHelp.stdout).toContain('ScriptBreakdown.app');

    const zhHelp = await execInProcess(['--help', '--lang', 'zh']);
    expect(zhHelp.exitCode).toBe(0);
    expect(zhHelp.stdout).toContain('开放剧本拆解规范');
    expect(zhHelp.stdout).toContain('ScriptBreakdown.app');

    const disabledBrandPath = path.join(tmpDir, 'brand-no-cli-help.json');
    const original = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'brand.config.json'), 'utf8')
    );
    original.placements.cliHelp = false;
    fs.writeFileSync(disabledBrandPath, JSON.stringify(original, null, 2));

    const silentHelp = await execInProcess(['--help'], disabledBrandPath);
    expect(silentHelp.exitCode).toBe(0);
    expect(silentHelp.stdout).not.toContain('ScriptBreakdown.app');
  });

  it('parses FDX, PDF, and Chinese Fountain into valid OSBS JSON, CSV, and table', async () => {
    const resJson = await execInProcess(['parse', NIGHT_PURSUIT_FDX, '--format', 'json']);
    expect(resJson.exitCode).toBe(0);
    const parsed = JSON.parse(resJson.stdout);
    expect(parsed.scenes).toHaveLength(6);
    expect(parsed.totalEighths).toBe(54);
    expect(validateBreakdownDocument(parsed).valid).toBe(true);

    const resPdf = await execInProcess(['parse', NIGHT_PURSUIT_PDF, '--format', 'json']);
    expect(resPdf.exitCode).toBe(0);
    expect(JSON.parse(resPdf.stdout).scenes).toHaveLength(6);

    const resCsv = await execInProcess(['parse', NIGHT_PURSUIT_FDX, '--format', 'csv']);
    expect(resCsv.exitCode).toBe(0);
    expect(resCsv.stdout).toContain('Scene #,INT/EXT,Location');

    const resZhTable = await execInProcess([
      'parse',
      ZH_DRAMA,
      '--format',
      'table',
      '--lang',
      'zh',
    ]);
    expect(resZhTable.exitCode).toBe(0);
    expect(resZhTable.stdout).toContain('5 场');
  });

  it('converts between PDF, FDX (with TagData), Fountain, and Courier PDF', async () => {
    const pdfToFdx = await execInProcess(['convert', NIGHT_PURSUIT_PDF, '--to', 'fdx']);
    expect(pdfToFdx.exitCode).toBe(0);
    expect(pdfToFdx.stdout).toContain('<FinalDraft');
    expect(pdfToFdx.stdout).toContain('Scene Heading');

    const fdxToFountain = await execInProcess([
      'convert',
      NIGHT_PURSUIT_FDX,
      '--to',
      'fountain',
    ]);
    expect(fdxToFountain.exitCode).toBe(0);
    expect(fdxToFountain.stdout).toContain('INT.');

    const taggedFdx = await execInProcess([
      'convert',
      TAGDATA_FDX,
      '--to',
      'fdx',
      '--tag-data',
    ]);
    expect(taggedFdx.exitCode).toBe(0);
    expect(taggedFdx.stdout).toContain('<TagData>');

    const outPdf = path.join(tmpDir, 'night-pursuit-out.pdf');
    const fdxToPdf = await execInProcess([
      'convert',
      NIGHT_PURSUIT_FDX,
      '--to',
      'pdf',
      '-o',
      outPdf,
    ]);
    expect(fdxToPdf.exitCode).toBe(0);
    const pdfBytes = fs.readFileSync(outPdf);
    expect(pdfBytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('computes Hollywood 1/8th-page breakdown in table, json, and csv formats', async () => {
    const resJson = await execInProcess(['eighths', NIGHT_PURSUIT_FDX, '--format', 'json']);
    expect(resJson.exitCode).toBe(0);
    const data = JSON.parse(resJson.stdout);
    expect(data.totalEighths).toBe(54);
    expect(data.totalPagesFormatted).toBe('6 6/8 pgs');
    expect(data.scenes).toHaveLength(6);

    const resTableZh = await execInProcess([
      'eighths',
      NIGHT_PURSUIT_FDX,
      '--format',
      'table',
      '--lang',
      'zh',
    ]);
    expect(resTableZh.exitCode).toBe(0);
    expect(resTableZh.stdout).toContain('6 6/8 pgs');

    const resCsv = await execInProcess(['eighths', NIGHT_PURSUIT_FDX, '--format', 'csv']);
    expect(resCsv.exitCode).toBe(0);
    expect(resCsv.stdout).toContain('Scene #,Start Page,Eighths');
  });

  it('builds 4-color stripboards across strategies and validates OSBS schema', async () => {
    for (const strategy of ['fewest_moves', 'cast_friendly', 'daylight_first']) {
      const res = await execInProcess([
        'schedule',
        NIGHT_PURSUIT_FDX,
        '--strategy',
        strategy,
        '--format',
        'json',
      ]);
      expect(res.exitCode).toBe(0);
      const doc = JSON.parse(res.stdout);
      expect(doc.strategy).toBe(strategy);
      expect(validateStripboard(doc).valid).toBe(true);
    }

    const tableRes = await execInProcess([
      'schedule',
      NIGHT_PURSUIT_FDX,
      '--strategy',
      'daylight_first',
      '--palette',
      'mms',
      '--format',
      'table',
    ]);
    expect(tableRes.exitCode).toBe(0);
    expect(tableRes.stdout).toContain('Palette: MMS');

    const csvRes = await execInProcess([
      'schedule',
      NIGHT_PURSUIT_FDX,
      '--format',
      'csv',
    ]);
    expect(csvRes.exitCode).toBe(0);
    expect(csvRes.stdout).toContain('Shoot Day,Scene #,Strip Type');
  });

  it('generates Cast DOOD in JSON, CSV, and table formats', async () => {
    const resJson = await execInProcess(['dood', NIGHT_PURSUIT_FDX, '--format', 'json']);
    expect(resJson.exitCode).toBe(0);
    const doc = JSON.parse(resJson.stdout);
    expect(validateDood(doc).valid).toBe(true);
    expect(doc.rows.length).toBeGreaterThan(0);

    const resCsv = await execInProcess(['dood', NIGHT_PURSUIT_FDX, '--format', 'csv']);
    expect(resCsv.exitCode).toBe(0);
    expect(resCsv.stdout).toContain('Cast ID,Character,Scenes');

    const resTable = await execInProcess([
      'dood',
      NIGHT_PURSUIT_FDX,
      '--format',
      'table',
      '--lang',
      'zh',
    ]);
    expect(resTable.exitCode).toBe(0);
    expect(resTable.stdout).toContain('演员戏份表 (DOOD)');
  });

  it('validates valid and invalid OSBS JSON documents and prints info', async () => {
    const breakdownPath = path.join(tmpDir, 'valid-breakdown.json');
    await execInProcess(['parse', NIGHT_PURSUIT_FDX, '--format', 'json', '-o', breakdownPath]);

    const validRes = await execInProcess(['validate', breakdownPath, '--format', 'json']);
    expect(validRes.exitCode).toBe(0);
    expect(JSON.parse(validRes.stdout).valid).toBe(true);

    const invalidPath = path.join(tmpDir, 'invalid-breakdown.json');
    fs.writeFileSync(
      invalidPath,
      JSON.stringify({ schemaVersion: '1.0.0', title: '', format: 'unknown', totalEighths: -1, scenes: [] })
    );
    const invalidRes = await execInProcess(['validate', invalidPath, '--format', 'json']);
    expect(invalidRes.exitCode).toBe(1);
    const invalidReport = JSON.parse(invalidRes.stdout);
    expect(invalidReport.valid).toBe(false);
    expect(invalidReport.errorCount).toBeGreaterThan(0);

    const infoJson = await execInProcess(['info', '--format', 'json']);
    expect(infoJson.exitCode).toBe(0);
    const info = JSON.parse(infoJson.stdout);
    expect(info.specification.version).toBe('1.0.0');
    expect(info.specification.departments).toHaveLength(15);
    expect(info.maintainer.domain).toBe('https://scriptbreakdown.app');
  });

  it('smoke-tests compiled dist/bin.js when built', () => {
    const binPath = path.resolve(__dirname, '..', 'dist', 'bin.js');
    if (!fs.existsSync(binPath)) {
      return;
    }
    const out = execFileSync(process.execPath, [binPath, 'eighths', NIGHT_PURSUIT_FDX, '--format', 'json'], {
      encoding: 'utf8',
    });
    const parsed = JSON.parse(out);
    expect(parsed.totalEighths).toBe(54);
  });
});
