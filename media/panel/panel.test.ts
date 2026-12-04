// The panel runs in the webview and draws on the page. Here it runs under Node with
// a stub page: the body's data attributes and style properties, the label, and the
// parts the loading bar restarts. Each test starts a fresh panel.
import test from "node:test";
import assert from "node:assert/strict";
import { startPanel, type PanelEnv } from "./panel.ts";

interface Element {
  textContent: string;
  style: { animation: string };
  restarts: number;
  getBoundingClientRect(): void;
}

function element(): Element {
  return {
    textContent: "",
    style: { animation: "" },
    restarts: 0,
    getBoundingClientRect() {
      this.restarts++;
    },
  };
}

/** Starts a panel on a stub page and returns the page. */
async function loadPanel(minPoseMs?: string) {
  const props = new Map<string, string>();
  const body = {
    dataset: (minPoseMs === undefined ? {} : { minPoseMs }) as Record<
      string,
      string
    >,
    style: { setProperty: (k: string, v: string) => props.set(k, v) },
  };
  const elements = new Map<string, Element>();
  const sent: any[] = [];
  let onMessage: (e: { data: unknown }) => void = () => {};
  let refresh: () => void = () => {};
  startPanel({
    document: {
      body,
      querySelector: (sel: string) => {
        if (!elements.has(sel)) elements.set(sel, element());
        return elements.get(sel);
      },
    } as unknown as PanelEnv["document"],
    window: {
      addEventListener: (_t: string, fn: typeof onMessage) => (onMessage = fn),
    } as unknown as PanelEnv["window"],
    vscode: { postMessage: (m: unknown) => sent.push(m) },
    // Capture the 10 s refresh instead of leaving a timer running.
    every: (fn) => {
      refresh = fn;
    },
  });
  const label = () => elements.get("#label .what")!.textContent;
  const detail = () => elements.get("#label .detail")!.textContent;
  return {
    body,
    props,
    sent,
    elements,
    label,
    detail,
    send: (data: unknown) => onMessage({ data }),
    refresh: () => refresh(),
    pose: () =>
      body.dataset.mood
        ? `${body.dataset.pose}+${body.dataset.mood}`
        : body.dataset.pose,
  };
}

const now = () => Date.now();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("on load it floats and sends the preview list", async () => {
  const p = await loadPanel("2500");
  assert.equal(p.pose(), "idle");
  assert.equal(p.label(), "Floating around");
  assert.equal(p.sent[0].type, "ready");
  assert.ok(p.sent[0].previews.length > 20);
  assert.equal(p.body.dataset.eyes, "open");
  assert.equal(p.body.dataset.mouth, "smile");
});

test("a pose sets the face, the look and the label", async () => {
  const p = await loadPanel("0");
  p.send({
    state: "terminal",
    tool: "execute_bash",
    detail: "npm test",
    ts: now(),
  });
  assert.equal(p.pose(), "terminal");
  assert.equal(p.label(), "Running a command");
  assert.equal(p.detail(), "npm test");
  assert.equal(p.props.get("--lean"), "-10deg");
  assert.equal(p.props.get("--look-x"), -14 * 0.7 + "px");
  assert.match(p.props.get("--pupil-x")!, /^-1\.5\d*px$/);
});

test("pose-specific eyes and mouths are used; moods override them", async () => {
  const p = await loadPanel("0");
  p.send({ state: "thinking", tool: "", detail: "", ts: now() });
  assert.equal(p.body.dataset.mouth, "flat");
  p.send({
    state: "coding",
    mood: "denied",
    tool: "fs_write",
    detail: "a.ts",
    ts: now(),
  });
  assert.equal(p.pose(), "coding+denied");
  assert.equal(p.label(), "Not allowed…");
  assert.equal(p.body.dataset.brows, "sad");
  assert.equal(p.body.dataset.extra, "tears");
  assert.equal(p.props.get("--lean"), "0deg", "the mood's lean");
  p.send({ state: "idle", mood: "crashed", tool: "", detail: "", ts: now() });
  assert.equal(p.body.dataset.eyes, "dizzy");
  assert.equal(
    p.props.get("--lean"),
    "0deg",
    "the pose's lean when the mood has none",
  );
});

test("a failure names what failed, or falls back to the mood's label", async () => {
  const p = await loadPanel("0");
  p.send({ state: "terminal", mood: "oops", tool: "", detail: "x", ts: now() });
  assert.equal(p.label(), "Command failed");
  p.send({ state: "idle", mood: "oops", tool: "", detail: "", ts: now() });
  assert.equal(p.label(), "Something failed");
});

