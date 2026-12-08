#!/usr/bin/env node
// Automated verification harness for Freelance Hub Figma Plugin & HTML Prototype.
// Proves: 0 missing views, 0 forbidden unslop terms, all 7 stitch defects fixed,
// and figma-plugin/code.js executes cleanly inside a strict Figma Plugin API simulator.

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { SPEC } from '../spec/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const results = [];
function check(name, fn) {
  try {
    const detail = fn();
    results.push({ name, status: 'passed', detail: detail || 'ok' });
  } catch (err) {
    results.push({ name, status: 'failed', detail: String(err && err.message ? err.message : err) });
  }
}

check('Portfolio mockups follow the five uploaded photos rule', () => {
  const growth = SPEC.flows.find(flow => flow.id === 'flow-5');
  const cards = growth.screens.find(screen => screen.id === 'F5-01').blocks.find(block => block.type === 'cardGrid').cards;
  for (const card of cards) {
    assert.equal(typeof card.photoCount, 'number', `${card.title}: photo count missing`);
    if (card.statusBadge.text !== '비공개') {
      assert(card.photoCount >= 5, `${card.title}: public card has fewer than five photos`);
    }
  }
  const publicPage = growth.screens.find(screen => screen.id === 'F5-04').blocks.find(block => block.type === 'publicPortfolio');
  assert(publicPage.photos.length >= 5, 'Public portfolio gallery needs five photos');
  assert(cards.some(card => card.photoCount < 5 && card.footerAction.target === 'OV-PORTFOLIO-PHOTOS-REQUIRED'), 'Missing blocked draft example');
  assert(growth.overlays.some(overlay => overlay.id === 'OV-PORTFOLIO-PHOTOS-REQUIRED'), 'Missing photo shortage guidance');
  return `${cards.length} cards and ${publicPage.photos.length} public gallery photos checked`;
});

// 1. Route coverage check (all 27 requested views / 28 route paths)
check('All 27 views (28 routes) present with 0 gaps', () => {
  const routes = new Set();
  for (const fl of SPEC.flows) {
    for (const s of fl.screens) {
      routes.add(s.route.split('?')[0].split(' ')[0]);
    }
  }
  const missing = SPEC.domain.REQUIRED_ROUTES.filter(r => !routes.has(r));
  assert.deepEqual(missing, [], 'Missing routes: ' + missing.join(', '));
  const totalScreens = SPEC.flows.reduce((a, f) => a + f.screens.length, 0);
  const totalOverlays = SPEC.flows.reduce((a, f) => a + f.overlays.length, 0);
  return `${routes.size} unique routes, ${totalScreens} screens, ${totalOverlays} overlays`;
});

// 2. Unslop & forbidden internal/legal jargon check across spec, plugin, and HTML preview
check('Zero forbidden terms (unslop + no fake Kakao/public job post)', () => {
  const files = [
    path.join(ROOT, 'figma-plugin', 'code.js'),
    path.join(ROOT, 'preview', 'index.html'),
  ];
  // Exclude the FORBIDDEN_TERMS constant declaration itself when scanning code.js / index.html
  const hits = [];
  for (const fp of files) {
    const raw = fs.readFileSync(fp, 'utf8');
    const scrubbed = raw.replace(/"FORBIDDEN_TERMS":\[[^\]]*\]/g, '');
    for (const term of [...SPEC.domain.FORBIDDEN_TERMS, '의무']) {
      if (scrubbed.includes(term)) hits.push(`${path.basename(fp)}: "${term}"`);
    }
  }
  assert.deepEqual(hits, [], 'Forbidden terms found: ' + hits.join('; '));
  return '0 violations across figma-plugin/code.js and preview/index.html';
});

