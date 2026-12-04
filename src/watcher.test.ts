import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { GhostState } from "./transcript.ts";
import { TranscriptWatcher, sessionInFolders } from "./watcher.ts";

const REPO = "/Users/me/Dev/ghost";
const openFolders = () => [REPO];

test("a session belongs to the window when it works in an open folder", () => {
  assert.equal(sessionInFolders([REPO], [REPO]), true);
  assert.equal(
    sessionInFolders([REPO + "/.worktrees/fix-x"], [REPO]),
    true,
    "worktree in the repo",
  );
  assert.equal(
    sessionInFolders(["/other", REPO], [REPO]),
    true,
    "multi-root session",
  );
  assert.equal(
    sessionInFolders([REPO + "-other"], [REPO]),
    false,
    "sibling with the same prefix",
  );
  assert.equal(
    sessionInFolders(
      ["/Users/me/workplace/kirocrew-workspace/_consolidate"],
      [REPO],
    ),
    false,
    "Kiro Crew worker",
  );
  assert.equal(sessionInFolders([], [REPO]), false, "session without paths");
  assert.equal(
    sessionInFolders(["/anything"], []),
    true,
    "no folder open: every session counts",
  );
});

/** Makes a session folder with a transcript and, optionally, a session.json. */
function makeSession(meta: object | null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ghost-sess-"));
  const transcript = path.join(dir, "messages.jsonl");
  fs.writeFileSync(transcript, "");
  if (meta)
    fs.writeFileSync(path.join(dir, "session.json"), JSON.stringify(meta));
  return { dir, transcript };
}

test("the watcher reads session.json to decide which sessions to follow", () => {
  const w = new TranscriptWatcher(() => {}, openFolders);
  const mine = makeSession({ workspacePaths: [REPO] });
  const crew = makeSession({
    workspacePaths: ["/Users/me/workplace/kirocrew-workspace"],
  });
  assert.equal(w.isMine(mine.transcript), true);
  assert.equal(w.isMine(crew.transcript), false);
});

test("a session without session.json yet is asked again, not decided for good", () => {
  const w = new TranscriptWatcher(() => {}, openFolders);
  const s = makeSession(null);
  assert.equal(w.isMine(s.transcript), false);
  fs.writeFileSync(
    path.join(s.dir, "session.json"),
    JSON.stringify({ workspacePaths: [REPO] }),
  );
  assert.equal(w.isMine(s.transcript), true);
});

test("new lines of a followed session become states; other sessions stay silent", () => {
  const states: GhostState[] = [];
  const w = new TranscriptWatcher((s) => states.push(s), openFolders);
  const mine = makeSession({ workspacePaths: [REPO] });
  const other = makeSession({ workspacePaths: ["/elsewhere"] });
  const line = (payload: object) =>
    JSON.stringify({ timestamp: new Date().toISOString(), payload }) + "\n";
  w.read(mine.transcript);
  w.read(other.transcript);
  const call = line({
    type: "tool_call",
    toolCallId: "t",
    toolName: "read_file",
    args: { path: "/a/b.md" },
  });
  fs.appendFileSync(mine.transcript, call);
  fs.appendFileSync(other.transcript, call);
  w.read(mine.transcript);
  w.read(other.transcript);
  assert.deepEqual(
    states.map((s) => [s.state, s.detail]),
    [["reading", "b.md"]],
  );
});

// A sessions folder like ~/.kiro/sessions, in a temporary place.
function sessionsFolder() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ghost-sessions-"));
  const add = (
    name: string,
    meta: object | null = { workspacePaths: [REPO] },
  ) => {
    const dir = path.join(root, "group", name);
    fs.mkdirSync(dir, { recursive: true });
    if (meta)
      fs.writeFileSync(path.join(dir, "session.json"), JSON.stringify(meta));
    const file = path.join(dir, "messages.jsonl");
    fs.writeFileSync(file, "");
    return file;
  };
  return { root, add };
}
const call = (id: string, file = "/a/b.md") =>
  JSON.stringify({
    timestamp: new Date().toISOString(),
    payload: {
      type: "tool_call",
      toolCallId: id,
      toolName: "read_file",
      args: { path: file },
    },
  }) + "\n";
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 150 && !ok(); i++)
    await new Promise((r) => setTimeout(r, 20));
};

test("rootPaths count when a session has no workspacePaths", () => {
  const { add } = sessionsFolder();
  const file = add("s", { rootPaths: [REPO] });
  assert.equal(new TranscriptWatcher(() => {}, openFolders).isMine(file), true);
  const none = add("t", {});
  assert.equal(
    new TranscriptWatcher(() => {}, openFolders).isMine(none),
    false,
  );
});

