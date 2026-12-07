#!/usr/bin/env node
// Commercial-grade Penpot 2.18 Generator using real Flex Auto-Layout components (penpot-engine.mjs).
// Supports full rebuild or targeted single-page update (`--page=ds|flow-1|flow-2|flow-3|flow-4|flow-5`).

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPEC } from '../spec/index.mjs';
import {
  ROOT_ID,
  UI,
  CARD_SHADOW,
  OVERLAY_SHADOW,
  FAB_SHADOW,
  toneColors,
  updateGeom,
  measureLineWidth,
  wrapTextLines,
  PenpotBuilder,
} from './penpot-engine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATE_PATH = path.join(__dirname, '..', '.penpot-state.json');
const BASE = process.env.PENPOT_URL || 'http://127.0.0.1:9011';
const PUBLIC_BASE = process.env.PENPOT_PUBLIC_URL || 'http://192.168.0.150:9011';
const EMAIL = process.env.PENPOT_EMAIL || 'studio@freelancehub.local';
const PASSWORD = process.env.PENPOT_PASSWORD || 'FreelanceHub2026!';

async function rpc(cmd, body, cookie) {
  const res = await fetch(`${BASE}/api/rpc/command/${cmd}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(body),
  });
  const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  const text = await res.text();
  if (!res.ok) throw new Error(`${cmd} HTTP ${res.status}: ${text.slice(0, 1200)}`);
  return {
    data: text ? JSON.parse(text) : null,
    cookie: setCookie.map(c => c.split(';')[0]).join('; '),
  };
}

// ---------------------------------------------------------------------------
// Block Renderer (Stitch-grade Apple / Notion / Linear visual hierarchy)
// ---------------------------------------------------------------------------
function renderBlock(pb, parentId, block, x, y, w) {
  let cy = y;
  switch (block.type) {
    case 'setupBanner': {
      const h = 48;
      const bar = pb.addFlexFrame('SetupBanner', x, cy, w, h, {
        parentId, frameId: parentId, dir: 'row', align: 'center', justify: 'space-between', px: 18,
        bg: UI.tonal, border: UI.border, radius: 12,
      });
      pb.addIcon(bar.id, 'verified', x + 18, cy + 16, UI.secondary);
      pb.addText(bar.id, block.text, x + 44, cy, w - 250, { size: 13, weight: 500, color: UI.ink, singleLine: true, centerInBoxH: h });
      if (block.action) pb.addButton(bar.id, block.action.label, x + w - 178, cy + 6, 'ghost', block.action);
      return h + 20;
    }

    case 'kpiRow': {
      const cols = block.columns || block.items.length;
      const gap = 16;
      const cardW = Math.floor((w - gap * (cols - 1)) / cols);
      const rows = cols <= 2 ? [block.items.slice(0, 2), block.items.slice(2)] : [block.items];
      const iconKinds = ['project', 'clock', 'wallet', 'invoice'];
      let idxGlobal = 0;
      for (const rItems of rows) {
        if (!rItems.length) continue;
        let rx = x;
        for (const k of rItems) {
          const inter = k.target ? { action: 'navigate', target: k.target } : null;
          const tc = toneColors(k.tone);
          const card = pb.addCard(parentId, 'KPI/' + k.label, rx, cy, cardW, 112, { interaction: inter });
          pb.addText(card.id, k.label, rx + 22, cy + 18, cardW - 64, { size: 13, weight: 500, color: UI.muted, singleLine: true });
          pb.addIcon(card.id, iconKinds[idxGlobal % iconKinds.length], rx + cardW - 38, cy + 19, tc.dot);
          // Calm Deep Ink KPI number (stitch-13 exact standard)
          pb.addText(card.id, k.value, rx + 22, cy + 44, cardW - 44, { size: 22, weight: 700, mono: true, color: UI.ink, singleLine: true });
          if (k.note) {
            pb.addText(card.id, k.note, rx + 22, cy + 80, cardW - 44, {
              size: 11, weight: 500, singleLine: true,
              color: k.tone === 'success' ? UI.success : k.tone === 'error' ? UI.error : UI.subtle,
            });
          }
          rx += cardW + gap;
          idxGlobal++;
        }
        cy += 112 + 16;
      }
      return (cy - y) + 8;
    }

    case 'sectionTabs': {
      let rx = x;
      for (const t of block.tabs) {
        const lbl = typeof t === 'string' ? t : t.label;
        const active = typeof t === 'string' ? t === block.active : !!t.active;
        const inter = typeof t === 'object' && t.target ? { action: 'navigate', target: t.target } : null;
        const res = pb.addButton(parentId, lbl, rx, cy, active ? 'primary' : 'secondary', inter);
        rx += res.width + 8;
      }
      pb.addRect(parentId, 'TabDivider', x, cy + 48, w, 1, { bg: UI.divider });
      return 64;
    }

    case 'filterBar': {
      const barH = 56;
      const bar = pb.addCard(parentId, 'FilterBar', x, cy, w, barH, { p: 10, radius: 12 });
      const sw = Math.min(320, Math.floor(w * 0.32));
      const search = pb.addFlexFrame('SearchBox', x + 12, cy + 10, sw, 36, {
        parentId: bar.id, frameId: bar.id, dir: 'row', align: 'center', px: 12, gap: 8,
        bg: UI.card, border: UI.btnBorder, radius: 9,
      });
      pb.addIcon(search.id, 'search', x + 22, cy + 20, UI.subtle);
      pb.addText(search.id, block.searchPlaceholder || '검색', x + 46, cy + 10, sw - 54, {
        size: 12, color: UI.subtle, singleLine: true, centerInBoxH: 36,
      });

      let rx = x + 12 + sw + 14;
      for (const fl of block.filters) {
        const active = fl === block.active;
        const tw = measureLineWidth(fl, 12, false);
        const pw = Math.max(54, tw + 24);
        if (rx + pw > x + w - 12) break;
        const pill = pb.addFlexFrame('F/' + fl, rx, cy + 12, pw, 32, {
          parentId: bar.id, frameId: bar.id, dir: 'row', align: 'center', justify: 'center',
          bg: active ? UI.primary : UI.tonal, radius: 8,
        });
        pb.addText(pill.id, fl, rx + 6, cy + 12, pw - 12, {
          size: 12, weight: 600, color: active ? '#FFFFFF' : UI.muted, align: 'center',
          singleLine: true, centerInBoxH: 32,
        });
        rx += pw + 8;
      }
      return barH + 20;
    }

    case 'calendar': {
      const cardH = 446;
      const card = pb.addCard(parentId, 'CalendarCard', x, cy, w, cardH);
      pb.addText(card.id, block.monthLabel, x + 24, cy + 20, 200, { size: 16, weight: 700, singleLine: true });

      // Well-spaced calendar header controls (calendar actions ONLY)
      let bx = x + w - 24;
      for (const cLabel of [...block.controls].reverse()) {
        const isAdd = cLabel.includes('추가');
        const bw = Math.max(56, measureLineWidth(cLabel, 12, false) + 26);
        bx -= bw;
        pb.addButton(card.id, cLabel, bx, cy + 14, isAdd ? 'primary' : 'secondary',
          isAdd ? { action: 'overlay', target: block.dayClickTarget } : null,
          { size: 12, height: 32, width: bw });
        bx -= 8;
      }

      // Filter pills row
      let fx = x + 24;
      for (const fl of block.filters) {
        const active = fl === block.activeFilter;
        const fw = Math.max(52, measureLineWidth(fl, 11, false) + 22);
        const fPill = pb.addFlexFrame('CalF/' + fl, fx, cy + 60, fw, 26, {
          parentId: card.id, frameId: card.id, dir: 'row', align: 'center', justify: 'center',
          bg: active ? UI.primary : UI.tonal, radius: 7,
        });
        pb.addText(fPill.id, fl, fx + 4, cy + 60, fw - 8, {
          size: 11, weight: 600, color: active ? '#FFFFFF' : UI.muted, align: 'center', singleLine: true, centerInBoxH: 26,
        });
        fx += fw + 6;
      }

      const cellGap = 8;
      const cellW = Math.floor((w - 48 - cellGap * 6) / 7);
      const byDay = new Map(block.events.map(e => [e.day, e]));
      const weekdays = ['월', '화', '수', '목', '금', '토', '일'];
      for (let i = 0; i < 7; i++) {
        pb.addText(card.id, weekdays[i], x + 24 + i * (cellW + cellGap), cy + 102, cellW, {
          size: 11, weight: 600, color: i === 6 ? UI.error : UI.subtle, align: 'center', singleLine: true,
        });
      }
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 7; c++) {
          const dayNum = 7 + r * 7 + c;
          const cx = x + 24 + c * (cellW + cellGap);
          const ry = cy + 126 + r * 92;
          const ev = byDay.get(dayNum);
          const isToday = dayNum === 7;
          const inter = { action: block.dayClickTarget.startsWith('OV-') ? 'overlay' : 'navigate', target: block.dayClickTarget };
          const cell = pb.addFlexFrame('Day/' + dayNum, cx, ry, cellW, 84, {
            parentId: card.id, frameId: card.id, dir: 'column', p: 8, gap: 6,
            bg: isToday ? UI.primary : UI.tonal, radius: 10, interaction: inter,
          });
          pb.addText(cell.id, String(dayNum), cx + 10, ry + 8, 28, {
            size: 12, weight: 700, mono: true, color: isToday ? '#FFFFFF' : UI.ink, singleLine: true,
          });
          if (isToday) {
            pb.addText(cell.id, '오늘', cx + cellW - 34, ry + 9, 26, { size: 10, weight: 600, color: '#B8C4FF', align: 'right', singleLine: true });
          }
          if (ev) {
            const tc = toneColors(ev.tone);
            const evPill = pb.addFlexFrame('Ev', cx + 6, ry + 48, cellW - 12, 24, {
              parentId: cell.id, frameId: cell.id, dir: 'row', align: 'center', justify: 'center',
              bg: isToday ? '#1E40AF' : tc.bg, radius: 6, interaction: inter,
            });
            pb.addText(evPill.id, ev.title, cx + 8, ry + 48, cellW - 16, {
              size: 10, weight: 600, color: isToday ? '#FFFFFF' : tc.fg, align: 'center', singleLine: true, centerInBoxH: 24,
            });
          }
        }
      }

      // Legend footer
      const legY = cy + cardH - 32;
      pb.addCircle(card.id, 'L1', x + 24, legY + 5, 7, { bg: UI.primary });
      pb.addText(card.id, '작업 마감', x + 36, legY, 64, { size: 11, color: UI.muted, singleLine: true });
      pb.addCircle(card.id, 'L2', x + 108, legY + 5, 7, { bg: UI.secondary });
      pb.addText(card.id, '주요 일정', x + 120, legY, 64, { size: 11, color: UI.muted, singleLine: true });
      pb.addCircle(card.id, 'L3', x + 192, legY + 5, 7, { bg: UI.warning });
      pb.addText(card.id, '개인 일정', x + 204, legY, 64, { size: 11, color: UI.muted, singleLine: true });
      pb.addText(card.id, '날짜를 클릭해 일정을 관리해요', x + w - 210, legY, 186, { size: 11, color: UI.subtle, align: 'right', singleLine: true });
      return cardH + 24;
    }

    case 'actionQueue': {
      const hasTabs = !!(block.tabs && block.tabs.length);
      const headH = hasTabs ? 72 : 56;
      const cardH = headH + block.items.length * 72 + 16;
      const card = pb.addCard(parentId, 'ActionQueue', x, cy, w, cardH);
      if (hasTabs) {
        const seg = pb.addFlexFrame('SegControl', x + 22, cy + 18, 224, 38, {
          parentId: card.id, frameId: card.id, dir: 'row', align: 'center', p: 4, gap: 4,
          bg: UI.tonal, radius: 10,
        });
        block.tabs.forEach((t, idx) => {
          const sx = x + 26 + idx * 108;
          const tab = pb.addFlexFrame('Seg/' + t.label, sx, cy + 22, 108, 30, {
            parentId: seg.id, frameId: seg.id, dir: 'row', align: 'center', justify: 'center',
            bg: t.active ? UI.card : null, radius: 8, shadow: t.active ? CARD_SHADOW : null,
          });
          pb.addText(tab.id, t.label, sx + 4, cy + 22, 100, {
            size: 12, weight: t.active ? 700 : 500, color: t.active ? UI.primary : UI.muted, align: 'center', singleLine: true, centerInBoxH: 30,
          });
        });
      } else {
        pb.addText(card.id, block.title, x + 22, cy + 20, w - 44, { size: 15, weight: 700, singleLine: true });
      }
      let iy = cy + headH;
      block.items.forEach((it, idx) => {
        const inter = it.target ? { action: 'navigate', target: it.target } : null;
        if (idx > 0) pb.addRect(card.id, 'Sep', x + 22, iy - 4, w - 44, 1, { bg: UI.divider });
        const row = pb.addFlexFrame('QRow', x + 14, iy, w - 28, 64, {
          parentId: card.id, frameId: card.id, dir: 'row', align: 'center', px: 10, gap: 12, radius: 10, interaction: inter,
        });
        pb.addCircle(row.id, 'Chk', x + 24, iy + 23, 18, { border: UI.btnBorder, strokeWidth: 1.5 });
        pb.addText(row.id, it.title, x + 52, iy + 11, w - 166, { size: 13, weight: 600, singleLine: true, interaction: inter });
        pb.addText(row.id, it.meta, x + 52, iy + 35, w - 166, { size: 12, color: UI.subtle, singleLine: true });
        if (it.badge) {
          const bw = Math.max(52, measureLineWidth(it.badge.text, 11, false) + 20);
          pb.addBadge(row.id, it.badge.text, x + w - 24 - bw, iy + 20, it.badge.tone);
        }
        iy += 72;
      });
      return cardH + 24;
    }

    case 'listCard': {
      const descH = block.description ? 26 : 0;
      const isProjectList = block.title.includes('진행 중 프로젝트');
      const isClauseList = block.title.includes('조항별 검토');
      const rowH = isProjectList ? 86 : isClauseList ? 112 : 70;
      const cardH = 62 + descH + block.rows.length * rowH + 16;
      const card = pb.addCard(parentId, 'ListCard/' + block.title, x, cy, w, cardH);
      pb.addText(card.id, block.title, x + 22, cy + 20, w - 200, { size: 15, weight: 700, singleLine: true });
      if (block.headerAction) {
        const bw = Math.min(220, Math.max(78, measureLineWidth(block.headerAction.label, 12, false) + 28));
        pb.addButton(card.id, block.headerAction.label, x + w - bw - 20, cy + 12, block.headerAction.variant || 'ghost', block.headerAction, { size: 12, height: 34, width: bw });
      }
      if (block.description) pb.addText(card.id, block.description, x + 22, cy + 48, w - 44, { size: 12, color: UI.muted, singleLine: true });
      let ry = cy + 60 + descH;
      block.rows.forEach((r, idx) => {
        const inter = r.target ? { action: r.target.startsWith('OV-') ? 'overlay' : 'navigate', target: r.target } : null;
        if (isProjectList) {
          const pr = pb.addFlexFrame('ProjRow', x + 20, ry, w - 40, 74, {
            parentId: card.id, frameId: card.id, dir: 'column', p: 14, gap: 6,
            bg: UI.tonal, radius: 11, interaction: inter,
          });
          pb.addText(pr.id, r.title, x + 34, ry + 12, w - 160, { size: 13, weight: 700, singleLine: true, interaction: inter });
          pb.addText(pr.id, r.meta, x + 34, ry + 34, w - 160, { size: 11, color: UI.muted, singleLine: true });
          if (r.badge) {
            const bw = Math.max(54, measureLineWidth(r.badge.text, 11, false) + 20);
            pb.addBadge(pr.id, r.badge.text, x + w - 34 - bw, ry + 12, r.badge.tone);
          }
          const pct = idx === 0 ? 65 : idx === 1 ? 80 : 50;
          pb.addProgressBar(pr.id, x + 34, ry + 58, w - 68, pct, idx === 2 ? UI.secondary : UI.primary);
        } else if (isClauseList) {
          // Stitch ai_1 style clause review card
          const cr = pb.addCard(card.id, 'ClauseCard', x + 20, ry, w - 40, 98, { noShadow: true, border: UI.border, radius: 12 });
          const prefix = r.checked === true ? '☑ ' : r.checked === false ? '☐ ' : '';
          pb.addText(cr.id, prefix + r.title, x + 36, ry + 14, w - 160, { size: 14, weight: 700, singleLine: true });
          if (r.badge) {
            const bw = Math.max(56, measureLineWidth(r.badge.text, 11, false) + 20);
            pb.addBadge(cr.id, r.badge.text, x + w - 36 - bw, ry + 12, r.badge.tone);
          }
          if (r.meta) {
            const qBox = pb.addFlexFrame('ClauseNote', x + 36, ry + 44, w - 72, 42, {
              parentId: cr.id, frameId: cr.id, dir: 'row', align: 'center', px: 12, bg: UI.tonal, radius: 8,
            });
            pb.addText(qBox.id, r.meta, x + 48, ry + 48, w - 96, { size: 12, color: UI.muted });
          }
        } else {
          if (idx > 0) pb.addRect(card.id, 'Sep', x + 22, ry - 4, w - 44, 1, { bg: UI.divider });
          const row = pb.addFlexFrame('LRow', x + 14, ry, w - 28, 62, {
            parentId: card.id, frameId: card.id, dir: 'row', align: 'center', px: 10, radius: 9, interaction: inter,
          });
          pb.addText(row.id, r.title, x + 24, ry + 10, w - 250, { size: 13, weight: 600, singleLine: true, interaction: inter });
          if (r.meta) pb.addText(row.id, r.meta, x + 24, ry + 34, w - 250, { size: 12, color: UI.subtle, singleLine: true });
          let rx = x + w - 22;
          if (r.actions) {
            for (const a of [...r.actions].reverse()) {
              const aw = Math.max(66, measureLineWidth(a.label, 12, false) + 26);
              rx -= aw;
              pb.addButton(row.id, a.label, rx, ry + 13, 'ghost', a, { size: 12, height: 34, width: aw });
              rx -= 8;
            }
          }
          if (r.badge) {
            const bw = Math.max(52, measureLineWidth(r.badge.text, 11, false) + 20);
            rx -= bw;
            pb.addBadge(row.id, r.badge.text, rx, ry + 19, r.badge.tone);
          }
        }
        ry += rowH;
      });
      return cardH + 24;
    }

    case 'formCard':
    case 'form': {
      const fields = block.fields || [];
      const urlH = block.urlList ? 30 + block.urlList.length * 40 : 0;
      const choiceH = block.choiceGroup ? 66 : 0;
      const descH = block.description ? 28 : 0;
      const hasActs = !!(block.primaryAction || (block.secondaryActions && block.secondaryActions.length) || (block.actions && block.actions.length));
      const cardH = 60 + descH + fields.length * 72 + urlH + choiceH + (hasActs ? 64 : 18);
      const card = pb.addCard(parentId, 'FormCard/' + block.title, x, cy, w, cardH);
      pb.addText(card.id, block.title, x + 24, cy + 20, w - 48, { size: 16, weight: 700, singleLine: true });
      let fy = cy + 54;
      if (block.description) {
        pb.addText(card.id, block.description, x + 24, fy, w - 48, { size: 12, color: UI.muted, singleLine: true });
        fy += 28;
      }
      for (const f of fields) {
        pb.addInput(card.id, f.label, f.value, f.placeholder, x + 24, fy, w - 48);
        fy += 72;
      }
      if (block.urlList) {
        pb.addText(card.id, '외부 프로필 URL 목록', x + 24, fy, w - 48, { size: 12, weight: 600, color: UI.muted, singleLine: true });
        fy += 24;
        for (const u of block.urlList) {
          const uRow = pb.addFlexFrame('UrlRow', x + 24, fy, w - 48, 34, {
            parentId: card.id, frameId: card.id, dir: 'row', align: 'center', justify: 'space-between', px: 12, bg: UI.tonal, radius: 8,
          });
          pb.addText(uRow.id, u, x + 36, fy, w - 110, { size: 12, mono: true, color: UI.primary, singleLine: true, centerInBoxH: 34 });
          pb.addText(uRow.id, '삭제', x + w - 68, fy, 36, { size: 11, weight: 600, color: UI.error, align: 'right', singleLine: true, centerInBoxH: 34 });
          fy += 40;
        }
      }
      if (block.choiceGroup) {
        pb.addText(card.id, block.choiceGroup.label, x + 24, fy, w - 48, { size: 12, weight: 600, color: UI.muted, singleLine: true });
        let cx = x + 24;
        for (const opt of block.choiceGroup.options) {
          const b = pb.addBadge(card.id, opt, cx, fy + 26, opt === block.choiceGroup.selected ? 'primary' : 'neutral', { height: 28 });
          cx += b.width + 8;
        }
        fy += 66;
      }
      if (hasActs) {
        let ax = x + 24;
        if (block.primaryAction) { const b = pb.addButton(card.id, block.primaryAction.label, ax, fy + 10, 'primary', block.primaryAction); ax += b.width + 10; }
        for (const a of (block.secondaryActions || [])) { const b = pb.addButton(card.id, a.label, ax, fy + 10, 'ghost', a); ax += b.width + 10; }
        for (const a of (block.actions || [])) { const b = pb.addButton(card.id, a.label, ax, fy + 10, a.variant || 'secondary', a); ax += b.width + 10; }
      }
      return cardH + 24;
    }

    case 'table': {
      const cardH = 48 + block.rows.length * 60 + 12;
      const card = pb.addCard(parentId, 'TableCard', x, cy, w, cardH, { p: 0 });
      const head = pb.addFlexFrame('THead', x + 1, cy + 1, w - 2, 44, {
        parentId: card.id, frameId: card.id, dir: 'row', align: 'center', px: 20,
        bg: UI.tonal, r1: 13, r2: 13, r3: 0, r4: 0,
      });
      // Proportional column widths: give first 2 columns extra breathing room, compact status/action cols
      const nCols = block.columns.length;
      const weights = block.columns.map((c, idx) =>
        idx === 0 ? 1.55 : idx === 1 ? 1.25 : /상태|내려받기|작업|관리/.test(c) ? 0.78 : 1.0,
      );
      const totalW = weights.reduce((a, b) => a + b, 0);
      const availW = w - 40;
      const colWidths = weights.map(wt => Math.floor((availW * wt) / totalW));
      const colXs = [];
      let accX = x + 20;
      for (let i = 0; i < nCols; i++) { colXs.push(accX); accX += colWidths[i]; }

      for (let i = 0; i < nCols; i++) {
        pb.addText(head.id, block.columns[i], colXs[i], cy + 1, colWidths[i] - 10, {
          size: 12, weight: 600, color: UI.muted, singleLine: true, centerInBoxH: 44,
        });
      }
      let ry = cy + 50;
      block.rows.forEach((r, idx) => {
        const rowInter = r.rowTarget ? { action: 'navigate', target: r.rowTarget } : null;
        if (idx > 0) pb.addRect(card.id, 'Sep', x + 20, ry - 2, w - 40, 1, { bg: UI.divider });
        const tr = pb.addFlexFrame('TRow', x + 4, ry, w - 8, 56, {
          parentId: card.id, frameId: card.id, dir: 'row', align: 'center', px: 16, radius: 6, interaction: rowInter,
        });
        for (let i = 0; i < r.cells.length; i++) {
          const cell = r.cells[i];
          const cx = colXs[i];
          const cw = colWidths[i];
          if (typeof cell === 'string') {
            pb.addText(tr.id, cell, cx, ry, cw - 12, {
              size: 12, mono: /원|INV-|2026\./.test(cell), singleLine: true, centerInBoxH: 56, interaction: rowInter,
            });
          } else if (cell && cell.badge) {
            pb.addBadge(tr.id, cell.badge, cx, ry + 16, cell.tone);
          } else if (cell && cell.button) {
            const isOv = cell.target && cell.target.startsWith('OV-');
            pb.addButton(tr.id, cell.button, cx, ry + 10, 'ghost', { action: isOv ? 'overlay' : 'navigate', target: cell.target }, { size: 12, height: 34 });
          }
        }
        ry += 60;
      });
      return cardH + 24;
    }

    case 'pdfSplit': {
      const gap = 20;
      const halfW = Math.floor((w - gap) / 2);
      const cardH = 560;
      const left = pb.addCard(parentId, 'PdfViewer', x, cy, halfW, cardH);
      pb.addIcon(left.id, 'contract', x + 24, cy + 22, UI.primary);
      pb.addText(left.id, '원문 근거 하이라이트 · ' + block.pdfTitle, x + 48, cy + 20, halfW - 72, { size: 14, weight: 700, singleLine: true });
      pb.addRect(left.id, 'Div', x + 24, cy + 54, halfW - 48, 1, { bg: UI.divider });
      let hy = cy + 72;
      block.highlights.forEach((h, idx) => {
        const isWarn = idx === 1;
        const hBox = pb.addFlexFrame('ClauseBox', x + 24, hy, halfW - 48, 98, {
          parentId: left.id, frameId: left.id, dir: 'column', p: 16, gap: 6,
          bg: isWarn ? '#FFF1F2' : idx === 2 ? '#FFFBEB' : UI.tonal,
          border: isWarn ? '#FDA4AF' : idx === 2 ? '#FCD34D' : '#CBD5F5',
          radius: 12,
        });
        pb.addText(hBox.id, h.page, x + 40, hy + 14, 180, {
          size: 11, weight: 700, mono: true, color: isWarn ? '#BE123C' : idx === 2 ? '#B45309' : UI.primary, singleLine: true,
        });
        pb.addText(hBox.id, h.text, x + 40, hy + 38, halfW - 80, { size: 13, color: UI.ink });
        hy += 114;
      });

      const rx = x + halfW + gap;
      const right = pb.addCard(parentId, 'ConfirmForm', rx, cy, halfW, cardH);
      pb.addBadge(right.id, block.extractionStatus.badge, rx + 24, cy + 20, block.extractionStatus.tone);
      let fy = cy + 62;
      for (const f of block.formFields) {
        pb.addInput(right.id, f.label, f.value, '', rx + 24, fy, halfW - 48);
        fy += 70;
      }
      pb.addButton(right.id, block.primaryAction.label, rx + 24, fy + 10, 'primary', block.primaryAction);
      return cardH + 24;
    }

    case 'kanban': {
      // Exact ref-_1.png polish: unique BR-1..BR-8 IDs + Tag + Title + Divider + Meta + Nested Progress bar
      const gap = 16;
      const colW = Math.floor((w - gap * (block.columns.length - 1)) / block.columns.length);
      const colH = 520;
      let cx = x;
      let taskSeq = 1;
      block.columns.forEach((col, cIdx) => {
        const colF = pb.addFlexFrame('Col/' + col.title, cx, cy, colW, colH, {
          parentId, frameId: parentId, dir: 'column', p: 14, gap: 12,
          bg: UI.tonal, border: UI.border, radius: 14,
        });
        pb.addText(colF.id, col.title, cx + 16, cy + 16, colW - 32, { size: 13, weight: 700, singleLine: true });
        let ky = cy + 50;
        col.cards.forEach((c) => {
          const inter = c.target ? { action: c.target.startsWith('OV-') ? 'overlay' : 'navigate', target: c.target } : null;
          const kCard = pb.addCard(colF.id, 'Task/' + c.title, cx + 12, ky, colW - 24, 138, { radius: 12, p: 14, interaction: inter });
          const taskCode = `BR-${taskSeq++}`;
          pb.addText(kCard.id, taskCode, cx + 26, ky + 14, 42, { size: 11, weight: 600, mono: true, color: UI.subtle, singleLine: true });
          if (c.tags && c.tags[0]) pb.addBadge(kCard.id, c.tags[0], cx + 68, ky + 11, cIdx === 3 ? 'success' : cIdx === 2 ? 'warning' : 'info');
          pb.addText(kCard.id, c.title, cx + 26, ky + 44, colW - 52, { size: 13, weight: 700, interaction: inter });
          pb.addRect(kCard.id, 'KDiv', cx + 26, ky + 94, colW - 52, 1, { bg: UI.divider });
          pb.addText(kCard.id, c.meta, cx + 26, ky + 102, colW - 52, { size: 11, mono: true, color: UI.subtle, singleLine: true });
          pb.addProgressBar(kCard.id, cx + 26, ky + 124, colW - 52, cIdx === 3 ? 100 : cIdx === 2 ? 75 : cIdx === 1 ? 50 : 15, cIdx === 3 ? UI.secondary : UI.primary);
          ky += 150;
        });
        cx += colW + gap;
      });
      return colH + 24;
    }

    case 'pinBoard': {
      const cardH = 356;
      const card = pb.addCard(parentId, 'PinBoard', x, cy, w, cardH);
      pb.addText(card.id, block.title, x + 22, cy + 18, w - 44, { size: 15, weight: 700, singleLine: true });
      pb.addText(card.id, block.subtitle, x + 22, cy + 44, w - 44, { size: 12, color: UI.muted, singleLine: true });
      let vx = x + 22;
      for (const v of block.variants) { const b = pb.addBadge(card.id, v, vx, cy + 72, v === block.selectedVariant ? 'primary' : 'neutral'); vx += b.width + 8; }
      const canvas = pb.addFlexFrame('PinCanvas', x + 22, cy + 108, w - 44, 128, {
        parentId: card.id, frameId: card.id, dir: 'column', bg: UI.tonal, border: UI.border, radius: 12,
      });
      const p1 = pb.addFlexFrame('Pin1', x + 130, cy + 144, 26, 26, { parentId: canvas.id, frameId: canvas.id, dir: 'row', align: 'center', justify: 'center', bg: UI.primary, radius: 999 });
      pb.addText(p1.id, '1', x + 130, cy + 144, 26, { size: 12, weight: 700, color: '#FFFFFF', align: 'center', singleLine: true, centerInBoxH: 26 });
      const p2 = pb.addFlexFrame('Pin2', x + 310, cy + 186, 26, 26, { parentId: canvas.id, frameId: canvas.id, dir: 'row', align: 'center', justify: 'center', bg: UI.secondary, radius: 999 });
      pb.addText(p2.id, '2', x + 310, cy + 186, 26, { size: 12, weight: 700, color: '#FFFFFF', align: 'center', singleLine: true, centerInBoxH: 26 });
      let py = cy + 248;
      for (const pin of block.pins) {
        pb.addBadge(card.id, '핀 #' + pin.num, x + 22, py + 4, 'primary');
        pb.addText(card.id, pin.author + ': ' + pin.text, x + 88, py + 4, w - 110, { size: 13, singleLine: true, centerInBoxH: 24 });
        py += 44;
      }
      return cardH + 24;
    }

    case 'photoSelect': {
      const cardH = 216;
      const card = pb.addCard(parentId, 'PhotoSelect', x, cy, w, cardH);
      pb.addText(card.id, block.title, x + 22, cy + 18, w - 44, { size: 15, weight: 700, singleLine: true });
      pb.addBadge(card.id, '기본 ' + block.included + '컷', x + 22, cy + 50, 'neutral');
      pb.addBadge(card.id, '선택 ' + block.selected + '컷', x + 118, cy + 50, 'primary');
      pb.addBadge(card.id, '초과 ' + block.extraTotal, x + 214, cy + 50, 'warning');
      const tileW = Math.floor((w - 44 - 40) / 6);
      let tx = x + 22;
      for (const cut of block.cuts) {
        const sel = cut.includes('✓');
        const tile = pb.addFlexFrame('Cut/' + cut, tx, cy + 92, tileW, 96, {
          parentId: card.id, frameId: card.id, dir: 'row', align: 'center', justify: 'center',
          bg: sel ? '#E8EDFF' : UI.tonal, border: sel ? UI.primary : UI.border, radius: 10,
        });
        pb.addText(tile.id, cut, tx + 6, cy + 92, tileW - 12, { size: 11, mono: true, weight: 600, color: sel ? UI.primary : UI.muted, align: 'center', singleLine: true, centerInBoxH: 96 });
        tx += tileW + 8;
      }
      return cardH + 24;
    }

    case 'toolUnified': {
      const cardH = 720;
      const card = pb.addCard(parentId, 'UnifiedTools', x, cy, w, cardH);
      pb.addText(card.id, block.description, x + 24, cy + 20, w - 240, { size: 13, color: UI.muted, singleLine: true });
      pb.addButton(card.id, '+ 새 기록 작성', x + w - 156, cy + 14, 'primary', { action: 'overlay', target: block.newRecordTarget });
      let ty = cy + 68;
      for (const t of block.tools) {
        const inter = { action: 'overlay', target: block.newRecordTarget };
        const row = pb.addFlexFrame('Tool/' + t.id, x + 22, ty, w - 44, 44, {
          parentId: card.id, frameId: card.id, dir: 'row', align: 'center', justify: 'space-between', px: 14,
          bg: t.id === block.activeToolId ? '#E8EDFF' : UI.tonal, radius: 10, interaction: inter,
        });
        pb.addText(row.id, `[${t.group}] ${t.title} — ${t.sample}`, x + 36, ty, w - 240, {
          size: 12, weight: 600, singleLine: true, centerInBoxH: 44, interaction: inter,
        });
        const bw = Math.max(66, measureLineWidth(t.status, 11, false) + 20);
        pb.addBadge(row.id, t.status, x + w - 34 - bw, ty + 10, t.status.includes('완료') ? 'success' : 'warning');
        ty += 49;
      }
      return cardH + 24;
    }

    case 'chatBox': {
      const cardH = 352;
      const card = pb.addCard(parentId, 'ChatBox', x, cy, w, cardH);
      pb.addText(card.id, block.title, x + 22, cy + 18, w - 44, { size: 15, weight: 700, singleLine: true });
      let my = cy + 54;
      for (const m of block.messages) {
        const mh = m.canPromoteToTask ? 104 : 72;
        const msg = pb.addFlexFrame('Msg', x + 22, my, w - 44, mh, {
          parentId: card.id, frameId: card.id, dir: 'column', p: 14, gap: 6,
          bg: m.sender.includes('(나)') ? '#E8EDFF' : UI.tonal, radius: 11,
        });
        pb.addText(msg.id, m.sender + ' · ' + m.time, x + 36, my + 10, w - 72, { size: 11, weight: 600, color: UI.muted, singleLine: true });
        pb.addText(msg.id, m.text, x + 36, my + 32, w - 72, { size: 13 });
        if (m.canPromoteToTask && block.promoteAction) pb.addButton(msg.id, block.promoteAction.label, x + 36, my + 60, 'ghost', block.promoteAction, { size: 12, height: 32 });
        my += mh + 12;
      }
      return cardH + 24;
    }

    case 'cardGrid': {
      // Exact ref-_4.png / ref-_5.png commercial cards with visual header or tonal stats strip + hairline footer
      const cols = block.columns || 3;
      const gap = 18;
      const cw = Math.floor((w - gap * (cols - 1)) / cols);
      for (let i = 0; i < block.cards.length; i += cols) {
        let rx = x;
        for (const c of block.cards.slice(i, i + cols)) {
          const isPortfolio = c.jobBadge === '고객 확인' || c.jobBadge === '기록 연결' || c.jobBadge === '초안 준비';
          const cardH = isPortfolio ? 290 : 238;
          const card = pb.addCard(parentId, 'Card/' + c.title, rx, cy, cw, cardH, { p: 0 });
          let ty = cy + 20;
          if (isPortfolio) {
            // Clean studio visual preview banner with nested Flex window so bars render ON TOP cleanly
            const thumb = pb.addFlexFrame('Thumb', rx + 1, cy + 1, cw - 2, 92, {
              parentId: card.id, frameId: card.id, dir: 'column', p: 16,
              bg: c.jobBadge === '고객 확인' ? '#EDF2FF' : '#ECFAF7', r1: 13, r2: 13, r3: 0, r4: 0,
            });
            const win = pb.addFlexFrame('MockWin', rx + 20, cy + 16, cw - 40, 60, {
              parentId: thumb.id, frameId: thumb.id, dir: 'column', p: 12, gap: 6,
              bg: UI.card, border: UI.border, radius: 8,
            });
            pb.addRect(win.id, 'MockBar1', rx + 34, cy + 28, 96, 8, { bg: c.jobBadge === '고객 확인' ? UI.primary : UI.secondary, radius: 4 });
            pb.addRect(win.id, 'MockBar2', rx + 34, cy + 44, 154, 6, { bg: '#D6DDF5', radius: 3 });
            pb.addRect(win.id, 'MockBar3', rx + 34, cy + 56, 112, 6, { bg: '#E6EAF8', radius: 3 });
            ty = cy + 108;
          }
          let bx = rx + 20;
          if (c.jobBadge) { const b = pb.addBadge(card.id, c.jobBadge, bx, ty, 'secondary'); bx += b.width + 6; }
          if (c.statusBadge) pb.addBadge(card.id, c.statusBadge.text, bx, ty, c.statusBadge.tone);
          pb.addText(card.id, c.title, rx + 20, ty + 36, cw - 40, { size: 15, weight: 700, singleLine: true });
          pb.addText(card.id, c.client, rx + 20, ty + 64, cw - 40, { size: 12, color: UI.muted, singleLine: true });

          // Tonal stats strip (ref-_5.png style)
          const stY = ty + 92;
          const strip = pb.addFlexFrame('StatsStrip', rx + 20, stY, cw - 40, 36, {
            parentId: card.id, frameId: card.id, dir: 'row', align: 'center', justify: 'space-between', px: 12, bg: UI.tonal, radius: 9,
          });
          pb.addText(strip.id, c.amount, rx + 32, stY, Math.floor((cw - 64) / 2), { size: 12, weight: 700, mono: true, singleLine: true, centerInBoxH: 36 });
          pb.addText(strip.id, c.due, rx + 32 + Math.floor((cw - 64) / 2), stY, Math.floor((cw - 64) / 2), { size: 11, mono: true, color: UI.muted, align: 'right', singleLine: true, centerInBoxH: 36 });

          const footY = cy + cardH - 54;
          pb.addRect(card.id, 'FDiv', rx + 20, footY - 8, cw - 40, 1, { bg: UI.divider });
          let ax = rx + 20;
          if (c.footerAction) {
            const isOv = c.footerAction.target.startsWith('OV-');
            const b = pb.addButton(card.id, c.footerAction.label, ax, footY, 'primary', { action: isOv ? 'overlay' : 'navigate', target: c.footerAction.target }, { size: 12, height: 34 });
            ax += b.width + 8;
          }
          if (c.secondaryAction) pb.addButton(card.id, c.secondaryAction.label, ax, footY, 'secondary', { action: 'navigate', target: c.secondaryAction.target }, { size: 12, height: 34 });
          rx += cw + gap;
        }
        cy += (block.cards[i]?.jobBadge === '고객 확인' || block.cards[i]?.jobBadge === '기록 연결' || block.cards[i]?.jobBadge === '초안 준비' ? 308 : 256);
      }
      return cy - y;
    }

    case 'invoiceDoc': {
      const cardH = 344;
      const card = pb.addCard(parentId, 'InvoiceDoc', x, cy, w, cardH);
      pb.addBadge(card.id, block.docNumber, x + 24, cy + 22, 'primary');
      pb.addText(card.id, '청구서 (INVOICE)', x + 24, cy + 60, w - 48, { size: 20, weight: 700, singleLine: true });
      pb.addText(card.id, '발행자: ' + block.issuer, x + 24, cy + 98, w - 48, { size: 13, color: UI.muted, singleLine: true });
      pb.addText(card.id, '수신처: ' + block.receiver, x + 24, cy + 122, w - 48, { size: 13, color: UI.muted, singleLine: true });
      pb.addText(card.id, '입금 계좌: ' + block.bank, x + 24, cy + 148, w - 48, { size: 13, mono: true, color: UI.primary, singleLine: true });
      const tot = pb.addFlexFrame('Totals', x + 24, cy + 188, w - 48, 128, {
        parentId: card.id, frameId: card.id, dir: 'column', p: 18, gap: 8, bg: UI.tonal, radius: 12,
      });
      pb.addText(tot.id, '공급가액: ' + block.subtotal, x + 42, cy + 202, w - 84, { size: 13, mono: true, singleLine: true });
      pb.addText(tot.id, '세금: ' + block.tax, x + 42, cy + 230, w - 84, { size: 13, mono: true, singleLine: true });
      pb.addRect(tot.id, 'TDiv', x + 42, cy + 258, w - 84, 1, { bg: UI.divider });
      pb.addText(tot.id, '최종 청구 합계: ' + block.total, x + 42, cy + 270, w - 84, { size: 18, weight: 700, mono: true, color: UI.primary, singleLine: true });
      return cardH + 24;
    }

    case 'barChart': {
      // Exact ref-_3.png bar chart: soft periwinkle past months + Crisp Cobalt current month!
      const cardH = 250;
      const card = pb.addCard(parentId, 'BarChart', x, cy, w, cardH);
      pb.addText(card.id, block.title, x + 24, cy + 20, w - 48, { size: 15, weight: 700, singleLine: true });
      const step = Math.floor((w - 64) / block.bars.length);
      let bx = x + 42;
      block.bars.forEach((b, idx) => {
        const isCur = idx === block.bars.length - 1;
        const bh = Math.max(24, Math.round(b.pct * 1.18));
        pb.addText(card.id, b.amount.replace(',000원', 'k'), bx - 4, cy + 174 - bh, 52, { size: 10, mono: true, color: isCur ? UI.primary : UI.subtle, align: 'center', singleLine: true });
        pb.addRect(card.id, 'Bar/' + b.label, bx, cy + 196 - bh, 44, bh, { bg: isCur ? UI.primary : '#DCE4FF', r1: 8, r2: 8, r3: 4, r4: 4 });
        pb.addText(card.id, b.label, bx, cy + 206, 44, { size: 11, weight: isCur ? 700 : 500, color: isCur ? UI.primary : UI.muted, align: 'center', singleLine: true });
        bx += step;
      });
      return cardH + 24;
    }

    case 'statusCard': {
      const meta = block.meta || [];
      const cardH = 156 + meta.length * 42 + 64;
      const card = pb.addCard(parentId, 'StatusCard', x, cy, w, cardH);
      if (block.badge) pb.addBadge(card.id, block.badge.text, x + 24, cy + 22, block.badge.tone);
      pb.addText(card.id, block.title, x + 24, cy + 58, w - 48, { size: 16, weight: 700, singleLine: true });
      pb.addText(card.id, block.body, x + 24, cy + 92, w - 48, { size: 13, color: UI.muted });
      let my = cy + 152;
      for (const m of meta) {
        pb.addRect(card.id, 'Sep', x + 24, my - 6, w - 48, 1, { bg: UI.divider });
        pb.addText(card.id, m.k, x + 24, my + 4, 180, { size: 12, color: UI.muted, singleLine: true });
        pb.addText(card.id, m.v, x + 204, my + 4, w - 228, { size: 13, weight: 600, mono: true, singleLine: true });
        my += 40;
      }
      let ax = x + 24;
      for (const a of (block.actions || [])) { const b = pb.addButton(card.id, a.label, ax, my + 14, a.variant || 'secondary', a); ax += b.width + 10; }
      return cardH + 24;
    }

    case 'compareCards': {
      const gap = 18;
      const halfW = Math.floor((w - gap) / 2);
      const cardH = 256;
      for (const [idx, pair] of [[block.beforeTitle, block.beforeItems, false], [block.afterTitle, block.afterItems, true]].entries()) {
        const cx = x + idx * (halfW + gap);
        const card = pb.addCard(parentId, pair[0], cx, cy, halfW, cardH, { bg: pair[2] ? UI.tonal : UI.card, border: pair[2] ? UI.primary : UI.border });
        pb.addText(card.id, pair[0], cx + 24, cy + 20, halfW - 48, { size: 15, weight: 700, color: pair[2] ? UI.primary : UI.ink, singleLine: true });
        let iy = cy + 64;
        for (const it of pair[1]) {
          pb.addRect(card.id, 'Sep', cx + 24, iy - 6, halfW - 48, 1, { bg: UI.divider });
          pb.addText(card.id, it.k, cx + 24, iy + 2, 150, { size: 12, color: UI.muted, singleLine: true });
          pb.addText(card.id, it.v, cx + 174, iy + 2, halfW - 198, { size: 13, weight: 600, mono: true, singleLine: true });
          iy += 42;
        }
      }
      if (block.primaryAction) {
        pb.addButton(parentId, block.primaryAction.label, x, cy + cardH + 18, 'primary', block.primaryAction);
        return cardH + 74;
      }
      return cardH + 24;
    }

    case 'emptyState': {
      const cardH = 300;
      const card = pb.addCard(parentId, 'EmptyState', x, cy, w, cardH);
      pb.addBadge(card.id, '시작 안내', x + Math.floor(w / 2) - 42, cy + 54, 'secondary');
      pb.addText(card.id, block.title, x + 80, cy + 98, w - 160, { size: 20, weight: 700, align: 'center', singleLine: true });
      pb.addText(card.id, block.description, x + 140, cy + 138, w - 280, { size: 13, color: UI.muted, align: 'center' });
      const b1 = pb.addButton(card.id, block.primaryAction.label, x + Math.floor(w / 2) - 216, cy + 204, 'primary', block.primaryAction);
      if (block.secondaryAction) pb.addButton(card.id, block.secondaryAction.label, x + Math.floor(w / 2) - 216 + b1.width + 12, cy + 204, 'secondary', block.secondaryAction);
      return cardH + 24;
    }

    case 'publicPortfolio': {
      const cardH = 380;
      const card = pb.addCard(parentId, 'PublicPortfolio', x, cy, w, cardH);
      let bx = x + 32;
      for (const bd of block.badges) { const b = pb.addBadge(card.id, bd, bx, cy + 28, 'success'); bx += b.width + 8; }
      pb.addText(card.id, block.projectTitle, x + 32, cy + 70, w - 64, { size: 24, weight: 700, singleLine: true });
      pb.addText(card.id, block.freelancer + ' · ' + block.period, x + 32, cy + 110, w - 64, { size: 13, color: UI.muted, singleLine: true });
      pb.addText(card.id, block.summary, x + 32, cy + 146, w - 64, { size: 14 });
      let dx = x + 32;
      for (const d of block.deliverables) { const b = pb.addBadge(card.id, d, dx, cy + 210, 'info'); dx += b.width + 8; }
      const q = pb.addFlexFrame('Quote', x + 32, cy + 258, w - 64, 86, { parentId: card.id, frameId: card.id, dir: 'row', align: 'center', px: 20, bg: UI.tonal, radius: 12 });
      pb.addRect(q.id, 'QuoteBar', x + 32, cy + 258, 4, 86, { bg: UI.secondary, radius: 2 });
      pb.addText(q.id, block.clientQuote, x + 52, cy + 276, w - 104, { size: 13, weight: 500 });
      return cardH + 24;
    }

    case 'twoCol': {
      const gap = 22;
      const ratio = block.ratio === '7:5' ? 0.56 : block.ratio === '5:7' ? 0.44 : 0.5;
      const lw = Math.floor((w - gap) * ratio);
      const rw = w - gap - lw;
      let ly = cy;
      for (const b of block.left) ly += renderBlock(pb, parentId, b, x, ly, lw);
      let ry = cy;
      for (const b of block.right) ry += renderBlock(pb, parentId, b, x + lw + gap, ry, rw);
      return Math.max(ly - cy, ry - cy);
    }

    case 'toolbar': {
      if (block.leftViews) {
        let vx = x;
        for (const v of block.leftViews) { const b = pb.addBadge(parentId, v, vx, cy + 6, v === block.activeView ? 'primary' : 'neutral', { height: 28 }); vx += b.width + 8; }
      } else if (block.leftText) {
        pb.addText(parentId, block.leftText, x, cy, w - 260, { size: 13, color: UI.muted, singleLine: true, centerInBoxH: 36 });
      }
      let ax = x + w;
      for (const a of [...(block.rightActions || [])].reverse()) {
        const aw = Math.min(260, Math.max(78, measureLineWidth(a.label, 13, false) + 28));
        ax -= aw;
        pb.addButton(parentId, a.label, ax, cy, a.variant || 'secondary', a, { width: aw });
        ax -= 10;
      }
      return 56;
    }

    case 'shareStrip':
    case 'quickAddBar':
    case 'monthStrip':
    case 'presetCard': {
      const cardH = block.actions ? 118 : 96;
      const card = pb.addCard(parentId, 'Strip', x, cy, w, cardH);
      if (block.title) pb.addText(card.id, block.title, x + 22, cy + 16, w - 44, { size: 14, weight: 700, singleLine: true });
      if (block.link) pb.addText(card.id, '공유 링크: ' + block.link + ' · ' + block.revisionSummary, x + 22, cy + 18, w - 44, { size: 12, mono: true, color: UI.primary, singleLine: true });
      let cx = x + 22;
      for (const ch of (block.chips || block.presets || [])) { const b = pb.addBadge(card.id, ch, cx, cy + 50, ch === block.active ? 'primary' : 'info', { height: 28 }); cx += b.width + 8; }
      for (const it of (block.items || [])) { const b = pb.addBadge(card.id, (it.date ? it.date + ' ' : '') + it.label + (it.amount ? ' ' + it.amount : ''), cx, cy + 50, it.tone || 'neutral', { height: 28 }); cx += b.width + 8; }
      if (block.actions) {
        let ax = x + 22;
        for (const a of block.actions) { const b = pb.addButton(card.id, a.label, ax, cy + 62, a.variant || 'secondary', a); ax += b.width + 10; }
      }
      return cardH + 24;
    }

    default:
      return 0;
  }
}

// ---------------------------------------------------------------------------
// Screen & Overlay Builders
// ---------------------------------------------------------------------------
function renderScreenOnPage(pb, scr, ox, oy) {
  const board = pb.addBoard(`${scr.id} · ${scr.title} (${scr.route})`, ox, oy, scr.width, scr.height, {
    bg: UI.bg, border: UI.border,
  });
  pb.localFrames.set(scr.id, { id: board.id, kind: 'screen' });

  if (scr.shell === 'auth') {
    const hero = pb.addFlexFrame('AuthHero', ox + 48, oy + 56, 620, scr.height - 112, {
      parentId: board.id, frameId: board.id, dir: 'column', p: 44, gap: 18, bg: UI.primary, radius: 22,
    });
    pb.addBadge(hero.id, scr.hero.eyebrow, ox + 92, oy + 108, 'secondary');
    pb.addText(hero.id, scr.hero.headline, ox + 92, oy + 154, 532, { size: 30, weight: 700, color: '#FFFFFF' });
    pb.addText(hero.id, scr.hero.subcopy, ox + 92, oy + 258, 532, { size: 15, color: '#B8C4FF' });
    let by = oy + 328;
    for (const b of scr.hero.bullets) { pb.addText(hero.id, '• ' + b, ox + 92, by, 532, { size: 13, color: '#FFFFFF' }); by += 34; }
    // Balanced bottom studio summary preview inside auth hero
    const preview = pb.addFlexFrame('HeroSummary', ox + 92, oy + scr.height - 230, 532, 118, {
      parentId: hero.id, frameId: hero.id, dir: 'column', p: 20, gap: 10, bg: '#0B35A3', border: '#2E56BE', radius: 14,
    });
    pb.addText(preview.id, '오늘의 매니저 요약 미리보기', ox + 114, oy + scr.height - 210, 488, { size: 12, weight: 600, color: '#99EFE5', singleLine: true });
    pb.addText(preview.id, '진행 프로젝트 3건  ·  이번 달 수입 4,200,000원', ox + 114, oy + scr.height - 180, 488, { size: 16, weight: 700, mono: true, color: '#FFFFFF', singleLine: true });
    pb.addText(preview.id, '계약서 검토, 마감 달력, 인보이스 발행, 검증 포트폴리오가 자동으로 연결돼요.', ox + 114, oy + scr.height - 148, 488, { size: 12, color: '#C7D4FF', singleLine: true });

    let fy = oy + 120;
    for (const blk of scr.blocks) fy += renderBlock(pb, board.id, blk, ox + 720, fy, 620);
    return board;
  }

  if (scr.shell === 'mobile') {
    const mTop = pb.addFlexFrame('MobileTop', ox, oy, 390, 58, {
      parentId: board.id, frameId: board.id, dir: 'row', align: 'center', justify: 'space-between', px: 16, bg: UI.card,
    });
    pb.addRect(board.id, 'MTopDiv', ox, oy + 57, 390, 1, { bg: UI.border });
    const mLogo = pb.addFlexFrame('MLogo', ox + 16, oy + 15, 28, 28, { parentId: mTop.id, frameId: mTop.id, dir: 'row', align: 'center', justify: 'center', bg: UI.primary, radius: 8 });
    pb.addText(mLogo.id, 'F', ox + 16, oy + 15, 28, { size: 13, weight: 700, color: '#FFFFFF', align: 'center', singleLine: true, centerInBoxH: 28 });
    pb.addText(mTop.id, 'Freelance Hub', ox + 54, oy, 150, { size: 15, weight: 700, singleLine: true, centerInBoxH: 58 });
    pb.addButton(mTop.id, '내 차례 3', ox + 284, oy + 12, 'ghost', { action: 'overlay', target: 'OV-MY-TURN' }, { size: 12, height: 34, width: 90 });

    let cy = oy + 78;
    pb.addText(board.id, scr.subtitle, ox + 16, cy, 358, { size: 18, weight: 700, singleLine: true });
    cy += 40;
    for (const blk of scr.blocks) cy += renderBlock(pb, board.id, blk, ox + 16, cy, 358);
    const finalH = Math.max(scr.height, (cy - oy) + 84);
    updateGeom(board, ox, oy, 390, finalH);
    const barY = oy + finalH - 60;
    const mBar = pb.addFlexFrame('Mobile5Tabs', ox, barY, 390, 60, { parentId: board.id, frameId: board.id, dir: 'row', align: 'center', bg: UI.card });
    pb.addRect(board.id, 'MBarDiv', ox, barY, 390, 1, { bg: UI.border });
    const tw = Math.floor(390 / SPEC.domain.MOBILE_TABS.length);
    SPEC.domain.MOBILE_TABS.forEach((tb, idx) => {
      pb.addText(mBar.id, tb.label, ox + idx * tw, barY, tw, {
        size: 11, weight: tb.label === scr.activeNav ? 700 : 500,
        color: tb.label === scr.activeNav ? UI.primary : UI.muted, align: 'center', singleLine: true, centerInBoxH: 60,
        interaction: { action: 'navigate', target: tb.target },
      });
    });
    return board;
  }

  if (scr.shell === 'public') {
    const pHead = pb.addFlexFrame('PublicHeader', ox, oy, scr.width, 64, {
      parentId: board.id, frameId: board.id, dir: 'row', align: 'center', justify: 'space-between', px: 32, bg: UI.card,
    });
    pb.addRect(board.id, 'PHeadDiv', ox, oy + 63, scr.width, 1, { bg: UI.border });
    const pLogo = pb.addFlexFrame('PLogo', ox + 32, oy + 16, 32, 32, { parentId: pHead.id, frameId: pHead.id, dir: 'row', align: 'center', justify: 'center', bg: UI.primary, radius: 9 });
    pb.addText(pLogo.id, 'F', ox + 32, oy + 16, 32, { size: 14, weight: 700, color: '#FFFFFF', align: 'center', singleLine: true, centerInBoxH: 32 });
    pb.addText(pHead.id, 'Freelance Hub', ox + 74, oy, 140, { size: 16, weight: 700, singleLine: true, centerInBoxH: 64 });
    pb.addBadge(pHead.id, '비로그인 외부 공개', ox + 216, oy + 20, 'secondary');
    let ax = ox + scr.width - 32;
    for (const a of [...(scr.headerActions || [])].reverse()) {
      const aw = Math.min(260, Math.max(82, measureLineWidth(a.label, 13, false) + 28));
      ax -= aw;
      pb.addButton(pHead.id, a.label, ax, oy + 14, a.variant, a, { width: aw });
      ax -= 10;
    }
    let cy = oy + 96;
    pb.addText(board.id, scr.title, ox + 32, cy, 900, { size: 24, weight: 700, singleLine: true });
    cy += 40;
    if (scr.subtitle) { pb.addText(board.id, scr.subtitle, ox + 32, cy, 1100, { size: 13, color: UI.muted, singleLine: true }); cy += 30; }
    for (const blk of scr.blocks) cy += renderBlock(pb, board.id, blk, ox + 32, cy, scr.width - 64);
    const finalH = Math.max(scr.height, (cy - oy) + 72);
    updateGeom(board, ox, oy, scr.width, finalH);
    return board;
  }

  // Freelancer or Client Desktop Shell (Stitch-grade Flex Auto-Layout)
  const isClient = scr.shell === 'client';
  const { side, div } = pb.addSidebar(board.id, ox, oy, scr.height, scr.shell, scr.activeNav);
  const mainX = ox + 240;
  const mainW = scr.width - 240;
  pb.addTopHeader(board.id, mainX, oy, mainW, isClient);

  let cy = oy + 88;
  const contentX = mainX + 32;
  const contentW = mainW - 64;

  if (scr.projectHeader) {
    const ph = scr.projectHeader;
    const pCard = pb.addCard(board.id, 'ProjectHeader', contentX, cy, contentW, 166);
    pb.addText(pCard.id, ph.client + '  ·  ' + ph.jobType, contentX + 24, cy + 16, 400, { size: 12, color: UI.subtle, singleLine: true });
    pb.addText(pCard.id, ph.title, contentX + 24, cy + 38, 480, { size: 20, weight: 700, singleLine: true });
    pb.addBadge(pCard.id, ph.status.text, contentX + contentW - 96, cy + 36, ph.status.tone);
    let mx = contentX + 24;
    for (const m of ph.metrics) { const b = pb.addBadge(pCard.id, `${m.label}: ${m.value}`, mx, cy + 76, 'neutral'); mx += b.width + 8; }
    pb.addText(pCard.id, ph.collabBanner + '  ·  ' + ph.portfolioBanner, contentX + 24, cy + 108, contentW - 48, { size: 11, color: UI.secondary, singleLine: true });
    let tx = contentX + 24;
    for (const tb of ph.tabs) {
      const b = pb.addButton(pCard.id, tb.label, tx, cy + 124, tb.id === ph.activeTab ? 'primary' : 'secondary', { action: 'navigate', target: tb.target }, { size: 12, height: 32 });
      tx += b.width + 8;
    }
    cy += 188;
  } else {
    const ctxLabel = isClient ? '클라이언트 공간' : scr.activeNav === 'nav-invoices' ? '청구 · 정산' : scr.activeNav === 'nav-portfolio' || scr.activeNav === 'nav-requests' ? '성장 · 매칭' : scr.activeNav === 'nav-settings' ? '계정 · AI 설정' : '매니저 업무';
    pb.addText(board.id, '2026.12.07 (월)  ·  ' + ctxLabel, contentX, cy, 500, { size: 12, mono: true, color: UI.subtle, singleLine: true });
    pb.addText(board.id, scr.title, contentX, cy + 20, 620, { size: 24, weight: 700, singleLine: true });
    if (scr.subtitle) pb.addText(board.id, scr.subtitle, contentX, cy + 56, 760, { size: 13, color: UI.muted, singleLine: true });
    let ax = contentX + contentW;
    for (const a of [...(scr.headerActions || [])].reverse()) {
      const aw = Math.min(280, Math.max(82, measureLineWidth(a.label, 13, false) + 28));
      ax -= aw;
      pb.addButton(board.id, a.label, ax, cy + 20, a.variant || 'secondary', a, { width: aw });
      ax -= 10;
    }
    cy += 92;
  }

  for (const blk of scr.blocks) {
    cy += renderBlock(pb, board.id, blk, contentX, cy, contentW);
  }

  // Auto-height board so bottom content (e.g. 미수 인보이스) NEVER clips!
  const finalH = Math.max(scr.height, (cy - oy) + 92);
  updateGeom(board, ox, oy, scr.width, finalH);
  updateGeom(side, ox, oy, 240, finalH);
  updateGeom(div, ox + 239, oy, 1, finalH);
  pb.addSidebarFooter(side.id, ox, oy, finalH, isClient, scr.activeNav);

  if (scr.shell === 'freelancer') {
    pb.addAiFab(board.id, ox + scr.width, oy + finalH);
  }
  return board;
}

function renderOverlayOnPage(pb, ov, ox, oy) {
  const isToast = ov.kind === 'toast';
  const isDrawer = ov.kind === 'drawer';
  const isPopover = ov.kind === 'popover';
  const isChat = ov.kind === 'floatingChat';
  const w = isToast ? 380 : isDrawer ? 460 : isPopover ? 400 : isChat ? 420 : 540;
  const pad = isToast ? 16 : 26;

  const fields = ov.fields || [];
  const items = ov.items || [];
  const checks = ov.checklist || [];
  const bodyLines = ov.body ? wrapTextLines(ov.body, w - pad * 2, 13, false).length : 0;
  const contentEst =
    (ov.subtitle ? 36 : 0) +
    (bodyLines ? bodyLines * 21 + 20 : 0) +
    (ov.projectSelect ? 148 : 0) +
    checks.length * 46 +
    items.length * 68 +
    fields.length * 72 +
    (ov.collapsedSection ? 54 : 0);

  const headerH = isToast ? 0 : 68;
  const footerH = isToast ? 0 : 76;
  const h = isToast ? 52 : isDrawer ? Math.max(920, headerH + contentEst + footerH + 40) : Math.max(276, headerH + contentEst + footerH + 24);

  const board = pb.addBoard(`${ov.id} · ${ov.title || ov.text}`, ox, oy, w, h, {
    bg: isToast ? '#293040' : UI.card,
    border: isToast ? null : UI.border,
    r1: isToast ? 12 : 16,
    r2: isDrawer ? 0 : (isToast ? 12 : 16),
    r3: isDrawer ? 0 : (isToast ? 12 : 16),
    r4: isToast ? 12 : 16,
    shadow: OVERLAY_SHADOW,
  });
  pb.localFrames.set(ov.id, { id: board.id, kind: ov.kind });

  if (isToast) {
    pb.addCircle(board.id, 'TDot', ox + 18, oy + 21, 10, { bg: ov.tone === 'info' ? '#B8C4FF' : '#5EEAD4' });
    pb.addText(board.id, ov.text, ox + 38, oy, w - 54, { size: 13, weight: 600, color: '#EDF0FF', singleLine: true, centerInBoxH: h });
    return { frame: board, width: w, height: h };
  }

  // Header: title + SINGLE quiet `×` icon button (ZERO duplicate '닫기' text!)
  const head = pb.addFlexFrame('OvHead', ox, oy, w, headerH, {
    parentId: board.id, frameId: board.id, dir: 'row', align: 'center', justify: 'space-between', px: pad,
  });
  pb.addText(head.id, ov.title, ox + pad, oy, w - pad * 2 - 44, { size: 17, weight: 700, singleLine: true, centerInBoxH: headerH });
  pb.addCloseIcon(head.id, ox + w - pad - 32, oy + 18);
  pb.addRect(board.id, 'HeadDiv', ox, oy + headerH - 1, w, 1, { bg: UI.divider });

  let cy = oy + headerH + 20;
  const innerW = w - pad * 2;

  if (ov.subtitle) { pb.addText(board.id, ov.subtitle, ox + pad, cy, innerW, { size: 13, color: UI.muted }); cy += 36; }
  if (ov.body) { const r = pb.addText(board.id, ov.body, ox + pad, cy, innerW, { size: 13, color: UI.ink }); cy += r.height + 20; }
  if (ov.projectSelect) {
    pb.addInput(board.id, '대상 프로젝트', ov.projectSelect, '', ox + pad, cy, innerW, { tonal: true });
    cy += 72;
    pb.addInput(board.id, '첨부 요구서 (PDF · DOCX · TXT · 카톡)', ov.attachment, '', ox + pad, cy, innerW, { tonal: true });
    cy += 72;
  }
  for (const ch of checks) {
    const row = pb.addFlexFrame('ChkRow', ox + pad, cy, innerW, 38, {
      parentId: board.id, frameId: board.id, dir: 'row', align: 'center', justify: 'space-between', px: 12, bg: UI.tonal, radius: 9,
    });
    pb.addText(row.id, '☑ ' + ch.title, ox + pad + 12, cy, innerW - 86, { size: 12, singleLine: true, centerInBoxH: 38 });
    pb.addText(row.id, ch.due, ox + w - pad - 64, cy, 52, { size: 11, mono: true, color: UI.primary, align: 'right', singleLine: true, centerInBoxH: 38 });
    cy += 46;
  }
  for (const it of items) {
    const inter = it.target ? { action: 'navigate', target: it.target } : null;
    const row = pb.addFlexFrame('OvItem', ox + pad, cy, innerW, 60, {
      parentId: board.id, frameId: board.id, dir: 'column', p: 12, gap: 4, bg: UI.tonal, radius: 10, interaction: inter,
    });
    pb.addText(row.id, it.title, ox + pad + 14, cy + 10, innerW - 28, { size: 13, weight: 600, singleLine: true, interaction: inter });
    pb.addText(row.id, it.meta, ox + pad + 14, cy + 33, innerW - 28, { size: 11, color: UI.muted, singleLine: true });
    cy += 68;
  }
  for (const f of fields) {
    pb.addInput(board.id, f.label, f.value, f.placeholder, ox + pad, cy, innerW);
    cy += 72;
  }
  if (ov.collapsedSection) {
    const acc = pb.addFlexFrame('CollapsedAdv', ox + pad, cy, innerW, 40, {
      parentId: board.id, frameId: board.id, dir: 'row', align: 'center', px: 12, bg: UI.tonal, border: UI.border, radius: 9,
    });
    pb.addText(acc.id, '▸ ' + ov.collapsedSection, ox + pad + 12, cy, innerW - 24, { size: 12, color: UI.muted, singleLine: true, centerInBoxH: 40 });
    cy += 52;
  }

  // Sticky Footer with 1px top divider, generous 20px breathing room, right-aligned buttons (ZERO duplicate '닫기'!)
  const footerY = oy + h - footerH;
  const foot = pb.addFlexFrame('OvFoot', ox, footerY, w, footerH, {
    parentId: board.id, frameId: board.id, dir: 'row', align: 'center', justify: 'end', px: pad, gap: 10, bg: UI.card,
  });
  pb.addRect(board.id, 'FootDiv', ox, footerY, w, 1, { bg: UI.divider });
  let ax = ox + w - pad;
  const cleanedActions = (ov.actions || []).filter(a => a.label !== '닫기');
  for (const a of [...cleanedActions].reverse()) {
    const aw = Math.min(310, Math.max(82, measureLineWidth(a.label, 13, false) + 28));
    ax -= aw;
    pb.addButton(foot.id, a.label, ax, footerY + 20, a.variant || 'secondary', a, { width: aw });
    ax -= 10;
  }
  return { frame: board, width: w, height: h };
}

// ---------------------------------------------------------------------------
// Page 00 Builder (Core Flex Component Showcase)
// ---------------------------------------------------------------------------
function buildDesignSystemPageContent(dsPageId) {
  const pb = new PenpotBuilder(dsPageId);
  const board = pb.addBoard('00. Design System & Component Library', 0, 0, 1480, 1080, { bg: UI.bg });

  pb.addText(board.id, 'FREELANCE HUB DESIGN SYSTEM · v2.0 FLEX AUTO-LAYOUT', 44, 30, 600, { size: 11, weight: 600, mono: true, color: UI.secondary, singleLine: true });
  pb.addText(board.id, '공통 컴포넌트 라이브러리 & 디자인 토큰', 44, 52, 800, { size: 28, weight: 700, color: UI.ink, singleLine: true });
  pb.addText(board.id, 'Crisp Cobalt (#00288E) · Studio Teal (#006A63) · Alabaster (#F9F9FF) · 1px #E4E7F2 · Noto Sans KR & JetBrains Mono', 44, 96, 1100, { size: 13, color: UI.muted, singleLine: true });

  // 01. Colors
  const cCard = pb.addCard(board.id, '01. Color Tokens', 44, 136, 1392, 182);
  pb.addText(cCard.id, '01. Color Tokens (Penpot Library Light / Dark 84개 등록)', 68, 156, 700, { size: 15, weight: 700, singleLine: true });
  const swatches = [
    ['primary', '#00288E'], ['primaryHover', '#1E40AF'], ['secondary', '#006A63'], ['success', '#0F766E'],
    ['warning', '#B45309'], ['error', '#BA1A1A'], ['bg', '#F9F9FF'], ['card', '#FFFFFF'],
    ['tonal', '#F3F5FC'], ['border', '#E4E7F2'], ['btnBorder', '#D8DCE8'], ['ink', '#141B2B'],
  ];
  swatches.forEach(([k, hex], idx) => {
    const sx = 68 + idx * 112;
    pb.addRect(cCard.id, 'Sw/' + k, sx, 194, 98, 56, { bg: hex, border: UI.border, radius: 10 });
    pb.addText(cCard.id, k, sx, 258, 98, { size: 11, weight: 600, singleLine: true });
    pb.addText(cCard.id, hex, sx, 276, 98, { size: 10, mono: true, color: UI.subtle, singleLine: true });
  });

  // 02. Buttons & Badges (Flex Auto-Layout dead-center check!)
  const bCard = pb.addCard(board.id, '02. Flex Buttons & Badges', 44, 338, 684, 232);
  pb.addText(bCard.id, '02. Flex 버튼 & 상태 배지 (height 36px / 24px · 세로·가로 정중앙)', 68, 358, 620, { size: 15, weight: 700, singleLine: true });
  let bx = 68;
  for (const [lbl, v] of [['프로젝트 만들기', 'primary'], ['수정 계약 반영', 'secondary'], ['전체 보기', 'ghost'], ['권한 해제', 'destructive']]) {
    const b = pb.addButton(bCard.id, lbl, bx, 404, v);
    bx += b.width + 12;
  }
  let gx = 68;
  for (const [lbl, t] of [['고객 확인', 'success'], ['기록 연결', 'info'], ['내 차례 3', 'warning'], ['꼭 협의', 'error'], ['초안', 'neutral']]) {
    const b = pb.addBadge(bCard.id, lbl, gx, 464, t);
    gx += b.width + 10;
  }
  pb.addCloseIcon(bCard.id, 68, 512);
  pb.addText(bCard.id, '단일 닫기 아이콘 (× · 32×32) · 모달/드로어 상단 전용', 112, 512, 420, { size: 12, color: UI.muted, singleLine: true, centerInBoxH: 32 });

  // 03. Inputs & Typography
  const iCard = pb.addCard(board.id, '03. Flex Inputs & Typography', 752, 338, 684, 232);
  pb.addText(iCard.id, '03. Flex 입력 필드 & 타이포그래피 위계', 776, 358, 620, { size: 15, weight: 700, singleLine: true });
  pb.addInput(iCard.id, '프로젝트명 (필수)', '브라이트앱 온보딩 UI 리뉴얼', '', 776, 400, 308);
  pb.addInput(iCard.id, '계약 금액 (JetBrains Mono)', '4,500,000원', '', 1104, 400, 308);
  pb.addText(iCard.id, '소속사는 없어도, 나만의 매니저는 있다.', 776, 488, 620, { size: 20, weight: 700, singleLine: true });
  pb.addText(iCard.id, '4,200,000원  ·  2026.12.23 (D-16)  ·  선금 50% / 잔금 50%', 776, 524, 620, { size: 13, mono: true, color: UI.primary, singleLine: true });

  // 04. Common Header + Sidebar + KPI + AI FAB + Toast
  const sCard = pb.addCard(board.id, '04. Shell & Overlays', 44, 590, 1392, 412);
  pb.addText(sCard.id, '04. 공통 헤더 · KPI 카드 · AI 매니저 FAB · 토스트 · 아이콘 규격', 68, 610, 900, { size: 15, weight: 700, singleLine: true });

  // Header preview inside card
  const hWrap = pb.addFlexFrame('HeaderSpec', 68, 646, 1140, 60, {
    parentId: sCard.id, frameId: sCard.id, dir: 'row', align: 'center', bg: UI.card, border: UI.border, radius: 12,
  });
  const ws = pb.addButton(hWrap.id, '김서연 스튜디오 ▾', 88, 658, 'secondary');
  pb.addButton(hWrap.id, '클라이언트 화면으로 전환', 88 + ws.width + 10, 658, 'ghost');
  pb.addButton(hWrap.id, '내 차례 3', 980, 658, 'secondary', null, { width: 108 });
  const av = pb.addFlexFrame('AvSpec', 1104, 662, 28, 28, { parentId: hWrap.id, frameId: hWrap.id, dir: 'row', align: 'center', justify: 'center', bg: '#E8EDFF', radius: 999 });
  pb.addText(av.id, '서', 1104, 662, 28, { size: 11, weight: 700, color: UI.primary, align: 'center', singleLine: true, centerInBoxH: 28 });
  pb.addText(hWrap.id, '김서연 ▾', 1140, 646, 60, { size: 13, weight: 600, singleLine: true, centerInBoxH: 60 });

  // AI FAB + Toast beside header
  pb.addAiFab(sCard.id, 1344, 728);
  const toast = pb.addFlexFrame('ToastSpec', 68, 724, 360, 44, { parentId: sCard.id, frameId: sCard.id, dir: 'row', align: 'center', px: 16, gap: 10, bg: '#293040', radius: 12 });
  pb.addCircle(toast.id, 'TD', 86, 741, 10, { bg: '#5EEAD4' });
  pb.addText(toast.id, '변경사항을 저장했어요.', 106, 724, 300, { size: 13, weight: 600, color: '#EDF0FF', singleLine: true, centerInBoxH: 44 });

  // 4 KPI specimens
  renderBlock(pb, sCard.id, {
    type: 'kpiRow',
    items: [
      { label: '진행 프로젝트', value: '3건', note: '이번 달 완료 1건', tone: 'primary' },
      { label: '이번 주 마감', value: '2건', note: '가장 빠른 마감 D-2', tone: 'warning' },
      { label: '이번 달 수입', value: '4,200,000원', note: '전월 대비 +18%', tone: 'success', mono: true },
      { label: '미수금', value: '1,650,000원', note: '입금 예정 2건', tone: 'error', mono: true },
    ],
  }, 68, 786, 1340);

  // Icons strip (cleanly inside card with generous bottom margin!)
  const iconNames = ['dashboard', 'contract', 'project', 'invoice', 'portfolio', 'inbox', 'settings', 'search', 'clock', 'wallet', 'calendar'];
  pb.addText(sCard.id, '16×16 Vector Icons:', 68, 932, 160, { size: 12, weight: 600, color: UI.muted, singleLine: true, centerInBoxH: 34 });
  iconNames.forEach((k, idx) => {
    const ix = 232 + idx * 44;
    const ib = pb.addFlexFrame('IcBox/' + k, ix, 932, 34, 34, { parentId: sCard.id, frameId: sCard.id, dir: 'row', align: 'center', justify: 'center', bg: UI.tonal, radius: 8 });
    pb.addIcon(ib.id, k, ix + 9, 941, UI.primary);
  });

  updateGeom(board, 0, 0, 1480, 1044);
  return pb;
}

// ---------------------------------------------------------------------------
// Main Execution
// ---------------------------------------------------------------------------
const login = await rpc('login-with-password', { email: EMAIL, password: PASSWORD });
const cookie = login.cookie;
const teams = await rpc('get-teams', {}, cookie);
const teamId = teams.data[0].id;
const projects = await rpc('get-projects', { teamId }, cookie);

let proj = projects.data.find(p => p.name === 'Freelance Hub (AI Freelancer Agency)');
if (!proj) proj = (await rpc('create-project', { teamId, name: 'Freelance Hub (AI Freelancer Agency)' }, cookie)).data;

const existingFiles = await rpc('get-project-files', { projectId: proj.id }, cookie);
for (const ef of existingFiles.data) await rpc('delete-file', { id: ef.id }, cookie);

const file = (await rpc('create-file', { projectId: proj.id, name: 'Freelance Hub — 전체 UI 목업 & UI Flow' }, cookie)).data;
let full = (await rpc('get-file', { id: file.id }, cookie)).data;
let revn = full.revn;
let vern = full.vern;
const sessionId = crypto.randomUUID();

async function commitChanges(changes) {
  const res = await rpc('update-file', { id: file.id, sessionId, revn, vern, changes }, cookie);
  revn = res.data.revn;
  if (res.data.vern !== undefined) vern = res.data.vern;
  else {
    const refreshed = (await rpc('get-file', { id: file.id }, cookie)).data;
    revn = refreshed.revn;
    vern = refreshed.vern;
  }
}

// 1. Page 00: Design System & Library Colors
const dsPageId = full.data.pages[0];
const dsChanges = [{ type: 'mod-page', id: dsPageId, name: '00. Design System & Component Library' }];
for (const [k, hex] of Object.entries(SPEC.tokens.COLORS.light)) {
  dsChanges.push({ type: 'add-color', color: { id: crypto.randomUUID(), name: k, path: 'Light', color: hex, opacity: 1 } });
}
for (const [k, hex] of Object.entries(SPEC.tokens.COLORS.dark)) {
  dsChanges.push({ type: 'add-color', color: { id: crypto.randomUUID(), name: k, path: 'Dark', color: hex, opacity: 1 } });
}
const dsPb = buildDesignSystemPageContent(dsPageId);
for (let i = 0; i < [...dsChanges, ...dsPb.changes].length; i += 400) {
  await commitChanges([...dsChanges, ...dsPb.changes].slice(i, i + 400));
}

const allOverlaysById = new Map();
const allScreensById = new Map();
for (const fl of SPEC.flows) {
  for (const ov of fl.overlays) allOverlaysById.set(ov.id, ov);
  for (const sc of fl.screens) allScreensById.set(sc.id, { screen: sc, flow: fl });
}

let totalObjects = dsPb.objCount;
let totalTexts = dsPb.textCount;
let totalFlex = dsPb.flexCount;
let totalWired = 0;
let totalScreens = 0;
let totalOverlays = 0;
const createdPages = [{ key: 'ds', name: '00. Design System & Component Library', id: dsPageId }];

for (const fl of SPEC.flows) {
  const pageId = crypto.randomUUID();
  await commitChanges([{ type: 'add-page', id: pageId, name: fl.pageName }]);
  createdPages.push({ key: fl.id, name: fl.pageName, id: pageId });

  const pb = new PenpotBuilder(pageId);

  // Canvas flow header & connectors as non-frame shapes so Prototype View only lists real screens/overlays
  pb.addRect(ROOT_ID, 'FlowBanner/' + fl.id, 0, 0, 1440, 118, { bg: UI.primary, radius: 16 });
  pb.addText(ROOT_ID, `${fl.pageName} — ${fl.title}`, 28, 22, 1380, { size: 26, weight: 700, color: '#FFFFFF', singleLine: true });
  pb.addText(ROOT_ID, fl.description, 28, 66, 1380, { size: 13, color: '#B8C4FF', singleLine: true });

  const screenY = 160;
  let cursorX = 0;
  let maxScreenH = 1240;
  const screenPositions = [];
  for (const scr of fl.screens) {
    screenPositions.push({ scr, x: cursorX, y: screenY });
    maxScreenH = Math.max(maxScreenH, scr.height + 240);
    cursorX += scr.width + 140;
  }

  for (let idx = 1; idx < screenPositions.length; idx++) {
    const prev = screenPositions[idx - 1];
    const cur = screenPositions[idx];
    const ax = prev.x + prev.scr.width + 20;
    const ay = screenY + 34;
    pb.addRect(ROOT_ID, 'Arrow/' + cur.scr.id, ax, ay, 96, 32, { bg: '#CCFBF1', radius: 999 });
    pb.addText(ROOT_ID, '→ ' + cur.scr.id, ax + 8, ay, 80, { size: 11, weight: 700, mono: true, color: '#00504A', align: 'center', singleLine: true, centerInBoxH: 32 });
  }

  const screenIdsOnPage = new Set(fl.screens.map(s => s.id));
  const neededOverlays = new Set(fl.overlays.map(o => o.id));
  const crossFlowIds = new Set();

  function collectTargets(obj) {
    if (!obj || typeof obj !== 'object') return;
    if (Array.isArray(obj)) { for (const x of obj) collectTargets(x); return; }
    for (const key of ['target', 'rowTarget', 'dayClickTarget', 'newRecordTarget']) {
      const val = obj[key];
      if (typeof val === 'string') {
        if (allOverlaysById.has(val)) neededOverlays.add(val);
        else if (!screenIdsOnPage.has(val) && allScreensById.has(val)) crossFlowIds.add(val);
      }
    }
    for (const v of Object.values(obj)) collectTargets(v);
  }
  collectTargets(fl.screens);
  const hasFreelancer = fl.screens.some(s => s.shell === 'freelancer' || s.shell === 'mobile');
  const hasClient = fl.screens.some(s => s.shell === 'client');
  if (hasFreelancer) {
    neededOverlays.add('OV-MY-TURN');
    neededOverlays.add('OV-AI-MANAGER');
    for (const sec of SPEC.domain.FREELANCER_SIDEBAR.sections) {
      for (const it of sec.items) if (!screenIdsOnPage.has(it.target)) crossFlowIds.add(it.target);
    }
    if (!screenIdsOnPage.has('F5-08')) crossFlowIds.add('F5-08');
  }
  if (hasClient) {
    neededOverlays.add('OV-MY-TURN');
    for (const sec of SPEC.domain.CLIENT_SIDEBAR.sections) {
      for (const it of sec.items) if (!screenIdsOnPage.has(it.target)) crossFlowIds.add(it.target);
    }
    if (!screenIdsOnPage.has('F2-01')) crossFlowIds.add('F2-01');
  }
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const ovId of [...neededOverlays]) {
      const ov = allOverlaysById.get(ovId);
      if (!ov) continue;
      const prevSize = neededOverlays.size + crossFlowIds.size;
      collectTargets(ov);
      if (neededOverlays.size + crossFlowIds.size > prevSize) expanded = true;
    }
  }

  const ovY = screenY + maxScreenH + 100;
  const ovList = Array.from(neededOverlays).map(id => allOverlaysById.get(id)).filter(Boolean);
  const maxOvH = 980;

  // 1) Cross-Flow Handoff cards (lowest z-order)
  if (crossFlowIds.size > 0) {
    const portalY = ovY + maxOvH + 96;
    pb.addRect(ROOT_ID, 'CrossFlowSection', 0, portalY - 48, 560, 36, { bg: '#CCFBF1', radius: 8 });
    pb.addText(ROOT_ID, '다른 Flow 페이지로 이어지는 연결 화면 (Cross-Flow Handoff)', 16, portalY - 48, 528, { size: 13, weight: 700, color: '#00504A', singleLine: true, centerInBoxH: 36 });
    let px = 0;
    for (const targetId of crossFlowIds) {
      const meta = allScreensById.get(targetId);
      if (!meta) continue;
      const card = pb.addBoard('Handoff/' + targetId, px, portalY, 360, 184, { bg: UI.card, border: UI.border, radius: 14, shadow: OVERLAY_SHADOW });
      pb.localFrames.set(targetId, { id: card.id, kind: 'handoff' });
      pb.addBadge(card.id, meta.flow.pageName, px + 22, portalY + 20, 'secondary');
      pb.addCloseIcon(card.id, px + 308, portalY + 16);
      pb.addText(card.id, `${meta.screen.id} · ${meta.screen.title}`, px + 22, portalY + 58, 316, { size: 15, weight: 700, singleLine: true });
      pb.addText(card.id, `경로: ${meta.screen.route} · 상단 페이지 메뉴에서 "${meta.flow.pageName}"으로 이동해 확인하세요.`, px + 22, portalY + 92, 316, { size: 12, color: UI.muted });
      px += 388;
    }
  }

  // 2) Overlays row
  pb.addRect(ROOT_ID, 'OverlaysSection', 0, ovY - 52, 620, 36, { bg: UI.tonal, radius: 8 });
  pb.addText(ROOT_ID, '연결된 모달 · 우측 슬라이드 드로어 · 확인 다이얼로그 · 토스트 오버레이', 16, ovY - 52, 588, { size: 14, weight: 700, color: UI.primary, singleLine: true, centerInBoxH: 36 });
  let ovX = 0;
  for (const ov of ovList) {
    const res = renderOverlayOnPage(pb, ov, ovX, ovY);
    ovX += res.width + 48;
  }
  totalOverlays += fl.overlays.length;

  // 3) Primary Screens LAST in reverse order -> Start Screen is Slide 1 / N!
  for (let idx = screenPositions.length - 1; idx >= 0; idx--) {
    const { scr, x, y } = screenPositions[idx];
    renderScreenOnPage(pb, scr, x, y);
    totalScreens++;
  }

  const wired = pb.finalizeInteractions();
  totalWired += wired;
  totalObjects += pb.objCount;
  totalTexts += pb.textCount;
  totalFlex += pb.flexCount;

  const startEntry = pb.localFrames.get(fl.startScreenId);
  const flowChange = startEntry
    ? [{ type: 'set-flow', pageId, id: crypto.randomUUID(), params: { id: crypto.randomUUID(), name: fl.title, startingFrame: startEntry.id } }]
    : [];
  if (flowChange.length) flowChange[0].params.id = flowChange[0].id;

  const allPageChanges = [...pb.changes, ...flowChange];
  for (let i = 0; i < allPageChanges.length; i += 400) {
    await commitChanges(allPageChanges.slice(i, i + 400));
  }
}

const verified = (await rpc('get-file', { id: file.id }, cookie)).data;
const shareLink = (await rpc('create-share-link', {
  fileId: file.id,
  whoComment: 'all',
  whoInspect: 'all',
  pages: verified.data.pages,
}, cookie)).data;

const summary = {
  penpotUrl: `${PUBLIC_BASE}`,
  shareId: shareLink.id,
  workspaceUrl: `${PUBLIC_BASE}/#/workspace?team-id=${teamId}&file-id=${file.id}&page-id=${createdPages[2].id}`,
  prototypeUrl: `${PUBLIC_BASE}/#/view?file-id=${file.id}&page-id=${createdPages[2].id}&index=0&section=interactions&share-id=${shareLink.id}`,
  teamId,
  projectId: proj.id,
  fileId: file.id,
  verifiedRevn: verified.revn,
  verifiedPages: verified.data.pages.length,
  verifiedColors: Object.keys(verified.data.colors || {}).length,
  totalScreens,
  totalOverlays,
  totalWired,
  totalFlexFrames: totalFlex,
  totalObjects,
  totalTexts,
  pages: createdPages,
};

fs.writeFileSync(STATE_PATH, JSON.stringify(summary, null, 2) + '\n', 'utf8');
fs.writeFileSync('/home/jetlags/penpot/LOGIN.txt', [
  `Penpot URL: ${PUBLIC_BASE}`,
  `Email: ${EMAIL}`,
  `Password: ${PASSWORD}`,
  `Workspace URL: ${summary.workspaceUrl}`,
  `Prototype Share URL (no login): ${summary.prototypeUrl}`,
].join('\n') + '\n', { mode: 0o600 });

console.log(JSON.stringify(summary, null, 2));
