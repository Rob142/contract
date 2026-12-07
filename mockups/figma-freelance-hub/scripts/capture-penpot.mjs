#!/usr/bin/env node
// Fast Playwright visual-inspection capture helper for live Penpot views.
// Usage: node scripts/capture-penpot.mjs <fileId> <shareId> <pageId> <index> <outPath> [clickText]

import { execFileSync } from 'node:child_process';

const [fileId, shareId, pageId, indexStr = '0', outPath, clickText = ''] = process.argv.slice(2);
if (!fileId || !shareId || !pageId || !outPath) {
  console.error('Usage: node scripts/capture-penpot.mjs <fileId> <shareId> <pageId> <index> <outPath> [clickText]');
  process.exit(1);
}

const url = `http://192.168.0.150:9011/#/view?file-id=${fileId}&page-id=${pageId}&index=${indexStr}&section=interactions&share-id=${shareId}`;
const tmpName = `/tmp/cap-${Date.now()}.png`;

const script = `
import { chromium } from "playwright";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 1020 } });
await p.goto(${JSON.stringify(url)}, { waitUntil: "domcontentloaded" });
await p.waitForSelector("svg text", { timeout: 15000 }).catch(() => {});
await p.waitForTimeout(2600);
const clickTarget = ${JSON.stringify(clickText)};
if (clickTarget) {
  const box = await p.evaluate((needle) => {
    const els = Array.from(document.querySelectorAll("svg text")).filter(t => t.textContent && t.textContent.includes(needle));
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.x > 0 && r.y > 0) return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }
    return null;
  }, clickTarget);
  if (box) {
    await p.mouse.click(box.x, box.y);
    await p.waitForTimeout(1200);
  }
}
const stats = await p.evaluate(() => ({
  slide: document.body.innerText.split("\\n").find(l => /\\d+\\s*\\/\\s*\\d+/.test(l)) || "",
  svgTexts: document.querySelectorAll("svg text").length,
}));
await p.screenshot({ path: ${JSON.stringify(tmpName)} });
console.log(JSON.stringify(stats));
await b.close();
`;

const out = execFileSync('docker', ['exec', 'penpot-penpot-exporter-1', 'node', '--input-type=module', '-e', script], { encoding: 'utf8' });
execFileSync('docker', ['cp', `penpot-penpot-exporter-1:${tmpName}`, outPath]);
console.log(out.trim(), '->', outPath);
