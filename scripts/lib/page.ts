// The built panel page (dist/ghost.html) as a standalone HTML file that shows one
// ghost state, for the render scripts. Run `npm run build` first.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import manifest from "../../package.json" with { type: "json" };

export const ROOT = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

// The same default the extension uses, from package.json.
const POSE_MS =
  manifest.contributes.configuration.properties["ghostBuddy.minPoseSeconds"]
    .default * 1000;

export interface PageState {
  state: string;
  mood?: string;
  detail?: string;
}

/**
 * The panel page showing `state`. `css` is added after the panel's own styles;
 * `js` runs after the state has been applied.
 */
export function panelPage(
  state: PageState,
  { css = "", js = "" }: { css?: string; js?: string } = {},
): string {
  const built = path.join(ROOT, "dist", "ghost.html");
  if (!fs.existsSync(built)) {
    throw new Error("dist/ghost.html is missing. Run npm run build first.");
  }
  const message = { tool: "", detail: "", ...state, ts: Date.now() };
  return fs
    .readFileSync(built, "utf8")
    .replace(/\{\{nonce\}\}/g, "page")
    .replace(/\{\{cspSource\}\}/g, "")
    .replace(/\{\{minPoseMs\}\}/g, String(POSE_MS))
    .replace(
      '<script nonce="page">',
      `<script nonce="page">window.acquireVsCodeApi = () => ({ postMessage() {} });
       setTimeout(() => {
         window.postMessage(${JSON.stringify(message)}, "*");
         setTimeout(() => { ${js} }, 50);
       }, 30);`,
    )
    .replace("</style>", () => `${css}</style>`);
}

/** Writes `html` to `file`, creating its folder, and returns the absolute path. */
export function writePage(file: string, html: string): string {
  const absolute = path.resolve(file);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, html);
  return absolute;
}
