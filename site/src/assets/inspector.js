/**
 * Screenplay Kit — Browser-Local Deterministic Inspector
 * 100% client-side (zero uploads, zero LLM calls).
 * Parses Fountain, plain text (EN & CJK), and Final Draft .fdx XML into OSBS v1.0 AST,
 * computes Hollywood 1/8th-page timings, 4-color Stripboards (3 strategies), and Cast DOOD.
 */
(function () {
  'use strict';

  const STRIP_META = {
    'int-day': { label: 'INT / DAY', zh: '内景 · 日', short: 'ID', bg: '#EDEDE8' },
    'ext-day': { label: 'EXT / DAY', zh: '外景 · 日', short: 'ED', bg: '#F3DC6B' },
    'int-night': { label: 'INT / NIGHT', zh: '内景 · 夜', short: 'IN', bg: '#86A8F0' },
    'ext-night': { label: 'EXT / NIGHT', zh: '外景 · 夜', short: 'EN', bg: '#74CF9C' },
  };

  function formatEighths(eighths) {
    const n = Math.max(1, Math.round(eighths));
    const whole = Math.floor(n / 8);
    const rem = n % 8;
    if (whole === 0) return rem + '/8';
    if (rem === 0) return whole + ' 0/8';
    return whole + ' ' + rem + '/8';
  }

  function estimateSeconds(eighths) {
    return Math.round((Math.max(1, eighths) / 8) * 60);
  }

  function formatRuntime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return m + 'm ' + String(s).padStart(2, '0') + 's';
  }

  function resolveStripType(intExt, timeOfDay) {
    const isNight = timeOfDay === 'NIGHT';
    const isExt = intExt === 'EXT' || intExt === 'INT/EXT';
    if (isExt && isNight) return 'ext-night';
    if (isExt && !isNight) return 'ext-day';
    if (!isExt && isNight) return 'int-night';
    return 'int-day';
  }

  function wrapLines(text, maxChars) {
    const cleaned = String(text || '').trim();
    if (!cleaned) return 0;
    // Account for CJK wide glyphs (~1.8 monospace columns)
    let cols = 0;
    for (let i = 0; i < cleaned.length; i++) {
      cols += cleaned.charCodeAt(i) > 0x2e80 ? 1.8 : 1;
    }
    return Math.max(1, Math.ceil(cols / maxChars));
  }

  function detectTimeOfDay(raw) {
    const s = String(raw || '').toUpperCase();
    if (/(NIGHT|夜晚|夜|深夜|午夜|凌晨)/.test(s)) return 'NIGHT';
    if (/(DAWN|黎明|拂晓|清晨|晨)/.test(s)) return 'DAWN';
    if (/(DUSK|SUNSET|黄昏|傍晚|日落)/.test(s)) return 'DUSK';
    if (/(DAY|白天|日|上午|下午|中午|正午|CONTINUOUS|LATER|SAME)/.test(s)) return 'DAY';
    return 'DAY';
  }

  function parseHeadingLine(rawLine, fallbackNum) {
    let line = rawLine.trim();
    // Handle forced Fountain scene heading (.INT. ...)
    if (line.startsWith('.') && !line.startsWith('..')) {
      line = line.slice(1).trim();
    }

    // Extract Fountain trailing scene number #1A#
    let sceneNumber = '';
    const hashNum = line.match(/#([A-Za-z0-9.\-]+)#\s*$/);
    if (hashNum) {
      sceneNumber = hashNum[1];
      line = line.slice(0, hashNum.index).trim();
    }

    // Extract leading scene number (including split PDF number like "1 0 INT." or "1A." or "第1场")
    const zhSceneLead = line.match(/^第\s*([0-9A-Za-z]+)\s*[场幕]\s*[:：.\-、]?\s*/);
    if (zhSceneLead) {
      if (!sceneNumber) sceneNumber = zhSceneLead[1];
      line = line.slice(zhSceneLead[0].length).trim();
    } else {
      const splitLead = line.match(/^(\d)\s+(\d[A-Za-z]?)\s+(?=(INT|EXT|I\/E|EST|内景|外景|内外景))/i);
      if (splitLead) {
        if (!sceneNumber) sceneNumber = splitLead[1] + splitLead[2];
        line = line.slice(splitLead[0].length).trim();
      } else {
        const enLead = line.match(/^([A-Z]?\d+[A-Z]?)\s*[.)\-:]?\s+(?=(INT|EXT|I\/E|INTERIOR|EXTERIOR|EST|内景|外景|内外景))/i);
        if (enLead) {
          if (!sceneNumber) sceneNumber = enLead[1];
          line = line.slice(enLead[0].length).trim();
        }
      }
    }

    // Handle standalone OMITTED lines (e.g. "OMITTED #3#")
    if (/^OMITTED\b/i.test(line)) {
      return { omitted: true, sceneNumber: sceneNumber || String(fallbackNum) };
    }

    // Detect English or CJK INT/EXT prefix
    let intExt = null;
    let rest = '';
    const enMatch = line.match(/^(INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INTERIOR|EXTERIOR|INT\.?|EXT\.?|EST\.?)\s+(.+)$/i);
    const zhMatch = line.match(/^(内外景|外内景|内\/外|外\/内|内景|外景|内|外)[\s·\-—–:：.、]+(.+)$/);
    if (enMatch) {
      const token = enMatch[1].toUpperCase();
      if (token.includes('/') || token.startsWith('I/E')) intExt = 'INT/EXT';
      else if (token.startsWith('EXT') || token.startsWith('EST')) intExt = 'EXT';
      else intExt = 'INT';
      rest = enMatch[2].trim();
    } else if (zhMatch) {
      const token = zhMatch[1];
      if (token.includes('内外') || token.includes('外内') || token.includes('/')) intExt = 'INT/EXT';
      else if (token.startsWith('外')) intExt = 'EXT';
      else intExt = 'INT';
      rest = zhMatch[2].trim();
    } else {
      return null;
    }

    // Strip duplicate trailing scene number
    rest = rest.replace(/\s+[A-Z]?\d+[A-Z]?$/, '').trim();

    if (/^OMITTED\b/i.test(rest)) {
      return { omitted: true, sceneNumber: sceneNumber || String(fallbackNum) };
    }

    // Split location and time-of-day
    let location = rest;
    let timePart = '';
    const dashParts = rest.split(/\s+[-—–]\s+/);
    if (dashParts.length >= 2) {
      timePart = dashParts.pop();
      location = dashParts.join(' - ').trim();
    } else {
      const zhParts = rest.split(/[·\s]+/);
      if (zhParts.length >= 2 && /(日|夜|白天|夜晚|黄昏|黎明|清晨|深夜|傍晚|DAY|NIGHT|DAWN|DUSK)/i.test(zhParts[zhParts.length - 1])) {
        timePart = zhParts.pop();
        location = zhParts.join(' ').trim();
      }
    }

    const timeOfDay = detectTimeOfDay(timePart || rest);
    return {
      omitted: false,
      sceneNumber: sceneNumber || String(fallbackNum),
      intExt,
      location: location.replace(/\s+/g, ' ').trim() || 'UNSPECIFIED LOCATION',
      timeOfDay,
      heading: rawLine.trim(),
    };
  }

  function normalizeCharacterName(raw) {
    let name = raw.trim();
    name = name.replace(/^@/, ''); // Fountain forced character
    name = name.replace(/\s*\([^)]*\)\s*/g, ' '); // strip (V.O.), (O.S.), (CONT'D)
    name = name.replace(/\s*\^\s*$/, ''); // strip dual dialogue caret
    name = name.replace(/[:：]\s*$/, '');
    return name.trim().toUpperCase();
  }

  function isLikelyCharacterCue(line, nextLine) {
    if (!nextLine || !nextLine.trim()) return false;
    const trimmed = line.trim();
    if (!trimmed || trimmed.length > 42) return false;
    if (/^(FADE|CUT TO|DISSOLVE|SMASH CUT|MATCH CUT|TITLE|SUPER|THE END|END|切至|淡入|淡出|黑屏|字幕|画外)/i.test(trimmed)) return false;
    if (trimmed.startsWith('@')) return true;
    // English ALL CAPS character cue
    if (/^[A-Z][A-Z0-9 .'\-]{1,32}(\s*\([^)]+\))?\s*\^?$/.test(trimmed)) {
      if (/[.!?]$/.test(trimmed) && !/\)$/.test(trimmed)) return false;
      return true;
    }
    // Chinese character cue ending with colon (e.g. "林晚：")
    if (/^[\u4e00-\u9fffA-Za-z0-9·]{1,10}[：:]\s*$/.test(trimmed)) return true;
    // Fountain-style standalone Chinese character cue (2-5 CJK chars, no sentence punctuation, followed by dialogue/parenthetical)
    if (/^[\u4e00-\u9fff]{2,5}(\s*[（(][^）)]+[）)])?$/.test(trimmed)) return true;
    return false;
  }

  function parseFdxXml(xmlText) {
    // Reject DOCTYPE / ENTITY payloads (XXE safety)
    if (/<!DOCTYPE|<!ENTITY/i.test(xmlText)) {
      throw new Error('Blocked unsafe XML DOCTYPE/ENTITY declaration.');
    }
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) {
      throw new Error('Invalid FDX XML document.');
    }
    const paragraphs = Array.from(doc.querySelectorAll('Content > Paragraph'));
    const lines = [];
    for (const p of paragraphs) {
      const pType = p.getAttribute('Type') || 'Action';
      const num = p.getAttribute('Number') || '';
      const text = Array.from(p.querySelectorAll('Text'))
        .map((t) => t.textContent || '')
        .join('')
        .trim();
      if (!text) continue;
      if (pType === 'Scene Heading') {
        lines.push('');
        lines.push(num ? num + ' ' + text : text);
      } else if (pType === 'Character') {
        lines.push('');
        lines.push(text.toUpperCase());
      } else if (pType === 'Parenthetical' || pType === 'Dialogue') {
        lines.push(text);
      } else {
        lines.push('');
        lines.push(text);
      }
    }
    return parsePlainText(lines.join('\n'), 'fdx');
  }

  function parsePlainText(sourceText, formatHint) {
    const rawLines = String(sourceText || '').replace(/\r\n/g, '\n').split('\n');
    let title = 'Untitled Screenplay';
    let startIndex = 0;

    // Parse Fountain title page metadata if present
    for (let i = 0; i < Math.min(12, rawLines.length); i++) {
      const m = rawLines[i].match(/^(Title|剧名)\s*[:：]\s*(.+)$/i);
      if (m) {
        title = m[2].trim();
        startIndex = i + 1;
      } else if (/^(Credit|Author|Draft date|Contact|Source|编剧|日期)\s*[:：]/i.test(rawLines[i])) {
        startIndex = i + 1;
      } else if (rawLines[i].trim() === '' && startIndex > 0) {
        startIndex = i + 1;
        break;
      }
    }

    const scenes = [];
    let current = null;
    let sceneCounter = 0;
    let inDialogue = false;

    for (let i = startIndex; i < rawLines.length; i++) {
      const line = rawLines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        inDialogue = false;
        continue;
      }

      // Skip Fountain boneyard/notes/section markers
      if (trimmed.startsWith('/*') || trimmed.startsWith('===') || trimmed.startsWith('[[')) {
        continue;
      }

      const heading = parseHeadingLine(trimmed, sceneCounter + 1);
      if (heading) {
        inDialogue = false;
        if (heading.omitted) continue;
        sceneCounter += 1;
        current = {
          id: 'sc-' + sceneCounter,
          sceneNumber: heading.sceneNumber,
          intExt: heading.intExt,
          location: heading.location,
          timeOfDay: heading.timeOfDay,
          stripType: resolveStripType(heading.intExt, heading.timeOfDay),
          heading: heading.heading,
          cast: [],
          _castSet: new Set(),
          blocks: [],
          lineCount: 2, // heading + breathing space
        };
        scenes.push(current);
        continue;
      }

      if (!current) continue;

      // Chinese inline dialogue "林晚：台词内容"
      const zhInline = trimmed.match(/^([\u4e00-\u9fff]{1,6})[：:]\s*(.+)$/);
      if (zhInline && !/^(注|备注|场景|道具|服装|字幕|画外音)/.test(zhInline[1])) {
        const speaker = normalizeCharacterName(zhInline[1]);
        if (speaker) {
          if (!current._castSet.has(speaker)) {
            current._castSet.add(speaker);
            current.cast.push(speaker);
          }
          current.blocks.push({ type: 'character', text: speaker });
          current.blocks.push({ type: 'dialogue', text: zhInline[2] });
          current.lineCount += 1 + wrapLines(zhInline[2], 35);
          inDialogue = false;
          continue;
        }
      }

      const nextLine = i + 1 < rawLines.length ? rawLines[i + 1] : '';
      if (!inDialogue && isLikelyCharacterCue(trimmed, nextLine)) {
        const speaker = normalizeCharacterName(trimmed);
        if (speaker && speaker.length <= 28) {
          if (!current._castSet.has(speaker)) {
            current._castSet.add(speaker);
            current.cast.push(speaker);
          }
          current.blocks.push({ type: 'character', text: speaker });
          current.lineCount += 2;
          inDialogue = true;
          continue;
        }
      }

      if (inDialogue) {
        const isParen = /^\(.*\)$/.test(trimmed) || /^（.*）$/.test(trimmed);
        current.blocks.push({ type: isParen ? 'parenthetical' : 'dialogue', text: trimmed });
        current.lineCount += wrapLines(trimmed, isParen ? 25 : 35);
      } else {
        current.blocks.push({ type: 'action', text: trimmed });
        current.lineCount += wrapLines(trimmed, 60) + 1;
      }
    }

    // Compute Hollywood 1/8th-page values (55 lines/page standard reflow)
    const LINES_PER_PAGE = 55;
    let runningLines = 0;
    let totalEighths = 0;

    const finalScenes = scenes.map((sc) => {
      const startPage = Math.floor(runningLines / LINES_PER_PAGE) + 1;
      const eighths = Math.max(1, Math.round((sc.lineCount / LINES_PER_PAGE) * 8));
      runningLines += sc.lineCount;
      totalEighths += eighths;
      return {
        id: sc.id,
        sceneNumber: sc.sceneNumber,
        intExt: sc.intExt,
        location: sc.location,
        timeOfDay: sc.timeOfDay,
        stripType: sc.stripType,
        heading: sc.heading,
        startPage,
        eighths,
        eighthsLabel: formatEighths(eighths),
        estimatedSeconds: estimateSeconds(eighths),
        cast: sc.cast,
        blockCount: sc.blocks.length,
      };
    });

    const allCast = Array.from(new Set(finalScenes.flatMap((s) => s.cast)));
    const allLocations = Array.from(new Set(finalScenes.map((s) => s.location)));

    return {
      schemaVersion: '1.0.0',
      format: formatHint || 'fountain',
      title,
      summary: {
        sceneCount: finalScenes.length,
        totalEighths,
        totalPagesLabel: formatEighths(totalEighths),
        estimatedRuntimeSeconds: estimateSeconds(totalEighths),
        uniqueLocations: allLocations.length,
        speakingCastCount: allCast.length,
        dayScenes: finalScenes.filter((s) => s.timeOfDay !== 'NIGHT').length,
        nightScenes: finalScenes.filter((s) => s.timeOfDay === 'NIGHT').length,
      },
      scenes: finalScenes,
    };
  }

  function optimizeStripboard(scenes, strategy, maxEighthsPerDay) {
    const cap = maxEighthsPerDay || 32; // 4 pages/day default indie pace
    const list = scenes.slice();

    if (strategy === 'fewest_moves') {
      const locFreq = new Map();
      for (const s of list) locFreq.set(s.location, (locFreq.get(s.location) || 0) + 1);
      list.sort((a, b) => {
        const diff = (locFreq.get(b.location) || 0) - (locFreq.get(a.location) || 0);
        if (diff !== 0) return diff;
        if (a.location !== b.location) return a.location.localeCompare(b.location);
        if (a.timeOfDay !== b.timeOfDay) return a.timeOfDay === 'NIGHT' ? 1 : -1;
        return 0;
      });
    } else if (strategy === 'cast_friendly') {
      const castFreq = new Map();
      for (const s of list) {
        for (const c of s.cast) castFreq.set(c, (castFreq.get(c) || 0) + 1);
      }
      list.sort((a, b) => {
        const scoreA = a.cast.reduce((acc, c) => acc + (castFreq.get(c) || 0), 0);
        const scoreB = b.cast.reduce((acc, c) => acc + (castFreq.get(c) || 0), 0);
        if (scoreB !== scoreA) return scoreB - scoreA;
        return a.location.localeCompare(b.location);
      });
    } else if (strategy === 'daylight_first') {
      const rank = { 'ext-day': 0, 'int-day': 1, 'int-night': 2, 'ext-night': 3 };
      list.sort((a, b) => {
        const d = (rank[a.stripType] ?? 9) - (rank[b.stripType] ?? 9);
        if (d !== 0) return d;
        return a.location.localeCompare(b.location);
      });
    }

    // Pack into shoot days respecting maxEighthsPerDay
    const days = [];
    let currentDay = null;

    for (const sc of list) {
      if (!currentDay || (currentDay.totalEighths + sc.eighths > cap && currentDay.strips.length > 0)) {
        currentDay = {
          dayNumber: days.length + 1,
          strips: [],
          totalEighths: 0,
          locations: new Set(),
          hasNight: false,
          hasDay: false,
        };
        days.push(currentDay);
      }
      currentDay.strips.push(sc);
      currentDay.totalEighths += sc.eighths;
      currentDay.locations.add(sc.location);
      if (sc.timeOfDay === 'NIGHT') currentDay.hasNight = true;
      else currentDay.hasDay = true;
    }

    let companyMoves = 0;
    const turnaroundAlerts = [];
    for (let i = 0; i < days.length; i++) {
      const d = days[i];
      let prevLoc = null;
      for (const s of d.strips) {
        if (prevLoc && prevLoc !== s.location) companyMoves += 1;
        prevLoc = s.location;
      }
      if (i > 0 && days[i - 1].hasNight && d.hasDay) {
        turnaroundAlerts.push({
          fromDay: days[i - 1].dayNumber,
          toDay: d.dayNumber,
        });
      }
    }

    return {
      strategy,
      totalDays: days.length,
      companyMoves,
      turnaroundAlerts,
      days: days.map((d) => ({
        dayNumber: d.dayNumber,
        totalEighths: d.totalEighths,
        totalEighthsLabel: formatEighths(d.totalEighths),
        locations: Array.from(d.locations),
        hasNight: d.hasNight,
        strips: d.strips,
      })),
    };
  }

  function calculateDood(stripboard) {
    const castMap = new Map();
    for (const day of stripboard.days) {
      for (const sc of day.strips) {
        for (const actor of sc.cast) {
          if (!castMap.has(actor)) castMap.set(actor, new Set());
          castMap.get(actor).add(day.dayNumber);
        }
      }
    }

    const totalDays = stripboard.days.length;
    const rows = [];
    for (const [actor, workSet] of Array.from(castMap.entries()).sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]))) {
      const workDays = Array.from(workSet).sort((a, b) => a - b);
      const first = workDays[0];
      const last = workDays[workDays.length - 1];
      const cells = [];
      let workCount = 0;
      let holdCount = 0;

      for (let d = 1; d <= totalDays; d++) {
        if (workSet.has(d)) {
          workCount += 1;
          if (first === last) cells.push('SWF');
          else if (d === first) cells.push('SW');
          else if (d === last) cells.push('WF');
          else cells.push('W');
        } else if (d > first && d < last) {
          holdCount += 1;
          cells.push('H');
        } else {
          cells.push('');
        }
      }

      rows.push({
        cast: actor,
        cells,
        workDays: workCount,
        holdDays: holdCount,
        totalDays: workCount + holdCount,
      });
    }

    return { totalDays, rows };
  }

  function sanitizeCsvCell(val) {
    let s = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function initInspector() {
    const root = document.getElementById('inspector-app');
    if (!root) return;

    const lang = root.getAttribute('data-lang') || 'en';
    const isZh = lang === 'zh';
    const presetsEl = document.getElementById('inspector-presets');
    const presets = presetsEl ? JSON.parse(presetsEl.textContent || '{}') : {};

    const textarea = document.getElementById('script-input');
    const presetSelect = document.getElementById('preset-select');
    const strategySelect = document.getElementById('strategy-select');
    const fileInput = document.getElementById('file-input');
    const statsHost = document.getElementById('inspector-stats');
    const outputHost = document.getElementById('inspector-output');
    const tabs = Array.from(root.querySelectorAll('.tab-btn'));
    const downloadJsonBtn = document.getElementById('btn-download-json');
    const downloadCsvBtn = document.getElementById('btn-download-csv');

    let activeTab = 'scenes';
    let lastState = null;

    function compute() {
      const raw = textarea.value || '';
      const isFdx = raw.trimStart().startsWith('<?xml') || raw.trimStart().startsWith('<FinalDraft');
      let doc;
      try {
        doc = isFdx ? parseFdxXml(raw) : parsePlainText(raw, 'fountain');
      } catch (err) {
        outputHost.innerHTML = '<div class="alert-warn">' + escapeHtml(err.message) + '</div>';
        return;
      }
      const stripboard = optimizeStripboard(doc.scenes, strategySelect.value || 'fewest_moves', 24);
      const dood = calculateDood(stripboard);
      lastState = { doc, stripboard, dood };
      render();
    }

    function render() {
      if (!lastState) return;
      const { doc, stripboard, dood } = lastState;
      const s = doc.summary;

      statsHost.innerHTML =
        '<div class="stat-card"><div class="stat-label">' + (isZh ? '场次数' : 'Scenes') + '</div><div class="stat-value">' + s.sceneCount + '</div><div class="stat-sub">' + (isZh ? '日 ' + s.dayScenes + ' / 夜 ' + s.nightScenes : s.dayScenes + ' Day · ' + s.nightScenes + ' Night') + '</div></div>' +
        '<div class="stat-card"><div class="stat-label">' + (isZh ? '1/8 页总计' : '1/8th Pages') + '</div><div class="stat-value">' + escapeHtml(s.totalPagesLabel) + '</div><div class="stat-sub">' + escapeHtml(formatRuntime(s.estimatedRuntimeSeconds)) + '</div></div>' +
        '<div class="stat-card"><div class="stat-label">' + (isZh ? '拍摄天数 / 转场' : 'Shoot Days / Moves') + '</div><div class="stat-value">' + stripboard.totalDays + ' / ' + stripboard.companyMoves + '</div><div class="stat-sub">' + escapeHtml(strategySelect.value) + '</div></div>' +
        '<div class="stat-card"><div class="stat-label">' + (isZh ? '有台词角色 / 场景地' : 'Cast / Locations') + '</div><div class="stat-value">' + s.speakingCastCount + ' / ' + s.uniqueLocations + '</div><div class="stat-sub">OSBS v1.0</div></div>';

      if (doc.scenes.length === 0) {
        outputHost.innerHTML =
          '<div class="callout"><strong>' +
          (isZh ? '未检测到标准场头' : 'No scene headings detected') +
          '</strong><p>' +
          (isZh
            ? '请使用标准英文场头（如 INT. COFFEE SHOP - DAY）或中文场头（如 内景 咖啡馆 - 日），或点击上方下拉菜单加载示例剧本。'
            : 'Use standard sluglines like INT. COFFEE SHOP - DAY or Chinese headers like 内景 咖啡馆 - 日, or select a sample preset above.') +
          '</p></div>';
        return;
      }

      if (activeTab === 'scenes') {
        const rows = doc.scenes
          .map((sc) => {
            const meta = STRIP_META[sc.stripType];
            return (
              '<tr>' +
              '<td class="mono"><strong>' + escapeHtml(sc.sceneNumber) + '</strong></td>' +
              '<td><span class="swatch" style="background:' + meta.bg + '"></span><span class="mono">' + escapeHtml(meta.short) + '</span></td>' +
              '<td><strong>' + escapeHtml(sc.location) + '</strong><br><span style="color:var(--ink-muted);font-size:0.8rem">' + escapeHtml(sc.intExt + ' · ' + sc.timeOfDay) + '</span></td>' +
              '<td class="num">' + escapeHtml(sc.eighthsLabel) + '</td>' +
              '<td class="num">' + escapeHtml(formatRuntime(sc.estimatedSeconds)) + '</td>' +
              '<td>' + escapeHtml(sc.cast.join(', ') || '—') + '</td>' +
              '</tr>'
            );
          })
          .join('');
        outputHost.innerHTML =
          '<div class="table-wrap"><table><thead><tr>' +
          '<th>#</th><th>' + (isZh ? '色标' : 'Strip') + '</th><th>' + (isZh ? '场景地' : 'Location') + '</th>' +
          '<th class="num">' + (isZh ? '1/8 页' : 'Eighths') + '</th><th class="num">' + (isZh ? '估时' : 'Est.') + '</th>' +
          '<th>' + (isZh ? '台词角色' : 'Speaking Cast') + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
      } else if (activeTab === 'stripboard') {
        let html = '';
        if (stripboard.turnaroundAlerts.length > 0) {
          const desc = stripboard.turnaroundAlerts
            .map((a) => (isZh ? '第 ' + a.fromDay + ' 天（夜戏）→ 第 ' + a.toDay + ' 天（日戏）' : 'Day ' + a.fromDay + ' (Night) → Day ' + a.toDay + ' (Day)'))
            .join('; ');
          html +=
            '<div class="alert-warn"><strong>' +
            (isZh ? '12 小时倒休告警 (Turnaround Alert)：' : '12h Turnaround Alert: ') +
            '</strong>' + escapeHtml(desc) + '</div>';
        }
        for (const day of stripboard.days) {
          html +=
            '<div class="strip-day-banner"><span>' +
            (isZh ? '拍摄第 ' + day.dayNumber + ' 天' : 'SHOOT DAY ' + day.dayNumber) +
            ' · ' + escapeHtml(day.locations.join(' / ')) +
            '</span><span>' + escapeHtml(day.totalEighthsLabel) + ' pgs · ' + day.strips.length + (isZh ? ' 场' : ' sc') + '</span></div>';
          for (const sc of day.strips) {
            const meta = STRIP_META[sc.stripType];
            html +=
              '<div class="strip-row ' + sc.stripType + '">' +
              '<strong class="mono">#' + escapeHtml(sc.sceneNumber) + '</strong>' +
              '<span class="mono">' + escapeHtml(isZh ? meta.zh : meta.label) + '</span>' +
              '<span><strong>' + escapeHtml(sc.location) + '</strong>' + (sc.cast.length ? ' <small>(' + escapeHtml(sc.cast.join(', ')) + ')</small>' : '') + '</span>' +
              '<span class="mono strip-hide-sm">' + escapeHtml(sc.eighthsLabel) + '</span>' +
              '<span class="mono strip-hide-sm">p.' + sc.startPage + '</span>' +
              '</div>';
          }
        }
        outputHost.innerHTML = html;
      } else if (activeTab === 'dood') {
        if (dood.rows.length === 0) {
          outputHost.innerHTML = '<div class="callout"><p>' + (isZh ? '当前剧本未识别到开口角色。' : 'No speaking cast detected in current scenes.') + '</p></div>';
          return;
        }
        const dayCols = Array.from({ length: dood.totalDays }, (_, i) => '<th class="num">D' + (i + 1) + '</th>').join('');
        const bodyRows = dood.rows
          .map((row) => {
            const cells = row.cells
              .map((c) => '<td class="num">' + (c ? '<span class="dood-badge dood-' + c + '">' + c + '</span>' : '·') + '</td>')
              .join('');
            return (
              '<tr><td><strong>' + escapeHtml(row.cast) + '</strong></td>' + cells +
              '<td class="num">' + row.workDays + '</td><td class="num">' + row.holdDays + '</td><td class="num"><strong>' + row.totalDays + '</strong></td></tr>'
            );
          })
          .join('');
        outputHost.innerHTML =
          '<div class="table-wrap"><table><thead><tr><th>' + (isZh ? '角色' : 'Cast') + '</th>' + dayCols +
          '<th class="num">W</th><th class="num">H</th><th class="num">' + (isZh ? '合计' : 'Total') + '</th></tr></thead><tbody>' + bodyRows + '</tbody></table></div>';
      } else if (activeTab === 'json') {
        outputHost.innerHTML = '<pre><code>' + escapeHtml(JSON.stringify({ breakdown: doc, stripboard, dood }, null, 2)) + '</code></pre>';
      }
    }

    function downloadFile(filename, content, mime) {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    }

    tabs.forEach((btn) => {
      btn.addEventListener('click', function () {
        activeTab = btn.getAttribute('data-tab') || 'scenes';
        tabs.forEach((b) => b.classList.toggle('active', b === btn));
        render();
      });
    });

    presetSelect.addEventListener('change', function () {
      const key = presetSelect.value;
      if (presets[key]) {
        textarea.value = presets[key];
        compute();
      }
    });

    strategySelect.addEventListener('change', compute);
    textarea.addEventListener('input', compute);

    if (fileInput) {
      fileInput.addEventListener('change', function (e) {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function () {
          textarea.value = String(reader.result || '');
          compute();
        };
        reader.readAsText(file);
      });
    }

    if (downloadJsonBtn) {
      downloadJsonBtn.addEventListener('click', function () {
        if (!lastState) return;
        downloadFile('screenplay-kit-osbs.json', JSON.stringify(lastState, null, 2), 'application/json');
      });
    }

    if (downloadCsvBtn) {
      downloadCsvBtn.addEventListener('click', function () {
        if (!lastState) return;
        const header = ['Scene', 'INT/EXT', 'Location', 'Time', 'StripType', 'Eighths', 'EstSeconds', 'Cast'];
        const lines = [header.join(',')];
        for (const sc of lastState.doc.scenes) {
          lines.push(
            [sc.sceneNumber, sc.intExt, sc.location, sc.timeOfDay, sc.stripType, sc.eighthsLabel, sc.estimatedSeconds, sc.cast.join('; ')]
              .map(sanitizeCsvCell)
              .join(',')
          );
        }
        downloadFile('screenplay-kit-scenes.csv', lines.join('\n'), 'text/csv;charset=utf-8');
      });
    }

    // Load initial preset matching page language
    const initialKey = isZh && presets['zh-short-drama'] ? 'zh-short-drama' : 'night-pursuit';
    if (presets[initialKey]) {
      presetSelect.value = initialKey;
      textarea.value = presets[initialKey];
    }
    compute();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initInspector);
  } else {
    initInspector();
  }
})();
