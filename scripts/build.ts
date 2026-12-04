// Builds what the extension ships, into dist/:
// - dist/extension.cjs: src/*.ts bundled into one CommonJS file for Kiro's extension host.
// - dist/ghost.html: media/ghost.html with ghost.css and the bundled panel script
//   inlined, because the panel's CSP only allows inline code (see README, Privacy).
// Runs before every `vsce package` (vscode:prepublish) and before the tests.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");

// Puts the style and script into the page, where ghost.html has the comments
// /* {{style}} */ and /* {{script}} */. Comments, because they are valid CSS and JS,
// so Prettier leaves them alone. A function replacer, because the inserted code
// may contain "$" sequences that String.replace would interpret.
export function stitchPanel(html: string, css: string, js: string): string {
  for (const [name, text] of [
    ["style", css],
    ["script", js],
  ]) {
    const marker = `/* {{${name}}} */`;
    if (html.split(marker).length !== 2) {
      throw new Error(`media/ghost.html must contain ${marker} exactly once`);
    }
    html = html.replace(marker, () => text);
  }
  return html;
}

export async function build(): Promise<void> {
  fs.mkdirSync(dist, { recursive: true });
  await esbuild.build({
    entryPoints: [path.join(root, "src", "extension.ts")],
    // .cjs: the package is "type": "module", but Kiro loads the extension with require.
    outfile: path.join(dist, "extension.cjs"),
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node18",
    external: ["vscode"],
    logLevel: "warning",
  });
  const panel = await esbuild.build({
    entryPoints: [path.join(root, "media", "panel", "main.ts")],
    bundle: true,
    format: "iife",
    target: "es2020",
    write: false,
    logLevel: "warning",
  });
  const js = panel.outputFiles[0].text;
  // Inline code ends at the first "</script" or "</style", wherever it appears.
  if (/<\/script/i.test(js)) throw new Error("panel script contains </script");
  const css = fs.readFileSync(path.join(root, "media", "ghost.css"), "utf8");
  if (/<\/style/i.test(css)) throw new Error("ghost.css contains </style");
  const html = fs.readFileSync(path.join(root, "media", "ghost.html"), "utf8");
  fs.writeFileSync(path.join(dist, "ghost.html"), stitchPanel(html, css, js));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  build().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