test("an unknown pose shows as using a tool, with the tool's name", async () => {
  const p = await loadPanel("0");
  p.send({ state: "juggling", tool: "mcp_thing", detail: "", ts: now() });
  assert.equal(p.pose(), "tinkering");
  assert.equal(p.detail(), "mcp_thing");
  p.send({ state: "tinkering", detail: "", ts: now() });
  assert.equal(p.detail(), "", "no tool name to show");
  p.send({ state: "reading", tool: "read_file", detail: "", ts: now() });
  assert.equal(p.detail(), "", "only tinkering falls back to the tool");
});

test("loading tools and loading instructions have their own labels", async () => {
  const p = await loadPanel("0");
  p.send({ state: "loading", loads: "tool", tool: "", detail: "a", ts: now() });
  assert.equal(p.label(), "Loading a tool");
  p.send({
    state: "loading",
    loads: "instructions",
    tool: "",
    detail: "b",
    ts: now(),
  });
  assert.equal(p.label(), "Loading instructions");
});

test("old states go idle, and old idle naps; waiting never does", async () => {
  const p = await loadPanel("0");
  const old = now() - 4 * 60 * 1000;
  // Stale and asleep are both measured from the state's own time, and both after
  // 3 minutes, so an old tool pose goes straight to napping.
  p.send({ state: "coding", tool: "", detail: "", ts: old });
  assert.equal(p.pose(), "sleeping");
  p.send({ state: "idle", tool: "", detail: "a", ts: old });
  assert.equal(p.pose(), "sleeping");
  p.send({ state: "waiting", tool: "", detail: "?", ts: old });
  assert.equal(p.pose(), "waiting");
  p.send({ state: "terminal", mood: "oops", tool: "", detail: "b", ts: old });
  assert.equal(p.pose(), "terminal+oops", "a mood is news, however old");
});

test("the refresh re-applies the shown state, unless more is queued", async () => {
  const p = await loadPanel("50");
  p.send({ state: "coding", tool: "", detail: "a", ts: now() });
  p.send({ state: "reading", tool: "", detail: "b", ts: now() });
  p.body.dataset.pose = "changed";
  p.refresh();
  assert.equal(p.body.dataset.pose, "changed", "reading is still queued");
  await wait(80);
  p.body.dataset.pose = "changed";
  p.refresh();
  assert.equal(p.pose(), "reading");
});

test("each new load restarts the bar; a failure on it or a repeat does not", async () => {
  const p = await loadPanel("50");
  const restarts = () => p.elements.get("#p-progress .fill")?.restarts ?? 0;
  p.send({ state: "loading", tool: "", detail: "a", ts: now() });
  assert.equal(restarts(), 1);
  assert.equal(p.props.get("--fill-ms"), "400ms", "never shorter than 400 ms");
  p.send({ state: "loading", mood: "oops", tool: "", detail: "a", ts: now() });
  assert.equal(restarts(), 1, "the failure keeps the bar where it is");
  await wait(80);
  p.send({ state: "loading", tool: "", detail: "b", ts: now() });
  await wait(80);
  assert.equal(restarts(), 2, "a different load starts again");
  p.send({ state: "coding", tool: "", detail: "c", ts: now() });
  assert.equal(restarts(), 2, "other poses leave the bar alone");
});

test("config changes the pose time; bad values are ignored", async () => {
  const p = await loadPanel();
  // No pose time on the page: everything shows at once.
  p.send({ state: "coding", tool: "", detail: "a", ts: now() });
  p.send({ state: "reading", tool: "", detail: "b", ts: now() });
  assert.equal(p.pose(), "reading");
  for (const bad of [-1, "x", Infinity])
    p.send({ type: "config", minPoseSeconds: bad });
  p.send({ state: "terminal", tool: "", detail: "c", ts: now() });
  assert.equal(p.pose(), "terminal", "still no hold");
  p.send({ type: "config", minPoseSeconds: 0.05 });
  p.send({ state: "browsing", tool: "", detail: "d", ts: now() });
  p.send({ state: "summoning", tool: "", detail: "e", ts: now() });
  assert.equal(p.pose(), "browsing", "the new hold keeps it on screen");
});

test("a preview shows at once and reports when it has had its time", async () => {
  const p = await loadPanel("30");
  p.send({
    state: "summoning",
    preview: true,
    tool: "",
    detail: "",
    ts: now(),
  });
  assert.equal(p.pose(), "summoning");
  await wait(60);
  assert.deepEqual(p.sent.at(-1), { type: "previewDone" });
});

test("messages that are not objects are ignored", async () => {
  const p = await loadPanel("0");
  for (const m of [null, "coding", 3]) p.send(m);
  assert.equal(p.pose(), "idle");
});

test("a state without a time counts as old", async () => {
  const p = await loadPanel("0");
  p.send({ state: "coding", tool: "", detail: "x" });
  assert.equal(p.pose(), "sleeping");
});
