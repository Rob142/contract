#!/usr/bin/env node
// Generates a self-contained, interactive high-fidelity HTML UI Flow Prototype (preview/index.html)
// driven directly from the single-source-of-truth spec in ../spec/index.mjs.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPEC } from '../spec/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'preview');
fs.mkdirSync(OUT_DIR, { recursive: true });

const safeSpecJson = JSON.stringify(SPEC).replace(/<\/script>/gi, '<\\/script>');

const html = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Freelance Hub — 전체 UI Flow 프로토타입 (27개 뷰 · 5대 Flow)</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;600&family=Noto+Sans+KR:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
  :root {
    --primary: #00288E;
    --on-primary: #FFFFFF;
    --primary-container: #1E40AF;
    --secondary: #006A63;
    --on-secondary: #FFFFFF;
    --secondary-container: #99EFE5;
    --on-secondary-container: #00504A;
    --success: #0F766E;
    --success-bg: #CCFBF1;
    --success-fg: #115E59;
    --warning: #B45309;
    --warning-bg: #FEF3C7;
    --warning-fg: #78350F;
    --error: #BA1A1A;
    --error-bg: #FFDAD6;
    --error-fg: #93000A;
    --bg: #F9F9FF;
    --surface: #FFFFFF;
    --surface-low: #F1F3FF;
    --surface-mid: #E9EDFF;
    --surface-high: #E1E8FD;
    --surface-var: #E1E1F2;
    --ink: #141B2B;
    --ink-muted: #444653;
    --outline: #757684;
    --border: #C4C5D5;
    --inv-bg: #293040;
    --inv-fg: #EDF0FF;
    --shadow: 0 1px 2px rgba(20, 27, 43, 0.04);
  }
  [data-theme="dark"] {
    --primary: #B8C4FF;
    --on-primary: #002584;
    --primary-container: #3755C3;
    --secondary: #80D5CB;
    --on-secondary: #003733;
    --secondary-container: #007068;
    --on-secondary-container: #9AF0E5;
    --success: #5EEAD4;
    --success-bg: #115E59;
    --success-fg: #CCFBF1;
    --warning: #FCD34D;
    --warning-bg: #78350F;
    --warning-fg: #FEF3C7;
    --error: #FFB4AB;
    --error-bg: #93000A;
    --error-fg: #FFDAD6;
    --bg: #0C1322;
    --surface: #141B2B;
    --surface-low: #191F2F;
    --surface-mid: #232A3A;
    --surface-high: #2E3545;
    --surface-var: #2E3545;
    --ink: #DCE2F7;
    --ink-muted: #C4C5D5;
    --outline: #8E909F;
    --border: #444653;
    --inv-bg: #DCE2F7;
    --inv-fg: #141B2B;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: "Noto Sans KR", -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", sans-serif;
    background: var(--bg);
    color: var(--ink);
    font-size: 14px;
    line-height: 1.5;
    min-height: 100vh;
  }
  .mono { font-family: "JetBrains Mono", ui-monospace, Menlo, monospace; font-variant-numeric: tabular-nums; }
  .proto-bar {
    position: sticky; top: 0; z-index: 40;
    background: var(--inv-bg); color: var(--inv-fg);
    padding: 8px 16px; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
    border-bottom: 1px solid rgba(255,255,255,0.1);
  }
  .proto-bar-group { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .proto-pill {
    border: 1px solid rgba(255,255,255,0.22); background: transparent; color: inherit;
    padding: 5px 10px; border-radius: 7px; font-size: 12px; font-weight: 500; cursor: pointer;
  }
  .proto-pill.active { background: #1E40AF; color: #FFFFFF; border-color: #1E40AF; }
  .proto-select {
    background: rgba(255,255,255,0.12); color: inherit; border: 1px solid rgba(255,255,255,0.25);
    border-radius: 7px; padding: 5px 8px; font-size: 12px;
  }
  .proto-select option { color: #141B2B; background: #FFFFFF; }
  .app-shell { display: flex; min-height: calc(100vh - 46px); }
  .sidebar {
    width: 240px; flex-shrink: 0; background: var(--surface); border-right: 1px solid var(--border);
    padding: 16px; display: flex; flex-direction: column; gap: 18px; transition: width 0.16s ease;
  }
  .sidebar.collapsed { width: 68px; padding: 16px 10px; }
  .sidebar.collapsed .hide-collapsed { display: none; }
  .brand-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .brand-title { font-size: 16px; font-weight: 700; color: var(--primary); }
  .nav-heading { font-size: 11px; font-weight: 600; color: var(--outline); margin-bottom: 6px; padding: 0 8px; }
  .nav-item {
    width: 100%; text-align: left; border: none; background: transparent; color: var(--ink);
    padding: 8px 10px; border-radius: 8px; font-size: 13px; font-weight: 500; cursor: pointer;
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
  }
  .nav-item:hover { background: var(--surface-low); }
  .nav-item.active { background: var(--surface-mid); color: var(--primary); font-weight: 700; }
  .main-col { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .top-header {
    height: 58px; background: var(--surface); border-bottom: 1px solid var(--border);
    padding: 0 24px; display: flex; align-items: center; justify-content: space-between; gap: 12px;
  }
  .main-body { padding: 28px 32px 96px; max-width: 1260px; width: 100%; margin: 0 auto; display: flex; flex-direction: column; gap: 18px; }
  .card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
    padding: 20px; box-shadow: var(--shadow);
  }
  .btn {
    border-radius: 8px; padding: 8px 14px; font-size: 13px; font-weight: 600; cursor: pointer;
    border: 1px solid var(--border); background: var(--surface); color: var(--ink);
    transition: background 0.12s ease;
  }
  .btn:hover { background: var(--surface-low); }
  .btn-primary { background: var(--primary); color: var(--on-primary); border-color: var(--primary); }
  .btn-primary:hover { opacity: 0.92; background: var(--primary); }
  .btn-ghost { background: var(--surface-low); color: var(--primary); border-color: transparent; }
  .btn-destructive { background: var(--error-bg); color: var(--error-fg); border-color: var(--error); }
  .badge {
    display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 6px;
    font-size: 11px; font-weight: 600; white-space: nowrap;
  }
  .badge-neutral { background: var(--surface-var); color: var(--ink-muted); }
  .badge-primary { background: var(--surface-mid); color: var(--primary); }
  .badge-secondary { background: var(--secondary-container); color: var(--on-secondary-container); }
  .badge-success { background: var(--success-bg); color: var(--success-fg); }
  .badge-warning { background: var(--warning-bg); color: var(--warning-fg); }
  .badge-error { background: var(--error-bg); color: var(--error-fg); }
  .badge-info { background: var(--surface-high); color: var(--primary-container); }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .between { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; }
  .grid-7-5 { display: grid; grid-template-columns: 7fr 5fr; gap: 18px; }
  .grid-5-7 { display: grid; grid-template-columns: 5fr 7fr; gap: 18px; }
  .grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
  .grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
  @media (max-width: 980px) {
    .grid-2, .grid-7-5, .grid-5-7, .grid-3, .grid-4 { grid-template-columns: 1fr; }
    .sidebar { display: none; }
  }
  .field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 10px; }
  .field label { font-size: 12px; font-weight: 500; color: var(--ink-muted); }
  .field input, .field textarea {
    width: 100%; border: 1px solid var(--border); background: var(--surface); color: var(--ink);
    border-radius: 8px; padding: 8px 12px; font-size: 13px; font-family: inherit;
  }
  .list-row {
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: 10px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface);
    cursor: pointer; margin-top: 8px;
  }
  .list-row:hover { background: var(--surface-low); }
  .tbl { width: 100%; border-collapse: collapse; }
  .tbl th, .tbl td { text-align: left; padding: 11px 14px; border-bottom: 1px solid var(--border); font-size: 13px; }
  .tbl th { background: var(--surface-low); font-size: 12px; color: var(--ink-muted); font-weight: 600; }
  .tbl tr:hover td { background: var(--surface-low); }
  .cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; margin-top: 10px; }
  .cal-cell {
    min-height: 74px; border: 1px solid var(--border); border-radius: 8px; padding: 6px;
    background: var(--surface); cursor: pointer; display: flex; flex-direction: column; gap: 4px;
  }
  .cal-cell.today { border-color: var(--primary); background: var(--surface-low); }
  .kanban-col { background: var(--surface-low); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
  .kanban-card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 12px; cursor: pointer; }
  .kanban-card:hover { border-color: var(--primary); }
  .mobile-frame { max-width: 390px; margin: 24px auto; border: 1px solid var(--border); border-radius: 24px; overflow: hidden; background: var(--bg); box-shadow: 0 12px 32px rgba(20,27,43,0.12); }
  .mobile-tabs { display: grid; grid-template-columns: repeat(5, 1fr); background: var(--surface); border-top: 1px solid var(--border); padding: 8px 4px; text-align: center; font-size: 11px; }
  .mobile-tabs button { border: none; background: none; color: var(--ink-muted); cursor: pointer; padding: 4px; font-weight: 500; }
  .mobile-tabs button.active { color: var(--primary); font-weight: 700; }
  .ai-fab {
    position: fixed; right: 24px; bottom: 24px; z-index: 30;
    background: var(--secondary); color: var(--on-secondary); border: none;
    border-radius: 999px; padding: 11px 16px; font-size: 13px; font-weight: 600; cursor: pointer;
    box-shadow: 0 6px 20px rgba(0, 106, 99, 0.25);
  }
  .ai-fab:hover::after {
    content: "요구서 업로드 · 작업 추출";
    position: absolute; bottom: 115%; right: 0; white-space: nowrap;
    background: var(--inv-bg); color: var(--inv-fg); padding: 5px 10px; border-radius: 6px; font-size: 11px; font-weight: 500;
  }
  .backdrop { position: fixed; inset: 0; background: rgba(20, 27, 43, 0.36); z-index: 50; display: flex; align-items: center; justify-content: center; padding: 20px; }
  .backdrop.drawer { justify-content: flex-end; padding: 0; }
  .backdrop.popover { background: transparent; align-items: flex-start; justify-content: flex-end; padding: 108px 24px 0; }
  .backdrop.floating { background: transparent; align-items: flex-end; justify-content: flex-end; padding: 0 24px 76px; }
  .ov-panel {
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
    padding: 24px; width: 520px; max-width: 100%; max-height: 90vh; overflow-y: auto;
    box-shadow: 0 18px 48px rgba(20, 27, 43, 0.2);
  }
  .backdrop.drawer .ov-panel { height: 100vh; max-height: 100vh; width: 460px; border-radius: 14px 0 0 14px; }
  .backdrop.popover .ov-panel { width: 380px; }
  .backdrop.floating .ov-panel { width: 420px; border-color: var(--secondary); }
  .toast-box {
    position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%); z-index: 60;
    background: var(--inv-bg); color: var(--inv-fg); padding: 10px 18px; border-radius: 10px;
    font-size: 13px; font-weight: 600; box-shadow: 0 8px 24px rgba(0,0,0,0.2);
  }
  .auth-wrap { max-width: 1180px; margin: 40px auto; padding: 0 24px; display: grid; grid-template-columns: 1.1fr 1fr; gap: 36px; align-items: center; }
  .auth-hero { background: var(--primary); color: var(--on-primary); border-radius: 20px; padding: 40px; display: flex; flex-direction: column; gap: 16px; }
  .flow-map { max-width: 1320px; margin: 28px auto; padding: 0 24px 64px; display: flex; flex-direction: column; gap: 24px; }
  .flow-lane { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 20px; }
  .flow-nodes { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 12px; align-items: center; }
  .flow-node {
    border: 1px solid var(--border); border-radius: 10px; padding: 10px 14px; background: var(--surface-low);
    cursor: pointer; min-width: 175px;
  }
  .flow-node:hover { border-color: var(--primary); background: var(--surface-mid); }
  .pin-canvas { position: relative; min-height: 190px; background: var(--surface-low); border: 1px dashed var(--border); border-radius: 10px; padding: 16px; margin-top: 10px; }
  .pin-dot { position: absolute; width: 26px; height: 26px; border-radius: 999px; background: var(--primary); color: #fff; font-size: 12px; font-weight: 700; display: flex; align-items: center; justify-content: center; }
  .cut-tile { border: 1px solid var(--border); border-radius: 8px; padding: 12px 10px; text-align: center; cursor: pointer; background: var(--surface); font-size: 12px; }
  .cut-tile.selected { border-color: var(--primary); background: var(--surface-mid); color: var(--primary); font-weight: 700; }
</style>
</head>
<body>
<div id="root"></div>

<script>
const SPEC = ${safeSpecJson};

const screensById = new Map();
const overlaysById = new Map();
for (const fl of SPEC.flows) {
  for (const s of fl.screens) screensById.set(s.id, { ...s, flowId: fl.id, flowTitle: fl.title });
  for (const o of fl.overlays) overlaysById.set(o.id, o);
}

const state = {
  viewMode: 'screen', // 'flow-map' | 'design-system' | 'screen'
  screenId: 'F2-01',
  overlayId: null,
  toastText: null,
  sidebarCollapsed: false,
  theme: 'light',
  activeToolId: 'developer_preview',
  selectedCuts: new Set(['IMG_0104', 'IMG_0112', 'IMG_0118', 'IMG_0131', 'IMG_0142']),
  setupDismissed: false,
  advancedOpen: false,
  aiChecked: [true, true, true],
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function showToast(text) {
  state.toastText = text;
  render();
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => { state.toastText = null; render(); }, 2800);
}

function handleAction(action, target) {
  if (action === 'close') {
    state.overlayId = null;
    render();
    return;
  }
  if (action === 'toast' || (target && overlaysById.get(target)?.kind === 'toast')) {
    const ov = overlaysById.get(target);
    state.overlayId = null;
    showToast(ov ? ov.text : '처리했어요.');
    return;
  }
  if (action === 'overlay' || (target && overlaysById.has(target))) {
    state.overlayId = target;
    render();
    return;
  }
  if (target && screensById.has(target)) {
    state.viewMode = 'screen';
    state.screenId = target;
    state.overlayId = null;
    window.scrollTo({ top: 0, behavior: 'instant' });
    render();
  }
}

function actAttrs(a) {
  if (!a) return '';
  const act = a.action || (a.target && overlaysById.has(a.target) ? 'overlay' : 'navigate');
  return 'data-action="' + esc(act) + '" data-target="' + esc(a.target || '') + '"';
}

function renderBadge(text, tone = 'neutral') {
  return '<span class="badge badge-' + esc(tone) + '">' + esc(text) + '</span>';
}

function renderBtn(label, variant = 'secondary', a = null) {
  const cls = variant === 'primary' ? 'btn btn-primary' : variant === 'ghost' ? 'btn btn-ghost' : variant === 'destructive' ? 'btn btn-destructive' : 'btn';
  return '<button type="button" class="' + cls + '" ' + actAttrs(a) + '>' + esc(label) + '</button>';
}

function renderBlock(b) {
  switch (b.type) {
    case 'setupBanner':
      if (state.setupDismissed) return '';
      return '<div class="card between" style="padding:12px 16px;background:var(--surface-low)">'
        + '<span style="font-size:13px;font-weight:500">' + esc(b.text) + '</span>'
        + '<div class="row">' + (b.action ? renderBtn(b.action.label, 'ghost', b.action) : '')
        + (b.dismissible ? '<button type="button" class="btn" data-dismiss-setup="1">닫기</button>' : '')
        + '</div></div>';

    case 'kpiRow': {
      const cls = b.columns === 2 ? 'grid-2' : b.items.length === 3 ? 'grid-3' : 'grid-4';
      return '<div class="' + cls + '">' + b.items.map(k =>
        '<div class="card" style="padding:16px;' + (k.target ? 'cursor:pointer' : '') + '" ' + (k.target ? actAttrs({ action: 'navigate', target: k.target }) : '') + '>'
        + '<div style="font-size:12px;color:var(--ink-muted)">' + esc(k.label) + '</div>'
        + '<div class="' + (k.mono ? 'mono' : '') + '" style="font-size:22px;font-weight:700;margin:4px 0;color:var(--' + (k.tone === 'primary' ? 'primary' : k.tone === 'success' ? 'success' : k.tone === 'warning' ? 'warning' : 'error') + ')">' + esc(k.value) + '</div>'
        + (k.note ? '<div style="font-size:11px;color:var(--outline)">' + esc(k.note) + '</div>' : '')
        + '</div>'
      ).join('') + '</div>';
    }

    case 'sectionTabs':
      return '<div class="row" style="border-bottom:1px solid var(--border);padding-bottom:10px">' + b.tabs.map(t => {
        const lbl = typeof t === 'string' ? t : t.label;
        const active = typeof t === 'string' ? t === b.active : !!t.active;
        const a = typeof t === 'object' && t.target ? { action: 'navigate', target: t.target } : null;
        return '<button type="button" class="btn ' + (active ? 'btn-primary' : '') + '" ' + actAttrs(a) + '>' + esc(lbl) + '</button>';
      }).join('') + '</div>';

    case 'filterBar':
      return '<div class="between"><div class="row">' + b.filters.map(f =>
        '<span class="badge ' + (f === b.active ? 'badge-primary' : 'badge-neutral') + '" style="padding:6px 12px;font-size:12px">' + esc(f) + '</span>'
      ).join('') + '</div><input type="search" placeholder="' + esc(b.searchPlaceholder) + '" style="width:280px;border:1px solid var(--border);border-radius:8px;padding:7px 12px;background:var(--surface);color:var(--ink)" /></div>';

    case 'calendar': {
      const byDay = new Map(b.events.map(e => [e.day, e]));
      const days = Array.from({ length: 21 }, (_, i) => i + 7);
      return '<div class="card"><div class="between"><strong style="font-size:16px">' + esc(b.monthLabel) + '</strong><div class="row">'
        + b.controls.map(c => renderBtn(c, c.includes('추가') ? 'primary' : 'secondary', c.includes('추가') ? { action: 'overlay', target: b.dayClickTarget } : null)).join('')
        + '</div></div><div class="row" style="margin-top:10px">' + b.filters.map(f => renderBadge(f, f === b.activeFilter ? 'primary' : 'neutral')).join('') + '</div>'
        + '<div class="cal-grid">' + ['월','화','수','목','금','토','일'].map(d => '<div style="text-align:center;font-size:11px;color:var(--outline);font-weight:600">' + d + '</div>').join('')
        + days.map(d => {
          const ev = byDay.get(d);
          return '<div class="cal-cell ' + (d === 7 ? 'today' : '') + '" ' + actAttrs({ action: b.dayClickTarget.startsWith('OV-') ? 'overlay' : 'navigate', target: b.dayClickTarget }) + '>'
            + '<span class="mono" style="font-size:11px;font-weight:600">' + d + '</span>'
            + (ev ? renderBadge(ev.title.slice(0, 12), ev.tone) : '')
            + '</div>';
        }).join('') + '</div></div>';
    }

    case 'actionQueue':
      return '<div class="card"><div class="between"><strong style="font-size:15px">' + esc(b.title) + '</strong>'
        + (b.tabs ? '<div class="row">' + b.tabs.map(t => renderBadge(t.label, t.active ? 'primary' : 'neutral')).join('') + '</div>' : '')
        + '</div>' + b.items.map(it =>
          '<div class="list-row" ' + actAttrs({ action: 'navigate', target: it.target }) + '><div><div style="font-weight:600;font-size:13px">' + esc(it.title) + '</div><div style="font-size:11px;color:var(--ink-muted)">' + esc(it.meta) + '</div></div>'
          + (it.badge ? renderBadge(it.badge.text, it.badge.tone) : '') + '</div>'
        ).join('') + '</div>';

    case 'listCard':
      return '<div class="card"><div class="between"><strong style="font-size:15px">' + esc(b.title) + '</strong>'
        + (b.headerAction ? renderBtn(b.headerAction.label, b.headerAction.variant, b.headerAction) : '') + '</div>'
        + (b.description ? '<p style="font-size:12px;color:var(--ink-muted);margin-top:4px">' + esc(b.description) + '</p>' : '')
        + b.rows.map(r =>
          '<div class="list-row" ' + (r.target ? actAttrs({ target: r.target }) : '') + '><div><div style="font-weight:600;font-size:13px">'
          + (r.checked !== undefined ? (r.checked ? '☑ ' : '☐ ') : '') + esc(r.title) + '</div>'
          + (r.meta ? '<div style="font-size:11px;color:var(--ink-muted)">' + esc(r.meta) + '</div>' : '')
          + '</div><div class="row">' + (r.badge ? renderBadge(r.badge.text, r.badge.tone) : '')
          + (r.actions || []).map(a => renderBtn(a.label, 'ghost', a)).join('') + '</div></div>'
        ).join('') + '</div>';

    case 'formCard':
    case 'form':
      return '<div class="card"><strong style="font-size:16px;display:block;margin-bottom:6px">' + esc(b.title) + '</strong>'
        + (b.description ? '<p style="font-size:12px;color:var(--ink-muted);margin-bottom:12px">' + esc(b.description) + '</p>' : '')
        + (b.fields || []).map(f => '<div class="field"><label>' + esc(f.label) + '</label><input value="' + esc(f.value || '') + '" placeholder="' + esc(f.placeholder || '') + '" /></div>').join('')
        + (b.urlList ? '<div style="margin:10px 0"><div style="font-size:12px;font-weight:600;color:var(--ink-muted);margin-bottom:6px">외부 프로필 URL 목록</div>'
          + b.urlList.map(u => '<div class="list-row"><span class="mono" style="font-size:12px;color:var(--primary)">' + esc(u) + '</span><span style="font-size:11px;color:var(--error)">삭제</span></div>').join('') + '</div>' : '')
        + (b.choiceGroup ? '<div style="margin:12px 0"><div style="font-size:12px;font-weight:600;color:var(--ink-muted);margin-bottom:6px">' + esc(b.choiceGroup.label) + '</div><div class="row">'
          + b.choiceGroup.options.map(o => renderBadge(o, o === b.choiceGroup.selected ? 'primary' : 'neutral')).join('') + '</div></div>' : '')
        + '<div class="row" style="margin-top:14px">'
        + (b.primaryAction ? renderBtn(b.primaryAction.label, 'primary', b.primaryAction) : '')
        + (b.secondaryActions || []).map(a => renderBtn(a.label, 'ghost', a)).join('')
        + (b.actions || []).map(a => renderBtn(a.label, a.variant, a)).join('')
        + '</div></div>';

    case 'table':
      return '<div class="card" style="padding:0;overflow:auto"><table class="tbl"><thead><tr>'
        + b.columns.map(c => '<th>' + esc(c) + '</th>').join('') + '</tr></thead><tbody>'
        + b.rows.map(r => '<tr ' + (r.rowTarget ? 'style="cursor:pointer" ' + actAttrs({ action: 'navigate', target: r.rowTarget }) : '') + '>'
          + r.cells.map(cell => {
            if (typeof cell === 'string') return '<td class="' + (/원|INV-|2026\\./.test(cell) ? 'mono' : '') + '">' + esc(cell) + '</td>';
            if (cell.badge) return '<td>' + renderBadge(cell.badge, cell.tone) + '</td>';
            if (cell.button) return '<td>' + renderBtn(cell.button, 'ghost', { target: cell.target }) + '</td>';
            return '<td></td>';
          }).join('') + '</tr>').join('') + '</tbody></table></div>';

    case 'pdfSplit':
      return '<div class="grid-2"><div class="card" style="background:var(--surface-low)"><strong style="font-size:14px">PDF 원문 뷰어 · ' + esc(b.pdfTitle) + '</strong>'
        + b.highlights.map(h => '<div style="margin-top:12px;padding:12px;border-radius:8px;background:var(--warning-bg);border:1px solid var(--warning)"><div class="mono" style="font-size:11px;font-weight:700;color:var(--warning-fg)">' + esc(h.page) + '</div><div style="font-size:13px;margin-top:4px">' + esc(h.text) + '</div></div>').join('')
        + '</div><div class="card">' + renderBadge(b.extractionStatus.badge, b.extractionStatus.tone)
        + '<div style="margin-top:12px">' + b.formFields.map(f => '<div class="field"><label>' + esc(f.label) + '</label><input value="' + esc(f.value) + '" /></div>').join('')
        + renderBtn(b.primaryAction.label, 'primary', b.primaryAction) + '</div></div></div>';

    case 'kanban':
      return '<div class="grid-4">' + b.columns.map(col =>
        '<div class="kanban-col"><strong style="font-size:13px">' + esc(col.title) + '</strong>'
        + col.cards.map(c => '<div class="kanban-card" ' + actAttrs({ target: c.target }) + '><div style="font-weight:600;font-size:13px">' + esc(c.title) + '</div><div class="mono" style="font-size:11px;color:var(--ink-muted);margin:4px 0 8px">' + esc(c.meta) + '</div><div class="row">' + (c.tags || []).map(t => renderBadge(t, 'info')).join('') + '</div></div>').join('')
        + '</div>'
      ).join('') + '</div>';

    case 'pinBoard':
      return '<div class="card"><strong style="font-size:15px">' + esc(b.title) + '</strong><p style="font-size:12px;color:var(--ink-muted);margin:4px 0 8px">' + esc(b.subtitle) + '</p>'
        + '<div class="row">' + b.variants.map(v => renderBadge(v, v === b.selectedVariant ? 'primary' : 'neutral')).join('') + '</div>'
        + '<div class="pin-canvas">' + b.pins.map(p => '<div class="pin-dot" style="left:' + esc(p.x) + ';top:' + esc(p.y) + '">' + p.num + '</div>').join('')
        + '<div style="font-size:12px;color:var(--outline)">시안 캔버스 영역 (핀 위치 표시)</div></div>'
        + b.pins.map(p => '<div class="list-row"><div class="row">' + renderBadge('핀 #' + p.num, 'primary') + '<span><strong>' + esc(p.author) + '</strong>: ' + esc(p.text) + '</span></div></div>').join('')
        + '</div>';

    case 'photoSelect': {
      const cutNames = ['IMG_0104','IMG_0112','IMG_0118','IMG_0125','IMG_0131','IMG_0142'];
      const extraCount = Math.max(0, (18 + state.selectedCuts.size) - b.included);
      const extraCost = (extraCount * 30000).toLocaleString('ko-KR');
      return '<div class="card"><strong style="font-size:15px">' + esc(b.title) + '</strong>'
        + '<div class="row" style="margin:8px 0">' + renderBadge('기본 ' + b.included + '컷', 'neutral') + renderBadge('선택 ' + (18 + state.selectedCuts.size) + '컷', 'primary')
        + renderBadge('초과 ' + extraCount + '컷 (+' + extraCost + '원)', extraCount > 0 ? 'warning' : 'success') + '</div>'
        + '<div class="grid-3">' + cutNames.map(c => {
          const on = state.selectedCuts.has(c);
          return '<div class="cut-tile mono ' + (on ? 'selected' : '') + '" data-toggle-cut="' + c + '">' + c + (on ? ' ✓' : '') + '</div>';
        }).join('') + '</div></div>';
    }

    case 'toolUnified': {
      const active = b.tools.find(t => t.id === state.activeToolId) || b.tools[0];
      return '<div class="card"><p style="font-size:13px;color:var(--ink-muted);margin-bottom:12px">' + esc(b.description) + '</p>'
        + '<div class="row" style="margin-bottom:16px">' + b.tools.map(t =>
          '<button type="button" class="btn ' + (t.id === active.id ? 'btn-primary' : '') + '" style="padding:5px 10px;font-size:12px" data-select-tool="' + esc(t.id) + '">[' + esc(t.group) + '] ' + esc(t.title) + '</button>'
        ).join('') + '</div>'
        + '<div class="card" style="background:var(--surface-low)"><div class="between"><div><strong style="font-size:16px">[' + esc(active.group) + '] ' + esc(active.title) + '</strong><div style="font-size:12px;color:var(--ink-muted);margin-top:2px">요약: ' + esc(active.summary) + '</div></div>'
        + renderBtn('+ 새 기록 작성 (우측 드로어)', 'primary', { action: 'overlay', target: b.newRecordTarget }) + '</div>'
        + '<div class="list-row" ' + actAttrs({ action: 'overlay', target: b.newRecordTarget }) + '><div><div style="font-weight:600">' + esc(active.sample) + '</div><div style="font-size:11px;color:var(--ink-muted)">클릭해 수정하거나 클라이언트 확인 상태를 변경해요</div></div>'
        + renderBadge(active.status, active.status.includes('완료') ? 'success' : 'warning') + '</div></div></div>';
    }

    case 'chatBox':
      return '<div class="card"><strong style="font-size:15px">' + esc(b.title) + '</strong>'
        + b.messages.map(m => '<div style="margin-top:10px;padding:10px 12px;border-radius:8px;background:' + (m.sender.includes('(나)') ? 'var(--surface-mid)' : 'var(--surface-low)') + '"><div style="font-size:11px;color:var(--ink-muted);font-weight:600">' + esc(m.sender) + ' · ' + esc(m.time) + '</div><div style="margin-top:4px">' + esc(m.text) + '</div>'
          + (m.canPromoteToTask ? '<div style="margin-top:8px">' + renderBtn(b.promoteAction.label, 'ghost', b.promoteAction) + '</div>' : '') + '</div>').join('') + '</div>';

    case 'cardGrid':
      return '<div class="grid-' + (b.columns || 3) + '">' + b.cards.map(c =>
        '<div class="card" style="display:flex;flex-direction:column;gap:10px"><div class="row">'
        + (c.jobBadge ? renderBadge(c.jobBadge, 'secondary') : '') + (c.statusBadge ? renderBadge(c.statusBadge.text, c.statusBadge.tone) : '')
        + '</div><strong style="font-size:15px">' + esc(c.title) + '</strong><div style="font-size:12px;color:var(--ink-muted)">' + esc(c.client) + '</div>'
        + (typeof c.photoCount === 'number' ? '<div style="font-size:12px;color:var(--ink-muted)">업로드한 사진 ' + c.photoCount + '/5장' + (c.photoCount < 5 ? ' · 공개 전' : ' · 공개 기준 충족') + '</div>' : '')
        + '<div class="between mono" style="font-size:12px"><strong>' + esc(c.amount) + '</strong><span style="color:var(--ink-muted)">' + esc(c.due) + '</span></div>'
        + '<div class="row" style="margin-top:auto">'
        + (c.footerAction ? renderBtn(c.footerAction.label, 'primary', { target: c.footerAction.target }) : '')
        + (c.secondaryAction ? renderBtn(c.secondaryAction.label, 'secondary', { target: c.secondaryAction.target }) : '')
        + '</div></div>'
      ).join('') + '</div>';

    case 'invoiceDoc':
      return '<div class="card">' + renderBadge(b.docNumber, 'primary') + '<h3 style="margin:10px 0 8px">청구서 (INVOICE)</h3>'
        + '<div style="font-size:12px;color:var(--ink-muted)">발행자: ' + esc(b.issuer) + '<br>수신처: ' + esc(b.receiver) + '<br><span class="mono" style="color:var(--primary)">입금 계좌: ' + esc(b.bank) + '</span></div>'
        + '<div style="margin-top:14px;padding:14px;border-radius:8px;background:var(--surface-low)" class="mono">공급가액: ' + esc(b.subtotal) + '<br>세금: ' + esc(b.tax) + '<br><strong style="font-size:17px;color:var(--primary)">최종 합계: ' + esc(b.total) + '</strong></div></div>';

    case 'barChart':
      return '<div class="card"><strong style="font-size:15px">' + esc(b.title) + '</strong><div style="display:flex;align-items:flex-end;gap:16px;height:170px;margin-top:16px">'
        + b.bars.map(bar => '<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:6px"><span class="mono" style="font-size:10px;color:var(--ink-muted)">' + esc(bar.amount.replace(',000원','k')) + '</span><div style="width:100%;max-width:46px;height:' + Math.max(18, bar.pct) + 'px;background:var(--primary-container);border-radius:6px 6px 0 0"></div><span style="font-size:11px;font-weight:600">' + esc(bar.label) + '</span></div>').join('')
        + '</div></div>';

    case 'statusCard':
      return '<div class="card">' + (b.badge ? renderBadge(b.badge.text, b.badge.tone) : '') + '<h3 style="margin:8px 0 6px;font-size:16px">' + esc(b.title) + '</h3>'
        + '<p style="font-size:13px;color:var(--ink-muted);margin-bottom:12px">' + esc(b.body) + '</p>'
        + (b.meta || []).map(m => '<div class="between" style="padding:7px 0;border-top:1px solid var(--border);font-size:12px"><span style="color:var(--ink-muted)">' + esc(m.k) + '</span><strong class="mono">' + esc(m.v) + '</strong></div>').join('')
        + '<div class="row" style="margin-top:14px">' + (b.actions || []).map(a => renderBtn(a.label, a.variant, a)).join('') + '</div></div>';

    case 'compareCards':
      return '<div><div class="grid-2">'
        + '<div class="card"><strong style="font-size:15px">' + esc(b.beforeTitle) + '</strong>' + b.beforeItems.map(i => '<div class="between" style="padding:8px 0;border-bottom:1px solid var(--border);font-size:12px"><span>' + esc(i.k) + '</span><strong class="mono">' + esc(i.v) + '</strong></div>').join('') + '</div>'
        + '<div class="card" style="background:var(--surface-low);border-color:var(--primary)"><strong style="font-size:15px;color:var(--primary)">' + esc(b.afterTitle) + '</strong>' + b.afterItems.map(i => '<div class="between" style="padding:8px 0;border-bottom:1px solid var(--border);font-size:12px"><span>' + esc(i.k) + '</span><strong class="mono">' + esc(i.v) + '</strong></div>').join('') + '</div>'
        + '</div>' + (b.primaryAction ? '<div style="margin-top:14px">' + renderBtn(b.primaryAction.label, 'primary', b.primaryAction) + '</div>' : '') + '</div>';

    case 'emptyState':
      return '<div class="card" style="text-align:center;padding:56px 24px">' + renderBadge('시작 안내', 'secondary')
        + '<h2 style="margin:12px 0 8px">' + esc(b.title) + '</h2><p style="color:var(--ink-muted);max-width:480px;margin:0 auto 20px">' + esc(b.description) + '</p>'
        + '<div class="row" style="justify-content:center">' + renderBtn(b.primaryAction.label, 'primary', b.primaryAction)
        + (b.secondaryAction ? renderBtn(b.secondaryAction.label, 'secondary', b.secondaryAction) : '') + '</div></div>';

    case 'publicPortfolio':
      return '<div class="card" style="padding:32px"><div class="row">' + b.badges.map(x => renderBadge(x, 'success')).join('') + '</div>'
        + '<h2 style="margin:12px 0 4px">' + esc(b.projectTitle) + '</h2><div style="font-size:13px;color:var(--ink-muted);margin-bottom:14px">' + esc(b.freelancer) + ' · ' + esc(b.period) + '</div>'
        + '<p style="margin-bottom:14px">' + esc(b.summary) + '</p>'
        + '<strong style="display:block;margin-bottom:8px">작업 사진 ' + b.photos.length + '장</strong>'
        + '<div style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;margin-bottom:16px">' + b.photos.map((photo, index) => '<div role="img" aria-label="작업 사진 ' + (index + 1) + ': ' + esc(photo) + '" style="min-height:104px;padding:10px;background:var(--surface-mid);border:1px solid var(--border);border-radius:8px;display:flex;align-items:flex-end;font-size:11px;overflow-wrap:anywhere">' + esc(photo) + '</div>').join('') + '</div>'
        + '<div class="row" style="margin-bottom:16px">' + b.deliverables.map(d => renderBadge(d, 'info')).join('') + '</div>'
        + '<div style="padding:16px;border-radius:10px;background:var(--surface-low);border-left:3px solid var(--secondary);font-size:13px">' + esc(b.clientQuote) + '</div></div>';

    case 'twoCol': {
      const cls = b.ratio === '7:5' ? 'grid-7-5' : b.ratio === '5:7' ? 'grid-5-7' : 'grid-2';
      return '<div class="' + cls + '"><div style="display:flex;flex-direction:column;gap:16px">' + b.left.map(renderBlock).join('')
        + '</div><div style="display:flex;flex-direction:column;gap:16px">' + b.right.map(renderBlock).join('') + '</div></div>';
    }

    case 'toolbar':
      return '<div class="between">' + (b.leftViews
        ? '<div class="row">' + b.leftViews.map(v => renderBadge(v, v === b.activeView ? 'primary' : 'neutral')).join('') + '</div>'
        : '<span style="font-size:13px;color:var(--ink-muted)">' + esc(b.leftText || '') + '</span>')
        + '<div class="row">' + (b.rightActions || []).map(a => renderBtn(a.label, a.variant, a)).join('') + '</div></div>';

    case 'shareStrip':
    case 'quickAddBar':
    case 'monthStrip':
    case 'presetCard':
      return '<div class="card">' + (b.title ? '<strong style="font-size:14px;display:block;margin-bottom:8px">' + esc(b.title) + '</strong>' : '')
        + (b.link ? '<div class="mono" style="font-size:12px;color:var(--primary);margin-bottom:8px">공유 링크: ' + esc(b.link) + ' · ' + esc(b.revisionSummary) + '</div>' : '')
        + (b.chips || b.presets ? '<div class="row">' + (b.chips || b.presets).map(ch => renderBadge(ch, ch === b.active ? 'primary' : 'info')).join('') + '</div>' : '')
        + (b.items ? '<div class="row" style="margin-top:8px">' + b.items.map(it => renderBadge((it.date ? it.date + ' ' : '') + it.label + (it.amount ? ' ' + it.amount : ''), it.tone || 'neutral')).join('') + '</div>' : '')
        + (b.actions ? '<div class="row" style="margin-top:10px">' + b.actions.map(a => renderBtn(a.label, a.variant, a)).join('') + '</div>' : '') + '</div>';

    default:
      return '';
  }
}

function renderOverlay() {
  if (!state.overlayId) return '';
  const ov = overlaysById.get(state.overlayId);
  if (!ov) return '';
  const cls = ov.kind === 'drawer' ? 'backdrop drawer' : ov.kind === 'popover' ? 'backdrop popover' : ov.kind === 'floatingChat' ? 'backdrop floating' : 'backdrop';
  return '<div class="' + cls + '" data-backdrop="1"><div class="ov-panel">'
    + '<div class="between" style="margin-bottom:10px"><strong style="font-size:16px">' + esc(ov.title) + '</strong>' + renderBtn('닫기', 'ghost', { action: 'close' }) + '</div>'
    + (ov.subtitle ? '<p style="font-size:12px;color:var(--ink-muted);margin-bottom:12px">' + esc(ov.subtitle) + '</p>' : '')
    + (ov.body ? '<p style="white-space:pre-line;font-size:13px;margin-bottom:14px">' + esc(ov.body) + '</p>' : '')
    + (ov.projectSelect ? '<div class="field"><label>대상 프로젝트</label><input value="' + esc(ov.projectSelect) + '" /></div><div class="field"><label>첨부 요구서 (PDF · DOCX · TXT · 카톡)</label><input value="' + esc(ov.attachment) + '" /></div>' : '')
    + (ov.checklist ? '<div style="margin-bottom:12px">' + ov.checklist.map((c, idx) =>
      '<label class="list-row" style="margin-top:6px"><span style="font-size:12px"><input type="checkbox" data-ai-check="' + idx + '" ' + (state.aiChecked[idx] ? 'checked' : '') + ' style="margin-right:6px">' + esc(c.title) + '</span><span class="mono" style="font-size:11px;color:var(--primary)">' + esc(c.due) + '</span></label>'
    ).join('') + '</div>' : '')
    + (ov.items ? '<div style="margin-bottom:12px">' + ov.items.map(it =>
      '<div class="list-row" ' + (it.target ? actAttrs({ target: it.target }) : '') + '><div><div style="font-weight:600;font-size:13px">' + esc(it.title) + '</div><div style="font-size:11px;color:var(--ink-muted)">' + esc(it.meta) + '</div></div></div>'
    ).join('') + '</div>' : '')
    + (ov.fields || []).map(f => '<div class="field"><label>' + esc(f.label) + '</label><input value="' + esc(f.value || '') + '" placeholder="' + esc(f.placeholder || '') + '" /></div>').join('')
    + (ov.collapsedSection ? '<div style="margin:10px 0"><button type="button" class="btn" style="width:100%;text-align:left;font-size:12px" data-toggle-adv="1">' + (state.advancedOpen ? '▾ ' : '▸ ') + esc(ov.collapsedSection) + '</button>'
      + (state.advancedOpen ? '<div class="card" style="margin-top:8px;padding:12px;font-size:12px">공통 3종(자료 요청·요구사항·결정/변경) 및 선택한 직군 전용 도구가 프로젝트 상세 "업무 도구" 탭에 자동 배치돼요.</div>' : '') + '</div>' : '')
    + '<div class="row" style="margin-top:16px">' + (ov.actions || []).map(a => {
      let lbl = a.label;
      if (ov.kind === 'floatingChat' && a.variant === 'primary') {
        const cnt = state.aiChecked.filter(Boolean).length;
        lbl = '선택한 ' + cnt + '건 칸반·달력에 일괄 등록';
      }
      return renderBtn(lbl, a.variant, a);
    }).join('') + '</div></div></div>';
}

function renderFlowMap() {
  return '<div class="flow-map"><div class="between"><div><h1>Freelance Hub · 5대 이용자 Flow 전체 지도</h1><p style="color:var(--ink-muted);margin-top:4px">27개 전체 뷰(35개 화면)와 29개 오버레이를 클릭해 바로 이동해요.</p></div></div>'
    + SPEC.flows.map(fl => '<div class="flow-lane"><div class="between"><div><strong>' + esc(fl.pageName) + '</strong><div style="font-size:12px;color:var(--ink-muted)">' + esc(fl.description) + '</div></div>'
      + renderBadge(fl.screens.length + '화면 · ' + fl.overlays.length + '오버레이', 'primary') + '</div>'
      + '<div class="flow-nodes">' + fl.screens.map((s, idx) =>
        (idx > 0 ? '<span style="color:var(--secondary);font-weight:700">→</span>' : '')
        + '<div class="flow-node" ' + actAttrs({ action: 'navigate', target: s.id }) + '><div class="mono" style="font-size:11px;color:var(--primary)">' + esc(s.id) + ' · ' + esc(s.route) + '</div><div style="font-weight:600;font-size:13px;margin-top:2px">' + esc(s.title) + '</div></div>'
      ).join('') + '</div></div>').join('') + '</div>';
}

function renderDesignSystem() {
  const swatches = Object.entries(SPEC.tokens.COLORS.light).slice(0, 18);
  return '<div class="flow-map"><h1>00. Design System &amp; Component Library</h1>'
    + '<div class="card"><strong style="font-size:15px">Color Tokens (Light / Dark)</strong><div class="grid-4" style="margin-top:12px">'
    + swatches.map(([k, hex]) => '<div style="display:flex;align-items:center;gap:10px;padding:8px;border:1px solid var(--border);border-radius:8px"><div style="width:32px;height:32px;border-radius:6px;background:' + hex + ';border:1px solid var(--border)"></div><div><div style="font-size:12px;font-weight:600">' + k + '</div><div class="mono" style="font-size:11px;color:var(--ink-muted)">' + hex + '</div></div></div>').join('')
    + '</div></div>'
    + '<div class="card"><strong style="font-size:15px">Buttons · Badges · Interactive Components</strong><div class="row" style="margin-top:12px">'
    + renderBtn('Primary 버튼', 'primary') + renderBtn('Secondary 버튼', 'secondary') + renderBtn('Ghost 버튼', 'ghost') + renderBtn('Destructive 버튼', 'destructive')
    + renderBadge('고객 확인', 'success') + renderBadge('기록 연결', 'info') + renderBadge('내 차례 3', 'warning') + renderBadge('꼭 협의', 'error')
    + '</div></div></div>';
}

function renderScreen(scr) {
  if (scr.shell === 'auth') {
    return '<div class="auth-wrap"><div class="auth-hero">' + renderBadge(scr.hero.eyebrow, 'secondary')
      + '<h1 style="font-size:32px;line-height:1.25">' + esc(scr.hero.headline) + '</h1>'
      + '<p style="opacity:0.9">' + esc(scr.hero.subcopy) + '</p>'
      + '<ul style="padding-left:18px;font-size:13px;display:flex;flex-direction:column;gap:6px">' + scr.hero.bullets.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>'
      + '</div><div>' + scr.blocks.map(renderBlock).join('') + '</div></div>';
  }
  if (scr.shell === 'mobile') {
    return '<div class="mobile-frame"><div class="between" style="padding:12px 16px;background:var(--surface);border-bottom:1px solid var(--border)"><strong style="color:var(--primary)">Freelance Hub</strong>'
      + renderBtn('내 차례 3', 'ghost', { action: 'overlay', target: 'OV-MY-TURN' }) + '</div>'
      + '<div style="padding:16px;display:flex;flex-direction:column;gap:14px"><h2 style="font-size:18px">' + esc(scr.subtitle) + '</h2>' + scr.blocks.map(renderBlock).join('') + '</div>'
      + '<div class="mobile-tabs">' + SPEC.domain.MOBILE_TABS.map(t => '<button class="' + (t.label === scr.activeNav ? 'active' : '') + '" ' + actAttrs({ action: 'navigate', target: t.target }) + '>' + esc(t.label) + '</button>').join('') + '</div></div>';
  }
  if (scr.shell === 'public') {
    return '<div class="top-header"><div class="row"><strong style="color:var(--primary);font-size:16px">Freelance Hub</strong>' + renderBadge('비로그인 외부 공개', 'secondary') + '</div><div class="row">'
      + (scr.headerActions || []).map(a => renderBtn(a.label, a.variant, a)).join('') + '</div></div>'
      + '<div class="main-body"><div><h1>' + esc(scr.title) + '</h1><p style="color:var(--ink-muted)">' + esc(scr.subtitle || '') + '</p></div>'
      + scr.blocks.map(renderBlock).join('') + '</div>';
  }

  const nav = scr.shell === 'client' ? SPEC.domain.CLIENT_SIDEBAR : SPEC.domain.FREELANCER_SIDEBAR;
  const isClient = scr.shell === 'client';

  let headerInner = '';
  if (scr.projectHeader) {
    const ph = scr.projectHeader;
    headerInner = '<div class="card"><div class="between"><div class="row"><h2 style="font-size:20px">' + esc(ph.title) + '</h2>' + renderBadge(ph.jobType, 'secondary') + renderBadge(ph.status.text, ph.status.tone) + '</div><span style="color:var(--ink-muted);font-size:13px">' + esc(ph.client) + '</span></div>'
      + '<div class="row" style="margin:10px 0">' + ph.metrics.map(m => renderBadge(m.label + ': ' + m.value, 'neutral')).join('') + '</div>'
      + '<div style="font-size:12px;color:var(--secondary);margin-bottom:12px">' + esc(ph.collabBanner) + ' · ' + esc(ph.portfolioBanner) + '</div>'
      + '<div class="row">' + ph.tabs.map(t => renderBtn(t.label, t.id === ph.activeTab ? 'primary' : 'secondary', { action: 'navigate', target: t.target })).join('') + '</div></div>';
  } else {
    headerInner = '<div class="between"><div><h1 style="font-size:24px">' + esc(scr.title) + '</h1>' + (scr.subtitle ? '<p style="font-size:13px;color:var(--ink-muted);margin-top:2px">' + esc(scr.subtitle) + '</p>' : '') + '</div><div class="row">'
      + (scr.headerActions || []).map(a => renderBtn(a.label, a.variant, a)).join('') + '</div></div>';
  }

  return '<div class="app-shell"><aside class="sidebar ' + (state.sidebarCollapsed ? 'collapsed' : '') + '">'
    + '<div class="brand-row"><span class="brand-title hide-collapsed">Freelance Hub</span><button type="button" class="btn" style="padding:4px 8px;font-size:11px" data-toggle-sidebar="1">' + (state.sidebarCollapsed ? '»' : '«') + '</button></div>'
    + nav.sections.map(sec => '<div><div class="nav-heading hide-collapsed">' + esc(sec.heading) + '</div>' + sec.items.map(it =>
      '<button type="button" class="nav-item ' + (scr.activeNav === it.id ? 'active' : '') + '" ' + actAttrs({ action: 'navigate', target: it.target }) + '><span class="hide-collapsed">' + esc(it.label) + '</span>'
      + (it.badge ? '<span class="badge badge-primary hide-collapsed">' + esc(it.badge) + '</span>' : '') + '</button>'
    ).join('') + '</div>').join('')
    + '</aside><div class="main-col"><header class="top-header"><div class="row">'
    + renderBtn(isClient ? '작업 공간: 모드 스튜디오 ▾' : '작업 공간: 김서연 스튜디오 ▾', 'secondary', { action: 'navigate', target: isClient ? 'F5-05' : 'F2-01' })
    + renderBtn(isClient ? '프리랜서 화면으로 전환' : '클라이언트 화면으로 전환', 'ghost', { action: 'navigate', target: isClient ? 'F2-01' : 'F5-08' })
    + '</div><div class="row">'
    + renderBtn('내 차례 ' + SPEC.meta.myTurnCount, 'secondary', { action: 'overlay', target: 'OV-MY-TURN' })
    + renderBtn('김서연 ▾', 'ghost', { action: 'navigate', target: 'F1-04' })
    + '</div></header><main class="main-body">' + headerInner + scr.blocks.map(renderBlock).join('') + '</main></div></div>'
    + (scr.shell === 'freelancer' ? '<button type="button" class="ai-fab" ' + actAttrs({ action: 'overlay', target: 'OV-AI-MANAGER' }) + '>AI 매니저</button>' : '');
}

function render() {
  document.documentElement.dataset.theme = state.theme;
  const curScreen = screensById.get(state.screenId);
  const topBar = '<div class="proto-bar"><div class="proto-bar-group">'
    + '<button class="proto-pill ' + (state.viewMode === 'flow-map' ? 'active' : '') + '" data-mode="flow-map">전체 UI Flow 맵</button>'
    + '<button class="proto-pill ' + (state.viewMode === 'design-system' ? 'active' : '') + '" data-mode="design-system">00 디자인 시스템</button>'
    + SPEC.flows.map(fl => '<button class="proto-pill ' + (state.viewMode === 'screen' && curScreen?.flowId === fl.id ? 'active' : '') + '" data-jump="' + fl.startScreenId + '">' + esc(fl.pageName.slice(0, 10)) + '</button>').join('')
    + '</div><div class="proto-bar-group"><select class="proto-select" id="screen-picker">'
    + SPEC.flows.map(fl => '<optgroup label="' + esc(fl.pageName) + '">' + fl.screens.map(s => '<option value="' + s.id + '" ' + (s.id === state.screenId ? 'selected' : '') + '>' + esc(s.id + ' · ' + s.title + ' (' + s.route + ')') + '</option>').join('') + '</optgroup>').join('')
    + '</select><button class="proto-pill" id="theme-toggle">' + (state.theme === 'light' ? '다크 테마' : '라이트 테마') + '</button></div></div>';

  const body = state.viewMode === 'flow-map'
    ? renderFlowMap()
    : state.viewMode === 'design-system'
      ? renderDesignSystem()
      : renderScreen(curScreen);

  document.getElementById('root').innerHTML = topBar + body + renderOverlay()
    + (state.toastText ? '<div class="toast-box">' + esc(state.toastText) + '</div>' : '');

  const picker = document.getElementById('screen-picker');
  if (picker) picker.onchange = (e) => handleAction('navigate', e.target.value);
  const tBtn = document.getElementById('theme-toggle');
  if (tBtn) tBtn.onclick = () => { state.theme = state.theme === 'light' ? 'dark' : 'light'; render(); };
}

document.addEventListener('click', (e) => {
  const modeBtn = e.target.closest('[data-mode]');
  if (modeBtn) { state.viewMode = modeBtn.getAttribute('data-mode'); state.overlayId = null; render(); return; }
  const jumpBtn = e.target.closest('[data-jump]');
  if (jumpBtn) { handleAction('navigate', jumpBtn.getAttribute('data-jump')); return; }
  if (e.target.closest('[data-toggle-sidebar]')) { state.sidebarCollapsed = !state.sidebarCollapsed; render(); return; }
  if (e.target.closest('[data-dismiss-setup]')) { state.setupDismissed = true; render(); return; }
  if (e.target.closest('[data-toggle-adv]')) { state.advancedOpen = !state.advancedOpen; render(); return; }
  const toolBtn = e.target.closest('[data-select-tool]');
  if (toolBtn) { state.activeToolId = toolBtn.getAttribute('data-select-tool'); render(); return; }
  const cutEl = e.target.closest('[data-toggle-cut]');
  if (cutEl) {
    const id = cutEl.getAttribute('data-toggle-cut');
    if (state.selectedCuts.has(id)) state.selectedCuts.delete(id); else state.selectedCuts.add(id);
    render();
    return;
  }
  if (e.target.hasAttribute('data-backdrop')) { state.overlayId = null; render(); return; }
  const actEl = e.target.closest('[data-action]');
  if (actEl) {
    e.stopPropagation();
    handleAction(actEl.getAttribute('data-action'), actEl.getAttribute('data-target'));
  }
});

document.addEventListener('change', (e) => {
  if (e.target.hasAttribute('data-ai-check')) {
    const idx = Number(e.target.getAttribute('data-ai-check'));
    state.aiChecked[idx] = e.target.checked;
    render();
  }
});

render();
</script>
</body>
</html>
`;

fs.writeFileSync(path.join(OUT_DIR, 'index.html'), html, 'utf8');
console.log('Generated interactive HTML prototype in', path.join(OUT_DIR, 'index.html'), `(${Buffer.byteLength(html)} bytes)`);
