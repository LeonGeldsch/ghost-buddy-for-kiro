// End to end: the built extension (dist/) with the built panel page.
// Run `npm run build` first; `npm test` does.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fake } from "./helpers/vscode.ts";
import { loadPanel, PAGE, type Panel } from "./helpers/panel.ts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
// Short poses keep the test fast; the extension fills this into the page.
const POSE_SECONDS = 0.05;
fake.minPoseSeconds = POSE_SECONDS;
// The built bundle, loaded the way Kiro loads it (CommonJS require).
const ext = createRequire(import.meta.url)(
  path.join(root, "dist", "extension.cjs"),
);

const context = {
  subscriptions: [] as { dispose(): void }[],
  extensionUri: { fsPath: root },
};
ext.activate(context);
const provider = fake.provider;
// The live watcher would react to real sessions on this machine, and has already
// read their latest state on start; begin from a quiet, known state instead.
provider.watcher.dispose();
provider.watcher.current = { state: "idle", tool: "", detail: "", ts: 0 };

/** Opens the panel the way Kiro does and returns the page it got and the running panel. */
function openPanel(): { html: string; panel: Panel } {
  let html = "";
  let toExtension: (message: unknown) => void = () => {};
  const webview = {
    options: {},
    cspSource: "",
    set html(h: string) {
      html = h;
    },
    postMessage: (message: unknown) => {
      setImmediate(() => panel.send(message));
      return Promise.resolve(true);
    },
    onDidReceiveMessage: (fn: (message: unknown) => void) => {
      toExtension = fn;
    },
  };
  provider.resolveWebviewView({
    webview,
    onDidChangeVisibility() {},
    onDidDispose() {},
  });
  const panel = loadPanel({
    html,
    minPoseMs: 0,
    onMessage: (m) => setImmediate(() => toExtension(m)),
  });
  return { html, panel };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const previewCommand = () => fake.commands.get("ghostBuddy.previewPose")!();
const entries = () => (fake.quickPickItems || []).filter((i) => i.preview);
const { html, panel } = openPanel();

test.after(() => {
  for (const d of context.subscriptions) d.dispose();
});

test("the page gets a fresh nonce, the pose time, and keeps its strict CSP", () => {
  assert.doesNotMatch(html, /\{\{(nonce|minPoseMs|style|script)\}\}/);
  assert.match(html, new RegExp(`data-min-pose-ms="${POSE_SECONDS * 1000}"`));
  assert.match(
    html,
    /content="default-src 'none'; style-src 'nonce-[^']+'; script-src 'nonce-[^']+';"/,
  );
  assert.ok(
    fs.readFileSync(PAGE, "utf8").includes("{{nonce}}"),
    "the built page keeps the placeholder",
  );
});

test("the preview menu is built from the panel's own poses and moods", async () => {
  fake.pick = () => undefined;
  await previewCommand();
  const items = fake.quickPickItems || [];
  const groups = items.filter((i) => i.kind === -1).map((i) => i.label);
  assert.deepEqual(groups, [
    "Poses",
    "Tool failed",
    "Not allowed",
    "Turn ended",
  ]);
  const all = entries();
  const poses = all.filter((i) => i.preview.group === "Poses").length;
  const tools = all.filter((i) => i.preview.group === "Tool failed").length;
  const turnEnds = all.filter((i) => i.preview.group === "Turn ended").length;
  assert.equal(turnEnds, 3, "Something broke, Done, Stopped!");
  assert.equal(all.length, poses + 2 * tools + turnEnds);
  assert.match(items[0].description, new RegExp(`all ${all.length} poses`));
  assert.ok(all.some((i) => i.label === "Loading a tool"));
  assert.ok(all.some((i) => i.label === "Couldn't load the tool"));
});

test("Play all goes through every entry, then ends idle", async () => {
  fake.pick = (items) => items.find((i) => i.all);
  const seen = new Set<string>();
  const poll = setInterval(() => seen.add(panel.pose), 5);
  await previewCommand();
  // Each entry holds 50 ms, turn-end moods 100 ms; plus message hops.
  await wait(entries().length * 50 + 2000);
  clearInterval(poll);
  assert.ok(
    seen.has("sleeping") &&
      seen.has("loading+denied") &&
      seen.has("idle+stopped") &&
      seen.has("idle+done"),
  );
  assert.equal(panel.pose, "idle");
});

test("real agent activity stops Play all", async () => {
  fake.pick = (items) => items.find((i) => i.all);
  await previewCommand();
  await wait(120);
  provider.watcher.emit({
    state: "coding",
    tool: "fs_write",
    detail: "real.js",
    ts: Date.now(),
  });
  await wait(50);
  assert.equal(panel.pose, "coding");
  await wait(600);
  assert.equal(panel.pose, "coding", "no further previews arrived");
});

const previewing = () => fake.context.get("ghostBuddy.previewing");

test("a single preview ends on the real pose, together with the button", async () => {
  // The agent was idle; the panel shows floating before the preview.
  provider.watcher.emit({
    state: "idle",
    tool: "",
    detail: "",
    ts: Date.now(),
  });
  fake.pick = (items) =>
    items.find(
      (i) => i.preview && i.preview.state === "reading" && !i.preview.mood,
    );
  await previewCommand();
  assert.equal(previewing(), true);
  await wait(30);
  assert.equal(panel.pose, "reading");
  await wait(150);
  assert.equal(previewing(), false);
  assert.equal(
    panel.pose,
    "idle",
    "back to floating, not stuck on the preview",
  );
});

test("Stop Preview ends Play all and shows what the agent is doing", async () => {
  provider.watcher.emit({
    state: "terminal",
    tool: "execute_bash",
    detail: "npm test",
    ts: Date.now(),
  });
  await wait(30);
  fake.pick = (items) => items.find((i) => i.all);
  await previewCommand();
  assert.equal(previewing(), true);
  await wait(150);
  await fake.commands.get("ghostBuddy.stopPreview")!();
  assert.equal(previewing(), false);
  await wait(30);
  assert.equal(panel.pose, "terminal");
  await wait(400);
  assert.equal(panel.pose, "terminal", "no further previews arrived");
});

test("real agent activity also turns the button back", async () => {
  fake.pick = (items) => items.find((i) => i.all);
  await previewCommand();
  assert.equal(previewing(), true);
  provider.watcher.emit({
    state: "coding",
    tool: "fs_write",
    detail: "b.ts",
    ts: Date.now(),
  });
  assert.equal(previewing(), false);
  // Let the coding pose have its time, so the next test starts from a quiet panel.
  await wait(120);
});

test("a skill load is labelled 'Loading instructions'", async () => {
  provider.watcher.emit({
    state: "loading",
    tool: "load_resource",
    detail: "ship-it",
    loads: "instructions",
    ts: Date.now(),
  });
  await wait(30);
  assert.equal(panel.pose, "loading");
  assert.equal(panel.label.textContent, "Loading instructions");
});

test("formatting ghost.html keeps the style and script placeholders", async () => {
  // Prettier once turned a bare {{script}} into nested JS blocks and broke the build.
  const prettier = await import("prettier");
  const source = fs.readFileSync(
    path.join(root, "media", "ghost.html"),
    "utf8",
  );
  const formatted = await prettier.format(source, { parser: "html" });
  for (const marker of ["/* {{style}} */", "/* {{script}} */"]) {
    assert.equal(formatted.split(marker).length, 2, marker);
  }
});