// 3. Explicit verification of all 7 stitch defect fixes
check('All 7 stitch defect fixes enforced in spec', () => {
  const allScreens = new Map();
  const allOverlays = new Map();
  for (const fl of SPEC.flows) {
    for (const s of fl.screens) allScreens.set(s.id, s);
    for (const o of fl.overlays) allOverlays.set(o.id, o);
  }
  // Defect 1: Settings has multi-AI + external URLs + integrated business number, no Kakao
  const settingsStr = JSON.stringify(allScreens.get('F1-04'));
  assert(settingsStr.includes('다중 AI 모델'), 'Settings missing multi-AI');
  assert(settingsStr.includes('외부 프로필 URL'), 'Settings missing external profile URLs');
  assert(settingsStr.includes('사업자등록번호'), 'Settings missing integrated business number');
  assert(!settingsStr.includes('카카오'), 'Settings still contains Kakao');

  // Defect 2: Experts uses direct request only
  const expertsStr = JSON.stringify(allScreens.get('F5-06'));
  assert(expertsStr.includes('지정 의뢰'), 'Experts missing direct request');
  assert(!expertsStr.includes('공고'), 'Experts still contains job post');

  // Defect 3: Review screen has no 10-job-role bar
  const shareTabStr = JSON.stringify(allScreens.get('F3-02C'));
  assert(!shareTabStr.includes('10개 직군'), 'Pin review still contains 10-job bar');

  // Defect 4: New project modal simplified to 5 required fields + collapsed advanced settings
  const newProj = allOverlays.get('OV-NEW-PROJECT');
  assert(newProj.fields.length === 6, 'Expected 5 required fields + payment terms');
  assert(newProj.collapsedSection && newProj.collapsedSection.includes('고급 설정'), 'Missing collapsed advanced settings');

  // Defect 5: All 13 professional tools unified in F3-02E
  const toolsTab = allScreens.get('F3-02E');
  assert.equal(toolsTab.blocks[0].tools.length, 13, 'Expected 3 common + 10 specialized tools');

  // Defect 6: My Turn count matches between header (SPEC.meta.myTurnCount) and Dashboard
  const dashStr = JSON.stringify(allScreens.get('F2-01'));
  assert(dashStr.includes('내 차례 ' + SPEC.meta.myTurnCount), 'Dashboard My Turn count mismatch');

  // Defect 7: Calendar header has only calendar controls (no AI requirement button)
  const calBlock = allScreens.get('F2-01').blocks[2].left[0];
  assert(!JSON.stringify(calBlock).includes('요구서'), 'Calendar header leaked AI requirement button');

  return '7/7 defect rules verified';
});

