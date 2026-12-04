// Loaded before every test (`node --import`, see the test script in package.json).
// - Resolves the "vscode" module to the stand-in in ./vscode.ts, for ES imports and
//   require alike, so both the sources and the built bundle run under Node.
// - Points the home folder at an empty temporary folder, so no test ever reads the
//   real Kiro sessions in ~/.kiro/sessions. HOME on macOS and Linux, USERPROFILE on
//   Windows.
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";

const stub = new URL("./vscode.ts", import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "vscode") return { url: stub, shortCircuit: true };
    return next(specifier, context);
  },
});

const home = fs.mkdtempSync(path.join(os.tmpdir(), "ghost-buddy-home-"));
process.env.HOME = home;
process.env.USERPROFILE = home;
