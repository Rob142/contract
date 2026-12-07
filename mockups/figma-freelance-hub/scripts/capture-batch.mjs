#!/usr/bin/env node
// Fast single-Chromium batch screenshot capturer for live Penpot visual inspection loop.
// Usage: node scripts/capture-batch.mjs <json-specs>
// Spec item: { pageKey, index, outName, clickText?, height? }

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const state = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.penpot-state.json'), 'utf8'));
const jobs = JSON.parse(process.argv[2]);
const outDir = process.env.AUDIT_DIR || '/home/jetlags/.gemini/antigravity-cli/brain/2170c440-06d8-471e-a01d-89883285f0dd/scratch/audit';
fs.mkdirSync(outDir, { recursive: true });

const pageMap = new Map(state.pages.map(p => [p.key, p.id]));
const enriched = jobs.map(j => ({
  ...j,
  url: `http://192.168.0.150:9011/#/view?file-id=${state.fileId}&page-id=${pageMap.get(j.pageKey)}&index=${j.index ?? 0}&section=interactions&share-id=${state.shareId}`,
  tmp: `/tmp/batch-${j.outName}.png`,
}));

const script = `
import { chromium } from "playwright";
const jobs = ${JSON.stringify(enriched)};
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 1080 } });
for (const j of jobs) {
  if (j.height) await p.setViewportSize({ width: 1440, height: j.height });
  else await p.setViewportSize({ width: 1440, height: 1080 });
  await p.goto("about:blank");
  await p.goto(j.url, { waitUntil: "domcontentloaded" });
  await p.waitForSelector("svg text", { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(2200);
  if (j.clickText) {
    const box = await p.evaluate((needle) => {
      const els = Array.from(document.querySelectorAll("svg text")).filter(t => t.textContent && t.textContent.includes(needle));
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.x > 0 && r.y > 0) return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }
      return null;
    }, j.clickText);
    if (box) {
      await p.mouse.click(box.x, box.y);
      await p.waitForTimeout(900);
    }
  }
  await p.screenshot({ path: j.tmp });
  const info = await p.evaluate(() => ({
    texts: document.querySelectorAll("svg text").length,
    slide: document.body.innerText.split("\\n").find(l => /\\d+\\s*\\/\\s*\\d+/.test(l)) || "",
  }));
  console.log(j.outName, JSON.stringify(info));
}
await b.close();
`;

const out = execFileSync('docker', ['exec', 'penpot-penpot-exporter-1', 'node', '--input-type=module', '-e', script], { encoding: 'utf8' });
console.log(out.trim());
for (const j of enriched) {
  execFileSync('docker', ['cp', `penpot-penpot-exporter-1:${j.tmp}`, path.join(outDir, `${j.outName}.png`)]);
}
