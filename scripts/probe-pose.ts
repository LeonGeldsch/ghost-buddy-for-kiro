// Prints the computed transforms of the face, gaze, highlights and body for one
// pose, to check how far the ghost turns. Usage: npm run probe -- <pose> [mood]
import os from "node:os";
import path from "node:path";
import { MOODS, POSES } from "../media/panel/poses.ts";
import { dumpDom } from "./lib/chrome.ts";
import { panelPage, writePage } from "./lib/page.ts";

const [pose = "terminal", mood] = process.argv.slice(2);
if (!POSES[pose] || (mood && !MOODS[mood])) {
  console.error(
    `Unknown pose or mood. Poses: ${Object.keys(POSES).join(", ")}. Moods: ${Object.keys(MOODS).join(", ")}.`,
  );
  process.exit(1);
}

const html = panelPage(
  { state: pose, mood },
  {
    // Transitions would still be on their way when the values are read.
    css: "* { transition: none !important; }",
    js: `const t = (s) => getComputedStyle(document.querySelector(s)).transform;
      const pre = document.createElement("pre");
      pre.id = "probe";
      pre.textContent = ["#face", "#gaze", "#pupils", "#lean"]
        .map((s) => s.slice(1) + " = " + t(s)).join("\\n");
      document.body.appendChild(pre);`,
  },
);
const file = writePage(path.join(os.tmpdir(), "ghost-buddy-probe.html"), html);
const result = dumpDom(file).match(/<pre id="probe">([^<]*)/);
console.log(mood ? `${pose} + ${mood}` : pose);
console.log(result ? result[1] : "(no result: the page did not run)");
