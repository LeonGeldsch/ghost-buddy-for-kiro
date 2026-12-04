import test from "node:test";
import assert from "node:assert/strict";
import { createQueue, MAX_LAG_MS } from "./queue.ts";

const POSE_MS = 2500;

// A queue on a fake clock. run() advances time and returns [ms, pose] for each
// state shown, so timing can be checked without waiting.
function fakeQueue(poseMs = POSE_MS) {
  let t = 0;
  let timers: { at: number; fn: () => void; id: number }[] = [];
  let nextId = 1;
  const shown: [number, string][] = [];
  const queue = createQueue({
    poseMs,
    isTurnEnd: (mood) => mood === "crashed" || mood === "stopped",
    now: () => t,
    setTimer: (fn, ms) => {
      const id = nextId++;
      // Like a browser: whole milliseconds, at least 1, so time always moves on.
      timers.push({ at: t + Math.max(1, Math.ceil(ms)), fn, id });
      return id;
    },
    clearTimer: (id) => {
      timers = timers.filter((x) => x.id !== id);
    },
    onShow: (s) => shown.push([t, s.mood ? `${s.state}+${s.mood}` : s.state]),
  });
  return {
    queue,
    shown,
    run(ms: number) {
      const end = t + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const next = timers[0];
        if (!next || next.at > end) break;
        timers.shift();
        t = next.at;
        next.fn();
      }
      t = end;
      return shown;
    },
    send(state: string, extra: object = {}) {
      queue.receive({ state, detail: "", tool: "", ts: t, ...extra });
    },
  };
}

test("every tool pose and failure holds the same pose time", () => {
  const q = fakeQueue();
  q.send("reading", { detail: "a" });
  q.send("tinkering", { detail: "b" });
  q.send("coding", { detail: "c", mood: "oops" });
  q.send("idle");
  assert.deepEqual(q.run(20000), [
    [0, "reading"],
    [2500, "tinkering"],
    [5000, "coding+oops"],
    // The failure holds its full pose time, then the queued idle shows.
    [7500, "idle"],
  ]);
});

test("turn-end moods hold twice the pose time", () => {
  const q = fakeQueue();
  q.send("idle", { mood: "stopped" });
  q.send("thinking");
  const shown = q.run(20000);
  assert.deepEqual(shown[0], [0, "idle+stopped"]);
  assert.deepEqual(shown[1], [5000, "thinking"]);
});

test("thinking between two real poses is dropped", () => {
  const q = fakeQueue();
  q.send("reading", { detail: "a" });
  q.send("thinking");
  q.send("coding", { detail: "b" });
  assert.deepEqual(
    q.run(10000).map(([, pose]) => pose),
    ["reading", "coding"],
  );
});

test("a failure replaces the still-queued pose of the tool that failed", () => {
  const q = fakeQueue();
  q.send("reading", { detail: "a" });
  q.send("terminal", { detail: "npm test" });
  q.send("terminal", { detail: "npm test", mood: "oops" });
  assert.deepEqual(
    q.run(10000).map(([, pose]) => pose),
    // The mood fades back to its pose once it has had its time.
    ["reading", "terminal+oops", "terminal"],
  );
});

test("a long backlog plays faster, but no pose goes below 40% of its time", () => {
  const q = fakeQueue();
  for (let i = 0; i < 12; i++)
    q.send(i % 2 ? "reading" : "coding", { detail: `d${i}` });
  const shown = q.run(60000);
  const holds = shown.slice(1).map(([at], i) => at - shown[i][0]);
  assert.ok(Math.min(...holds) < POSE_MS, "some poses were sped up");
  assert.ok(Math.min(...holds) >= POSE_MS * 0.4 - 1, "none below 40%");
  // The speed-up wears off as the queue drains.
  assert.equal(holds[holds.length - 1], POSE_MS);
});

test("moods are never shortened or dropped to catch up", () => {
  const q = fakeQueue();
  for (let i = 0; i < 12; i++) q.send("reading", { detail: `d${i}` });
  q.send("terminal", { detail: "x", mood: "oops" });
  q.send("coding", { detail: "after" });
  const shown = q.run(60000);
  const i = shown.findIndex(([, pose]) => pose === "terminal+oops");
  assert.ok(i > 0, "the failure was shown");
  assert.equal(shown[i + 1][0] - shown[i][0], POSE_MS);
});

test("the queue never lags more than the limit behind", () => {
  const q = fakeQueue();
  for (let i = 0; i < 40; i++)
    q.send(i % 2 ? "reading" : "coding", { detail: `d${i}` });
  const shown = q.run(120000);
  const lastAt = shown[shown.length - 1][0];
  assert.ok(lastAt <= MAX_LAG_MS + POSE_MS, `last pose at ${lastAt} ms`);
});

test("a preview gets the full pose time and reports when it is done", () => {
  const q = fakeQueue();
  let done = 0;
  q.queue.preview({ state: "thinking", preview: true }, () => done++);
  q.run(POSE_MS - 1);
  assert.equal(done, 0);
  q.run(1);
  assert.equal(done, 1);
});

test("a real state replaces a preview even when it looks the same", () => {
  const q = fakeQueue();
  q.queue.preview({ state: "idle", detail: "", preview: true }, () => {});
  q.run(100);
  q.send("idle");
  assert.equal(
    q.queue.shown.preview,
    undefined,
    "the shown state is the real one",
  );
});

test("real agent activity takes over from a preview straight away", () => {
  const q = fakeQueue();
  q.queue.preview({ state: "idle", mood: "crashed", preview: true }, () => {});
  q.run(500);
  q.send("coding", { detail: "real.js" });
  const shown = q.run(0);
  assert.deepEqual(shown[shown.length - 1], [500, "coding"]);
});

test("a repeat is only dropped when pose, mood and detail all match", () => {
  const q = fakeQueue();
  q.send("reading", { detail: "a" });
  q.send("reading", { detail: "a" });
  q.send("reading", { detail: "b" });
  q.send("reading", { detail: "b", mood: "oops" });
  assert.deepEqual(
    q.run(20000).map(([, pose]) => pose),
    // The second "a" is a repeat. The failure replaces the still-queued "b", and
    // fades back to its pose afterwards.
    ["reading", "reading+oops", "reading"],
  );
});

test("a mood preview fades back to its pose after its time", () => {
  const q = fakeQueue();
  let done = 0;
  q.queue.preview(
    { state: "terminal", mood: "oops", preview: true },
    () => done++,
  );
  const shown = q.run(POSE_MS + 300);
  assert.equal(done, 1);
  assert.deepEqual(shown.at(-1), [POSE_MS + 200, "terminal"]);
});
