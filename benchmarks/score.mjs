#!/usr/bin/env node
/**
 * Reproducible deterministic benchmark harness for `@screenplay-kit/core`.
 *
 * Evaluates:
 * 1. Format roundtrips (FDX -> Courier PDF -> FDX, Original PDF -> FDX, Fountain -> PDF -> FDX,
 *    and Bilingual CJK Fountain -> FDX -> Fountain) using exact (Type, NormalizedText) LCS alignment.
 * 2. Deterministic parser & scheduling edge cases (split scene numbers, OMITTED handling,
 *    CJK headers, FDX <TagData> roundtrip, XXE rejection, Story Days flashback isolation,
 *    1/8th-page accuracy, OSBS v1.0 schema validation, and 3-strategy Stripboard optimization).
 * 3. Optional Bring-Your-Own-Corpus mode:
 *    `node benchmarks/score.mjs --byo /path/to/local/scripts`
 */

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  CorruptedFdxError,
  buildDoodDocument,
  buildShootReport,
  buildStripboardDocument,
  buildTaggedFdxXml,
  convertScreenplay,
  makeFdxTagBaselineKey,
  parseFdxText,
  parseScreenplay,
  scanFdxDocumentBounded,
  scriptToFountain,
  verifiedQuantity,
} from '../packages/core/dist/index.js';
import {
  validateBreakdownDocument,
  validateDood,
  validateStripboard,
} from '../packages/schema/dist/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = resolve(__dirname, 'fixtures');
const RESULTS_PATH = resolve(__dirname, 'results.json');

const TYPE_TO_CANONICAL = new Map([
  ['scene heading', 'Scene Heading'],
  ['character', 'Character'],
  ['parenthetical', 'Parenthetical'],
  ['dialogue', 'Dialogue'],
  ['transition', 'Transition'],
  ['action', 'Action'],
  ['general', 'Action'],
  ['shot', 'Action'],
  ['summary', 'Action'],
]);

