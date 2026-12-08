#!/usr/bin/env node
// Generates the ready-to-import Mac Figma Desktop Plugin (manifest.json, ui.html, code.js)
// from the single-source-of-truth spec in ../spec/index.mjs.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPEC } from '../spec/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PLUGIN_DIR = path.join(ROOT, 'figma-plugin');
fs.mkdirSync(PLUGIN_DIR, { recursive: true });

// 1. manifest.json
const manifest = {
  name: 'Freelance Hub — Full UI Mockup & Flow Generator',
  id: 'freelance-hub-ui-flow-generator',
  api: '1.0.0',
  main: 'code.js',
  ui: 'ui.html',
  editorType: ['figma'],
  documentAccess: 'dynamic-page',
  networkAccess: {
    allowedDomains: ['none'],
  },
};

fs.writeFileSync(
  path.join(PLUGIN_DIR, 'manifest.json'),
  JSON.stringify(manifest, null, 2) + '\n',
  'utf8',
);

// 2. ui.html (clean Mac Figma Desktop launcher dialog)
const uiHtml = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<title>Freelance Hub Figma Generator</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; background: #F9F9FF; color: #141B2B; padding: 16px; font-size: 13px; line-height: 1.45; }
  .card { background: #FFFFFF; border: 1px solid #C4C5D5; border-radius: 12px; padding: 16px; margin-bottom: 12px; }
  h1 { font-size: 16px; font-weight: 700; color: #00288E; margin-bottom: 4px; }
  .sub { font-size: 12px; color: #444653; margin-bottom: 12px; }
  .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 12px; }
  .stat { background: #F1F3FF; border-radius: 8px; padding: 8px 10px; }
  .stat strong { display: block; font-size: 15px; color: #00288E; }
  .stat span { font-size: 11px; color: #444653; }
  .btn { width: 100%; border: none; border-radius: 8px; padding: 10px 14px; font-size: 13px; font-weight: 600; cursor: pointer; transition: opacity 0.12s; }
  .btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .btn-primary { background: #00288E; color: #FFFFFF; margin-bottom: 8px; }
  .btn-secondary { background: #FFFFFF; color: #141B2B; border: 1px solid #C4C5D5; margin-bottom: 6px; text-align: left; display: flex; justify-content: space-between; align-items: center; }
  .btn-secondary:hover { background: #F1F3FF; }
  .tag { font-size: 11px; color: #006A63; background: #CCFBF1; padding: 2px 6px; border-radius: 6px; }
  .log { background: #FFFFFF; border: 1px solid #C4C5D5; border-radius: 8px; padding: 10px; height: 118px; overflow-y: auto; font-family: ui-monospace, Menlo, monospace; font-size: 11px; color: #444653; white-space: pre-wrap; }
  .bar-wrap { height: 6px; background: #E9EDFF; border-radius: 999px; overflow: hidden; margin: 10px 0 8px; }
  .bar { height: 100%; width: 0%; background: #006A63; transition: width 0.2s; }
</style>
</head>
<body>
  <div class="card">
    <h1>Freelance Hub 전체 UI 목업 생성기</h1>
    <p class="sub">디자인 시스템, 27개 전체 뷰(35개 화면), 29개 오버레이, 프로토타입 클릭 연결을 현재 파일에 생성해요.</p>
    <div class="stats">
      <div class="stat"><strong>6 페이지</strong><span>DS + 5대 Flow</span></div>
      <div class="stat"><strong>35 화면</strong><span>모바일·빈상태 포함</span></div>
      <div class="stat"><strong>29 오버레이</strong><span>모달·드로어·토스트</span></div>
    </div>
    <button id="btn-all" class="btn btn-primary">전체 6페이지 + 프로토타입 한 번에 생성</button>
    <button class="btn btn-secondary" data-scope="design-system"><span>00. Design System &amp; Component Library</span><span class="tag">토큰·컴포넌트</span></button>
    <button class="btn btn-secondary" data-scope="flow-1"><span>01. 온보딩 Flow (로그인·가입·인증·설정)</span><span class="tag">4화면</span></button>
    <button class="btn btn-secondary" data-scope="flow-2"><span>02. 계약·착수 Flow (대시보드·계약·AI검토)</span><span class="tag">7화면</span></button>
    <button class="btn btn-secondary" data-scope="flow-3"><span>03. 진행·협업 Flow (프로젝트 6탭·도구·공유)</span><span class="tag">9화면</span></button>
    <button class="btn btn-secondary" data-scope="flow-4"><span>04. 정산 Flow (인보이스·입금·정산)</span><span class="tag">4화면</span></button>
    <button class="btn btn-secondary" data-scope="flow-5"><span>05. 성장·매칭 Flow (포트폴리오·클라이언트)</span><span class="tag">11화면</span></button>
  </div>
  <div class="bar-wrap"><div id="bar" class="bar"></div></div>
  <div id="log" class="log">준비 완료. 버튼을 누르면 현재 Figma 파일에 페이지를 생성합니다.</div>

<script>
  const logEl = document.getElementById('log');
  const barEl = document.getElementById('bar');
  const buttons = Array.from(document.querySelectorAll('button'));

  function appendLog(msg) {
    logEl.textContent += '\\n' + msg;
    logEl.scrollTop = logEl.scrollHeight;
  }

  function run(scope) {
    buttons.forEach(b => b.disabled = true);
    barEl.style.width = '5%';
    logEl.textContent = '생성 시작: ' + scope;
    parent.postMessage({ pluginMessage: { type: 'GENERATE', scope } }, '*');
  }

  document.getElementById('btn-all').addEventListener('click', () => run('all'));
  document.querySelectorAll('[data-scope]').forEach(btn => {
    btn.addEventListener('click', () => run(btn.getAttribute('data-scope')));
  });

  window.onmessage = (event) => {
    const msg = event.data && event.data.pluginMessage;
    if (!msg) return;
    if (msg.type === 'PROGRESS') {
      barEl.style.width = Math.min(100, msg.percent) + '%';
      appendLog(msg.message);
    } else if (msg.type === 'DONE') {
      barEl.style.width = '100%';
      appendLog('완료: ' + msg.summary);
      buttons.forEach(b => b.disabled = false);
    } else if (msg.type === 'ERROR') {
      appendLog('오류: ' + msg.message);
      buttons.forEach(b => b.disabled = false);
    }
  };
</script>
</body>
</html>
`;

fs.writeFileSync(path.join(PLUGIN_DIR, 'ui.html'), uiHtml, 'utf8');

// 3. code.js (self-contained Figma Plugin API runtime with embedded SPEC)
const specJson = JSON.stringify(SPEC);

const codeJs = `// Freelance Hub — Native Figma Desktop Plugin Runtime (Generated from spec/index.mjs)
// Uses dynamic-page async APIs, safe font resolution, Figma Variables, Components, Auto-Layout, and Prototype Reactions.

const SPEC = ${specJson};

// ---------------------------------------------------------------------------
// Color & Style Helpers
// ---------------------------------------------------------------------------
function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return {
    r: ((n >> 16) & 255) / 255,
    g: ((n >> 8) & 255) / 255,
    b: (n & 255) / 255,
  };
}

function solid(hex, opacity = 1) {
  const p = { type: 'SOLID', color: hexToRgb(hex) };
  if (opacity < 1) p.opacity = opacity;
  return [p];
}

const C = SPEC.tokens.COLORS.light;

function toneColors(tone) {
  switch (tone) {
    case 'success':
      return { bg: C.successContainer, fg: C.onSuccessContainer, border: C.success };
    case 'warning':
      return { bg: C.warningContainer, fg: C.onWarningContainer, border: C.warning };
    case 'error':
      return { bg: C.errorContainer, fg: C.onErrorContainer, border: C.error };
    case 'primary':
      return { bg: C.surfaceContainer, fg: C.primary, border: C.primary };
    case 'secondary':
      return { bg: C.secondaryContainer, fg: C.onSecondaryContainer, border: C.secondary };
    case 'info':
      return { bg: C.surfaceContainerHigh, fg: C.primaryContainer, border: C.primaryContainer };
    default:
      return { bg: C.surfaceVariant, fg: C.onSurfaceVariant, border: C.outlineVariant };
  }
}

// ---------------------------------------------------------------------------
// Safe Font Resolver (detects installed Mac fonts, avoids unloaded-font crash)
// ---------------------------------------------------------------------------
const FONTS = {
  sans: { Regular: null, Medium: null, SemiBold: null, Bold: null },
  mono: { Regular: null, Medium: null, SemiBold: null, Bold: null },
};

async function resolveAndLoadFonts() {
  const available = await figma.listAvailableFontsAsync();
  const byFamily = new Map();
  for (const f of available) {
    const fam = f.fontName.family;
    if (!byFamily.has(fam)) byFamily.set(fam, new Set());
    byFamily.get(fam).add(f.fontName.style);
  }

  function pickFamily(candidates) {
    for (const fam of candidates) {
      if (byFamily.has(fam)) return fam;
    }
    const first = available[0] ? available[0].fontName.family : 'Inter';
    return first;
  }

  function pickStyle(fam, preferred) {
    const styles = byFamily.get(fam) || new Set(['Regular']);
    for (const s of preferred) {
      if (styles.has(s)) return { family: fam, style: s };
    }
    return { family: fam, style: Array.from(styles)[0] || 'Regular' };
  }

  const sansFam = pickFamily(['Noto Sans KR', 'Apple SD Gothic Neo', 'Pretendard', 'Inter']);
  const monoFam = pickFamily(['JetBrains Mono', 'SF Mono', 'Roboto Mono', 'Menlo', sansFam]);

  FONTS.sans.Regular = pickStyle(sansFam, ['Regular', 'Normal', 'Book']);
  FONTS.sans.Medium = pickStyle(sansFam, ['Medium', 'Regular']);
  FONTS.sans.SemiBold = pickStyle(sansFam, ['SemiBold', 'Semi Bold', 'Bold', 'Medium', 'Regular']);
  FONTS.sans.Bold = pickStyle(sansFam, ['Bold', 'SemiBold', 'Semi Bold', 'Regular']);

  FONTS.mono.Regular = pickStyle(monoFam, ['Regular', 'Medium']);
  FONTS.mono.Medium = pickStyle(monoFam, ['Medium', 'Regular']);
  FONTS.mono.SemiBold = pickStyle(monoFam, ['SemiBold', 'Semi Bold', 'Bold', 'Medium', 'Regular']);
  FONTS.mono.Bold = pickStyle(monoFam, ['Bold', 'SemiBold', 'Medium', 'Regular']);

  const unique = new Map();
  for (const group of [FONTS.sans, FONTS.mono]) {
    for (const fn of Object.values(group)) {
      unique.set(fn.family + '::' + fn.style, fn);
    }
  }
  for (const fn of unique.values()) {
    await figma.loadFontAsync(fn);
  }
  return { sansFam, monoFam };
}

function fontFor(weight = 400, mono = false) {
  const g = mono ? FONTS.mono : FONTS.sans;
  if (weight >= 700) return g.Bold;
  if (weight >= 600) return g.SemiBold;
  if (weight >= 500) return g.Medium;
  return g.Regular;
}

// ---------------------------------------------------------------------------
// Primitive Auto-Layout Builders (follows all Figma Plugin API sizing rules)
// ---------------------------------------------------------------------------
function makeAutoFrame(name, opts = {}) {
  const f = figma.createFrame();
  f.name = name;
  f.layoutMode = opts.dir || 'VERTICAL';
  f.primaryAxisSizingMode = opts.primarySizing || 'AUTO';
  f.counterAxisSizingMode = opts.counterSizing || 'AUTO';
  f.itemSpacing = opts.gap ?? 12;
  f.paddingTop = opts.pt ?? opts.p ?? 0;
  f.paddingRight = opts.pr ?? opts.p ?? 0;
  f.paddingBottom = opts.pb ?? opts.p ?? 0;
  f.paddingLeft = opts.pl ?? opts.p ?? 0;
  if (opts.align) f.counterAxisAlignItems = opts.align;
  if (opts.justify) f.primaryAxisAlignItems = opts.justify;
  if (opts.bg) f.fills = solid(opts.bg, opts.bgOpacity ?? 1);
  else f.fills = [];
  if (opts.border) {
    f.strokes = solid(opts.border);
    f.strokeWeight = opts.strokeWeight ?? 1;
  }
  if (opts.radius !== undefined) f.cornerRadius = opts.radius;
  if (opts.shadow) {
    f.effects = [{
      type: 'DROP_SHADOW',
      color: { r: 20 / 255, g: 27 / 255, b: 43 / 255, a: 0.06 },
      offset: { x: 0, y: 2 },
      radius: 8,
      spread: 0,
      visible: true,
      blendMode: 'NORMAL',
    }];
  }
  if (opts.width && opts.height) {
    f.resize(opts.width, opts.height);
    if (opts.dir === 'VERTICAL') {
      f.counterAxisSizingMode = 'FIXED';
      f.primaryAxisSizingMode = opts.fixedHeight ? 'FIXED' : 'AUTO';
    } else {
      f.primaryAxisSizingMode = 'FIXED';
      f.counterAxisSizingMode = opts.fixedHeight ? 'FIXED' : 'AUTO';
    }
  } else if (opts.width) {
    f.resize(opts.width, Math.max(40, opts.minHeight || 40));
    if (opts.dir === 'VERTICAL') {
      f.counterAxisSizingMode = 'FIXED';
      f.primaryAxisSizingMode = 'AUTO';
    } else {
      f.primaryAxisSizingMode = 'FIXED';
    }
  }
  return f;
}

function addChild(parent, child, fillH = false, fillV = false) {
  parent.appendChild(child);
  if (parent.layoutMode && parent.layoutMode !== 'NONE') {
    if (fillH) child.layoutSizingHorizontal = 'FILL';
    if (fillV) child.layoutSizingVertical = 'FILL';
  }
  return child;
}

function makeText(str, opts = {}) {
  const t = figma.createText();
  const fn = fontFor(opts.weight || 400, !!opts.mono);
  t.fontName = fn;
  t.fontSize = opts.size || 14;
  t.characters = String(str ?? '');
  t.fills = solid(opts.color || C.onSurface);
  if (opts.lineHeight) {
    t.lineHeight = { unit: 'PIXELS', value: opts.lineHeight };
  }
  if (opts.width) {
    t.resize(opts.width, Math.max(18, (opts.lineHeight || opts.size || 14) + 4));
    t.textAutoResize = 'HEIGHT';
  } else {
    t.textAutoResize = 'WIDTH_AND_HEIGHT';
  }
  return t;
}

// Track pending interactive links per page so every Figma Prototype reaction targets a same-page node
const pendingLinks = [];
const pageFrameRegistry = new Map(); // pageId -> Map(id -> { node, page, kind })
const allOverlaysById = new Map();
for (const fl of SPEC.flows) {
  for (const ov of fl.overlays) allOverlaysById.set(ov.id, ov);
}
const allScreensById = new Map();
for (const fl of SPEC.flows) {
  for (const sc of fl.screens) allScreensById.set(sc.id, { screen: sc, flow: fl });
}

let currentBuildPageId = null;

function registerInteraction(node, interaction) {
  if (!interaction || (!interaction.target && interaction.action !== 'close')) return;
  pendingLinks.push({
    pageId: currentBuildPageId,
    sourceNode: node,
    action: interaction.action || 'navigate',
    targetId: interaction.target || null,
    label: interaction.label || node.name,
  });
}

function makeBadge(text, tone = 'neutral') {
  const tc = toneColors(tone);
  const f = makeAutoFrame('Badge/' + text, {
    dir: 'HORIZONTAL',
    pt: 3, pb: 3, pl: 8, pr: 8,
    bg: tc.bg,
    radius: 6,
    align: 'CENTER',
  });
  addChild(f, makeText(text, { size: 11, weight: 600, color: tc.fg }));
  return f;
}

function makeButton(label, variant = 'secondary', interaction = null) {
  let bg = C.surfaceBright;
  let fg = C.onSurface;
  let border = C.outlineVariant;
  if (variant === 'primary') {
    bg = C.primary; fg = C.onPrimary; border = null;
  } else if (variant === 'destructive') {
    bg = C.errorContainer; fg = C.onErrorContainer; border = C.error;
  } else if (variant === 'ghost') {
    bg = C.surfaceContainerLow; fg = C.primary; border = null;
  }
  const b = makeAutoFrame('Button/' + label, {
    dir: 'HORIZONTAL',
    pt: 8, pb: 8, pl: 14, pr: 14,
    bg,
    border,
    radius: 8,
    align: 'CENTER',
    justify: 'CENTER',
    gap: 6,
  });
  addChild(b, makeText(label, { size: 13, weight: 600, color: fg }));
  if (interaction) registerInteraction(b, { ...interaction, label });
  return b;
}

function makeCard(name, width, opts = {}) {
  return makeAutoFrame(name, {
    dir: 'VERTICAL',
    width,
    p: opts.p ?? 20,
    gap: opts.gap ?? 12,
    bg: opts.bg || C.surfaceContainerLowest,
    border: opts.border || C.outlineVariant,
    radius: 12,
    shadow: true,
  });
}

function makeFieldRow(label, value, width) {
  const box = makeAutoFrame('Field/' + label, { dir: 'VERTICAL', gap: 4, width });
  addChild(box, makeText(label, { size: 12, weight: 500, color: C.onSurfaceVariant, width }));
  const inp = makeAutoFrame('Input', {
    dir: 'HORIZONTAL',
    width,
    pt: 9, pb: 9, pl: 12, pr: 12,
    bg: C.surfaceBright,
    border: C.outlineVariant,
    radius: 8,
    align: 'CENTER',
  });
  const isMono = /[0-9,]+원|202[0-9]\\.[0-9]{2}/.test(String(value || ''));
  addChild(inp, makeText(value || '입력해 주세요', {
    size: 13,
    weight: 400,
    mono: isMono,
    color: value ? C.onSurface : C.outline,
    width: width - 24,
  }));
  addChild(box, inp, true);
  return box;
}

// ---------------------------------------------------------------------------
// Page 00: Design System & Component Library
// ---------------------------------------------------------------------------
async function buildDesignSystemPage(notify) {
  let page = figma.root.children.find(p => p.name === '00. Design System & Component Library');
  if (!page) {
    page = figma.createPage();
    page.name = '00. Design System & Component Library';
  } else {
    for (const c of [...page.children]) c.remove();
  }
  await figma.setCurrentPageAsync(page);
  notify(10, 'Figma Variables (Light/Dark) 및 Text/Paint Styles 생성 중...');

  // 1. Figma Variables Collection
  let collection = null;
  if (figma.variables && figma.variables.getLocalVariableCollectionsAsync) {
    const existing = await figma.variables.getLocalVariableCollectionsAsync();
    collection = existing.find(c => c.name === 'Freelance Hub Tokens');
    if (!collection) {
      collection = figma.variables.createVariableCollection('Freelance Hub Tokens');
    }
    const lightModeId = collection.modes[0].modeId;
    collection.renameMode(lightModeId, 'Light');
    let darkModeId = collection.modes[1] ? collection.modes[1].modeId : null;
    if (!darkModeId) {
      try { darkModeId = collection.addMode('Dark'); } catch (_) { darkModeId = null; }
    }
    const existingVars = await figma.variables.getLocalVariablesAsync('COLOR');
    const byName = new Map(existingVars.map(v => [v.name, v]));

    for (const [key, lightHex] of Object.entries(SPEC.tokens.COLORS.light)) {
      const varName = 'color/' + key;
      let v = byName.get(varName);
      if (!v) {
        v = figma.variables.createVariable(varName, collection, 'COLOR');
      }
      v.setValueForMode(lightModeId, hexToRgb(lightHex));
      if (darkModeId && SPEC.tokens.COLORS.dark[key]) {
        v.setValueForMode(darkModeId, hexToRgb(SPEC.tokens.COLORS.dark[key]));
      }
      if (key.startsWith('on')) v.scopes = ['TEXT_FILL'];
      else if (key.includes('outline')) v.scopes = ['STROKE_COLOR'];
      else v.scopes = ['FRAME_FILL', 'SHAPE_FILL'];
    }
  }

  // 2. Text Styles
  const existingTextStyles = figma.getLocalTextStylesAsync
    ? await figma.getLocalTextStylesAsync()
    : [];
  const textStyleByName = new Map(existingTextStyles.map(s => [s.name, s]));
  for (const [name, tSpec] of Object.entries(SPEC.tokens.TYPOGRAPHY)) {
    const styleName = 'FH/' + name;
    const st = textStyleByName.get(styleName) || figma.createTextStyle();
    st.name = styleName;
    st.fontName = fontFor(tSpec.weight, tSpec.family === 'JetBrains Mono');
    st.fontSize = tSpec.size;
    st.lineHeight = { unit: 'PIXELS', value: tSpec.lineHeight };
    st.letterSpacing = { unit: 'PIXELS', value: tSpec.letterSpacing };
  }

  // 3. Visual Documentation & Reusable Components on Page 00
  const root = makeAutoFrame('Design System Board', {
    dir: 'VERTICAL',
    width: 1520,
    p: 48,
    gap: 36,
    bg: C.background,
  });
  page.appendChild(root);

  // Header
  const hero = makeAutoFrame('DS Header', { dir: 'VERTICAL', gap: 6, width: 1424 });
  addChild(hero, makeText('Freelance Hub Design System & Component Library', { size: 32, weight: 700, color: C.primary }));
  addChild(hero, makeText('Crisp Cobalt (#00288E) + Studio Teal (#006A63) + Alabaster (#F9F9FF) · Noto Sans KR & JetBrains Mono', { size: 15, color: C.onSurfaceVariant }));
  addChild(root, hero, true);

  // Color Palette Section
  const paletteCard = makeCard('01. Color Tokens (Light)', 1424, { p: 24, gap: 16 });
  addChild(paletteCard, makeText('01. Color Tokens (Figma Variables: Light / Dark)', { size: 18, weight: 700 }));
  const swatches = [
    ['primary', C.primary], ['primaryContainer', C.primaryContainer],
    ['secondary', C.secondary], ['secondaryContainer', C.secondaryContainer],
    ['success', C.success], ['warning', C.warning], ['error', C.error],
    ['background', C.background], ['surfaceLowest', C.surfaceContainerLowest],
    ['surfaceLow', C.surfaceContainerLow], ['outlineVariant', C.outlineVariant], ['onSurface', C.onSurface],
  ];
  const swatchRow = makeAutoFrame('Swatches', { dir: 'HORIZONTAL', gap: 12 });
  for (const [k, hex] of swatches) {
    const sw = makeAutoFrame('Swatch/' + k, { dir: 'VERTICAL', gap: 6, width: 104 });
    const chip = makeAutoFrame('Chip', { dir: 'HORIZONTAL', width: 104, height: 52, bg: hex, border: C.outlineVariant, radius: 8, fixedHeight: true });
    addChild(sw, chip);
    addChild(sw, makeText(k, { size: 11, weight: 600, width: 104 }));
    addChild(sw, makeText(hex, { size: 11, mono: true, color: C.onSurfaceVariant, width: 104 }));
    addChild(swatchRow, sw);
  }
  addChild(paletteCard, swatchRow);
  addChild(root, paletteCard, true);

  // Typography Specimen
  const typoCard = makeCard('02. Typography Scale', 1424, { p: 24, gap: 10 });
  addChild(typoCard, makeText('02. Typography Scale (Noto Sans KR + JetBrains Mono)', { size: 18, weight: 700 }));
  const sampleLines = [
    ['display-lg · 36/44 Bold', '소속사는 없어도, 나만의 매니저는 있다.', 28, 700, false],
    ['headline-lg · 24/32 Bold', '안녕하세요, 서연님. 오늘 처리할 3건이 있어요.', 24, 700, false],
    ['title-lg · 16/24 SemiBold', '브라이트앱 온보딩 UI 리뉴얼', 16, 600, false],
    ['body-md · 14/20 Regular', '계약 검토부터 일정, 청구, 검증된 포트폴리오까지 한 곳에서 챙겨요.', 14, 400, false],
    ['mono-lg · 22/28 SemiBold', '4,200,000원  ·  2026.12.23 (D-16)', 20, 600, true],
  ];
  for (const [meta, text, sz, wt, isMono] of sampleLines) {
    const row = makeAutoFrame('Row/' + meta, { dir: 'HORIZONTAL', gap: 24, align: 'CENTER' });
    addChild(row, makeText(meta, { size: 12, mono: true, color: C.onSurfaceVariant, width: 220 }));
    addChild(row, makeText(text, { size: sz, weight: wt, mono: isMono }));
    addChild(typoCard, row);
  }
  addChild(root, typoCard, true);

  // Core Reusable Figma Components
  const compCard = makeCard('03. Core Reusable Components', 1424, { p: 24, gap: 20 });
  addChild(compCard, makeText('03. Core Reusable Figma Components (Buttons, Badges, Inputs, KPI, Overlays, AI Manager)', { size: 18, weight: 700 }));

  const compRow1 = makeAutoFrame('Row 1', { dir: 'HORIZONTAL', gap: 16, align: 'CENTER' });
  const btnVariants = [];
  for (const [vName, label, v] of [
    ['Variant=Primary', '프로젝트 만들기', 'primary'],
    ['Variant=Secondary', '수정 계약 반영', 'secondary'],
    ['Variant=Ghost', '전체 보기', 'ghost'],
    ['Variant=Destructive', '권한 해제', 'destructive'],
  ]) {
    const comp = figma.createComponent();
    comp.name = vName;
    comp.layoutMode = 'HORIZONTAL';
    comp.primaryAxisSizingMode = 'AUTO';
    comp.counterAxisSizingMode = 'AUTO';
    const inner = makeButton(label, v);
    comp.fills = inner.fills;
    comp.strokes = inner.strokes;
    comp.strokeWeight = inner.strokeWeight;
    comp.cornerRadius = inner.cornerRadius;
    comp.paddingTop = 9; comp.paddingBottom = 9; comp.paddingLeft = 16; comp.paddingRight = 16;
    const t = inner.children[0];
    comp.appendChild(t);
    inner.remove();
    addChild(compRow1, comp);
    btnVariants.push(comp);
  }
  if (figma.combineAsVariants && btnVariants.length > 1) {
    const set = figma.combineAsVariants(btnVariants, compRow1);
    set.name = 'FH/Button';
    set.description = 'Freelance Hub primary, secondary, ghost, and destructive action buttons.';
  }

  for (const [tone, label] of [
    ['success', '고객 확인'],
    ['info', '기록 연결'],
    ['warning', '내 차례'],
    ['error', '꼭 협의'],
    ['neutral', '초안'],
  ]) {
    const comp = figma.createComponent();
    comp.name = 'FH/Badge/' + tone;
    comp.description = 'Semantic status badge: ' + tone;
    comp.layoutMode = 'HORIZONTAL';
    comp.primaryAxisSizingMode = 'AUTO';
    comp.counterAxisSizingMode = 'AUTO';
    const b = makeBadge(label, tone);
    comp.fills = b.fills;
    comp.cornerRadius = b.cornerRadius;
    comp.paddingTop = 4; comp.paddingBottom = 4; comp.paddingLeft = 10; comp.paddingRight = 10;
    comp.appendChild(b.children[0]);
    b.remove();
    addChild(compRow1, comp);
  }
  addChild(compCard, compRow1);

  // Shell & Overlay Component Specimens
  const compRow2 = makeAutoFrame('Row 2', { dir: 'HORIZONTAL', gap: 20, align: 'MIN' });

  const headerComp = figma.createComponent();
  headerComp.name = 'FH/CommonHeader';
  headerComp.description = 'Top bar with Freelancer/Client switcher, workspace switcher, and unified My Turn (3) popover trigger.';
  headerComp.layoutMode = 'HORIZONTAL';
  headerComp.counterAxisAlignItems = 'CENTER';
  headerComp.primaryAxisAlignItems = 'SPACE_BETWEEN';
  headerComp.paddingTop = 12; headerComp.paddingBottom = 12; headerComp.paddingLeft = 20; headerComp.paddingRight = 20;
  headerComp.fills = solid(C.surfaceContainerLowest);
  headerComp.strokes = solid(C.outlineVariant);
  headerComp.strokeWeight = 1;
  headerComp.cornerRadius = 10;
  headerComp.resize(860, 56);
  headerComp.primaryAxisSizingMode = 'FIXED';
  headerComp.counterAxisSizingMode = 'FIXED';
  const hLeft = makeAutoFrame('Left', { dir: 'HORIZONTAL', gap: 10, align: 'CENTER' });
  addChild(hLeft, makeBadge('작업 공간: 김서연 스튜디오 ▾', 'neutral'));
  addChild(hLeft, makeButton('프리랜서 ↔ 클라이언트 전환', 'ghost'));
  addChild(headerComp, hLeft);
  const hRight = makeAutoFrame('Right', { dir: 'HORIZONTAL', gap: 10, align: 'CENTER' });
  addChild(hRight, makeBadge('내 차례 3', 'warning'));
  addChild(hRight, makeBadge('김서연 ▾', 'primary'));
  addChild(headerComp, hRight);
  addChild(compRow2, headerComp);

  const fabComp = figma.createComponent();
  fabComp.name = 'FH/AiManagerFab';
  fabComp.description = 'Quiet bottom-right AI manager mascot button with hover tooltip only (no permanent speech bubble).';
  fabComp.layoutMode = 'HORIZONTAL';
  fabComp.counterAxisAlignItems = 'CENTER';
  fabComp.itemSpacing = 8;
  fabComp.paddingTop = 10; fabComp.paddingBottom = 10; fabComp.paddingLeft = 14; fabComp.paddingRight = 14;
  fabComp.fills = solid(C.secondary);
  fabComp.cornerRadius = 999;
  addChild(fabComp, makeText('AI 매니저 · 요구서 정리', { size: 12, weight: 600, color: C.onSecondary }));
  addChild(compRow2, fabComp);

  const toastComp = figma.createComponent();
  toastComp.name = 'FH/Toast';
  toastComp.description = 'Global non-blocking toast notification.';
  toastComp.layoutMode = 'HORIZONTAL';
  toastComp.paddingTop = 10; toastComp.paddingBottom = 10; toastComp.paddingLeft = 16; toastComp.paddingRight = 16;
  toastComp.fills = solid(C.inverseSurface);
  toastComp.cornerRadius = 10;
  addChild(toastComp, makeText('변경사항을 저장했어요.', { size: 13, weight: 500, color: C.inverseOnSurface }));
  addChild(compRow2, toastComp);

  addChild(compCard, compRow2);
  addChild(root, compCard, true);

  return { page, count: 1 };
}

// ---------------------------------------------------------------------------
// Screen & Block Renderers
// ---------------------------------------------------------------------------
function renderTopHeader(screen, width) {
  const isClient = screen.shell === 'client';
  const bar = makeAutoFrame('TopHeader', {
    dir: 'HORIZONTAL',
    width,
    height: 60,
    fixedHeight: true,
    pt: 12, pb: 12, pl: 24, pr: 24,
    bg: C.surfaceContainerLowest,
    border: C.outlineVariant,
    align: 'CENTER',
    justify: 'SPACE_BETWEEN',
  });

  const left = makeAutoFrame('HeaderLeft', { dir: 'HORIZONTAL', gap: 10, align: 'CENTER' });
  const wsLabel = isClient ? '작업 공간: 모드 스튜디오 ▾' : '작업 공간: 김서연 스튜디오 ▾';
  const wsBtn = makeButton(wsLabel, 'secondary', { action: 'navigate', target: isClient ? 'F5-05' : 'F2-01' });
  addChild(left, wsBtn);
  const switchBtn = makeButton(
    isClient ? '프리랜서 화면으로 전환' : '클라이언트 화면으로 전환',
    'ghost',
    { action: 'navigate', target: isClient ? 'F2-01' : 'F5-08' },
  );
  addChild(left, switchBtn);
  addChild(bar, left);

  const right = makeAutoFrame('HeaderRight', { dir: 'HORIZONTAL', gap: 10, align: 'CENTER' });
  const myTurnBtn = makeButton('내 차례 ' + SPEC.meta.myTurnCount, 'secondary', { action: 'overlay', target: 'OV-MY-TURN' });
  addChild(right, myTurnBtn);
  const userBtn = makeButton('김서연 ▾', 'ghost', { action: 'navigate', target: 'F1-04' });
  addChild(right, userBtn);
  addChild(bar, right);

  return bar;
}

function renderSidebar(screen, height) {
  const nav = screen.shell === 'client' ? SPEC.domain.CLIENT_SIDEBAR : SPEC.domain.FREELANCER_SIDEBAR;
  const side = makeAutoFrame('Sidebar', {
    dir: 'VERTICAL',
    width: 240,
    height,
    fixedHeight: true,
    p: 16,
    gap: 18,
    bg: C.surfaceContainerLowest,
    border: C.outlineVariant,
  });

  const brand = makeAutoFrame('Brand', { dir: 'HORIZONTAL', justify: 'SPACE_BETWEEN', align: 'CENTER', width: 208 });
  addChild(brand, makeText('Freelance Hub', { size: 17, weight: 700, color: C.primary }));
  addChild(brand, makeBadge(screen.shell === 'client' ? '클라이언트' : '매니저', 'secondary'));
  addChild(side, brand, true);

  for (const sec of nav.sections) {
    const grp = makeAutoFrame('Group/' + sec.heading, { dir: 'VERTICAL', gap: 4, width: 208 });
    addChild(grp, makeText(sec.heading, { size: 11, weight: 600, color: C.outline }));
    for (const item of sec.items) {
      const isActive = screen.activeNav === item.id;
      const row = makeAutoFrame('Nav/' + item.label, {
        dir: 'HORIZONTAL',
        width: 208,
        pt: 8, pb: 8, pl: 10, pr: 10,
        bg: isActive ? C.surfaceContainer : null,
        radius: 8,
        align: 'CENTER',
        justify: 'SPACE_BETWEEN',
      });
      addChild(row, makeText(item.label, {
        size: 13,
        weight: isActive ? 700 : 500,
        color: isActive ? C.primary : C.onSurface,
      }));
      if (item.badge) addChild(row, makeBadge(item.badge, 'primary'));
      registerInteraction(row, { action: 'navigate', target: item.target, label: item.label });
      addChild(grp, row, true);
    }
    addChild(side, grp, true);
  }

  return side;
}

function renderBlock(block, width) {
  switch (block.type) {
    case 'setupBanner': {
      const f = makeAutoFrame('SetupBanner', {
        dir: 'HORIZONTAL',
        width,
        pt: 10, pb: 10, pl: 16, pr: 16,
        bg: C.surfaceContainerLow,
        border: C.outlineVariant,
        radius: 10,
        align: 'CENTER',
        justify: 'SPACE_BETWEEN',
      });
      addChild(f, makeText(block.text, { size: 13, weight: 500, color: C.onSurface, width: width - 220 }));
      const acts = makeAutoFrame('Actions', { dir: 'HORIZONTAL', gap: 8, align: 'CENTER' });
      if (block.action) addChild(acts, makeButton(block.action.label, 'ghost', block.action));
      if (block.dismissible) addChild(acts, makeText('닫기', { size: 12, color: C.outline }));
      addChild(f, acts);
      return f;
    }

    case 'kpiRow': {
      const cols = block.columns || block.items.length;
      const gap = 14;
      const itemW = Math.floor((width - gap * (cols - 1)) / cols);
      const wrap = makeAutoFrame('KPIRow', { dir: cols <= 2 ? 'VERTICAL' : 'HORIZONTAL', gap, width });
      const rows = cols <= 2
        ? [block.items.slice(0, 2), block.items.slice(2)]
        : [block.items];
      for (const rItems of rows) {
        if (!rItems.length) continue;
        const rowF = makeAutoFrame('KPILine', { dir: 'HORIZONTAL', gap, width });
        for (const kpi of rItems) {
          const card = makeCard('KPI/' + kpi.label, itemW, { p: 16, gap: 6 });
          addChild(card, makeText(kpi.label, { size: 12, weight: 500, color: C.onSurfaceVariant }));
          addChild(card, makeText(kpi.value, { size: 22, weight: 700, mono: !!kpi.mono, color: toneColors(kpi.tone).fg }));
          if (kpi.note) addChild(card, makeText(kpi.note, { size: 11, color: C.outline }));
          if (kpi.target) registerInteraction(card, { action: 'navigate', target: kpi.target, label: kpi.label });
          addChild(rowF, card);
        }
        addChild(wrap, rowF, true);
      }
      return wrap;
    }

    case 'sectionTabs': {
      const row = makeAutoFrame('SectionTabs', {
        dir: 'HORIZONTAL',
        gap: 6,
        width,
        pb: 8,
        border: C.outlineVariant,
      });
      for (const t of block.tabs) {
        const label = typeof t === 'string' ? t : t.label;
        const active = typeof t === 'string' ? block.active === t : !!t.active;
        const tabBtn = makeAutoFrame('Tab/' + label, {
          dir: 'HORIZONTAL',
          pt: 7, pb: 7, pl: 14, pr: 14,
          bg: active ? C.surfaceContainer : null,
          radius: 8,
        });
        addChild(tabBtn, makeText(label, { size: 13, weight: active ? 700 : 500, color: active ? C.primary : C.onSurfaceVariant }));
        if (typeof t === 'object' && t.target) {
          registerInteraction(tabBtn, { action: 'navigate', target: t.target, label });
        }
        addChild(row, tabBtn);
      }
      return row;
    }

    case 'filterBar': {
      const bar = makeAutoFrame('FilterBar', {
        dir: 'HORIZONTAL',
        width,
        justify: 'SPACE_BETWEEN',
        align: 'CENTER',
        gap: 12,
      });
      const chips = makeAutoFrame('Chips', { dir: 'HORIZONTAL', gap: 6 });
      for (const fl of block.filters) {
        const active = fl === block.active;
        const c = makeAutoFrame('Filter/' + fl, {
          dir: 'HORIZONTAL',
          pt: 6, pb: 6, pl: 12, pr: 12,
          bg: active ? C.primary : C.surfaceContainerLowest,
          border: active ? null : C.outlineVariant,
          radius: 999,
        });
        addChild(c, makeText(fl, { size: 12, weight: 600, color: active ? C.onPrimary : C.onSurfaceVariant }));
        addChild(chips, c);
      }
      addChild(bar, chips);
      const search = makeAutoFrame('SearchBox', {
        dir: 'HORIZONTAL',
        width: 280,
        pt: 7, pb: 7, pl: 12, pr: 12,
        bg: C.surfaceContainerLowest,
        border: C.outlineVariant,
        radius: 8,
      });
      addChild(search, makeText(block.searchPlaceholder || '검색', { size: 12, color: C.outline }));
      addChild(bar, search);
      return bar;
    }

    case 'calendar': {
      const card = makeCard('Calendar', width, { p: 18, gap: 12 });
      // Strictly calendar controls only (rule 7!)
      const head = makeAutoFrame('CalendarHeader', {
        dir: 'HORIZONTAL',
        width: width - 36,
        justify: 'SPACE_BETWEEN',
        align: 'CENTER',
      });
      addChild(head, makeText(block.monthLabel, { size: 16, weight: 700 }));
      const ctrls = makeAutoFrame('CalendarControls', { dir: 'HORIZONTAL', gap: 6 });
      for (const cLabel of block.controls) {
        const isAdd = cLabel.includes('추가');
        addChild(ctrls, makeButton(cLabel, isAdd ? 'primary' : 'secondary', isAdd ? { action: 'overlay', target: block.dayClickTarget } : null));
      }
      addChild(head, ctrls);
      addChild(card, head, true);

      const fRow = makeAutoFrame('CalendarFilters', { dir: 'HORIZONTAL', gap: 6 });
      for (const fl of block.filters) {
        addChild(fRow, makeBadge(fl, fl === block.activeFilter ? 'primary' : 'neutral'));
      }
      addChild(card, fRow);

      // Clean 7-day calendar week preview + event list
      const daysHeader = makeAutoFrame('Weekdays', { dir: 'HORIZONTAL', gap: 6, width: width - 36 });
      const cellW = Math.floor((width - 36 - 36) / 7);
      for (const d of ['월', '화', '수', '목', '금', '토', '일']) {
        const cell = makeAutoFrame('D/' + d, { dir: 'HORIZONTAL', width: cellW, justify: 'CENTER' });
        addChild(cell, makeText(d, { size: 11, weight: 600, color: C.outline }));
        addChild(daysHeader, cell);
      }
      addChild(card, daysHeader, true);

      const weeks = [
        [7, 8, 9, 10, 11, 12, 13],
        [14, 15, 16, 17, 18, 19, 20],
        [21, 22, 23, 24, 25, 26, 27],
      ];
      const byDay = new Map(block.events.map(e => [e.day, e]));
      for (const wk of weeks) {
        const wkRow = makeAutoFrame('Week', { dir: 'HORIZONTAL', gap: 6, width: width - 36 });
        for (const dayNum of wk) {
          const ev = byDay.get(dayNum);
          const cell = makeAutoFrame('Day/' + dayNum, {
            dir: 'VERTICAL',
            width: cellW,
            height: 76,
            fixedHeight: true,
            p: 6,
            gap: 4,
            bg: dayNum === 7 ? C.surfaceContainerLow : C.surfaceBright,
            border: dayNum === 7 ? C.primary : C.outlineVariant,
            radius: 8,
          });
          addChild(cell, makeText(String(dayNum), { size: 11, weight: 600, mono: true, color: dayNum === 7 ? C.primary : C.onSurface }));
          if (ev) {
            const pill = makeAutoFrame('Event', {
              dir: 'HORIZONTAL',
              width: cellW - 12,
              pt: 2, pb: 2, pl: 4, pr: 4,
              bg: toneColors(ev.tone).bg,
              radius: 4,
            });
            addChild(pill, makeText(ev.title.slice(0, 11), { size: 10, weight: 600, color: toneColors(ev.tone).fg }));
            addChild(cell, pill);
            registerInteraction(cell, {
              action: block.dayClickTarget.startsWith('OV-') ? 'overlay' : 'navigate',
              target: block.dayClickTarget,
              label: dayNum + '일 일정',
            });
          }
          addChild(wkRow, cell);
        }
        addChild(card, wkRow, true);
      }
      return card;
    }

    case 'actionQueue': {
      const card = makeCard(block.title, width, { p: 18, gap: 10 });
      const head = makeAutoFrame('Head', { dir: 'HORIZONTAL', width: width - 36, justify: 'SPACE_BETWEEN', align: 'CENTER' });
      addChild(head, makeText(block.title, { size: 15, weight: 700 }));
      if (block.tabs) {
        const tRow = makeAutoFrame('Tabs', { dir: 'HORIZONTAL', gap: 6 });
        for (const t of block.tabs) addChild(tRow, makeBadge(t.label, t.active ? 'primary' : 'neutral'));
        addChild(head, tRow);
      }
      addChild(card, head, true);
      for (const it of block.items) {
        const row = makeAutoFrame('QueueItem', {
          dir: 'HORIZONTAL',
          width: width - 36,
          p: 10,
          bg: C.surfaceContainerLow,
          radius: 8,
          justify: 'SPACE_BETWEEN',
          align: 'CENTER',
          gap: 8,
        });
        const left = makeAutoFrame('Text', { dir: 'VERTICAL', gap: 2, width: width - 130 });
        addChild(left, makeText(it.title, { size: 13, weight: 600, width: width - 130 }));
        addChild(left, makeText(it.meta, { size: 11, color: C.onSurfaceVariant, width: width - 130 }));
        addChild(row, left);
        if (it.badge) addChild(row, makeBadge(it.badge.text, it.badge.tone));
        if (it.target) registerInteraction(row, { action: 'navigate', target: it.target, label: it.title });
        addChild(card, row, true);
      }
      return card;
    }

    case 'listCard': {
      const card = makeCard(block.title, width, { p: 18, gap: 10 });
      const head = makeAutoFrame('Head', { dir: 'HORIZONTAL', width: width - 36, justify: 'SPACE_BETWEEN', align: 'CENTER' });
      addChild(head, makeText(block.title, { size: 15, weight: 700 }));
      if (block.headerAction) addChild(head, makeButton(block.headerAction.label, block.headerAction.variant || 'secondary', block.headerAction));
      addChild(card, head, true);
      if (block.description) {
        addChild(card, makeText(block.description, { size: 12, color: C.onSurfaceVariant, width: width - 36 }));
      }
      for (const r of block.rows) {
        const row = makeAutoFrame('Row', {
          dir: 'HORIZONTAL',
          width: width - 36,
          p: 10,
          bg: C.surfaceBright,
          border: C.outlineVariant,
          radius: 8,
          justify: 'SPACE_BETWEEN',
          align: 'CENTER',
          gap: 10,
        });
        const left = makeAutoFrame('Text', { dir: 'VERTICAL', gap: 2, width: width - 180 });
        const prefix = r.checked === true ? '☑ ' : r.checked === false ? '☐ ' : '';
        addChild(left, makeText(prefix + r.title, { size: 13, weight: 600, width: width - 180 }));
        if (r.meta) addChild(left, makeText(r.meta, { size: 11, color: C.onSurfaceVariant, width: width - 180 }));
        addChild(row, left);
        const right = makeAutoFrame('Right', { dir: 'HORIZONTAL', gap: 6, align: 'CENTER' });
        if (r.badge) addChild(right, makeBadge(r.badge.text, r.badge.tone));
        if (r.actions) {
          for (const a of r.actions) addChild(right, makeButton(a.label, 'ghost', a));
        }
        addChild(row, right);
        if (r.target) {
          registerInteraction(row, {
            action: r.target.startsWith('OV-') ? 'overlay' : 'navigate',
            target: r.target,
            label: r.title,
          });
        }
        addChild(card, row, true);
      }
      return card;
    }

    case 'formCard':
    case 'form': {
      const card = makeCard(block.title, width, { p: 20, gap: 12 });
      addChild(card, makeText(block.title, { size: 16, weight: 700 }));
      if (block.description) addChild(card, makeText(block.description, { size: 12, color: C.onSurfaceVariant, width: width - 40 }));
      for (const f of (block.fields || [])) {
        addChild(card, makeFieldRow(f.label, f.value || f.placeholder, width - 40), true);
      }
      if (block.urlList) {
        const uBox = makeAutoFrame('UrlList', { dir: 'VERTICAL', gap: 6, width: width - 40 });
        addChild(uBox, makeText('외부 프로필 URL 목록', { size: 12, weight: 600, color: C.onSurfaceVariant }));
        for (const u of block.urlList) {
          const uRow = makeAutoFrame('UrlRow', { dir: 'HORIZONTAL', width: width - 40, pt: 6, pb: 6, pl: 10, pr: 10, bg: C.surfaceContainerLow, radius: 6, justify: 'SPACE_BETWEEN' });
          addChild(uRow, makeText(u, { size: 12, mono: true, color: C.primary }));
          addChild(uRow, makeText('삭제', { size: 11, color: C.error }));
          addChild(uBox, uRow, true);
        }
        addChild(card, uBox, true);
      }
      if (block.choiceGroup) {
        const cBox = makeAutoFrame('ChoiceGroup', { dir: 'VERTICAL', gap: 6, width: width - 40 });
        addChild(cBox, makeText(block.choiceGroup.label, { size: 12, weight: 600, color: C.onSurfaceVariant }));
        const cRow = makeAutoFrame('Choices', { dir: 'HORIZONTAL', gap: 8 });
        for (const opt of block.choiceGroup.options) {
          const sel = opt === block.choiceGroup.selected;
          addChild(cRow, makeBadge(opt, sel ? 'primary' : 'neutral'));
        }
        addChild(cBox, cRow);
        addChild(card, cBox, true);
      }
      const btnRow = makeAutoFrame('FormActions', { dir: 'HORIZONTAL', gap: 8 });
      if (block.primaryAction) addChild(btnRow, makeButton(block.primaryAction.label, 'primary', block.primaryAction));
      for (const a of (block.secondaryActions || [])) addChild(btnRow, makeButton(a.label, 'ghost', a));
      for (const a of (block.actions || [])) addChild(btnRow, makeButton(a.label, a.variant || 'secondary', a));
      if (btnRow.children.length) addChild(card, btnRow);
      return card;
    }

    case 'table': {
      const card = makeCard('Table', width, { p: 0, gap: 0 });
      const colW = Math.floor((width - 32) / block.columns.length);
      const thead = makeAutoFrame('Thead', {
        dir: 'HORIZONTAL',
        width,
        pt: 10, pb: 10, pl: 16, pr: 16,
        bg: C.surfaceContainerLow,
        border: C.outlineVariant,
      });
      for (const col of block.columns) {
        addChild(thead, makeText(col, { size: 12, weight: 600, color: C.onSurfaceVariant, width: colW }));
      }
      addChild(card, thead, true);
      for (const r of block.rows) {
        const tr = makeAutoFrame('Row', {
          dir: 'HORIZONTAL',
          width,
          pt: 12, pb: 12, pl: 16, pr: 16,
          bg: C.surfaceContainerLowest,
          border: C.outlineVariant,
          align: 'CENTER',
        });
        for (const cell of r.cells) {
          if (typeof cell === 'string') {
            const isMono = /원|INV-|2026\\./.test(cell);
            addChild(tr, makeText(cell, { size: 13, mono: isMono, width: colW }));
          } else if (cell && cell.badge) {
            const wrap = makeAutoFrame('Cell', { dir: 'HORIZONTAL', width: colW });
            addChild(wrap, makeBadge(cell.badge, cell.tone));
            addChild(tr, wrap);
          } else if (cell && cell.button) {
            const wrap = makeAutoFrame('Cell', { dir: 'HORIZONTAL', width: colW });
            const isOv = cell.target && cell.target.startsWith('OV-');
            addChild(wrap, makeButton(cell.button, 'ghost', { action: isOv ? 'overlay' : 'navigate', target: cell.target }));
            addChild(tr, wrap);
          }
        }
        if (r.rowTarget) registerInteraction(tr, { action: 'navigate', target: r.rowTarget, label: String(r.cells[0]) });
        addChild(card, tr, true);
      }
      return card;
    }

    case 'pdfSplit': {
      const gap = 16;
      const halfW = Math.floor((width - gap) / 2);
      const split = makeAutoFrame('PdfSplit', { dir: 'HORIZONTAL', gap, width });
      const left = makeCard('PDF 원문 뷰어', halfW, { p: 20, gap: 12, bg: C.surfaceContainerLow });
      addChild(left, makeText('PDF 원문 뷰어 · ' + block.pdfTitle, { size: 14, weight: 700 }));
      for (const h of block.highlights) {
        const hBox = makeAutoFrame('Highlight', { dir: 'VERTICAL', width: halfW - 40, p: 12, gap: 4, bg: C.warningContainer, border: C.warning, radius: 8 });
        addChild(hBox, makeText(h.page, { size: 11, weight: 700, mono: true, color: C.onWarningContainer }));
        addChild(hBox, makeText(h.text, { size: 12, color: C.onSurface, width: halfW - 64 }));
        addChild(left, hBox, true);
      }
      addChild(split, left);

      const right = makeCard('계약 조건 수동 확정 폼', halfW, { p: 20, gap: 10 });
      addChild(right, makeBadge(block.extractionStatus.badge, block.extractionStatus.tone));
      for (const f of block.formFields) {
        addChild(right, makeFieldRow(f.label, f.value, halfW - 40), true);
      }
      addChild(right, makeButton(block.primaryAction.label, 'primary', block.primaryAction));
      addChild(split, right);
      return split;
    }

    case 'kanban': {
      const gap = 14;
      const colW = Math.floor((width - gap * (block.columns.length - 1)) / block.columns.length);
      const board = makeAutoFrame('KanbanBoard', { dir: 'HORIZONTAL', gap, width });
      for (const col of block.columns) {
        const colF = makeAutoFrame('Col/' + col.title, {
          dir: 'VERTICAL',
          width: colW,
          p: 12,
          gap: 10,
          bg: C.surfaceContainerLow,
          radius: 12,
        });
        addChild(colF, makeText(col.title, { size: 13, weight: 700, color: C.onSurface }));
        for (const c of col.cards) {
          const card = makeCard('Task/' + c.title, colW - 24, { p: 12, gap: 6 });
          addChild(card, makeText(c.title, { size: 13, weight: 600, width: colW - 48 }));
          addChild(card, makeText(c.meta, { size: 11, mono: true, color: C.onSurfaceVariant, width: colW - 48 }));
          const tRow = makeAutoFrame('Tags', { dir: 'HORIZONTAL', gap: 4 });
          for (const tg of (c.tags || [])) addChild(tRow, makeBadge(tg, 'info'));
          addChild(card, tRow);
          if (c.target) {
            registerInteraction(card, {
              action: c.target.startsWith('OV-') ? 'overlay' : 'navigate',
              target: c.target,
              label: c.title,
            });
          }
          addChild(colF, card, true);
        }
        addChild(board, colF);
      }
      return board;
    }

    case 'pinBoard': {
      const card = makeCard(block.title, width, { p: 18, gap: 10 });
      addChild(card, makeText(block.title, { size: 15, weight: 700 }));
      addChild(card, makeText(block.subtitle, { size: 12, color: C.onSurfaceVariant, width: width - 36 }));
      const vRow = makeAutoFrame('Variants', { dir: 'HORIZONTAL', gap: 8 });
      for (const v of block.variants) addChild(vRow, makeBadge(v, v === block.selectedVariant ? 'primary' : 'neutral'));
      addChild(card, vRow);
      const canvas = makeAutoFrame('DesignCanvas', {
        dir: 'VERTICAL',
        width: width - 36,
        p: 16,
        gap: 10,
        bg: C.surfaceContainerLow,
        border: C.outlineVariant,
        radius: 10,
      });
      addChild(canvas, makeText('시안 프리뷰 캔버스 (핀 클릭 시 해당 코멘트 하이라이트)', { size: 12, weight: 600, color: C.primary }));
      for (const pin of block.pins) {
        const pRow = makeAutoFrame('Pin/' + pin.num, { dir: 'HORIZONTAL', gap: 8, align: 'CENTER', width: width - 68, p: 8, bg: C.surfaceBright, border: C.outlineVariant, radius: 8 });
        addChild(pRow, makeBadge('핀 #' + pin.num, 'primary'));
        addChild(pRow, makeText(pin.author + ': ' + pin.text, { size: 12, width: width - 160 }));
        addChild(canvas, pRow, true);
      }
      addChild(card, canvas, true);
      return card;
    }

    case 'photoSelect': {
      const card = makeCard(block.title, width, { p: 18, gap: 10 });
      addChild(card, makeText(block.title, { size: 15, weight: 700 }));
      const bar = makeAutoFrame('CalcBar', { dir: 'HORIZONTAL', gap: 10, align: 'CENTER' });
      addChild(bar, makeBadge('기본 ' + block.included + '컷', 'neutral'));
      addChild(bar, makeBadge('선택 ' + block.selected + '컷', 'primary'));
      addChild(bar, makeBadge('초과 ' + block.extraTotal, 'warning'));
      addChild(card, bar);
      const grid = makeAutoFrame('CutsGrid', { dir: 'HORIZONTAL', gap: 8 });
      for (const cut of block.cuts) {
        const selected = cut.includes('✓');
        const box = makeAutoFrame('Cut/' + cut, {
          dir: 'VERTICAL',
          p: 10,
          bg: selected ? C.surfaceContainer : C.surfaceBright,
          border: selected ? C.primary : C.outlineVariant,
          radius: 8,
        });
        addChild(box, makeText(cut, { size: 11, mono: true, weight: 600, color: selected ? C.primary : C.onSurfaceVariant }));
        addChild(grid, box);
      }
      addChild(card, grid);
      return card;
    }

    case 'toolUnified': {
      const wrap = makeAutoFrame('UnifiedTools', { dir: 'VERTICAL', gap: 14, width });
      addChild(wrap, makeText(block.description, { size: 13, color: C.onSurfaceVariant, width }));
      const pillRow = makeAutoFrame('ToolChips', { dir: 'HORIZONTAL', gap: 6 });
      for (const t of block.tools.slice(0, 7)) {
        addChild(pillRow, makeBadge('[' + t.group + '] ' + t.title, t.id === block.activeToolId ? 'primary' : 'neutral'));
      }
      addChild(wrap, pillRow);
      const pillRow2 = makeAutoFrame('ToolChips2', { dir: 'HORIZONTAL', gap: 6 });
      for (const t of block.tools.slice(7)) {
        addChild(pillRow2, makeBadge('[' + t.group + '] ' + t.title, t.id === block.activeToolId ? 'primary' : 'neutral'));
      }
      addChild(wrap, pillRow2);

      // Consistent pattern: Summary + Record List + '+ 새 기록' Slide Drawer + Client Approval Status
      const activeTool = block.tools.find(t => t.id === block.activeToolId) || block.tools[0];
      const card = makeCard('ToolPanel/' + activeTool.title, width, { p: 20, gap: 12 });
      const head = makeAutoFrame('Head', { dir: 'HORIZONTAL', width: width - 40, justify: 'SPACE_BETWEEN', align: 'CENTER' });
      const hLeft = makeAutoFrame('L', { dir: 'VERTICAL', gap: 4 });
      addChild(hLeft, makeText('[' + activeTool.group + '] ' + activeTool.title, { size: 16, weight: 700 }));
      addChild(hLeft, makeText('요약: ' + activeTool.summary, { size: 12, color: C.onSurfaceVariant }));
      addChild(head, hLeft);
      addChild(head, makeButton('+ 새 기록 (우측 드로어)', 'primary', { action: 'overlay', target: block.newRecordTarget }));
      addChild(card, head, true);

      for (const t of block.tools) {
        const row = makeAutoFrame('ToolRow/' + t.id, {
          dir: 'HORIZONTAL',
          width: width - 40,
          p: 10,
          bg: t.id === block.activeToolId ? C.surfaceContainerLow : C.surfaceBright,
          border: C.outlineVariant,
          radius: 8,
          justify: 'SPACE_BETWEEN',
          align: 'CENTER',
        });
        const l = makeAutoFrame('L', { dir: 'VERTICAL', gap: 2, width: width - 220 });
        addChild(l, makeText('[' + t.group + '] ' + t.title + ' — ' + t.sample, { size: 12, weight: 600, width: width - 220 }));
        addChild(l, makeText(t.summary, { size: 11, color: C.onSurfaceVariant }));
        addChild(row, l);
        addChild(row, makeBadge(t.status, t.status.includes('완료') ? 'success' : 'warning'));
        registerInteraction(row, { action: 'overlay', target: block.newRecordTarget, label: t.title });
        addChild(card, row, true);
      }
      addChild(wrap, card, true);
      return wrap;
    }

    case 'chatBox': {
      const card = makeCard(block.title, width, { p: 18, gap: 10 });
      addChild(card, makeText(block.title, { size: 15, weight: 700 }));
      for (const m of block.messages) {
        const b = makeAutoFrame('Msg', { dir: 'VERTICAL', width: width - 36, p: 10, gap: 4, bg: m.sender.includes('(나)') ? C.surfaceContainer : C.surfaceContainerLow, radius: 8 });
        addChild(b, makeText(m.sender + ' · ' + m.time, { size: 11, weight: 600, color: C.onSurfaceVariant }));
        addChild(b, makeText(m.text, { size: 13, width: width - 56 }));
        if (m.canPromoteToTask && block.promoteAction) {
          addChild(b, makeButton(block.promoteAction.label, 'ghost', block.promoteAction));
        }
        addChild(card, b, true);
      }
      return card;
    }

    case 'cardGrid': {
      const cols = block.columns || 3;
      const gap = 16;
      const cardW = Math.floor((width - gap * (cols - 1)) / cols);
      const wrap = makeAutoFrame('CardGrid', { dir: 'VERTICAL', gap, width });
      for (let i = 0; i < block.cards.length; i += cols) {
        const row = makeAutoFrame('GridRow', { dir: 'HORIZONTAL', gap, width });
        for (const c of block.cards.slice(i, i + cols)) {
          const card = makeCard('Card/' + c.title, cardW, { p: 18, gap: 10 });
          const top = makeAutoFrame('Top', { dir: 'HORIZONTAL', gap: 6 });
          if (c.jobBadge) addChild(top, makeBadge(c.jobBadge, 'secondary'));
          if (c.statusBadge) addChild(top, makeBadge(c.statusBadge.text, c.statusBadge.tone));
          addChild(card, top);
          addChild(card, makeText(c.title, { size: 15, weight: 700, width: cardW - 36 }));
          addChild(card, makeText(c.client, { size: 12, color: C.onSurfaceVariant, width: cardW - 36 }));
          if (typeof c.photoCount === 'number') addChild(card, makeText('업로드한 사진 ' + c.photoCount + '/5장' + (c.photoCount < 5 ? ' · 공개 전' : ' · 공개 기준 충족'), { size: 11, color: C.onSurfaceVariant, width: cardW - 36 }));
          const meta = makeAutoFrame('Meta', { dir: 'HORIZONTAL', width: cardW - 36, justify: 'SPACE_BETWEEN' });
          addChild(meta, makeText(c.amount, { size: 13, weight: 600, mono: true }));
          addChild(meta, makeText(c.due, { size: 12, mono: true, color: C.onSurfaceVariant }));
          addChild(card, meta, true);
          const acts = makeAutoFrame('Acts', { dir: 'HORIZONTAL', gap: 8 });
          if (c.footerAction) {
            const isOv = c.footerAction.target.startsWith('OV-');
            addChild(acts, makeButton(c.footerAction.label, 'primary', { action: isOv ? 'overlay' : 'navigate', target: c.footerAction.target }));
          }
          if (c.secondaryAction) {
            addChild(acts, makeButton(c.secondaryAction.label, 'secondary', { action: 'navigate', target: c.secondaryAction.target }));
          }
          addChild(card, acts);
          addChild(row, card);
        }
        addChild(wrap, row, true);
      }
      return wrap;
    }

    case 'invoiceDoc': {
      const card = makeCard('InvoicePreview', width, { p: 24, gap: 12 });
      addChild(card, makeBadge(block.docNumber, 'primary'));
      addChild(card, makeText('청구서 (INVOICE)', { size: 20, weight: 700 }));
      addChild(card, makeText('발행자: ' + block.issuer, { size: 12, color: C.onSurfaceVariant }));
      addChild(card, makeText('수신처: ' + block.receiver, { size: 12, color: C.onSurfaceVariant }));
      addChild(card, makeText('입금 계좌: ' + block.bank, { size: 12, mono: true, color: C.primary }));
      const sumBox = makeAutoFrame('Totals', { dir: 'VERTICAL', width: width - 48, p: 14, gap: 6, bg: C.surfaceContainerLow, radius: 8 });
      addChild(sumBox, makeText('공급가액: ' + block.subtotal, { size: 13, mono: true }));
      addChild(sumBox, makeText('세금: ' + block.tax, { size: 13, mono: true }));
      addChild(sumBox, makeText('최종 청구 합계: ' + block.total, { size: 18, weight: 700, mono: true, color: C.primary }));
      addChild(card, sumBox, true);
      return card;
    }

    case 'barChart': {
      const card = makeCard(block.title, width, { p: 20, gap: 12 });
      addChild(card, makeText(block.title, { size: 15, weight: 700 }));
      const bars = makeAutoFrame('Bars', { dir: 'HORIZONTAL', gap: 14, align: 'MAX', height: 150, fixedHeight: true });
      for (const b of block.bars) {
        const col = makeAutoFrame('Bar/' + b.label, { dir: 'VERTICAL', gap: 6, align: 'CENTER' });
        addChild(col, makeText(b.amount.replace(',000원', 'k'), { size: 10, mono: true, color: C.onSurfaceVariant }));
        const rect = makeAutoFrame('Fill', { dir: 'HORIZONTAL', width: 44, height: Math.max(18, Math.round(b.pct * 1.0)), fixedHeight: true, bg: C.primaryContainer, radius: 6 });
        addChild(col, rect);
        addChild(col, makeText(b.label, { size: 11, weight: 600 }));
        addChild(bars, col);
      }
      addChild(card, bars);
      return card;
    }

    case 'statusCard': {
      const card = makeCard(block.title, width, { p: 20, gap: 12 });
      if (block.badge) addChild(card, makeBadge(block.badge.text, block.badge.tone));
      addChild(card, makeText(block.title, { size: 16, weight: 700 }));
      addChild(card, makeText(block.body, { size: 13, color: C.onSurfaceVariant, width: width - 40 }));
      for (const m of (block.meta || [])) {
        const r = makeAutoFrame('MetaRow', { dir: 'HORIZONTAL', width: width - 40, justify: 'SPACE_BETWEEN', pt: 6, pb: 6, border: C.outlineVariant });
        addChild(r, makeText(m.k, { size: 12, color: C.onSurfaceVariant }));
        addChild(r, makeText(m.v, { size: 12, weight: 600, mono: true }));
        addChild(card, r, true);
      }
      const acts = makeAutoFrame('Actions', { dir: 'HORIZONTAL', gap: 8 });
      for (const a of (block.actions || [])) addChild(acts, makeButton(a.label, a.variant || 'secondary', a));
      if (acts.children.length) addChild(card, acts);
      return card;
    }

    case 'compareCards': {
      const gap = 16;
      const halfW = Math.floor((width - gap) / 2);
      const wrap = makeAutoFrame('CompareWrap', { dir: 'VERTICAL', gap: 14, width });
      const row = makeAutoFrame('Compare', { dir: 'HORIZONTAL', gap, width });
      for (const [title, items, highlight] of [
        [block.beforeTitle, block.beforeItems, false],
        [block.afterTitle, block.afterItems, true],
      ]) {
        const card = makeCard(title, halfW, { p: 20, gap: 10, bg: highlight ? C.surfaceContainerLow : C.surfaceContainerLowest, border: highlight ? C.primary : C.outlineVariant });
        addChild(card, makeText(title, { size: 15, weight: 700, color: highlight ? C.primary : C.onSurface }));
        for (const it of items) {
          const r = makeAutoFrame('Row', { dir: 'HORIZONTAL', width: halfW - 40, justify: 'SPACE_BETWEEN' });
          addChild(r, makeText(it.k, { size: 12, color: C.onSurfaceVariant }));
          addChild(r, makeText(it.v, { size: 13, weight: 600, mono: true }));
          addChild(card, r, true);
        }
        addChild(row, card);
      }
      addChild(wrap, row, true);
      if (block.primaryAction) addChild(wrap, makeButton(block.primaryAction.label, 'primary', block.primaryAction));
      return wrap;
    }

    case 'emptyState': {
      const card = makeCard('EmptyState', width, { p: 48, gap: 14, align: 'CENTER' });
      addChild(card, makeBadge('시작 안내', 'secondary'));
      addChild(card, makeText(block.title, { size: 20, weight: 700 }));
      addChild(card, makeText(block.description, { size: 14, color: C.onSurfaceVariant, width: 520 }));
      const row = makeAutoFrame('Btns', { dir: 'HORIZONTAL', gap: 10 });
      addChild(row, makeButton(block.primaryAction.label, 'primary', block.primaryAction));
      if (block.secondaryAction) addChild(row, makeButton(block.secondaryAction.label, 'secondary', block.secondaryAction));
      addChild(card, row);
      return card;
    }

    case 'publicPortfolio': {
      const card = makeCard('PublicPortfolio', width, { p: 28, gap: 14 });
      const bRow = makeAutoFrame('Badges', { dir: 'HORIZONTAL', gap: 8 });
      for (const b of block.badges) addChild(bRow, makeBadge(b, 'success'));
      addChild(card, bRow);
      addChild(card, makeText(block.projectTitle, { size: 24, weight: 700 }));
      addChild(card, makeText(block.freelancer + ' · ' + block.period, { size: 13, color: C.onSurfaceVariant }));
      addChild(card, makeText(block.summary, { size: 14, width: width - 56 }));
      addChild(card, makeText('작업 사진 ' + block.photos.length + '장', { size: 14, weight: 700 }));
      const photoGap = 8;
      const photoWidth = Math.floor((width - 56 - photoGap * 4) / 5);
      const photoRow = makeAutoFrame('PortfolioPhotos', { dir: 'HORIZONTAL', gap: photoGap, width: width - 56 });
      for (const [index, photo] of block.photos.entries()) {
        const tile = makeAutoFrame('Photo/' + (index + 1), { dir: 'VERTICAL', width: photoWidth, height: 104, p: 8, bg: C.surfaceContainerHigh, border: C.outlineVariant, radius: 8, fixedHeight: true, justify: 'MAX' });
        addChild(tile, makeText(photo, { size: 10, color: C.onSurfaceVariant, width: photoWidth - 16 }));
        addChild(photoRow, tile);
      }
      addChild(card, photoRow, true);
      const delRow = makeAutoFrame('Deliverables', { dir: 'HORIZONTAL', gap: 8 });
      for (const d of block.deliverables) addChild(delRow, makeBadge(d, 'info'));
      addChild(card, delRow);
      const quote = makeAutoFrame('ClientQuote', { dir: 'VERTICAL', width: width - 56, p: 16, bg: C.surfaceContainerLow, border: C.secondary, radius: 10 });
      addChild(quote, makeText(block.clientQuote, { size: 13, weight: 500, color: C.onSurface, width: width - 88 }));
      addChild(card, quote, true);
      return card;
    }

    case 'twoCol': {
      const gap = 20;
      const leftRatio = block.ratio === '7:5' ? 0.58 : block.ratio === '5:7' ? 0.42 : 0.5;
      const leftW = Math.floor((width - gap) * leftRatio);
      const rightW = width - gap - leftW;
      const row = makeAutoFrame('TwoCol', { dir: 'HORIZONTAL', gap, width });
      const lCol = makeAutoFrame('LeftCol', { dir: 'VERTICAL', gap: 16, width: leftW });
      for (const b of block.left) addChild(lCol, renderBlock(b, leftW), true);
      const rCol = makeAutoFrame('RightCol', { dir: 'VERTICAL', gap: 16, width: rightW });
      for (const b of block.right) addChild(rCol, renderBlock(b, rightW), true);
      addChild(row, lCol);
      addChild(row, rCol);
      return row;
    }

    case 'toolbar': {
      const bar = makeAutoFrame('Toolbar', { dir: 'HORIZONTAL', width, justify: 'SPACE_BETWEEN', align: 'CENTER' });
      if (block.leftViews) {
        const l = makeAutoFrame('Views', { dir: 'HORIZONTAL', gap: 6 });
        for (const v of block.leftViews) addChild(l, makeBadge(v, v === block.activeView ? 'primary' : 'neutral'));
        addChild(bar, l);
      } else if (block.leftText) {
        addChild(bar, makeText(block.leftText, { size: 13, color: C.onSurfaceVariant, width: width - 260 }));
      }
      const r = makeAutoFrame('RightActions', { dir: 'HORIZONTAL', gap: 8 });
      for (const a of (block.rightActions || [])) addChild(r, makeButton(a.label, a.variant || 'secondary', a));
      addChild(bar, r);
      return bar;
    }

    case 'shareStrip':
    case 'quickAddBar':
    case 'monthStrip':
    case 'presetCard': {
      const card = makeCard(block.title || 'Strip', width, { p: 16, gap: 10 });
      if (block.title) addChild(card, makeText(block.title, { size: 14, weight: 700 }));
      if (block.link) addChild(card, makeText('공유 링크: ' + block.link + '   ·   ' + block.revisionSummary, { size: 12, mono: true, color: C.primary }));
      if (block.chips || block.presets) {
        const row = makeAutoFrame('Chips', { dir: 'HORIZONTAL', gap: 8 });
        for (const ch of (block.chips || block.presets)) addChild(row, makeBadge(ch, ch === block.active ? 'primary' : 'info'));
        addChild(card, row);
      }
      if (block.items) {
        const row = makeAutoFrame('Items', { dir: 'HORIZONTAL', gap: 10 });
        for (const it of block.items) {
          addChild(row, makeBadge((it.date ? it.date + ' ' : '') + it.label + (it.amount ? ' ' + it.amount : ''), it.tone || 'neutral'));
        }
        addChild(card, row);
      }
      if (block.actions) {
        const aRow = makeAutoFrame('Acts', { dir: 'HORIZONTAL', gap: 8 });
        for (const a of block.actions) addChild(aRow, makeButton(a.label, a.variant || 'secondary', a));
        addChild(card, aRow);
      }
      return card;
    }

    default:
      return makeCard('Block', width, { p: 16 });
  }
}

function renderScreenFrame(screen) {
  const frame = makeAutoFrame(screen.id + ' · ' + screen.title + ' (' + screen.route + ')', {
    dir: screen.shell === 'freelancer' || screen.shell === 'client' ? 'HORIZONTAL' : 'VERTICAL',
    width: screen.width,
    height: screen.height,
    fixedHeight: false,
    bg: C.background,
    border: C.outlineVariant,
    radius: 16,
    gap: 0,
    shadow: true,
  });

  if (screen.shell === 'auth') {
    const split = makeAutoFrame('AuthSplit', { dir: 'HORIZONTAL', width: screen.width, p: 48, gap: 48, align: 'CENTER' });
    const left = makeAutoFrame('AuthHero', { dir: 'VERTICAL', width: 640, gap: 16, p: 36, bg: C.primary, radius: 20 });
    addChild(left, makeBadge(screen.hero.eyebrow, 'secondary'));
    addChild(left, makeText(screen.hero.headline, { size: 32, weight: 700, color: C.onPrimary, width: 568 }));
    addChild(left, makeText(screen.hero.subcopy, { size: 15, color: C.inversePrimary, width: 568 }));
    for (const b of screen.hero.bullets) {
      addChild(left, makeText('• ' + b, { size: 13, color: C.onPrimary, width: 568 }));
    }
    addChild(split, left);

    const right = makeAutoFrame('AuthForm', { dir: 'VERTICAL', width: 560, gap: 16 });
    for (const blk of screen.blocks) addChild(right, renderBlock(blk, 560), true);
    addChild(split, right);
    addChild(frame, split, true);
    return frame;
  }

  if (screen.shell === 'mobile') {
    const top = makeAutoFrame('MobileTop', {
      dir: 'HORIZONTAL',
      width: 390,
      height: 54,
      fixedHeight: true,
      pt: 12, pb: 12, pl: 16, pr: 16,
      bg: C.surfaceContainerLowest,
      border: C.outlineVariant,
      justify: 'SPACE_BETWEEN',
      align: 'CENTER',
    });
    addChild(top, makeText('Freelance Hub', { size: 15, weight: 700, color: C.primary }));
    addChild(top, makeButton('내 차례 3', 'ghost', { action: 'overlay', target: 'OV-MY-TURN' }));
    addChild(frame, top, true);

    const body = makeAutoFrame('MobileBody', { dir: 'VERTICAL', width: 390, p: 16, gap: 14 });
    addChild(body, makeText(screen.subtitle, { size: 18, weight: 700, width: 358 }));
    for (const blk of screen.blocks) addChild(body, renderBlock(blk, 358), true);
    addChild(frame, body, true);

    const tabBar = makeAutoFrame('MobileBottom5Tabs', {
      dir: 'HORIZONTAL',
      width: 390,
      height: 60,
      fixedHeight: true,
      pt: 8, pb: 8, pl: 8, pr: 8,
      bg: C.surfaceContainerLowest,
      border: C.outlineVariant,
      justify: 'SPACE_BETWEEN',
      align: 'CENTER',
    });
    for (const tb of SPEC.domain.MOBILE_TABS) {
      const item = makeAutoFrame('MTab/' + tb.label, { dir: 'VERTICAL', align: 'CENTER', p: 4 });
      addChild(item, makeText(tb.label, { size: 11, weight: tb.label === screen.activeNav ? 700 : 500, color: tb.label === screen.activeNav ? C.primary : C.onSurfaceVariant }));
      registerInteraction(item, { action: 'navigate', target: tb.target, label: tb.label });
      addChild(tabBar, item);
    }
    addChild(frame, tabBar, true);
    return frame;
  }

  if (screen.shell === 'public') {
    const pubHead = makeAutoFrame('PublicHeader', {
      dir: 'HORIZONTAL',
      width: screen.width,
      height: 64,
      fixedHeight: true,
      pt: 14, pb: 14, pl: 32, pr: 32,
      bg: C.surfaceContainerLowest,
      border: C.outlineVariant,
      justify: 'SPACE_BETWEEN',
      align: 'CENTER',
    });
    const l = makeAutoFrame('L', { dir: 'HORIZONTAL', gap: 10, align: 'CENTER' });
    addChild(l, makeText('Freelance Hub', { size: 16, weight: 700, color: C.primary }));
    addChild(l, makeBadge('비로그인 외부 공개', 'secondary'));
    addChild(pubHead, l);
    const r = makeAutoFrame('R', { dir: 'HORIZONTAL', gap: 8 });
    for (const a of (screen.headerActions || [])) addChild(r, makeButton(a.label, a.variant, a));
    addChild(pubHead, r);
    addChild(frame, pubHead, true);

    const content = makeAutoFrame('PublicBody', { dir: 'VERTICAL', width: screen.width, p: 32, gap: 20 });
    addChild(content, makeText(screen.title, { size: 24, weight: 700 }));
    if (screen.subtitle) addChild(content, makeText(screen.subtitle, { size: 14, color: C.onSurfaceVariant }));
    for (const blk of screen.blocks) addChild(content, renderBlock(blk, screen.width - 64), true);
    addChild(frame, content, true);
    return frame;
  }

  // Freelancer or Client desktop app shell
  const side = renderSidebar(screen, screen.height);
  addChild(frame, side);

  const mainW = screen.width - 240;
  const main = makeAutoFrame('MainColumn', { dir: 'VERTICAL', width: mainW, gap: 0 });
  addChild(main, renderTopHeader(screen, mainW), true);

  const body = makeAutoFrame('MainBody', { dir: 'VERTICAL', width: mainW, p: 28, gap: 18 });
  const contentW = mainW - 56;

  if (screen.projectHeader) {
    const ph = screen.projectHeader;
    const pCard = makeCard('ProjectHeader', contentW, { p: 18, gap: 12 });
    const top = makeAutoFrame('Top', { dir: 'HORIZONTAL', width: contentW - 36, justify: 'SPACE_BETWEEN', align: 'CENTER' });
    const tL = makeAutoFrame('L', { dir: 'HORIZONTAL', gap: 8, align: 'CENTER' });
    addChild(tL, makeText(ph.title, { size: 20, weight: 700 }));
    addChild(tL, makeBadge(ph.jobType, 'secondary'));
    addChild(tL, makeBadge(ph.status.text, ph.status.tone));
    addChild(top, tL);
    addChild(top, makeText(ph.client, { size: 13, color: C.onSurfaceVariant }));
    addChild(pCard, top, true);

    const mRow = makeAutoFrame('Metrics', { dir: 'HORIZONTAL', gap: 16 });
    for (const m of ph.metrics) {
      addChild(mRow, makeBadge(m.label + ': ' + m.value, 'neutral'));
    }
    addChild(pCard, mRow);
    addChild(pCard, makeText(ph.collabBanner + '  ·  ' + ph.portfolioBanner, { size: 12, color: C.secondary }));

    const tabRow = makeAutoFrame('ProjectTabs', { dir: 'HORIZONTAL', gap: 6 });
    for (const tb of ph.tabs) {
      const active = tb.id === ph.activeTab;
      const tBtn = makeAutoFrame('PTab/' + tb.label, {
        dir: 'HORIZONTAL',
        pt: 7, pb: 7, pl: 14, pr: 14,
        bg: active ? C.primary : C.surfaceContainerLow,
        radius: 8,
      });
      addChild(tBtn, makeText(tb.label, { size: 13, weight: 600, color: active ? C.onPrimary : C.onSurface }));
      registerInteraction(tBtn, { action: 'navigate', target: tb.target, label: tb.label });
      addChild(tabRow, tBtn);
    }
    addChild(pCard, tabRow);
    addChild(body, pCard, true);
  } else {
    const pageHead = makeAutoFrame('PageHeader', { dir: 'HORIZONTAL', width: contentW, justify: 'SPACE_BETWEEN', align: 'CENTER' });
    const titleBox = makeAutoFrame('TitleBox', { dir: 'VERTICAL', gap: 4 });
    addChild(titleBox, makeText(screen.title, { size: 24, weight: 700 }));
    if (screen.subtitle) addChild(titleBox, makeText(screen.subtitle, { size: 13, color: C.onSurfaceVariant }));
    addChild(pageHead, titleBox);
    if (screen.headerActions) {
      const aRow = makeAutoFrame('HeaderActions', { dir: 'HORIZONTAL', gap: 8 });
      for (const a of screen.headerActions) addChild(aRow, makeButton(a.label, a.variant || 'secondary', a));
      addChild(pageHead, aRow);
    }
    addChild(body, pageHead, true);
  }

  for (const blk of screen.blocks) {
    addChild(body, renderBlock(blk, contentW), true);
  }

  // Quiet bottom-right AI Manager FAB (for freelancer screens)
  if (screen.shell === 'freelancer') {
    const fabRow = makeAutoFrame('AiManagerDock', { dir: 'HORIZONTAL', width: contentW, justify: 'MAX' });
    const fab = makeButton('AI 매니저 · 요구서 정리', 'secondary', { action: 'overlay', target: 'OV-AI-MANAGER' });
    addChild(fabRow, fab);
    addChild(body, fabRow, true);
  }

  addChild(main, body, true);
  addChild(frame, main);
  return frame;
}

function renderOverlayFrame(ov) {
  const isDrawer = ov.kind === 'drawer';
  const isToast = ov.kind === 'toast';
  const isPopover = ov.kind === 'popover';
  const width = isToast ? 380 : isPopover ? 380 : isDrawer ? 460 : ov.kind === 'floatingChat' ? 440 : 540;

  const frame = makeAutoFrame(ov.id + ' · ' + (ov.title || ov.text), {
    dir: 'VERTICAL',
    width,
    p: isToast ? 14 : 24,
    gap: 12,
    bg: isToast ? C.inverseSurface : C.surfaceContainerLowest,
    border: isToast ? null : C.outlineVariant,
    radius: isToast ? 10 : 14,
    shadow: true,
  });

  if (isToast) {
    addChild(frame, makeText(ov.text, { size: 13, weight: 600, color: C.inverseOnSurface, width: width - 28 }));
    return frame;
  }

  const head = makeAutoFrame('OverlayHead', { dir: 'HORIZONTAL', width: width - 48, justify: 'SPACE_BETWEEN', align: 'CENTER' });
  addChild(head, makeText(ov.title, { size: 17, weight: 700, width: width - 110 }));
  addChild(head, makeButton('닫기', 'ghost', { action: 'close' }));
  addChild(frame, head, true);

  if (ov.subtitle) addChild(frame, makeText(ov.subtitle, { size: 12, color: C.onSurfaceVariant, width: width - 48 }));
  if (ov.body) addChild(frame, makeText(ov.body, { size: 13, color: C.onSurface, width: width - 48 }));

  if (ov.projectSelect) {
    addChild(frame, makeFieldRow('대상 프로젝트', ov.projectSelect, width - 48), true);
    addChild(frame, makeFieldRow('첨부 요구서 (PDF · DOCX · TXT · 카톡)', ov.attachment, width - 48), true);
  }

  for (const ch of (ov.checklist || [])) {
    const r = makeAutoFrame('CheckItem', { dir: 'HORIZONTAL', width: width - 48, p: 8, bg: C.surfaceContainerLow, radius: 8, justify: 'SPACE_BETWEEN' });
    addChild(r, makeText('☑ ' + ch.title, { size: 12, weight: 500, width: width - 130 }));
    addChild(r, makeText(ch.due, { size: 11, mono: true, color: C.primary }));
    addChild(frame, r, true);
  }

  for (const it of (ov.items || [])) {
    const r = makeAutoFrame('Item', { dir: 'HORIZONTAL', width: width - 48, p: 10, bg: C.surfaceContainerLow, radius: 8, justify: 'SPACE_BETWEEN', align: 'CENTER' });
    const l = makeAutoFrame('L', { dir: 'VERTICAL', gap: 2, width: width - 120 });
    addChild(l, makeText(it.title, { size: 13, weight: 600, width: width - 120 }));
    addChild(l, makeText(it.meta, { size: 11, color: C.onSurfaceVariant }));
    addChild(r, l);
    if (it.target) registerInteraction(r, { action: 'navigate', target: it.target, label: it.title });
    addChild(frame, r, true);
  }

  for (const f of (ov.fields || [])) {
    addChild(frame, makeFieldRow(f.label, f.value || f.placeholder, width - 48), true);
  }

  if (ov.collapsedSection) {
    const acc = makeAutoFrame('CollapsedAdvanced', { dir: 'HORIZONTAL', width: width - 48, p: 10, bg: C.surfaceContainerLow, border: C.outlineVariant, radius: 8 });
    addChild(acc, makeText('▸ ' + ov.collapsedSection, { size: 12, color: C.onSurfaceVariant, width: width - 68 }));
    addChild(frame, acc, true);
  }

  if (ov.actions && ov.actions.length) {
    const row = makeAutoFrame('OverlayActions', { dir: 'HORIZONTAL', gap: 8 });
    for (const a of ov.actions) addChild(row, makeButton(a.label, a.variant || 'secondary', a));
    addChild(frame, row);
  }

  return frame;
}

// ---------------------------------------------------------------------------
// Flow Page Builder + Visual Flow Connectors + Same-Page Prototype Reactions
// ---------------------------------------------------------------------------
async function buildFlowPage(flow, notify, pct) {
  let page = figma.root.children.find(p => p.name === flow.pageName);
  if (!page) {
    page = figma.createPage();
    page.name = flow.pageName;
  } else {
    for (const c of [...page.children]) c.remove();
  }
  await figma.setCurrentPageAsync(page);
  currentBuildPageId = page.id;
  const localReg = new Map();
  pageFrameRegistry.set(page.id, localReg);

  notify(pct, flow.pageName + ' 생성 중 (' + flow.screens.length + '개 화면, ' + flow.overlays.length + '개 오버레이)...');

  // Section header on canvas
  const banner = makeAutoFrame('FlowBanner/' + flow.id, {
    dir: 'VERTICAL',
    width: 1440,
    p: 28,
    gap: 8,
    bg: C.primary,
    radius: 16,
  });
  banner.x = 0;
  banner.y = 0;
  addChild(banner, makeText(flow.pageName + ' — ' + flow.title, { size: 28, weight: 700, color: C.onPrimary }));
  addChild(banner, makeText(flow.description, { size: 14, color: C.inversePrimary, width: 1380 }));
  page.appendChild(banner);

  // Lay out primary screens horizontally with visual step connectors
  let cursorX = 0;
  const screenY = 160;
  let maxScreenHeight = 960;
  let prevFrame = null;
  const linksBefore = pendingLinks.length;

  for (const scr of flow.screens) {
    const f = renderScreenFrame(scr);
    f.x = cursorX;
    f.y = screenY;
    page.appendChild(f);
    localReg.set(scr.id, { node: f, page, kind: 'screen' });

    if (prevFrame) {
      const arrow = makeAutoFrame('FlowArrow', {
        dir: 'HORIZONTAL',
        pt: 6, pb: 6, pl: 12, pr: 12,
        bg: C.secondaryContainer,
        border: C.secondary,
        radius: 999,
      });
      addChild(arrow, makeText('→ ' + scr.id, { size: 12, weight: 700, mono: true, color: C.onSecondaryContainer }));
      arrow.x = prevFrame.x + prevFrame.width + 24;
      arrow.y = screenY + 40;
      page.appendChild(arrow);
    }

    maxScreenHeight = Math.max(maxScreenHeight, f.height);
    cursorX += f.width + 140;
    prevFrame = f;
  }

  // Collect all overlays belonging to this flow PLUS shared overlays referenced by this page's screens
  const neededOverlayIds = new Set(flow.overlays.map(o => o.id));
  const crossFlowScreenIds = new Set();
  for (let i = linksBefore; i < pendingLinks.length; i++) {
    const tId = pendingLinks[i].targetId;
    if (!tId) continue;
    if (allOverlaysById.has(tId)) neededOverlayIds.add(tId);
    else if (!localReg.has(tId) && allScreensById.has(tId)) crossFlowScreenIds.add(tId);
  }

  // Lay out Overlays row below screens
  const overlayY = screenY + maxScreenHeight + 120;
  const ovHeader = makeAutoFrame('OverlaysHeading', {
    dir: 'HORIZONTAL',
    pt: 8, pb: 8, pl: 16, pr: 16,
    bg: C.surfaceContainerHigh,
    radius: 8,
  });
  addChild(ovHeader, makeText('연결된 모달 · 우측 슬라이드 드로어 · 확인 다이얼로그 · 토스트 오버레이', { size: 15, weight: 700, color: C.primary }));
  ovHeader.x = 0;
  ovHeader.y = overlayY - 52;
  page.appendChild(ovHeader);

  let ovX = 0;
  let maxOvH = 300;
  const renderedOvIds = new Set();
  // Two-pass queue so overlays that trigger toasts also bring those toasts onto the same page
  const ovQueue = Array.from(neededOverlayIds);
  while (ovQueue.length > 0) {
    const ovId = ovQueue.shift();
    if (renderedOvIds.has(ovId)) continue;
    const ov = allOverlaysById.get(ovId);
    if (!ov) continue;
    renderedOvIds.add(ovId);
    const beforeOvLinks = pendingLinks.length;
    const f = renderOverlayFrame(ov);
    f.x = ovX;
    f.y = overlayY;
    page.appendChild(f);
    localReg.set(ov.id, { node: f, page, kind: ov.kind });
    ovX += f.width + 48;
    maxOvH = Math.max(maxOvH, f.height);

    for (let j = beforeOvLinks; j < pendingLinks.length; j++) {
      const subTarget = pendingLinks[j].targetId;
      if (subTarget && allOverlaysById.has(subTarget) && !renderedOvIds.has(subTarget)) {
        ovQueue.push(subTarget);
      } else if (subTarget && !localReg.has(subTarget) && allScreensById.has(subTarget)) {
        crossFlowScreenIds.add(subTarget);
      }
    }
  }

  // Cross-Flow Handoff Portal Cards (keeps 100% of Figma Prototype buttons live within same page)
  if (crossFlowScreenIds.size > 0) {
    const portalY = overlayY + maxOvH + 100;
    const pHead = makeAutoFrame('CrossFlowHeading', {
      dir: 'HORIZONTAL',
      pt: 8, pb: 8, pl: 16, pr: 16,
      bg: C.secondaryContainer,
      radius: 8,
    });
    addChild(pHead, makeText('다른 Flow 페이지로 이어지는 연결 화면 (Cross-Flow Handoff)', { size: 14, weight: 700, color: C.onSecondaryContainer }));
    pHead.x = 0;
    pHead.y = portalY - 48;
    page.appendChild(pHead);

    let pX = 0;
    for (const targetId of crossFlowScreenIds) {
      const meta = allScreensById.get(targetId);
      if (!meta) continue;
      const card = makeCard('Handoff/' + targetId, 340, { p: 20, gap: 10, bg: C.surfaceContainerLow, border: C.secondary });
      addChild(card, makeBadge(meta.flow.pageName, 'secondary'));
      addChild(card, makeText(meta.screen.id + ' · ' + meta.screen.title, { size: 16, weight: 700, width: 300 }));
      addChild(card, makeText('경로: ' + meta.screen.route + ' · 좌측 페이지 목록에서 "' + meta.flow.pageName + '"으로 이동해 상세 화면을 확인하세요.', { size: 12, color: C.onSurfaceVariant, width: 300 }));
      addChild(card, makeButton('이전 화면으로 돌아가기', 'secondary', { action: 'close' }));
      card.x = pX;
      card.y = portalY;
      page.appendChild(card);
      localReg.set(targetId, { node: card, page, kind: 'handoff' });
      pX += 372;
    }
  }

  const startEntry = localReg.get(flow.startScreenId);
  if (startEntry) {
    page.flowStartingPoints = [{ nodeId: startEntry.node.id, name: flow.title }];
  }

  return { page, screenCount: flow.screens.length, overlayCount: flow.overlays.length };
}

async function wirePrototypeReactions(notify) {
  notify(92, '버튼·탭·모달·드로어 Figma Prototype 인터랙션 연결 중...');
  let wired = 0;
  for (const link of pendingLinks) {
    if (!link.sourceNode || !link.sourceNode.setReactionsAsync) continue;
    if (link.action === 'close') {
      await link.sourceNode.setReactionsAsync([
        { trigger: { type: 'ON_CLICK' }, actions: [{ type: 'CLOSE' }] },
      ]);
      wired++;
      continue;
    }
    const localReg = pageFrameRegistry.get(link.pageId);
    if (!localReg) continue;
    const targetEntry = localReg.get(link.targetId);
    if (!targetEntry || targetEntry.page.id !== link.pageId) continue;
    const isOverlay = link.action === 'overlay' || link.action === 'toast' || targetEntry.kind !== 'screen';
    const navType = isOverlay ? 'OVERLAY' : 'NAVIGATE';
    await link.sourceNode.setReactionsAsync([
      {
        trigger: { type: 'ON_CLICK' },
        actions: [
          {
            type: 'NODE',
            destinationId: targetEntry.node.id,
            navigation: navType,
            transition: {
              type: isOverlay ? 'DISSOLVE' : 'SMART_ANIMATE',
              easing: { type: 'EASE_OUT' },
              duration: isOverlay ? 0.18 : 0.22,
            },
          },
        ],
      },
    ]);
    wired++;
  }
  return wired;
}

// ---------------------------------------------------------------------------
// Entry Point (supports both Figma Desktop UI and headless test runner)
// ---------------------------------------------------------------------------
async function runGeneration(scope = 'all') {
  pendingLinks.length = 0;
  pageFrameRegistry.clear();
  currentBuildPageId = null;
  const notify = (percent, message) => {
    if (figma.ui && figma.ui.postMessage) {
      figma.ui.postMessage({ type: 'PROGRESS', percent, message });
    }
  };

  const fonts = await resolveAndLoadFonts();
  notify(5, '폰트 준비 완료: ' + fonts.sansFam + ' / ' + fonts.monoFam);

  let totalScreens = 0;
  let totalOverlays = 0;
  let pagesBuilt = 0;

  if (scope === 'all' || scope === 'design-system') {
    await buildDesignSystemPage(notify);
    pagesBuilt++;
  }

  const targetFlows = scope === 'all'
    ? SPEC.flows
    : SPEC.flows.filter(f => f.id === scope);

  for (let i = 0; i < targetFlows.length; i++) {
    const fl = targetFlows[i];
    const pct = 20 + Math.round(((i + 1) / Math.max(1, targetFlows.length)) * 68);
    const res = await buildFlowPage(fl, notify, pct);
    totalScreens += res.screenCount;
    totalOverlays += res.overlayCount;
    pagesBuilt++;
  }

  const wired = await wirePrototypeReactions(notify);
  const summary = pagesBuilt + '페이지, ' + totalScreens + '화면, ' + totalOverlays + '오버레이, ' + wired + '개 프로토타입 인터랙션 생성 완료';
  if (figma.ui && figma.ui.postMessage) {
    figma.ui.postMessage({ type: 'DONE', summary });
  }
  return { pagesBuilt, totalScreens, totalOverlays, wired, fonts };
}

if (typeof figma !== 'undefined' && typeof __TEST_MODE__ === 'undefined') {
  figma.showUI(__html__, { width: 420, height: 520, title: 'Freelance Hub Figma Generator' });
  figma.ui.onmessage = async (msg) => {
    if (msg && msg.type === 'GENERATE') {
      try {
        await runGeneration(msg.scope || 'all');
      } catch (err) {
        figma.ui.postMessage({ type: 'ERROR', message: String(err && err.stack ? err.stack : err) });
      }
    }
  };
}
`;

fs.writeFileSync(path.join(PLUGIN_DIR, 'code.js'), codeJs, 'utf8');

console.log('Generated Figma plugin in', PLUGIN_DIR, `(${Buffer.byteLength(codeJs)} bytes code.js)`);
