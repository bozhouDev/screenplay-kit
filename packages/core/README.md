# `@screenplay-kit/core`

Pure deterministic screenplay parsing, `PDF ↔ FDX / Fountain / Courier PDF` conversion, Hollywood 1/8th-page calculation, safe bounded FDX `<TagData>` round-tripping, 4-color Stripboard scheduling, and Cast Day-Out-of-Days (DOOD) engine.

- **Zero AI / LLM API calls** — 100% deterministic, offline, fast, and MIT-licensed.
- **OSBS v1.0 native** — every parsed document, stripboard, and DOOD validates cleanly against `@screenplay-kit/schema`.
- **Bilingual EN & CJK** — supports `INT./EXT./INT/EXT` and `内景/外景/内外景`, production scene numbers (`1A`, `A12`, `FB3C`), split PDF scene numbers (`1 0 INT.`), `OMITTED` placeholders, dual dialogue, and EN/ZH exact quantity parsing.

## Install

```bash
npm install @screenplay-kit/core @screenplay-kit/schema
```

## Quick Start

```ts
import { readFileSync } from 'node:fs';
import {
  parseScreenplay,
  buildShootReport,
  buildStripboardDocument,
  buildDoodDocument,
  convertScreenplay,
  formatEighthsWithUnit,
} from '@screenplay-kit/core';

const fdx = readFileSync('screenplay.fdx', 'utf8');
const script = await parseScreenplay({ fileName: 'screenplay.fdx', text: fdx });

console.log(script.title, script.scenes.length, formatEighthsWithUnit(script.totalEighths));

const stripboard = buildStripboardDocument(script, { strategy: 'fewest_moves', pagesPerDay: 5 });
const dood = buildDoodDocument(script, { strategy: 'fewest_moves', pagesPerDay: 5 });
const report = buildShootReport(script, 5);

const { content: pdfBytes } = await convertScreenplay({
  fileName: 'screenplay.fdx',
  text: fdx,
  to: 'pdf',
});
```

## Key Exports

- **Parsing**: `parseScreenplay`, `parseUploadedScreenplay`, `parseFdxText`, `parsePlainOrFountainText`, `extractPdfPagesFromBuffer`, `extractTextFromPdfBuffer`, `cleanExtractedPdfPages`, `classifySlugline`, `finalizeParsedScript`
- **Safe FDX XML & `<TagData>`**: `scanFdxDocumentBounded`, `hasForbiddenFdxXmlDeclaration`, `attachFdxTagsToScenes`, `buildTaggedFdxXml`, `syncFdxImportTagsOnUnchangedScene`
- **Hollywood 1/8th-Page Engine**: `formatEighths`, `formatEighthsWithUnit`, `formatDayEighths`, `estimateScreenSeconds`, `calculateSceneEighths`, `estimateBlockLines`
- **Stripboard, DOOD & Shoot Report**: `buildOptimizedStripboard`, `buildStripboardDocument`, `buildDoodDocument`, `calculateScheduleImpact`, `compareStripboardStrategies`, `chooseInitialScheduleStrategy`, `buildShootReport`, `estimateStoryDays`
- **Converters & Exports**: `convertScreenplay`, `formatRoughScript`, `scriptToFormattedLines`, `scriptToFountain`, `buildFdxXmlFromLines`, `buildScreenplayPdfBuffer`, `buildSceneSkeletonCsv`, `buildStripboardCsv`, `buildDoodCsv`, `sanitizeSpreadsheetCell`
- **Text & Quantity Helpers**: `verifiedQuantity`, `parseQuantity`, `stripFountainEmphasis`, `findNormalizedSpan`

## License

MIT
