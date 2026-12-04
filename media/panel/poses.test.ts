import test from "node:test";
import assert from "node:assert/strict";
import { FAILED, MOODS, POSES, previewList } from "./poses.ts";

const list = previewList();
const group = (name: string) => list.filter((e) => e.group === name);

test("the preview menu has every pose, without the trailing ellipsis", () => {
  const poses = group("Poses");
  assert.deepEqual(
    poses.map((e) => e.state),
    Object.keys(POSES),
  );
  assert.ok(poses.every((e) => !e.label.endsWith("…")));
  assert.equal(poses.find((e) => e.state === "thinking")!.label, "Thinking");
  assert.equal(
    poses.find((e) => e.state === "reading")!.detail,
    POSES.reading.example,
  );
  assert.equal(poses.find((e) => e.state === "idle")!.detail, "", "no example");
});

test("every tool pose gets a failure and a not-allowed entry", () => {
  const tools = Object.keys(POSES).filter((s) => FAILED[s]);
  for (const [name, mood] of [
    ["Tool failed", "oops"],
    ["Not allowed", "denied"],
  ]) {
    const entries = group(name);
    assert.deepEqual(
      entries.map((e) => e.state),
      tools,
    );
    assert.ok(entries.every((e) => e.mood === mood));
  }
  assert.deepEqual(
    group("Tool failed").map((e) => e.label),
    tools.map((s) => FAILED[s]),
  );
  assert.ok(group("Not allowed").every((e) => e.label === MOODS.denied.label));
  assert.ok(
    group("Tool failed").every((e) => e.description === POSES[e.state].kind),
  );
});

test("tool poses without an example or kind still get entries", () => {
  const saved = { ...POSES.reading };
  delete POSES.reading.example;
  delete POSES.reading.kind;
  try {
    const entry = previewList().find(
      (e) => e.group === "Tool failed" && e.state === "reading",
    )!;
    assert.equal(entry.detail, "");
    assert.equal(entry.description, "");
  } finally {
    POSES.reading = saved;
  }
});

test("only moods that end a turn are under Turn ended", () => {
  const ends = group("Turn ended");
  assert.deepEqual(
    ends.map((e) => e.mood),
    Object.keys(MOODS).filter((m) => MOODS[m].turnEnd),
  );
  assert.ok(
    ends.every(
      (e) => e.state === "idle" && e.description === MOODS[e.mood!].turnEnd,
    ),
  );
});