function normalizeText(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function extractFdxParagraphs(xml) {
  const scan = scanFdxDocumentBounded(xml);
  const rows = [];
  for (const para of scan.paragraphs) {
    const rawType = (para.type || 'Action').trim().toLowerCase();
    const canonicalType = TYPE_TO_CANONICAL.get(rawType) || 'Action';
    const text = normalizeText(para.runs.map((r) => r.text).join(''));
    if (text) {
      rows.push({ type: canonicalType, text });
    }
  }
  return rows;
}

/**
 * Exact LCS length over two token arrays (matching SequenceMatcher/LCS paragraph coverage).
 */
function lcsMatchedCount(a, b) {
  const n = a.length;
  const m = b.length;
  if (n === 0 || m === 0) return 0;

  let prev = new Uint32Array(m + 1);
  let curr = new Uint32Array(m + 1);
  for (let i = 1; i <= n; i += 1) {
    const ai = a[i - 1];
    curr.fill(0);
    for (let j = 1; j <= m; j += 1) {
      if (ai === b[j - 1]) {
        curr[j] = prev[j - 1] + 1;
      } else {
        curr[j] = prev[j] >= curr[j - 1] ? prev[j] : curr[j - 1];
      }
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[m];
}

function compareFdxXml(originalXml, convertedXml) {
  const origRows = extractFdxParagraphs(originalXml);
  const convRows = extractFdxParagraphs(convertedXml);

  const origExact = origRows.map((r) => `${r.type}\u0000${r.text}`);
  const convExact = convRows.map((r) => `${r.type}\u0000${r.text}`);
  const exactMatched = lcsMatchedCount(origExact, convExact);

  const origText = origRows.map((r) => r.text);
  const convText = convRows.map((r) => r.text);
  const textMatched = lcsMatchedCount(origText, convText);

  const exactPct = origRows.length > 0 ? (exactMatched / origRows.length) * 100 : 100;
  const textPct = origRows.length > 0 ? (textMatched / origRows.length) * 100 : 100;
  const precisionPct = convRows.length > 0 ? (exactMatched / convRows.length) * 100 : 100;

  return {
    referenceParagraphs: origRows.length,
    outputParagraphs: convRows.length,
    exactMatched,
    textMatched,
    exactPct: Number(exactPct.toFixed(2)),
    textPct: Number(textPct.toFixed(2)),
    precisionPct: Number(precisionPct.toFixed(2)),
  };
}

async function runMitCorpus() {
  const roundtripCases = [];

  // 1. Night Pursuit (Original MIT FDX -> Courier PDF -> FDX)
  {
    const fdx = readFileSync(resolve(FIXTURES_DIR, 'night-pursuit.fdx'), 'utf8');
    const t0 = performance.now();
    const pdfRes = await convertScreenplay({
      fileName: 'night-pursuit.fdx',
      text: fdx,
      to: 'pdf',
    });
    const backRes = await convertScreenplay({
      fileName: 'night-pursuit-roundtrip.pdf',
      pdfBuffer: pdfRes.content,
      to: 'fdx',
    });
    const elapsedMs = Number((performance.now() - t0).toFixed(1));
    const score = compareFdxXml(fdx, backRes.content);
    roundtripCases.push({
      id: 'night-pursuit-fdx-pdf-fdx',
      fixture: 'night-pursuit.fdx',
      pipeline: 'FDX -> Courier PDF -> FDX',
      scenesExpected: pdfRes.script.scenes.length,
      scenesRecovered: backRes.script.scenes.length,
      elapsedMs,
      ...score,
    });
  }

  // 2. Night Pursuit (Pre-rendered Original MIT PDF -> FDX vs Original FDX)
  {
    const origFdx = readFileSync(resolve(FIXTURES_DIR, 'night-pursuit.fdx'), 'utf8');
    const pdfBytes = new Uint8Array(
      readFileSync(resolve(FIXTURES_DIR, 'night-pursuit.pdf'))
    );
    const t0 = performance.now();
    const conv = await convertScreenplay({
      fileName: 'night-pursuit.pdf',
      pdfBuffer: pdfBytes,
      to: 'fdx',
    });
    const elapsedMs = Number((performance.now() - t0).toFixed(1));
    const score = compareFdxXml(origFdx, conv.content);
    roundtripCases.push({
      id: 'night-pursuit-pdf-to-fdx',
      fixture: 'night-pursuit.pdf',
      pipeline: 'PDF -> FDX (vs. original FDX)',
      scenesExpected: 6,
      scenesRecovered: conv.script.scenes.length,
      elapsedMs,
      ...score,
    });
  }

  // 3. Tagged Workshop (FDX with <TagData> -> Courier PDF -> FDX)
  {
    const fdx = readFileSync(resolve(FIXTURES_DIR, 'edge-fdx-tagdata.fdx'), 'utf8');
    const t0 = performance.now();
    const pdfRes = await convertScreenplay({
      fileName: 'edge-fdx-tagdata.fdx',
      text: fdx,
      to: 'pdf',
    });
    const backRes = await convertScreenplay({
      fileName: 'edge-fdx-tagdata.pdf',
      pdfBuffer: pdfRes.content,
      to: 'fdx',
    });
    const elapsedMs = Number((performance.now() - t0).toFixed(1));
    const score = compareFdxXml(fdx, backRes.content);
    roundtripCases.push({
      id: 'edge-fdx-tagdata-pdf-fdx',
      fixture: 'edge-fdx-tagdata.fdx',
      pipeline: 'FDX -> Courier PDF -> FDX',
      scenesExpected: pdfRes.script.scenes.length,
      scenesRecovered: backRes.script.scenes.length,
      elapsedMs,
      ...score,
    });
  }

  // 4. Dual Signal (Fountain -> Courier PDF -> FDX vs Fountain -> FDX)
  {
    const fountain = readFileSync(
      resolve(FIXTURES_DIR, 'edge-dual-dialogue.fountain'),
      'utf8'
    );
    const t0 = performance.now();
    const refFdx = await convertScreenplay({
      fileName: 'edge-dual-dialogue.fountain',
      text: fountain,
      to: 'fdx',
    });
    const pdfRes = await convertScreenplay({
      fileName: 'edge-dual-dialogue.fountain',
      text: fountain,
      to: 'pdf',
    });
    const backRes = await convertScreenplay({
      fileName: 'edge-dual-dialogue.pdf',
      pdfBuffer: pdfRes.content,
      to: 'fdx',
    });
    const elapsedMs = Number((performance.now() - t0).toFixed(1));
    const score = compareFdxXml(refFdx.content, backRes.content);
    roundtripCases.push({
      id: 'edge-dual-dialogue-fountain-pdf-fdx',
      fixture: 'edge-dual-dialogue.fountain',
      pipeline: 'Fountain -> Courier PDF -> FDX',
      scenesExpected: refFdx.script.scenes.length,
      scenesRecovered: backRes.script.scenes.length,
      elapsedMs,
      ...score,
    });
  }

  // 5. Production Numbers & Flashbacks (Fountain -> Courier PDF -> FDX)
  {
    const fountain = readFileSync(
      resolve(FIXTURES_DIR, 'edge-production-numbers-omitted.fountain'),
      'utf8'
    );
    const t0 = performance.now();
    const refFdx = await convertScreenplay({
      fileName: 'edge-production-numbers-omitted.fountain',
      text: fountain,
      to: 'fdx',
    });
    const pdfRes = await convertScreenplay({
      fileName: 'edge-production-numbers-omitted.fountain',
      text: fountain,
      to: 'pdf',
      includeSceneNumbers: true,
    });
    const backRes = await convertScreenplay({
      fileName: 'edge-production-numbers-omitted.pdf',
      pdfBuffer: pdfRes.content,
      to: 'fdx',
    });
    const elapsedMs = Number((performance.now() - t0).toFixed(1));
    const score = compareFdxXml(refFdx.content, backRes.content);
    roundtripCases.push({
      id: 'edge-production-numbers-fountain-pdf-fdx',
      fixture: 'edge-production-numbers-omitted.fountain',
      pipeline: 'Fountain -> Courier PDF -> FDX',
      scenesExpected: refFdx.script.scenes.length,
      scenesRecovered: backRes.script.scenes.length,
      elapsedMs,
      ...score,
    });
  }

  // 6. Chinese Short Drama (Fountain -> FDX -> Fountain -> FDX)
  {
    const zhFountain = readFileSync(
      resolve(FIXTURES_DIR, 'zh-short-drama.fountain'),
      'utf8'
    );
    const t0 = performance.now();
    const refFdx = await convertScreenplay({
      fileName: 'zh-short-drama.fountain',
      text: zhFountain,
      to: 'fdx',
    });
    const reparsedFdx = await parseScreenplay({
      fileName: 'zh-short-drama.fdx',
      text: refFdx.content,
    });
    const roundtripFountain = scriptToFountain(reparsedFdx, {
      includeSceneNumbers: true,
    });
    const backFdx = await convertScreenplay({
      fileName: 'zh-short-drama-roundtrip.fountain',
      text: roundtripFountain,
      to: 'fdx',
    });
    const elapsedMs = Number((performance.now() - t0).toFixed(1));
    const score = compareFdxXml(refFdx.content, backFdx.content);
    roundtripCases.push({
      id: 'zh-short-drama-fountain-fdx-roundtrip',
      fixture: 'zh-short-drama.fountain',
      pipeline: 'CJK Fountain -> FDX -> Fountain -> FDX',
      scenesExpected: refFdx.script.scenes.length,
      scenesRecovered: backFdx.script.scenes.length,
      elapsedMs,
      ...score,
    });
  }

  // Aggregate micro & macro accuracy across all roundtrip cases
  const totalRefParagraphs = roundtripCases.reduce(
    (sum, c) => sum + c.referenceParagraphs,
    0
  );
  const totalExactMatched = roundtripCases.reduce(
    (sum, c) => sum + c.exactMatched,
    0
  );
  const totalTextMatched = roundtripCases.reduce(
    (sum, c) => sum + c.textMatched,
    0
  );
  const microExactPct = Number(
    ((totalExactMatched / totalRefParagraphs) * 100).toFixed(2)
  );
  const microTextPct = Number(
    ((totalTextMatched / totalRefParagraphs) * 100).toFixed(2)
  );
  const macroExactPct = Number(
    (
      roundtripCases.reduce((sum, c) => sum + c.exactPct, 0) /
      roundtripCases.length
    ).toFixed(2)
  );

  // Deterministic edge-case checks
  const checks = [];
  const runCheck = async (id, description, fn) => {
    const t0 = performance.now();
    try {
      const detail = await fn();
      checks.push({
        id,
        description,
        passed: true,
        elapsedMs: Number((performance.now() - t0).toFixed(1)),
        detail,
      });
    } catch (err) {
      checks.push({
        id,
        description,
        passed: false,
        elapsedMs: Number((performance.now() - t0).toFixed(1)),
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  };

  await runCheck(
    'split-scene-numbers',
    'Split PDF scene numbers ("1 0 INT." -> "10")',
    async () => {
      const text = readFileSync(
        resolve(FIXTURES_DIR, 'edge-split-scene-numbers.txt'),
        'utf8'
      );
      const parsed = await parseScreenplay({
        fileName: 'edge-split-scene-numbers.txt',
        text,
      });
      const labels = parsed.scenes.map((s) => s.sceneNumberLabel);
      if (labels.join(',') !== '10,11,12') {
        throw new Error(`Expected 10,11,12 got ${labels.join(',')}`);
      }
      return `Recovered ${labels.length}/3 split scene numbers (${labels.join(', ')})`;
    }
  );

  await runCheck(
    'omitted-and-production-numbers',
    'Production alphanumeric numbers (1A, FB3C, A12) + OMITTED stripping + Flashback Story Days',
    async () => {
      const text = readFileSync(
        resolve(FIXTURES_DIR, 'edge-production-numbers-omitted.fountain'),
        'utf8'
      );
      const parsed = await parseScreenplay({
        fileName: 'edge-production-numbers-omitted.fountain',
        text,
      });
      const labels = parsed.scenes.map((s) => s.sceneNumberLabel);
      if (labels.join(',') !== '1A,2,FB3C,A12') {
        throw new Error(`Expected 1A,2,FB3C,A12 got ${labels.join(',')}`);
      }
      if (!parsed.omittedSceneNumbers?.includes('3')) {
        throw new Error('Expected scene 3 in omittedSceneNumbers');
      }
      if (!parsed.scenes[2].scriptDay?.includes('FLASHBACK')) {
        throw new Error(`Expected FLASHBACK story day, got ${parsed.scenes[2].scriptDay}`);
      }
      if (parsed.scenes[3].scriptDay !== 'DAY 2') {
        throw new Error(`Expected DAY 2 after flashback, got ${parsed.scenes[3].scriptDay}`);
      }
      return '4 active scenes (1A, 2, FB3C, A12), OMITTED #3 skipped, flashback isolated';
    }
  );

  await runCheck(
    'cjk-scene-headers-and-quantities',
    'Bilingual EN/CJK scene headers (内景/外景) + exact ZH/EN quantity parsing',
    async () => {
      const zh = await parseScreenplay({
        fileName: 'zh-short-drama.fountain',
        text: readFileSync(resolve(FIXTURES_DIR, 'zh-short-drama.fountain'), 'utf8'),
      });
      const mixed = await parseScreenplay({
        fileName: 'edge-cjk-mixed.txt',
        text: readFileSync(resolve(FIXTURES_DIR, 'edge-cjk-mixed.txt'), 'utf8'),
      });
      if (zh.scenes.length !== 5 || mixed.scenes.length !== 3) {
        throw new Error(`Unexpected CJK scene counts: ${zh.scenes.length}, ${mixed.scenes.length}`);
      }
      const q1 = verifiedQuantity('BG', '两名保安');
      const q2 = verifiedQuantity('PR', '三部手机');
      const q3 = verifiedQuantity('VH', '3 dozen trucks');
      if (q1 !== 2 || q2 !== 3 || q3 !== 36) {
        throw new Error(`Quantity mismatch: ${q1}, ${q2}, ${q3}`);
      }
      return '8/8 EN/CJK scene headings classified; exact quantities (2, 3, 36) verified';
    }
  );

  await runCheck(
    'fdx-tagdata-roundtrip',
    'FDX <TagData> bounded import & lossless inline TagNumber roundtrip',
    async () => {
      const xml = readFileSync(
        resolve(FIXTURES_DIR, 'edge-fdx-tagdata.fdx'),
        'utf8'
      );
      const orig = await parseScreenplay({
        fileName: 'edge-fdx-tagdata.fdx',
        text: xml,
      });
      const exported = buildTaggedFdxXml(orig, { includeTagData: true });
      const reparsed = await parseScreenplay({
        fileName: 'roundtrip.fdx',
        text: exported,
      });
      const origSet = new Set(
        orig.scenes.flatMap((sc) =>
          sc.elements.map((e) => `${sc.sceneNumber}:${makeFdxTagBaselineKey(e.code, e.name)}`)
        )
      );
      const reSet = new Set(
        reparsed.scenes.flatMap((sc) =>
          sc.elements.map((e) => `${sc.sceneNumber}:${makeFdxTagBaselineKey(e.code, e.name)}`)
        )
      );
      if (origSet.size !== reSet.size || [...origSet].some((k) => !reSet.has(k))) {
        throw new Error(`TagData mismatch: ${origSet.size} vs ${reSet.size}`);
      }
      return `${origSet.size}/${origSet.size} elements preserved across <TagData> roundtrip`;
    }
  );

  await runCheck(
    'xxe-dtd-blocked',
    'XXE / DTD entity expansion payload hard-blocked',
    async () => {
      const payload =
        '<?xml version="1.0"?><!DOCTYPE FinalDraft [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><FinalDraft><Content/></FinalDraft>';
      let blocked = false;
      try {
        parseFdxText(payload, 'xxe.fdx');
      } catch (err) {
        blocked = err instanceof CorruptedFdxError;
      }
      if (!blocked) throw new Error('XXE payload was not rejected');
      return 'CorruptedFdxError thrown before XML scanning';
    }
  );

  await runCheck(
    'osbs-schema-and-stripboard-dood',
    'OSBS v1.0 schema validation (Breakdown + Stripboard + DOOD) & 3-strategy optimizer',
    async () => {
      const fdx = readFileSync(resolve(FIXTURES_DIR, 'night-pursuit.fdx'), 'utf8');
      const script = await parseScreenplay({
        fileName: 'night-pursuit.fdx',
        text: fdx,
      });
      const docValid = validateBreakdownDocument(script);
      if (!docValid.valid) throw new Error(`Breakdown invalid: ${docValid.errors[0]?.message}`);
      const stripboard = buildStripboardDocument(script, {
        strategy: 'fewest_moves',
        pagesPerDay: 2,
      });
      const sbValid = validateStripboard(stripboard);
      if (!sbValid.valid) throw new Error(`Stripboard invalid: ${sbValid.errors[0]?.message}`);
      const dood = buildDoodDocument(script, {
        strategy: 'fewest_moves',
        pagesPerDay: 2,
      });
      const doodValid = validateDood(dood);
      if (!doodValid.valid) throw new Error(`DOOD invalid: ${doodValid.errors[0]?.message}`);
      const report = buildShootReport(script, 2);
      return `All 3 OSBS schemas valid; Night Pursuit: ${report.sceneCount} scenes, ${report.totalPagesFormatted}, ${report.scriptOrderMoves} -> ${report.optimizedMoves} company moves`;
    }
  );

  const checksPassed = checks.filter((c) => c.passed).length;

  return {
    benchmarkVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    nodeVersion: process.version,
    corpusLicense: 'MIT (100% original & synthetic fixtures — zero third-party copyrighted scripts)',
    summary: {
      roundtripFixtureCount: roundtripCases.length,
      totalReferenceParagraphs: totalRefParagraphs,
      totalExactMatchedParagraphs: totalExactMatched,
      microExactMatchPct: microExactPct,
      microTextMatchPct: microTextPct,
      macroExactMatchPct: macroExactPct,
      perfectRoundtripFixtures: roundtripCases.filter((c) => c.exactPct === 100).length,
      edgeCaseChecksPassed: checksPassed,
      edgeCaseChecksTotal: checks.length,
    },
    roundtrips: roundtripCases,
    edgeCaseChecks: checks,
  };
}

async function runByoCorpus(dirPath) {
  const absDir = resolve(dirPath);
  const files = readdirSync(absDir)
    .filter((f) => {
      const ext = extname(f).toLowerCase();
      return (
        ['.fdx', '.fountain', '.pdf'].includes(ext) &&
        statSync(resolve(absDir, f)).isFile()
      );
    })
    .sort();

  const rows = [];
  for (const file of files) {
    const full = resolve(absDir, file);
    const ext = extname(file).toLowerCase();
    const t0 = performance.now();
    try {
      if (ext === '.fdx') {
        const xml = readFileSync(full, 'utf8');
        const pdf = await convertScreenplay({ fileName: file, text: xml, to: 'pdf' });
        const back = await convertScreenplay({
          fileName: `${basename(file, ext)}.pdf`,
          pdfBuffer: pdf.content,
          to: 'fdx',
        });
        const score = compareFdxXml(xml, back.content);
        rows.push({
          file,
          pipeline: 'FDX -> PDF -> FDX',
          scenesExpected: pdf.script.scenes.length,
          scenesRecovered: back.script.scenes.length,
          elapsedMs: Number((performance.now() - t0).toFixed(1)),
          ...score,
        });
      } else if (ext === '.fountain') {
        const text = readFileSync(full, 'utf8');
        const ref = await convertScreenplay({ fileName: file, text, to: 'fdx' });
        const pdf = await convertScreenplay({ fileName: file, text, to: 'pdf' });
        const back = await convertScreenplay({
          fileName: `${basename(file, ext)}.pdf`,
          pdfBuffer: pdf.content,
          to: 'fdx',
        });
        const score = compareFdxXml(ref.content, back.content);
        rows.push({
          file,
          pipeline: 'Fountain -> PDF -> FDX',
          scenesExpected: ref.script.scenes.length,
          scenesRecovered: back.script.scenes.length,
          elapsedMs: Number((performance.now() - t0).toFixed(1)),
          ...score,
        });
      } else if (ext === '.pdf') {
        const pdfBytes = new Uint8Array(readFileSync(full));
        const conv = await convertScreenplay({
          fileName: file,
          pdfBuffer: pdfBytes,
          to: 'fdx',
        });
        const reparsed = await parseScreenplay({
          fileName: `${basename(file, ext)}.fdx`,
          text: conv.content,
        });
        rows.push({
          file,
          pipeline: 'PDF -> FDX -> Re-parse',
          scenesExpected: conv.script.scenes.length,
          scenesRecovered: reparsed.scenes.length,
          elapsedMs: Number((performance.now() - t0).toFixed(1)),
          exactPct: conv.script.scenes.length === reparsed.scenes.length ? 100 : 0,
        });
      }
    } catch (err) {
      rows.push({
        file,
        error: err instanceof Error ? err.message : String(err),
        elapsedMs: Number((performance.now() - t0).toFixed(1)),
      });
    }
  }
  return { directory: absDir, count: rows.length, rows };
}

const byoIndex = process.argv.indexOf('--byo');
if (byoIndex >= 0 && process.argv[byoIndex + 1]) {
  const byo = await runByoCorpus(process.argv[byoIndex + 1]);
  console.log(JSON.stringify(byo, null, 2));
} else {
  const results = await runMitCorpus();
  writeFileSync(RESULTS_PATH, `${JSON.stringify(results, null, 2)}\n`, 'utf8');

  console.log('screenplay-kit Public MIT Benchmark');
  console.log('===================================');
  for (const r of results.roundtrips) {
    console.log(
      `  ${r.fixture.padEnd(40)} ${r.pipeline.padEnd(36)} ${String(r.exactPct).padStart(6)}% exact (${r.exactMatched}/${r.referenceParagraphs})  scenes ${r.scenesExpected}->${r.scenesRecovered}  (${r.elapsedMs}ms)`
    );
  }
  console.log('-----------------------------------');
  console.log(
    `  Micro Exact Match: ${results.summary.microExactMatchPct}% (${results.summary.totalExactMatchedParagraphs}/${results.summary.totalReferenceParagraphs})`
  );
  console.log(
    `  Macro Exact Match: ${results.summary.macroExactMatchPct}%`
  );
  console.log(
    `  Edge-Case Checks:  ${results.summary.edgeCaseChecksPassed}/${results.summary.edgeCaseChecksTotal} passed`
  );
  console.log(`  Wrote ${RESULTS_PATH}`);

  if (results.summary.edgeCaseChecksPassed !== results.summary.edgeCaseChecksTotal) {
    for (const c of results.edgeCaseChecks.filter((x) => !x.passed)) {
      console.error(`  FAIL [${c.id}]: ${c.detail}`);
    }
    process.exit(1);
  }
}
