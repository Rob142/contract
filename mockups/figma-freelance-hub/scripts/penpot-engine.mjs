// Penpot Flex Auto-Layout Component Engine (Apple / Notion / Linear Stitch quality)
// Enforces:
// - Real Penpot CSS Flex Auto-Layout frames (`layout: 'flex'`) on every button, badge, input, card, header, sidebar, overlay
// - Chromium-calibrated `dominant-baseline="ideographic"` centering (0px vertical drift)
// - Stitch design tokens (#F9F9FF, #FFFFFF, 1px #E4E7F2 / #D8DCE8, #00288E, #006A63, #141B2B, #5B6478)
// - Crisp geometric vector icons (no blurry dots)

import crypto from 'node:crypto';
import { SPEC } from '../spec/index.mjs';

export const ROOT_ID = '00000000-0000-0000-0000-000000000000';
export const C = SPEC.tokens.COLORS.light;

export const UI = {
  bg: '#F9F9FF',
  card: '#FFFFFF',
  border: '#E4E7F2',
  btnBorder: '#D8DCE8',
  divider: '#ECEEF6',
  tonal: '#F3F5FC',
  tonalStrong: '#E9EDFF',
  ink: '#141B2B',
  muted: '#5B6478',
  subtle: '#848C9E',
  primary: '#00288E',
  primaryHover: '#1E40AF',
  secondary: '#006A63',
  success: '#0F766E',
  warning: '#B45309',
  error: '#BA1A1A',
};

export const CARD_SHADOW = [{
  id: crypto.randomUUID(),
  style: 'drop-shadow',
  color: { color: '#141B2B', opacity: 0.035 },
  offsetX: 0,
  offsetY: 1,
  blur: 4,
  spread: 0,
  hidden: false,
}];

export const OVERLAY_SHADOW = [{
  id: crypto.randomUUID(),
  style: 'drop-shadow',
  color: { color: '#141B2B', opacity: 0.14 },
  offsetX: 0,
  offsetY: 12,
  blur: 32,
  spread: -4,
  hidden: false,
}];

export const FAB_SHADOW = [{
  id: crypto.randomUUID(),
  style: 'drop-shadow',
  color: { color: '#00288E', opacity: 0.28 },
  offsetX: 0,
  offsetY: 6,
  blur: 16,
  spread: 0,
  hidden: false,
}];

// Exact Chromium-measured SVG glyph box heights for Noto Sans KR and JetBrains Mono
const GLYPH_H_SANS = { 10: 15, 11: 16, 12: 17, 13: 19, 14: 20, 15: 21, 16: 24, 18: 26, 20: 29, 22: 32, 24: 35, 28: 40, 30: 44 };
const GLYPH_H_MONO = { 10: 13, 11: 14, 12: 16, 13: 17, 14: 18, 15: 20, 16: 21, 18: 23, 20: 26, 22: 29, 24: 31, 28: 37, 30: 40 };

export function glyphHeight(size, mono = false) {
  const tbl = mono ? GLYPH_H_MONO : GLYPH_H_SANS;
  if (tbl[size]) return tbl[size];
  return Math.round(size * (mono ? 1.32 : 1.45));
}

export function toneColors(tone) {
  switch (tone) {
    case 'success': return { bg: '#CCFBF1', fg: '#0F766E', border: '#99F6E4', dot: '#0F766E' };
    case 'warning': return { bg: '#FEF3C7', fg: '#B45309', border: '#FDE68A', dot: '#B45309' };
    case 'error': return { bg: '#FEE2E2', fg: '#B91C1C', border: '#FECACA', dot: '#BA1A1A' };
    case 'primary': return { bg: '#E8EDFF', fg: '#00288E', border: '#C7D4FF', dot: '#00288E' };
    case 'secondary': return { bg: '#CCFBF1', fg: '#00504A', border: '#99EFE5', dot: '#006A63' };
    case 'info': return { bg: '#EBF0FF', fg: '#1E40AF', border: '#D0DCFF', dot: '#1E40AF' };
    default: return { bg: '#EEF1F8', fg: '#5B6478', border: '#E2E5F0', dot: '#848C9E' };
  }
}

export function geom(x, y, w, h) {
  const ww = Math.max(1, Math.round(w));
  const hh = Math.max(1, Math.round(h));
  const xx = Math.round(x);
  const yy = Math.round(y);
  return {
    x: xx, y: yy, width: ww, height: hh, rotation: 0,
    selrect: { x: xx, y: yy, width: ww, height: hh, x1: xx, y1: yy, x2: xx + ww, y2: yy + hh },
    points: [{ x: xx, y: yy }, { x: xx + ww, y: yy }, { x: xx + ww, y: yy + hh }, { x: xx, y: yy + hh }],
    transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    transformInverse: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
  };
}

