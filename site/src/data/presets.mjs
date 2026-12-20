import fs from 'node:fs';
import path from 'node:path';

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/**
 * Converts a trusted MIT `.fdx` fixture into readable Fountain for the browser inspector textarea.
 */
function fdxFixtureToFountain(xml, fallbackTitle) {
  const contentMatch = xml.match(/<Content>([\s\S]*?)<\/Content>/);
  // Skip TitlePage <Content> by picking the last <Content> block
  const allContents = [...xml.matchAll(/<Content>([\s\S]*?)<\/Content>/g)];
  const body = allContents.length > 0 ? allContents[allContents.length - 1][1] : (contentMatch?.[1] || '');
  const paraMatches = [...body.matchAll(/<Paragraph\b([^>]*)>([\s\S]*?)<\/Paragraph>/g)];

  const lines = [`Title: ${fallbackTitle}`, 'Author: ScriptBreakdown (MIT Sample)', ''];
  let prevType = '';

  for (const m of paraMatches) {
    const attrs = m[1] || '';
    const inner = m[2] || '';
    const typeMatch = attrs.match(/\bType="([^"]+)"/);
    const numMatch = attrs.match(/\bNumber="([^"]+)"/);
    const pType = typeMatch ? typeMatch[1] : 'Action';
    const num = numMatch ? numMatch[1] : '';

    const text = [...inner.matchAll(/<Text\b[^>]*>([\s\S]*?)<\/Text>/g)]
      .map((t) => decodeXmlEntities(t[1]))
      .join('')
      .trim();
    if (!text) continue;

    if (pType === 'Scene Heading') {
      if (lines[lines.length - 1] !== '') lines.push('');
      lines.push(num ? `${text} #${num}#` : text);
      lines.push('');
    } else if (pType === 'Character') {
      if (lines[lines.length - 1] !== '') lines.push('');
      lines.push(text.toUpperCase());
    } else if (pType === 'Parenthetical' || pType === 'Dialogue') {
      lines.push(text);
    } else {
      if (prevType === 'Dialogue' || prevType === 'Parenthetical' || prevType === 'Character') {
        lines.push('');
      }
      lines.push(text);
      lines.push('');
    }
    prevType = pType;
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

function readTextIfExists(fullPath) {
  if (!fs.existsSync(fullPath)) return null;
  const content = fs.readFileSync(fullPath, 'utf8').trim();
  return content || null;
}

export function loadInspectorPresets(repoRoot) {
  const fdxPath = path.join(repoRoot, 'benchmarks', 'fixtures', 'night-pursuit.fdx');
  const nightPursuitXml = readTextIfExists(fdxPath);
  const nightPursuit = nightPursuitXml
    ? fdxFixtureToFountain(nightPursuitXml, 'Night Pursuit')
    : 'Title: Night Pursuit\n\nEXT. RAINY ALLEYWAY - NIGHT #1#\n\nDetective MARCUS sprints through rain.\n';

  const zhDrama =
    readTextIfExists(path.join(repoRoot, 'benchmarks', 'fixtures', 'zh-short-drama.fountain')) ||
    'Title: 午夜充电桩\n\n内景. 地下车库 - 夜 #1#\n\n林默站在快充桩前。\n';

  const edgeCases =
    readTextIfExists(path.join(repoRoot, 'benchmarks', 'fixtures', 'edge-production-numbers-omitted.fountain')) ||
    'Title: Edge Cases\n\nINT. ARCHIVE VAULT - DAY #1A#\n\nOMITTED #3#\n';

  return {
    'night-pursuit': nightPursuit,
    'zh-short-drama': zhDrama,
    'edge-cases': edgeCases,
  };
}
