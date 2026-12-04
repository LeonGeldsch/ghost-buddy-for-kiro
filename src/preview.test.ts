import test from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/helpers/vscode.ts";
import { registerPreview } from "./preview.ts";
import type { GhostState } from "./transcript.ts";
import type { GhostViewProvider, PreviewEntry } from "./view.ts";

const LIST: PreviewEntry[] = [
  { group: "Poses", label: "Reading", state: "reading", detail: "a.md" },
  { group: "Poses", label: "Thinking", state: "thinking" },
  {
    group: "Tool failed",
    label: "Command failed",
    state: "terminal",
    mood: "oops",
  },
];

/** The parts of the view provider the preview command uses. */
function fakeProvider(previews: PreviewEntry[] | null = LIST) {
  const posted: (GhostState & { preview?: boolean })[] = [];
  const provider = {
    posted,
    watcher: {
      current: {
        state: "coding",
        tool: "fs_write",
        detail: "x.ts",
        ts: 7,
      } as GhostState,
    },
    whenPreviews: async () => previews,
    post: (m: GhostState) => posted.push(m),
    onPreviewDone: () => {},
    stopPreview: () => {},
  };
  return provider;
}

function register(provider = fakeProvider()) {
  fake.commands.clear();
  fake.context.clear();
  fake.errors.length = 0;
  registerPreview(provider as unknown as GhostViewProvider);
  return {
    provider,
    run: () => fake.commands.get("ghostBuddy.previewPose")!(),
    stop: () => fake.commands.get("ghostBuddy.stopPreview")!(),
    previewing: () => fake.context.get("ghostBuddy.previewing"),
  };
}

test("the menu groups the entries under separators, after Play all", async () => {
  const { run } = register();
  fake.pick = () => undefined;
  await run();
  const items = fake.quickPickItems!;
  assert.deepEqual(
    items.map((i) => (i.kind === -1 ? `-- ${i.label}` : i.label)),
    [
      "$(play) Play all",
      "-- Poses",
      "Reading",
      "Thinking",
      "-- Tool failed",
      "Command failed",
    ],
  );
  assert.equal(items[0].description, "all 3 poses and moods in turn");
});

test("without a panel, or with an empty list, it says so and shows no menu", async () => {
  for (const previews of [null, []]) {
    const { run } = register(fakeProvider(previews));
    fake.quickPickItems = null;
    await run();
    assert.equal(fake.quickPickItems, null);
    assert.match(fake.errors[0], /panel did not load/);
  }
});

test("closing the menu does nothing", async () => {
  const { provider, run, previewing } = register();
  fake.pick = () => undefined;
  await run();
  assert.equal(provider.posted.length, 0);
  assert.equal(previewing(), undefined);
});

test("a picked item that is neither Play all nor a preview does nothing", async () => {
  const { provider, run } = register();
  fake.pick = () => ({ label: "Poses", kind: -1 });
  await run();
  assert.equal(provider.posted.length, 0);
});

test("a single preview shows, and ends on the agent's real state", async () => {
  const { provider, run, previewing } = register();
  fake.pick = (items) => items.find((i) => i.label === "Reading");
  await run();
  assert.equal(previewing(), true);
  assert.deepEqual(
    { ...provider.posted[0], ts: 0 },
    {
      state: "reading",
      mood: undefined,
      tool: "",
      detail: "a.md",
      ts: 0,
      preview: true,
    },
  );
  provider.onPreviewDone();
  assert.equal(previewing(), false);
  assert.deepEqual(provider.posted[1], provider.watcher.current);
  // Later "done" signals have nothing left to end.
  provider.onPreviewDone();
  assert.equal(provider.posted.length, 2);
});

test("Play all goes through every entry, then ends on the real state", async () => {
  const { provider, run, previewing } = register();
  fake.pick = (items) => items.find((i) => i.all);
  await run();
  for (let i = 0; i < LIST.length; i++) provider.onPreviewDone();
  assert.deepEqual(
    provider.posted.map(
      (m) =>
        `${m.state}${m.mood ? "+" + m.mood : ""}${m.preview ? "" : " (real)"}`,
    ),
    ["reading", "thinking", "terminal+oops", "coding (real)"],
  );
  assert.equal(previewing(), false);
});

test("Stop ends a running preview on the real state; with none running it does nothing", async () => {
  const { provider, run, stop, previewing } = register();
  stop();
  assert.equal(provider.posted.length, 0);
  fake.pick = (items) => items.find((i) => i.all);
  await run();
  stop();
  assert.equal(previewing(), false);
  assert.deepEqual(provider.posted.at(-1), provider.watcher.current);
  provider.onPreviewDone();
  assert.equal(provider.posted.length, 2, "no further previews after Stop");
});

test("a real state that never happened yet is sent with the current time", async () => {
  const provider = fakeProvider();
  provider.watcher.current = { state: "idle", tool: "", detail: "", ts: 0 };
  const { run, stop } = register(provider);
  fake.pick = (items) => items.find((i) => i.all);
  await run();
  const before = Date.now();
  stop();
  assert.ok(provider.posted.at(-1)!.ts >= before);
});

test("agent activity ends the preview; the button is only switched when it changes", async () => {
  const { provider, run, previewing } = register();
  provider.stopPreview();
  assert.equal(previewing(), undefined, "no preview ran, so nothing to switch");
  fake.pick = (items) => items.find((i) => i.label === "Reading");
  await run();
  provider.stopPreview();
  assert.equal(previewing(), false);
});