test("on start it shows where recent sessions ended, without their old moods", () => {
  const { root, add } = sessionsFolder();
  const file = add("s");
  fs.appendFileSync(file, call("a"));
  const failed = {
    timestamp: new Date().toISOString(),
    payload: { type: "tool_result", toolCallId: "a", success: false },
  };
  fs.appendFileSync(file, JSON.stringify(failed) + "\n");
  // A recent session from another folder belongs to another window.
  fs.appendFileSync(
    add("other", { workspacePaths: ["/elsewhere"] }),
    call("c", "/other.md"),
  );
  // An old session is not news.
  const old = add("old");
  fs.appendFileSync(old, call("b", "/old.md"));
  const long = new Date(Date.now() - 60 * 60 * 1000);
  fs.utimesSync(old, long, long);
  const states: GhostState[] = [];
  const w = new TranscriptWatcher((s) => states.push(s), openFolders, {
    sessionsDir: root,
  });
  w.start();
  w.dispose();
  assert.deepEqual(
    states.map((s) => [s.state, s.mood, s.detail]),
    [["reading", undefined, "b.md"]],
  );
});

test("the scan skips stray files and folders without a transcript", () => {
  const { root, add } = sessionsFolder();
  fs.writeFileSync(path.join(root, "not-a-group"), "");
  fs.mkdirSync(path.join(root, "group", "empty-session"), { recursive: true });
  fs.appendFileSync(add("s"), call("a"));
  const states: GhostState[] = [];
  const w = new TranscriptWatcher((s) => states.push(s), openFolders, {
    sessionsDir: root,
  });
  w.start();
  w.dispose();
  assert.equal(states.length, 1);
});

test("new lines are picked up as they are written", async () => {
  const { root, add } = sessionsFolder();
  const file = add("s");
  const states: GhostState[] = [];
  const w = new TranscriptWatcher((s) => states.push(s), openFolders, {
    sessionsDir: root,
  });
  w.start();
  fs.writeFileSync(
    path.join(path.dirname(file), "notes.txt"),
    "not a transcript",
  );
  fs.appendFileSync(file, call("a"));
  await until(() => states.length > 0);
  w.dispose();
  assert.equal(states[0]?.detail, "b.md");
});

test("without a sessions folder, or when watching fails, it polls instead", async () => {
  const { root, add } = sessionsFolder();
  const missing = path.join(root, "does-not-exist-yet");
  const states: GhostState[] = [];
  const w = new TranscriptWatcher((s) => states.push(s), openFolders, {
    sessionsDir: missing,
    pollMs: 10,
  });
  w.start(); // fs.watch throws for a missing folder
  fs.mkdirSync(path.join(missing, "group", "s"), { recursive: true });
  fs.writeFileSync(
    path.join(missing, "group", "s", "session.json"),
    JSON.stringify({ workspacePaths: [REPO] }),
  );
  fs.writeFileSync(
    path.join(missing, "group", "s", "messages.jsonl"),
    call("a"),
  );
  await until(() => states.length > 0);
  w.dispose();
  assert.equal(states[0]?.state, "reading");

  // A watcher that fails later switches to polling once.
  add("t");
  const v = new TranscriptWatcher(() => {}, openFolders, {
    sessionsDir: root,
    pollMs: 10,
  });
  v.start();
  const fsWatcher = (v as unknown as { watcher: fs.FSWatcher }).watcher;
  fsWatcher.emit("error", new Error("too many files"));
  fsWatcher.emit("error", new Error("again"));
  assert.ok((v as unknown as { poll: unknown }).poll, "polling");
  v.dispose();
});

test("a deleted, rewritten or grown transcript is read correctly", () => {
  const { add } = sessionsFolder();
  const file = add("s");
  const states: GhostState[] = [];
  const w = new TranscriptWatcher((s) => states.push(s), openFolders);
  fs.writeFileSync(file, call("a", "/one.md"));
  w.read(file);
  // Blank and broken lines are skipped; a half-written line waits for its end.
  const second = call("b", "/two.md");
  fs.appendFileSync(file, "\n   \n{not json}\n" + second.slice(0, 20));
  w.read(file);
  w.read(file); // nothing new
  fs.appendFileSync(file, second.slice(20));
  w.read(file);
  // Rewritten shorter: read again from the start.
  fs.writeFileSync(file, call("c", "/three.md"));
  w.read(file);
  fs.rmSync(file);
  w.read(file);
  w.read(file); // gone, and no longer followed
  assert.deepEqual(
    states.map((s) => s.detail),
    ["one.md", "two.md", "three.md"],
  );
});

test("a long transcript is read from its tail, skipping the cut-off first line", () => {
  const { add } = sessionsFolder();
  const file = add("s");
  const filler =
    JSON.stringify({
      payload: { type: "session_metadata", pad: "x".repeat(500) },
    }) + "\n";
  fs.writeFileSync(
    file,
    call("a", "/early.md") + filler.repeat(200) + call("b", "/late.md"),
  );
  const states: GhostState[] = [];
  new TranscriptWatcher((s) => states.push(s), openFolders).read(file);
  assert.deepEqual(
    states.map((s) => s.detail),
    ["late.md"],
  );
});

test("a transcript that disappears before it is tracked is skipped", () => {
  const states: GhostState[] = [];
  const w = new TranscriptWatcher((s) => states.push(s));
  w.read(path.join(os.tmpdir(), "no-such-session", "messages.jsonl"));
  assert.equal(states.length, 0);
});

