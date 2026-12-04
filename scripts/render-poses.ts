// Renders every entry of the preview menu to PNG, plus a contact sheet (sheet.png).
// Usage: npm run render [-- <outDir>]   (default out/poses)
import fs from "node:fs";
import path from "node:path";
import { previewList } from "../media/panel/poses.ts";
import { screenshot } from "./lib/chrome.ts";
import { panelPage, ROOT, writePage } from "./lib/page.ts";

// Chrome writes screenshots relative to its own working folder, so make it absolute.
const out = path.resolve(process.argv[2] || path.join(ROOT, "out", "poses"));
fs.mkdirSync(out, { recursive: true });

// Freeze animations part-way, so the screenshot shows the pose, not frame 0.
const FREEZE = `* { animation-play-state: paused !important; animation-delay: -0.7s !important;
  transition: none !important; }
  html, body { width: 240px; height: 280px; } body { background: #1e1e2e; }`;

const names: string[] = [];
for (const entry of previewList()) {
  const name = entry.mood ? `${entry.state}-${entry.mood}` : entry.state;
  const file = writePage(
    path.join(out, `${name}.html`),
    panelPage(entry, { css: FREEZE }),
  );
  screenshot(file, path.join(out, `${name}.png`), 240, 280, [
    "--virtual-time-budget=1500",
  ]);
  names.push(name);
}

const cells = names
  .map(
    (n) =>
      `<div style="color:#ccc;font:11px sans-serif;text-align:center"><img src="${n}.png" width="240"><br>${n}</div>`,
  )
  .join("\n");
const sheet = writePage(
  path.join(out, "sheet.html"),
  `<html><body style="margin:0;background:#111;display:grid;grid-template-columns:repeat(5,240px);gap:4px">${cells}</body></html>`,
);
screenshot(
  sheet,
  path.join(out, "sheet.png"),
  1220,
  Math.ceil(names.length / 5) * 300,
);
console.log(`wrote ${names.length} poses and ${path.join(out, "sheet.png")}`);