// 4. Strict Figma Plugin API Simulator executing figma-plugin/code.js end-to-end
let simStats = null;
async function runFigmaSimulator() {
  let idCounter = 1;
  const loadedFonts = new Set();
  const createdVars = [];
  const createdTextStyles = [];
  const pages = [];
  let currentPage = null;
  let totalNodes = 0;
  let totalTextNodes = 0;
  let totalComponents = 0;
  let totalReactions = 0;

  function validateColor(c) {
    assert(c && typeof c === 'object', 'Color must be object');
    assert(!('a' in c), 'Paint color must NOT include "a" field');
    for (const ch of ['r', 'g', 'b']) {
      assert(typeof c[ch] === 'number' && c[ch] >= 0 && c[ch] <= 1, `Color channel ${ch} out of 0..1`);
    }
  }

  function makeNode(type) {
    totalNodes++;
    const node = {
      id: `${idCounter++}:1`,
      type,
      name: '',
      x: 0,
      y: 0,
      width: 100,
      height: 40,
      parent: null,
      children: [],
      layoutMode: 'NONE',
      primaryAxisSizingMode: 'AUTO',
      counterAxisSizingMode: 'AUTO',
      _fills: [],
      _strokes: [],
      reactions: [],
      appendChild(child) {
        if (child.parent && child.parent.children) {
          child.parent.children = child.parent.children.filter(c => c !== child);
        }
        child.parent = this;
        this.children.push(child);
      },
      remove() {
        if (this.parent && this.parent.children) {
          this.parent.children = this.parent.children.filter(c => c !== this);
        }
        this.parent = null;
      },
      resize(w, h) {
        assert(w > 0 && h > 0, `Invalid resize(${w}, ${h})`);
        this.width = w;
        this.height = h;
      },
      get fills() { return this._fills; },
      set fills(arr) {
        assert(Array.isArray(arr), 'fills must be array');
        for (const p of arr) if (p.type === 'SOLID') validateColor(p.color);
        this._fills = arr;
      },
      get strokes() { return this._strokes; },
      set strokes(arr) {
        assert(Array.isArray(arr), 'strokes must be array');
        for (const p of arr) if (p.type === 'SOLID') validateColor(p.color);
        this._strokes = arr;
      },
      set layoutSizingHorizontal(val) {
        if (val === 'FILL') {
          assert(this.parent && this.parent.layoutMode && this.parent.layoutMode !== 'NONE',
            'layoutSizingHorizontal=FILL requires an auto-layout parent');
        }
        this._lsh = val;
      },
      set layoutSizingVertical(val) {
        if (val === 'FILL') {
          assert(this.parent && this.parent.layoutMode && this.parent.layoutMode !== 'NONE',
            'layoutSizingVertical=FILL requires an auto-layout parent');
        }
        this._lsv = val;
      },
      async setReactionsAsync(list) {
        assert(Array.isArray(list), 'reactions must be array');
        // Resolve owning page of this node
        let p = this;
        while (p && p.type !== 'PAGE') p = p.parent;
        assert(p && p.type === 'PAGE', 'Reaction node must be attached to a PAGE');
        for (const r of list) {
          assert(r.trigger && r.trigger.type, 'Reaction needs trigger');
          assert(Array.isArray(r.actions) && r.actions.length > 0, 'Reaction needs actions array');
          for (const act of r.actions) {
            if (act.type === 'NODE') {
              const found = p.children.some(c => c.id === act.destinationId);
              assert(found, `Cross-page or missing destinationId ${act.destinationId} on page ${p.name}`);
            }
          }
        }
        this.reactions = list;
        totalReactions += list.length;
      },
    };
    if (type === 'TEXT') {
      totalTextNodes++;
      node._fontName = null;
      Object.defineProperty(node, 'fontName', {
        get() { return this._fontName; },
        set(fn) {
          assert(fn && fn.family && fn.style, 'Invalid fontName');
          this._fontName = fn;
        },
      });
      Object.defineProperty(node, 'characters', {
        get() { return this._chars || ''; },
        set(val) {
          assert(this._fontName, 'fontName must be set before characters');
          const key = this._fontName.family + '::' + this._fontName.style;
          assert(loadedFonts.has(key), `Unloaded font used: ${key}`);
          this._chars = String(val);
        },
      });
    }
    if (type === 'COMPONENT') totalComponents++;
    return node;
  }

  const rootPage = makeNode('PAGE');
  rootPage.name = 'Page 1';
  pages.push(rootPage);
  currentPage = rootPage;

  const figmaMock = {
    root: {
      get children() { return pages; },
    },
    get currentPage() { return currentPage; },
    set currentPage(_) {
      throw new Error('Setting figma.currentPage synchronously is not supported');
    },
    async setCurrentPageAsync(page) {
      assert(pages.includes(page), 'Unknown page passed to setCurrentPageAsync');
      currentPage = page;
    },
    async listAvailableFontsAsync() {
      return [
        { fontName: { family: 'Noto Sans KR', style: 'Regular' } },
        { fontName: { family: 'Noto Sans KR', style: 'Medium' } },
        { fontName: { family: 'Noto Sans KR', style: 'SemiBold' } },
        { fontName: { family: 'Noto Sans KR', style: 'Bold' } },
        { fontName: { family: 'JetBrains Mono', style: 'Regular' } },
        { fontName: { family: 'JetBrains Mono', style: 'Medium' } },
        { fontName: { family: 'JetBrains Mono', style: 'SemiBold' } },
        { fontName: { family: 'JetBrains Mono', style: 'Bold' } },
      ];
    },
    async loadFontAsync(fn) {
      loadedFonts.add(fn.family + '::' + fn.style);
    },
    createPage() {
      const p = makeNode('PAGE');
      pages.push(p);
      return p;
    },
    createFrame() { return makeNode('FRAME'); },
    createText() { return makeNode('TEXT'); },
    createComponent() { return makeNode('COMPONENT'); },
    combineAsVariants(nodes, parent) {
      const set = makeNode('COMPONENT_SET');
      for (const n of nodes) set.appendChild(n);
      parent.appendChild(set);
      return set;
    },
    async getLocalTextStylesAsync() { return createdTextStyles; },
    createTextStyle() {
      const s = { id: 'TS:' + (createdTextStyles.length + 1), name: '' };
      createdTextStyles.push(s);
      return s;
    },
    variables: {
      _collections: [],
      async getLocalVariableCollectionsAsync() { return this._collections; },
      createVariableCollection(name) {
        const col = {
          id: 'VC:' + (this._collections.length + 1),
          name,
          modes: [{ modeId: 'm1', name: 'Mode 1' }],
          renameMode(id, n) { const m = this.modes.find(x => x.modeId === id); if (m) m.name = n; },
          addMode(n) { const id = 'm' + (this.modes.length + 1); this.modes.push({ modeId: id, name: n }); return id; },
        };
        this._collections.push(col);
        return col;
      },
      async getLocalVariablesAsync() { return createdVars; },
      createVariable(name, col, type) {
        const v = {
          id: 'V:' + (createdVars.length + 1),
          name,
          type,
          values: {},
          scopes: [],
          setValueForMode(modeId, val) { validateColor(val); this.values[modeId] = val; },
        };
        createdVars.push(v);
        return v;
      },
    },
    ui: { postMessage() {} },
  };

  const pluginCode = fs.readFileSync(path.join(ROOT, 'figma-plugin', 'code.js'), 'utf8');
  const ctx = vm.createContext({ figma: figmaMock, __TEST_MODE__: true, console, Map, Set, Array, Object, Number, String, Math, JSON, parseInt });
  vm.runInContext(pluginCode + '\nthis.__runGeneration = runGeneration;', ctx);
  const res = await ctx.__runGeneration('all');

  // Verify every flow page has a valid flowStartingPoint
  for (const fl of SPEC.flows) {
    const p = pages.find(pg => pg.name === fl.pageName);
    assert(p, `Missing page ${fl.pageName}`);
    assert(Array.isArray(p.flowStartingPoints) && p.flowStartingPoints.length === 1, `Missing flowStartingPoints on ${fl.pageName}`);
    const startId = p.flowStartingPoints[0].nodeId;
    assert(p.children.some(c => c.id === startId), `flowStartingPoint ${startId} not found on ${fl.pageName}`);
  }

  simStats = {
    pagesBuilt: res.pagesBuilt,
    totalScreens: res.totalScreens,
    totalOverlays: res.totalOverlays,
    wiredReactions: res.wired,
    verifiedReactions: totalReactions,
    variablesCreated: createdVars.length,
    textStylesCreated: createdTextStyles.length,
    componentsCreated: totalComponents,
    totalNodes,
    totalTextNodes,
  };
}