test("older events than the shown one are dropped; moods are not remembered", () => {
  const states: GhostState[] = [];
  const w = new TranscriptWatcher((s) => states.push(s));
  w.emit({ state: "coding", mood: "oops", tool: "", detail: "", ts: 10_000 });
  assert.equal(w.current.mood, undefined);
  w.emit({ state: "reading", tool: "", detail: "", ts: 9_500 });
  w.emit({ state: "reading", tool: "", detail: "", ts: 5_000 });
  assert.deepEqual(
    states.map((s) => s.ts),
    [10_000, 9_500],
  );
});

test("changing folders drops the sessions that no longer belong", () => {
  const { add } = sessionsFolder();
  const file = add("s");
  let folders = [REPO];
  const states: GhostState[] = [];
  const w = new TranscriptWatcher(
    (s) => states.push(s),
    () => folders,
  );
  w.read(file);
  folders = ["/somewhere/else"];
  w.foldersChanged();
  fs.appendFileSync(file, call("a"));
  w.read(file);
  folders = [REPO];
  w.foldersChanged();
  assert.equal(states.length, 0);
});

test("dispose works before start", () => {
  new TranscriptWatcher(() => {}).dispose();
});

test("the status counts sessions, lines and format problems, not content", () => {
  const { root, add } = sessionsFolder();
  const file = add("s");
  fs.appendFileSync(
    add("other", { workspacePaths: ["/elsewhere"] }),
    call("x"),
  );
  const w = new TranscriptWatcher(() => {}, openFolders, { sessionsDir: root });
  assert.equal(w.status().mode, "stopped");
  w.start();
  assert.equal(w.status().mode, "watch");
  fs.appendFileSync(
    file,
    call("a") +
      "{broken\n" +
      JSON.stringify({ payload: { type: "tool_started" } }) +
      "\n",
  );
  w.read(file);
  const s = w.status();
  w.dispose();
  assert.equal(w.status().mode, "stopped");
  assert.deepEqual(
    { ...s, lastEventAt: s.lastEventAt !== null },
    {
      sessionsDir: root,
      sessionsDirExists: true,
      mode: "watch",
      followed: 1,
      skipped: 1,
      lines: 3,
      notJson: 1,
      unknownTypes: ["tool_started"],
      lastEventAt: true,
    },
  );
});

test("the status reports polling and a missing sessions folder", () => {
  const missing = path.join(os.tmpdir(), "ghost-no-sessions-" + process.pid);
  const w = new TranscriptWatcher(() => {}, openFolders, {
    sessionsDir: missing,
    pollMs: 50,
  });
  w.start();
  const s = w.status();
  w.dispose();
  assert.deepEqual([s.mode, s.sessionsDirExists], ["poll", false]);
});

test("unknown event types are kept up to a limit", () => {
  const { add } = sessionsFolder();
  const file = add("s");
  const w = new TranscriptWatcher(() => {}, openFolders);
  const lines = Array.from({ length: 15 }, (_, i) =>
    JSON.stringify({ payload: { type: `new_type_${i}` } }),
  ).join("\n");
  fs.writeFileSync(file, lines + "\n");
  w.read(file);
  assert.equal(w.status().unknownTypes.length, 10);
});

test("sessions quiet for longer than 10 minutes are forgotten, and followed again on a new write", () => {
  const { add } = sessionsFolder();
  let now = 1_000_000;
  const states: GhostState[] = [];
  const w = new TranscriptWatcher((s) => states.push(s), openFolders, {
    now: () => now,
  });
  const busy = add("busy");
  const quiet = add("quiet");
  const other = add("other", { workspacePaths: ["/elsewhere"] });
  for (const f of [busy, quiet, other]) w.read(f);
  assert.deepEqual([w.status().followed, w.status().skipped], [2, 1]);

  // Nine minutes in: nothing is old enough yet.
  now += 9 * 60_000;
  fs.appendFileSync(busy, call("a"));
  w.read(busy);
  assert.deepEqual([w.status().followed, w.status().skipped], [2, 1]);

  // Eleven minutes after the start: the quiet session and the other folder's go.
  now += 2 * 60_000;
  w.read(busy);
  assert.deepEqual([w.status().followed, w.status().skipped], [1, 0]);

  // The quiet session writes again: it is followed from its tail, like a new one.
  fs.appendFileSync(quiet, call("b", "/back.md"));
  w.read(quiet);
  assert.equal(w.status().followed, 2);
  assert.equal(states.at(-1)?.detail, "back.md");
});

test("pruning runs at most once a minute", () => {
  const { add } = sessionsFolder();
  let now = 0;
  const w = new TranscriptWatcher(() => {}, openFolders, { now: () => now });
  const file = add("s");
  w.read(file);
  now = 11 * 60_000;
  w.read(path.join(os.tmpdir(), "nothing", "messages.jsonl")); // prunes: the session goes
  assert.equal(w.status().followed, 0);
  w.read(file); // followed again
  now += 30_000;
  w.read(file); // too soon to prune again
  assert.equal(w.status().followed, 1);
});
