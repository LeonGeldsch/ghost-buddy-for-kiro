// Renders media/icon.png (128x128) from the panel itself: the waving ghost, without
// the amber "!", on a rounded purple square with transparent corners. So the icon
// always matches the panel's design. Usage: npm run icon
import os from "node:os";
import path from "node:path";
import { screenshot } from "./lib/chrome.ts";
import { panelPage, ROOT, writePage } from "./lib/page.ts";

const SIZE = 128;
// The part of the panel's 200x200 SVG to show: the waving ghost (body x 60-140,
// hand to x 151, head top y 55 to tail y 160), centred with a margin around it.
const VIEW = "28 32 150 150";

const html = panelPage(
  { state: "waiting" },
  {
    // A still frame: the wave paused with the hand up, no float or blink.
    // The square is drawn on the svg: a background on body would spread to the
    // whole page and hide the rounded, transparent corners.
    css: `* { animation: none !important; transition: none !important; }
      #p-wave .hand-up { transform: rotate(-9deg); }
      #p-wave .bang, #shadow, #label { display: none !important; }
      html, body { width: ${SIZE}px; height: ${SIZE}px; margin: 0; overflow: hidden;
        background: none; display: block; }
      svg { display: block; width: ${SIZE}px; height: ${SIZE}px; max-width: none;
        background: #2a1b4a; border-radius: 28px; }`,
    js: `document.querySelector("svg").setAttribute("viewBox", "${VIEW}");`,
  },
);
const file = writePage(path.join(os.tmpdir(), "ghost-buddy-icon.html"), html);
const out = path.join(ROOT, "media", "icon.png");
screenshot(file, out, SIZE, SIZE, [
  "--default-background-color=00000000",
  "--virtual-time-budget=1000",
]);
console.log("wrote", out);