try {
  await runFigmaSimulator();
  results.push({
    name: 'Strict Figma Plugin API simulator execution (code.js)',
    status: 'passed',
    detail: `${simStats.pagesBuilt} pages, ${simStats.totalScreens} screens, ${simStats.totalOverlays} overlays, ${simStats.wiredReactions} same-page prototype reactions, ${simStats.variablesCreated} Light/Dark color variables, ${simStats.textStylesCreated} text styles, ${simStats.totalNodes} nodes`,
  });
} catch (err) {
  results.push({
    name: 'Strict Figma Plugin API simulator execution (code.js)',
    status: 'failed',
    detail: String(err && err.stack ? err.stack : err),
  });
}

// 5. Verify HTML prototype JS parses cleanly
check('Interactive HTML prototype script syntax valid', () => {
  const html = fs.readFileSync(path.join(ROOT, 'preview', 'index.html'), 'utf8');
  const m = html.match(/<script>([\s\S]*)<\/script>/);
  assert(m, 'No inline script found');
  new vm.Script(m[1]);
  return `${Buffer.byteLength(html)} bytes, script syntax OK`;
});

const failed = results.filter(r => r.status === 'failed');
const report = {
  passed: results.filter(r => r.status === 'passed').length,
  failed: failed.length,
  simStats,
  results,
};

const outPath = process.env.PASEO_THREAD_STORAGE
  ? path.join(process.env.PASEO_THREAD_STORAGE, 'verify-report.json')
  : path.join(ROOT, 'verify-report.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');

console.log(JSON.stringify(report, null, 2));
if (failed.length > 0) process.exit(1);
