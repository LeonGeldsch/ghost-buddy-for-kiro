import test from "node:test";
import assert from "node:assert/strict";
import { fake } from "../test/helpers/vscode.ts";
import { formatStatus, registerStatus } from "./status.ts";
import type { WatcherStatus } from "./watcher.ts";

const HOME = "/home/me";
const NOW = 1_000_000_000;
const base: WatcherStatus = {
  sessionsDir: "/home/me/.kiro/sessions",
  sessionsDirExists: true,
  mode: "watch",
  followed: 1,
  skipped: 0,
  lines: 40,
  notJson: 0,
  unknownTypes: [],
  lastEventAt: NOW - 12_000,
};
const show = (s: Partial<WatcherStatus>) =>
  formatStatus({ ...base, ...s }, NOW, HOME);

test("a healthy session: what is followed, when, and that the format is fine", () => {
  const { message, detail } = show({});
  assert.equal(
    message,
    "Ghost Buddy is following 1 Kiro session in this workspace.",
  );
  assert.equal(
    detail,
    [
      "Last event: 12 seconds ago.",
      "40 lines read, all in the expected format.",
      "Sessions folder: ~/.kiro/sessions",
    ].join("\n"),
  );
});

test("several sessions, and sessions of other folders, are counted", () => {
  assert.match(show({ followed: 2 }).message, /following 2 Kiro sessions/);
  assert.match(
    show({ skipped: 1 }).detail,
    /1 other recent session belongs to other folders, so the ghost ignores it\./,
  );
  assert.match(
    show({ skipped: 3 }).detail,
    /3 other recent sessions belong to other folders, so the ghost ignores them\./,
  );
});

test("no session here yet", () => {
  const { message, detail } = show({
    followed: 0,
    lines: 0,
    lastEventAt: null,
  });
  assert.equal(
    message,
    "No Kiro session in this workspace has been active in the last 10 minutes.",
  );
  assert.match(detail, /^No events yet\.$/m);
  assert.doesNotMatch(detail, /lines read/);
});

test("times are given in seconds, minutes or hours", () => {
  assert.match(show({ lastEventAt: NOW - 1_000 }).detail, /1 second ago/);
  assert.match(
    show({ lastEventAt: NOW + 5_000 }).detail,
    /0 seconds ago/,
    "a clock skew is not negative",
  );
  assert.match(show({ lastEventAt: NOW - 61_000 }).detail, /1 minute ago/);
  assert.match(show({ lastEventAt: NOW - 3 * 3600_000 }).detail, /3 hours ago/);
});

test("lines that cannot be read and unknown event types point to a format change", () => {
  const { detail } = show({
    notJson: 1,
    unknownTypes: ["tool_started", "(none)"],
  });
  assert.match(
    detail,
    /Of 40 lines read, 1 line could not be read; unknown event types: tool_started, \(none\)\. Kiro may have changed its transcript format/,
  );
  assert.match(
    show({ notJson: 2 }).detail,
    /2 lines could not be read\. Kiro may/,
  );
});

test("polling is mentioned; a folder outside home is shown in full", () => {
  assert.match(show({ mode: "poll" }).detail, /checks it every second instead/);
  assert.doesNotMatch(show({ mode: "watch" }).detail, /every second/);
  assert.match(
    show({ sessionsDir: "/data/sessions" }).detail,
    /Sessions folder: \/data\/sessions$/,
  );
});

test("a missing sessions folder says so and stops there", () => {
  const { message, detail } = show({ sessionsDirExists: false });
  assert.equal(message, "Ghost Buddy has nothing to follow yet.");
  assert.equal(
    detail,
    "Kiro's session folder (~/.kiro/sessions) does not exist. It appears once Kiro has run a session.",
  );
});

test("the command shows the status as a modal message", async () => {
  fake.commands.clear();
  fake.infos.length = 0;
  registerStatus(() => ({ ...base, lastEventAt: null }));
  await fake.commands.get("ghostBuddy.showStatus")!();
  const [message, options] = fake.infos[0];
  assert.match(message, /following 1 Kiro session/);
  assert.deepEqual(Object.keys(options as object), ["modal", "detail"]);
  assert.equal((options as { modal: boolean }).modal, true);
});

test("the default home is the user's home folder", () => {
  const { detail } = formatStatus({ ...base, sessionsDir: "/elsewhere" }, NOW);
  assert.match(detail, /Sessions folder: \/elsewhere/);
});