export function updateGeom(obj, x, y, w, h) {
  Object.assign(obj, geom(x, y, w, h));
}

// Chromium-calibrated character width estimation (verified against Noto Sans KR + JetBrains Mono)
export function charWidth(ch, size, mono) {
  if (mono) return size * 0.60;
  const code = ch.charCodeAt(0);
  if (ch === ' ') return size * 0.27;
  if ((code >= 0x1100 && code <= 0x11ff) || (code >= 0x3000 && code <= 0x9fff) || (code >= 0xac00 && code <= 0xd7af)) {
    return size * 0.915;
  }
  if (/[ilI1.,:;|!'·]/.test(ch)) return size * 0.30;
  if (/[MW@#%&✦×▾‹›+→]/.test(ch)) return size * 0.72;
  if (/[0-9]/.test(ch)) return size * 0.56;
  return size * 0.54;
}

export function measureLineWidth(line, size, mono = false) {
  let w = 0;
  for (const ch of String(line || '')) w += charWidth(ch, size, mono);
  return Math.max(4, Math.round(w));
}

export function wrapTextLines(text, maxWidth, size, mono = false) {
  const safeMax = Math.max(size * 2, maxWidth);
  const out = [];
  for (const rawPara of String(text ?? '').split('\n')) {
    if (!rawPara) { out.push(''); continue; }
    let cur = '';
    let curW = 0;
    for (const ch of rawPara) {
      const cw = charWidth(ch, size, mono);
      if (cur && curW + cw > safeMax) {
        out.push(cur.trimEnd());
        cur = ch === ' ' ? '' : ch;
        curW = ch === ' ' ? 0 : cw;
      } else {
        cur += ch;
        curW += cw;
      }
    }
    if (cur) out.push(cur);
  }
  return out.length ? out : [''];
}

function makeTextContent(text, opts = {}) {
  const isMono = !!opts.mono;
  const weight = String(opts.weight || 400);
  const size = String(opts.size || 13);
  const color = opts.color || UI.ink;
  const align = opts.align || 'left';
  return {
    type: 'root',
    verticalAlign: 'top',
    children: [{
      type: 'paragraph-set',
      children: [{
        type: 'paragraph',
        textAlign: align,
        children: [{
          text: String(text ?? ''),
          fontFamily: isMono ? 'JetBrains Mono' : 'Noto Sans KR',
          fontId: isMono ? 'gfont-jetbrains-mono' : 'gfont-noto-sans-kr',
          fontVariantId: weight === '400' ? 'regular' : weight,
          fontWeight: weight,
          fontStyle: 'normal',
          fontSize: size,
          lineHeight: opts.lineHeight ? String(opts.lineHeight) : '1.5',
          letterSpacing: '0',
          fills: [{ fillColor: color, fillOpacity: 1 }],
        }],
      }],
    }],
  };
}

export class PenpotBuilder {
  constructor(pageId) {
    this.pageId = pageId;
    this.changes = [];
    this.pendingInteractions = [];
    this.localFrames = new Map();
    this.objCount = 0;
    this.textCount = 0;
    this.flexCount = 0;
  }

  // Real Penpot CSS Flex Auto-Layout frame
  addFlexFrame(name, x, y, w, h, opts = {}) {
    const id = crypto.randomUUID();
    const parentId = opts.parentId || ROOT_ID;
    const frameId = opts.frameId || parentId;
    const r = opts.radius ?? 0;
    const p1 = opts.pt ?? opts.py ?? opts.p ?? 0;
    const p2 = opts.pr ?? opts.px ?? opts.p ?? 0;
    const p3 = opts.pb ?? opts.py ?? opts.p ?? 0;
    const p4 = opts.pl ?? opts.px ?? opts.p ?? 0;
    const obj = {
      id,
      name,
      type: 'frame',
      parentId,
      frameId,
      ...geom(x, y, w, h),
      layout: 'flex',
      layoutFlexDir: opts.dir === 'row' ? 'row' : 'column',
      layoutAlignItems: opts.align || 'start',
      layoutJustifyContent: opts.justify || 'start',
      layoutWrapType: opts.wrap ? 'wrap' : 'nowrap',
      layoutPaddingType: 'multiple',
      layoutPadding: { p1, p2, p3, p4 },
      layoutGapType: 'simple',
      layoutGap: { rowGap: opts.rowGap ?? opts.gap ?? 0, columnGap: opts.colGap ?? opts.gap ?? 0 },
      fills: opts.bg ? [{ fillColor: opts.bg, fillOpacity: opts.bgOpacity ?? 1 }] : [],
      strokes: opts.border ? [{ strokeColor: opts.border, strokeWidth: opts.strokeWidth ?? 1, strokeOpacity: 1, strokeStyle: 'solid', strokeAlignment: 'inner' }] : [],
      r1: opts.r1 ?? r,
      r2: opts.r2 ?? r,
      r3: opts.r3 ?? r,
      r4: opts.r4 ?? r,
      ...(opts.shadow ? { shadow: opts.shadow } : {}),
      ...(opts.hSizing ? { layoutItemHSizing: opts.hSizing } : {}),
      ...(opts.vSizing ? { layoutItemVSizing: opts.vSizing } : {}),
      ...(parentId !== ROOT_ID ? { hideInViewer: true } : {}),
      shapes: [],
    };
    if (opts.interaction) this.registerInteraction(obj, opts.interaction);
    this.changes.push({ type: 'add-obj', id, pageId: this.pageId, frameId, parentId, obj });
    this.objCount++;
    this.flexCount++;
    return obj;
  }

  // Standard top-level board frame (for Page screens & overlays)
  addBoard(name, x, y, w, h, opts = {}) {
    const id = crypto.randomUUID();
    const r = opts.radius ?? 0;
    const obj = {
      id,
      name,
      type: 'frame',
      parentId: ROOT_ID,
      frameId: ROOT_ID,
      ...geom(x, y, w, h),
      fills: opts.bg ? [{ fillColor: opts.bg, fillOpacity: opts.bgOpacity ?? 1 }] : [],
      strokes: opts.border ? [{ strokeColor: opts.border, strokeWidth: 1, strokeOpacity: 1, strokeStyle: 'solid', strokeAlignment: 'inner' }] : [],
      r1: opts.r1 ?? r, r2: opts.r2 ?? r, r3: opts.r3 ?? r, r4: opts.r4 ?? r,
      ...(opts.shadow ? { shadow: opts.shadow } : {}),
      shapes: [],
    };
    this.changes.push({ type: 'add-obj', id, pageId: this.pageId, frameId: ROOT_ID, parentId: ROOT_ID, obj });
    this.objCount++;
    return obj;
  }

  addRect(parentId, name, x, y, w, h, opts = {}) {
    const id = crypto.randomUUID();
    const r = opts.radius ?? 0;
    const obj = {
      id, name, type: 'rect', parentId, frameId: parentId,
      ...geom(x, y, w, h),
      fills: opts.bg ? [{ fillColor: opts.bg, fillOpacity: opts.bgOpacity ?? 1 }] : [],
      strokes: opts.border ? [{ strokeColor: opts.border, strokeWidth: opts.strokeWidth ?? 1, strokeOpacity: 1, strokeStyle: 'solid', strokeAlignment: 'inner' }] : [],
      r1: opts.r1 ?? r, r2: opts.r2 ?? r, r3: opts.r3 ?? r, r4: opts.r4 ?? r,
      ...(opts.shadow ? { shadow: opts.shadow } : {}),
    };
    if (opts.interaction) this.registerInteraction(obj, opts.interaction);
    this.changes.push({ type: 'add-obj', id, pageId: this.pageId, frameId: parentId, parentId, obj });
    this.objCount++;
    return obj;
  }

  addCircle(parentId, name, x, y, d, opts = {}) {
    const id = crypto.randomUUID();
    const obj = {
      id, name, type: 'circle', parentId, frameId: parentId,
      ...geom(x, y, d, d),
      fills: opts.bg ? [{ fillColor: opts.bg, fillOpacity: opts.bgOpacity ?? 1 }] : [],
      strokes: opts.border ? [{ strokeColor: opts.border, strokeWidth: opts.strokeWidth ?? 1.5, strokeOpacity: 1, strokeStyle: 'solid', strokeAlignment: 'inner' }] : [],
      ...(opts.shadow ? { shadow: opts.shadow } : {}),
    };
    if (opts.interaction) this.registerInteraction(obj, opts.interaction);
    this.changes.push({ type: 'add-obj', id, pageId: this.pageId, frameId: parentId, parentId, obj });
    this.objCount++;
    return obj;
  }

  // Exact Chromium-calibrated text (supports dead-center inside any Flex container height `centerInBoxH`)
  addText(parentId, text, x, y, w, opts = {}) {
    const size = Number(opts.size || 13);
    const mono = !!opts.mono;
    const weight = String(opts.weight || 400);
    const color = opts.color || UI.ink;
    const align = opts.align || 'left';
    const gH = glyphHeight(size, mono);
    const lhPx = Math.round(size * Number(opts.lineHeight || 1.5));
    const lines = opts.singleLine ? [String(text ?? '')] : wrapTextLines(text, w, size, mono);
    const boxH = opts.centerInBoxH ? gH : Math.max(lhPx * lines.length, gH);
    const topY = opts.centerInBoxH ? Math.round(y + (opts.centerInBoxH - gH) / 2) : Math.round(y);

    // Optical ideographic baseline: calibrated in Chromium (`y + gH` = exact textBottom; -0.5px optical balance for Hangul)
    const positionData = lines.map((line, idx) => {
      const lw = Math.min(w, measureLineWidth(line, size, mono));
      let lx = x;
      if (align === 'center') lx = x + Math.max(0, Math.round((w - lw) / 2));
      else if (align === 'right') lx = x + Math.max(0, Math.round(w - lw));
      const baseY = opts.centerInBoxH
        ? Math.round(y + (opts.centerInBoxH + gH) / 2 - 1)
        : Math.round(topY + gH + idx * lhPx);
      return {
        x: Math.round(lx),
        y: baseY,
        width: lw,
        height: gH,
        text: line || ' ',
        fontFamily: mono ? 'JetBrains Mono' : 'Noto Sans KR',
        fontSize: String(size),
        fontWeight: weight,
        fontStyle: 'normal',
        fills: [{ fillColor: color, fillOpacity: 1 }],
        direction: 'ltr',
      };
    });

    const id = crypto.randomUUID();
    const obj = {
      id,
      name: opts.name || String(text).slice(0, 28),
      type: 'text',
      parentId,
      frameId: parentId,
      ...geom(x, topY, w, boxH),
      growType: opts.singleLine ? 'auto-width' : 'auto-height',
      layoutItemHSizing: opts.singleLine ? 'auto' : 'fill',
      layoutItemVSizing: 'auto',
      positionData,
      content: makeTextContent(text, opts),
    };
    if (opts.interaction) this.registerInteraction(obj, opts.interaction);
    this.changes.push({ type: 'add-obj', id, pageId: this.pageId, frameId: parentId, parentId, obj });
    this.objCount++;
    this.textCount++;
    return { obj, height: boxH, lines: lines.length };
  }

  // Crisp minimal geometric icons (16x16 grid, clean 1.5px stroke, Apple/Linear style)
  addIcon(parentId, kind, x, y, color = UI.muted) {
    const s = 16;
    if (kind === 'dashboard') {
      this.addRect(parentId, 'Ic1', x + 1, y + 1, 6, 6, { border: color, strokeWidth: 1.5, radius: 1.5 });
      this.addRect(parentId, 'Ic2', x + 9, y + 1, 6, 6, { border: color, strokeWidth: 1.5, radius: 1.5 });
      this.addRect(parentId, 'Ic3', x + 1, y + 9, 6, 6, { border: color, strokeWidth: 1.5, radius: 1.5 });
      this.addRect(parentId, 'Ic4', x + 9, y + 9, 6, 6, { border: color, strokeWidth: 1.5, radius: 1.5 });
    } else if (kind === 'contract' || kind === 'invoice') {
      this.addRect(parentId, 'Doc', x + 2, y + 1, 12, 14, { border: color, strokeWidth: 1.5, radius: 2 });
      this.addRect(parentId, 'L1', x + 5, y + 5, 6, 1.5, { bg: color, radius: 1 });
      this.addRect(parentId, 'L2', x + 5, y + 8, 6, 1.5, { bg: color, radius: 1 });
      this.addRect(parentId, 'L3', x + 5, y + 11, 4, 1.5, { bg: color, radius: 1 });
    } else if (kind === 'project') {
      this.addRect(parentId, 'Tab', x + 1, y + 2, 6, 3, { bg: color, radius: 1 });
      this.addRect(parentId, 'Fld', x + 1, y + 4, 14, 10, { border: color, strokeWidth: 1.5, radius: 2 });
    } else if (kind === 'portfolio' || kind === 'verified') {
      this.addCircle(parentId, 'Ver', x + 1, y + 1, 14, { border: color, strokeWidth: 1.5 });
      this.addText(parentId, '✓', x + 1, y + 1, 14, { size: 10, weight: 700, color, align: 'center', singleLine: true, centerInBoxH: 14 });
    } else if (kind === 'inbox') {
      this.addRect(parentId, 'Box', x + 1, y + 2, 14, 12, { border: color, strokeWidth: 1.5, radius: 2.5 });
      this.addRect(parentId, 'Tray', x + 1, y + 9, 14, 1.5, { bg: color });
    } else if (kind === 'settings') {
      this.addCircle(parentId, 'Out', x + 2, y + 2, 12, { border: color, strokeWidth: 1.5 });
      this.addCircle(parentId, 'In', x + 6, y + 6, 4, { bg: color });
    } else if (kind === 'search') {
      this.addCircle(parentId, 'Lens', x + 2, y + 2, 10, { border: color, strokeWidth: 1.5 });
      this.addRect(parentId, 'Hnd', x + 10, y + 11, 5, 2, { bg: color, radius: 1 });
    } else if (kind === 'clock') {
      this.addCircle(parentId, 'Clk', x + 1, y + 1, 14, { border: color, strokeWidth: 1.5 });
      this.addRect(parentId, 'H1', x + 7, y + 4, 1.5, 5, { bg: color });
      this.addRect(parentId, 'H2', x + 7, y + 8, 4, 1.5, { bg: color });
    } else if (kind === 'wallet') {
      this.addRect(parentId, 'Wlt', x + 1, y + 3, 14, 10, { border: color, strokeWidth: 1.5, radius: 2.5 });
      this.addCircle(parentId, 'Btn', x + 10, y + 7, 2.5, { bg: color });
    } else if (kind === 'calendar') {
      this.addRect(parentId, 'Cal', x + 1, y + 2, 14, 12, { border: color, strokeWidth: 1.5, radius: 2 });
      this.addRect(parentId, 'Bar', x + 1, y + 5, 14, 1.5, { bg: color });
    } else {
      this.addCircle(parentId, 'Dot', x + 4, y + 4, 8, { border: color, strokeWidth: 1.5 });
    }
    return s;
  }

  // Canonical Flex Button: height 36px, padding 8px 14px, radius 10px, border 1px #D8DCE8, font 13px 600, dead-center!
  addButton(parentId, label, x, y, variant = 'secondary', interaction = null, opts = {}) {
    let bg = UI.card;
    let fg = UI.ink;
    let border = UI.btnBorder;
    if (variant === 'primary') { bg = UI.primary; fg = '#FFFFFF'; border = null; }
    else if (variant === 'destructive') { bg = '#FEE2E2'; fg = '#B91C1C'; border = '#FECACA'; }
    else if (variant === 'ghost') { bg = UI.tonal; fg = UI.primary; border = null; }
    const size = opts.size || 13;
    const h = opts.height || 36;
    const px = opts.px || 14;
    const tw = measureLineWidth(label, size, false);
    const w = opts.width || Math.min(340, Math.max(74, tw + px * 2));
    const btn = this.addFlexFrame('Btn/' + label, x, y, w, h, {
      parentId, frameId: parentId,
      dir: 'row', align: 'center', justify: 'center',
      py: 8, px, gap: 6,
      bg, border, radius: 10,
      interaction,
    });
    this.addText(btn.id, label, x + px, y, w - px * 2, {
      size, weight: 600, color: fg, align: 'center',
      singleLine: true, centerInBoxH: h, interaction,
    });
    return { frame: btn, width: w, height: h };
  }

  // Canonical Flex Badge: height 24px, padding 4px 10px, radius 6px, font 11px 600, dead-center!
  addBadge(parentId, text, x, y, tone = 'neutral', opts = {}) {
    const tc = toneColors(tone);
    const h = opts.height || 24;
    const px = 10;
    const tw = measureLineWidth(text, 11, false);
    const w = Math.min(340, Math.max(46, tw + px * 2));
    const b = this.addFlexFrame('Badge/' + text, x, y, w, h, {
      parentId, frameId: parentId,
      dir: 'row', align: 'center', justify: 'center',
      py: 4, px,
      bg: tc.bg,
      border: opts.bordered ? tc.border : null,
      radius: opts.pill ? 999 : 6,
    });
    this.addText(b.id, text, x + px, y, w - px * 2, {
      size: 11, weight: 600, color: tc.fg, align: 'center',
      singleLine: true, centerInBoxH: h,
    });
    return { frame: b, width: w, height: h };
  }

  // Canonical Flex Input: label (12px #5B6478 600) + input box (height 38px, 1px #D8DCE8, radius 10px, dead-center text)
  addInput(parentId, label, value, placeholder, x, y, w, opts = {}) {
    const h = 38;
    const box = this.addFlexFrame('Field/' + label, x, y, w, 62, {
      parentId, frameId: parentId, dir: 'column', gap: 6,
    });
    this.addText(box.id, label, x, y, w, { size: 12, weight: 600, color: UI.muted, singleLine: true });
    const inp = this.addFlexFrame('Input/' + label, x, y + 22, w, h, {
      parentId: box.id, frameId: box.id,
      dir: 'row', align: 'center', justify: 'start',
      px: 12, bg: opts.tonal ? UI.tonal : UI.card, border: UI.btnBorder, radius: 10,
    });
    const txt = value || placeholder || '';
    const isMono = /원|202[0-9]\.|INV-|sk-|http/.test(String(txt));
    this.addText(inp.id, txt, x + 12, y + 22, w - 24, {
      size: 13, weight: 400, mono: isMono, color: value ? UI.ink : UI.subtle,
      singleLine: true, centerInBoxH: h,
    });
    return { frame: box, height: 62 };
  }

  // Canonical Card: #FFFFFF, 1px #E4E7F2, radius 14px, padding 22px, soft shadow
  addCard(parentId, name, x, y, w, h, opts = {}) {
    return this.addFlexFrame(name, x, y, w, h, {
      parentId, frameId: parentId,
      dir: opts.dir || 'column',
      p: opts.p ?? 22,
      gap: opts.gap ?? 14,
      bg: opts.bg || UI.card,
      border: opts.border || UI.border,
      radius: opts.radius ?? 14,
      shadow: opts.noShadow ? null : CARD_SHADOW,
      interaction: opts.interaction,
    });
  }

  // Quiet single `×` icon close button (32x32, dead-centered `×`, never duplicate '닫기' text)
  addCloseIcon(parentId, x, y) {
    const inter = { action: 'close' };
    const btn = this.addFlexFrame('Btn/CloseX', x, y, 32, 32, {
      parentId, frameId: parentId,
      dir: 'row', align: 'center', justify: 'center',
      bg: UI.tonal, radius: 8, interaction: inter,
    });
    this.addText(btn.id, '×', x, y, 32, {
      size: 18, weight: 500, color: UI.muted, align: 'center',
      singleLine: true, centerInBoxH: 32, interaction: inter,
    });
    return btn;
  }

  addProgressBar(parentId, x, y, w, pct, color = UI.primary) {
    const track = this.addFlexFrame('ProgTrack', x, y, w, 6, {
      parentId, frameId: parentId, dir: 'row', align: 'center', bg: '#E7ECF8', radius: 999,
    });
    const fw = Math.max(10, Math.round((w * Math.min(100, Math.max(0, pct))) / 100));
    this.addRect(track.id, 'ProgFill', x, y, fw, 6, { bg: color, radius: 999 });
  }

  // Stitch-grade 240px Sidebar (Cobalt logo + crisp icons + bottom Settings & Profile)
  addSidebar(boardId, ox, oy, height, shell, activeNav) {
    const isClient = shell === 'client';
    const nav = isClient ? SPEC.domain.CLIENT_SIDEBAR : SPEC.domain.FREELANCER_SIDEBAR;
    const side = this.addFlexFrame('Sidebar', ox, oy, 240, height, {
      parentId: boardId, frameId: boardId,
      dir: 'column', bg: UI.card,
    });
    const div = this.addRect(boardId, 'SidebarDivider', ox + 239, oy, 1, height, { bg: UI.border });

    // Brand block
    const logo = this.addFlexFrame('Logo', ox + 20, oy + 20, 34, 34, {
      parentId: side.id, frameId: side.id,
      dir: 'row', align: 'center', justify: 'center', bg: UI.primary, radius: 10,
    });
    this.addText(logo.id, 'F', ox + 20, oy + 20, 34, {
      size: 16, weight: 700, color: '#FFFFFF', align: 'center', singleLine: true, centerInBoxH: 34,
    });
    this.addText(side.id, 'Freelance Hub', ox + 64, oy + 19, 134, { size: 14, weight: 700, color: UI.ink, singleLine: true });
    this.addText(side.id, isClient ? '클라이언트 공간' : '나만의 AI 매니저', ox + 64, oy + 38, 134, { size: 11, color: UI.subtle, singleLine: true });
    this.addText(side.id, '‹', ox + 208, oy + 24, 18, { size: 16, color: UI.subtle, align: 'center', singleLine: true });

    const iconMap = {
      'nav-dashboard': 'dashboard', 'nav-contracts': 'contract', 'nav-projects': 'project',
      'nav-invoices': 'invoice', 'nav-portfolio': 'portfolio', 'nav-requests': 'inbox', 'nav-settings': 'settings',
      'cnav-experts': 'search', 'cnav-inquiries': 'inbox', 'cnav-projects': 'project',
      'cnav-team': 'settings', 'cnav-spaces': 'dashboard', 'cnav-settings': 'settings',
    };

    let sy = oy + 82;
    for (const sec of nav.sections) {
      if (sec.heading === '설정') continue; // Settings docked cleanly at bottom like stitch-13
      const visibleItems = sec.items.filter(it => it.id !== 'cnav-settings' && it.id !== 'nav-settings');
      if (!visibleItems.length) continue;
      this.addText(side.id, sec.heading, ox + 22, sy, 196, { size: 11, weight: 600, color: UI.subtle, singleLine: true });
      sy += 24;
      for (const item of visibleItems) {
        const active = activeNav === item.id;
        const inter = { action: 'navigate', target: item.target };
        const row = this.addFlexFrame('Nav/' + item.label, ox + 14, sy, 212, 38, {
          parentId: side.id, frameId: side.id,
          dir: 'row', align: 'center', px: 12, gap: 10,
          bg: active ? '#EEF2FF' : null, radius: 10, interaction: inter,
        });
        this.addIcon(row.id, iconMap[item.id] || 'project', ox + 26, sy + 11, active ? UI.primary : UI.muted);
        this.addText(row.id, item.label, ox + 50, sy, 132, {
          size: 13, weight: active ? 700 : 500, color: active ? UI.primary : UI.ink,
          singleLine: true, centerInBoxH: 38, interaction: inter,
        });
        if (item.badge) {
          const b = this.addFlexFrame('NavBadge', ox + 190, sy + 9, 24, 20, {
            parentId: row.id, frameId: row.id, dir: 'row', align: 'center', justify: 'center', bg: '#E3E9FF', radius: 999,
          });
          this.addText(b.id, item.badge, ox + 190, sy + 9, 24, { size: 11, weight: 700, color: UI.primary, align: 'center', singleLine: true, centerInBoxH: 20 });
        }
        sy += 42;
      }
      sy += 16;
    }

    return { side, div, isClient };
  }

  // Dock Settings + User Profile cleanly at bottom once final board height is known
  addSidebarFooter(sideId, ox, oy, finalH, isClient, activeNav) {
    const footTop = oy + finalH - 122;
    this.addRect(sideId, 'SideFootDiv', ox + 16, footTop, 208, 1, { bg: UI.divider });
    const setActive = activeNav === 'nav-settings' || activeNav === 'cnav-settings';
    const setInter = { action: 'navigate', target: 'F1-04' };
    const setRow = this.addFlexFrame('Nav/Settings', ox + 14, footTop + 12, 212, 36, {
      parentId: sideId, frameId: sideId, dir: 'row', align: 'center', px: 12, gap: 10,
      bg: setActive ? '#EEF2FF' : null, radius: 10, interaction: setInter,
    });
    this.addIcon(setRow.id, 'settings', ox + 26, footTop + 22, setActive ? UI.primary : UI.muted);
    this.addText(setRow.id, '내 정보와 설정', ox + 50, footTop + 12, 146, {
      size: 13, weight: setActive ? 700 : 500, color: setActive ? UI.primary : UI.ink,
      singleLine: true, centerInBoxH: 36, interaction: setInter,
    });

    const profY = footTop + 58;
    const av = this.addFlexFrame('ProfileAv', ox + 22, profY + 4, 34, 34, {
      parentId: sideId, frameId: sideId, dir: 'row', align: 'center', justify: 'center', bg: '#E8EDFF', radius: 999,
    });
    this.addText(av.id, isClient ? '정' : '서', ox + 22, profY + 4, 34, {
      size: 13, weight: 700, color: UI.primary, align: 'center', singleLine: true, centerInBoxH: 34,
    });
    this.addText(sideId, isClient ? '정다현 대표' : '김서연', ox + 66, profY + 3, 140, { size: 13, weight: 600, color: UI.ink, singleLine: true });
    this.addText(sideId, isClient ? '모드 스튜디오' : '브랜드 · UI 디자이너', ox + 66, profY + 21, 150, { size: 11, color: UI.subtle, singleLine: true });
  }

  // Canonical Common Header (Workspace Switcher + Freelancer↔Client Switcher + My Turn 3 + User Menu)
  addTopHeader(boardId, mainX, oy, mainW, isClient) {
    const bar = this.addFlexFrame('TopHeader', mainX, oy, mainW, 60, {
      parentId: boardId, frameId: boardId,
      dir: 'row', align: 'center', justify: 'space-between', px: 32, bg: UI.card,
    });
    this.addRect(boardId, 'TopHeaderDiv', mainX, oy + 59, mainW, 1, { bg: UI.border });

    const wsBtn = this.addButton(bar.id, isClient ? '모드 스튜디오 ▾' : '김서연 스튜디오 ▾', mainX + 32, oy + 12, 'secondary', { action: 'navigate', target: isClient ? 'F5-05' : 'F2-01' });
    this.addButton(bar.id, isClient ? '프리랜서 화면으로 전환' : '클라이언트 화면으로 전환', mainX + 32 + wsBtn.width + 10, oy + 12, 'ghost', { action: 'navigate', target: isClient ? 'F2-01' : 'F5-08' });

    const myTurnX = mainX + mainW - 32 - 96 - 12 - 108;
    this.addButton(bar.id, '내 차례 ' + SPEC.meta.myTurnCount, myTurnX, oy + 12, 'secondary', { action: 'overlay', target: 'OV-MY-TURN' }, { width: 108 });

    const uX = mainX + mainW - 32 - 96;
    const uInter = { action: 'navigate', target: 'F1-04' };
    const uPill = this.addFlexFrame('UserMenu', uX, oy + 12, 96, 36, {
      parentId: bar.id, frameId: bar.id, dir: 'row', align: 'center', justify: 'center', gap: 6, radius: 10, interaction: uInter,
    });
    const uAv = this.addFlexFrame('UAv', uX + 2, oy + 16, 28, 28, {
      parentId: uPill.id, frameId: uPill.id, dir: 'row', align: 'center', justify: 'center', bg: '#E8EDFF', radius: 999, interaction: uInter,
    });
    this.addText(uAv.id, isClient ? '정' : '서', uX + 2, oy + 16, 28, { size: 11, weight: 700, color: UI.primary, align: 'center', singleLine: true, centerInBoxH: 28, interaction: uInter });
    this.addText(uPill.id, isClient ? '정다현 ▾' : '김서연 ▾', uX + 36, oy + 12, 60, { size: 13, weight: 600, color: UI.ink, singleLine: true, centerInBoxH: 36, interaction: uInter });
    return bar;
  }

  // Quiet bottom-right circular AI Manager FAB (matches stitch-13 exact circle)
  addAiFab(boardId, rightEdgeX, bottomEdgeY) {
    const inter = { action: 'overlay', target: 'OV-AI-MANAGER' };
    const fx = rightEdgeX - 76;
    const fy = bottomEdgeY - 76;
    const fab = this.addFlexFrame('AiManagerFab', fx, fy, 52, 52, {
      parentId: boardId, frameId: boardId, dir: 'row', align: 'center', justify: 'center',
      bg: UI.primary, radius: 999, shadow: FAB_SHADOW, interaction: inter,
    });
    this.addText(fab.id, '✦', fx, fy, 52, { size: 22, weight: 700, color: '#FFFFFF', align: 'center', singleLine: true, centerInBoxH: 52, interaction: inter });
    return fab;
  }

  registerInteraction(obj, interaction) {
    if (!interaction || (!interaction.target && interaction.action !== 'close')) return;
    this.pendingInteractions.push({ obj, action: interaction.action || 'navigate', targetId: interaction.target || null });
  }

  finalizeInteractions() {
    let wired = 0;
    for (const item of this.pendingInteractions) {
      if (item.action === 'close') {
        item.obj.interactions = [{ eventType: 'click', actionType: 'close-overlay', destination: null }];
        wired++;
        continue;
      }
      const target = this.localFrames.get(item.targetId);
      if (!target) continue;
      const isOv = item.action === 'overlay' || item.action === 'toast' || target.kind !== 'screen';
      if (isOv) {
        const pos = target.kind === 'drawer' ? 'top-right' : target.kind === 'floatingChat' ? 'bottom-right' : target.kind === 'toast' ? 'bottom-center' : 'center';
        item.obj.interactions = [{
          eventType: 'click',
          actionType: 'open-overlay',
          destination: target.id,
          overlayPosType: pos,
          overlayPosition: { x: 0, y: 0 },
          closeClickOutside: true,
          backgroundOverlay: target.kind !== 'toast' && target.kind !== 'popover',
        }];
      } else {
        item.obj.interactions = [{
          eventType: 'click',
          actionType: 'navigate',
          destination: target.id,
          preserveScroll: false,
        }];
      }
      wired++;
    }
    return wired;
  }
}
