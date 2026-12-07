// Renders docs/poses.png for the README: every pose, plus one failure, one denial,
// one broken turn and one finished turn. Usage: npm run readme-image
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { previewList } from "../media/panel/poses.ts";
import { screenshot } from "./lib/chrome.ts";
import { panelPage, ROOT, writePage } from "./lib/page.ts";

const COLUMNS = 8;
const CELL_W = 240;
const CELL_H = 280;
// Shown at this fraction of the panel's size in the image.
const SCALE = 0.6;

const list = previewList();
const pick = (group: string, state: string, mood?: string) =>
  list.find(
    (e) => e.group === group && e.state === state && (!mood || e.mood === mood),
  )!;
const entries = [
  ...list.filter((e) => e.group === "Poses"),
  pick("Tool failed", "terminal"),
  pick("Not allowed", "coding"),
  pick("Turn ended", "idle", "crashed"),
  pick("Turn ended", "idle", "done"),
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ghost-buddy-readme-"));
const FREEZE = `* { animation-play-state: paused !important; animation-delay: -0.7s !important;
  transition: none !important; }
  html, body { width: ${CELL_W}px; height: ${CELL_H}px; } body { background: #1e1e2e; }`;
const images = entries.map((entry, i) => {
  const png = path.join(tmp, `${i}.png`);
  const file = writePage(
    path.join(tmp, `${i}.html`),
    panelPage(entry, { css: FREEZE }),
  );
  screenshot(file, png, CELL_W, CELL_H, ["--virtual-time-budget=1500"]);
  return png;
});

const w = Math.round(CELL_W * SCALE);
const h = Math.round(CELL_H * SCALE);
const rows = Math.ceil(images.length / COLUMNS);
const sheet = writePage(
  path.join(tmp, "sheet.html"),
  `<html><body style="margin:0;background:#1e1e2e;display:grid;grid-template-columns:repeat(${COLUMNS},${w}px)">
  ${images.map((p) => `<img src="file://${p}" width="${w}" height="${h}">`).join("")}</body></html>`,
);
const out = path.join(ROOT, "docs", "poses.png");
fs.mkdirSync(path.dirname(out), { recursive: true });
screenshot(sheet, out, COLUMNS * w, rows * h);
console.log(`wrote ${entries.length} poses to ${out}`);
