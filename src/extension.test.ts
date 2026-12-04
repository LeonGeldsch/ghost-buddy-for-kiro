import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type * as vscode from "vscode";
import { fake } from "../test/helpers/vscode.ts";
import { activate, deactivate } from "./extension.ts";

// HOME is an empty temporary folder in tests (test/helpers/setup.ts), so the
// watcher started by activate() follows a sessions folder the test controls.
const sessions = path.join(os.homedir(), ".kiro", "sessions");

const context = {
  subscriptions: [] as { dispose(): void }[],
  extensionUri: { fsPath: "/ext" },
} as unknown as vscode.ExtensionContext;

// The session folder exists before the watcher starts: on Linux, Node's recursive
// watch picks up folders created later with a delay and can miss their first write.
const sessionDir = path.join(sessions, "group", "sess_1");
fs.mkdirSync(sessionDir, { recursive: true });
fs.writeFileSync(
  path.join(sessionDir, "session.json"),
  JSON.stringify({ workspacePaths: ["/work/repo"] }),
);

fake.folders = ["/work/repo"];
activate(context);
const provider = fake.provider;

test.after(() => {
  for (const d of context.subscriptions) d.dispose();
  deactivate();
});

test("activate registers the view, its commands and its listeners", () => {
  assert.ok(provider, "the webview view provider");
  assert.deepEqual([...fake.commands.keys()].sort(), [
    "ghostBuddy.previewPose",
    "ghostBuddy.showStatus",
    "ghostBuddy.stopPreview",
  ]);
  assert.equal(fake.configListeners.length, 1);
  assert.equal(fake.folderListeners.length, 1);
  assert.ok(context.subscriptions.length >= 5);
});

test("changing a Ghost Buddy setting sends the new config; other settings do not", () => {
  const sent: unknown[] = [];
  provider.post = (m: unknown) => sent.push(m);
  const change = (section: string) => ({
    affectsConfiguration: (s: string) => s === section,
  });
  fake.minPoseSeconds = 1;
  fake.configListeners[0](change("editor"));
  fake.configListeners[0](change("ghostBuddy"));
  assert.deepEqual(sent, [{ type: "config", minPoseSeconds: 1 }]);
  fake.minPoseSeconds = undefined;
});

test("agent states from the open folder reach the panel and end any preview", async () => {
  const sent: unknown[] = [];
  let stopped = 0;
  provider.post = (m: unknown) => sent.push(m);
  provider.stopPreview = () => stopped++;
  const line = {
    timestamp: new Date().toISOString(),
    payload: {
      type: "tool_call",
      toolCallId: "t",
      toolName: "read_file",
      args: { path: "/a/b.md" },
    },
  };
  fs.writeFileSync(
    path.join(sessionDir, "messages.jsonl"),
    JSON.stringify(line) + "\n",
  );
  // The file system watcher reports the new file shortly after.
  for (let i = 0; i < 100 && !sent.length; i++) {
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.deepEqual(
    sent.map((s) => (s as { state: string }).state),
    ["reading"],
  );
  assert.equal(stopped, 1);
});

test("a change of workspace folders makes the watcher decide again", () => {
  let decided = 0;
  provider.watcher.foldersChanged = () => decided++;
  fake.folderListeners[0](undefined);
  assert.equal(decided, 1);
});

test("only local folders count as open workspace folders, resolved", () => {
  fake.folders = [
    "/work/repo/",
    { scheme: "vscode-remote", fsPath: "/remote/repo" },
  ];
  // The folder list the watcher uses to decide which sessions belong here.
  const folders = (provider.watcher as unknown as { folders: () => string[] })
    .folders;
  assert.deepEqual(folders(), [path.resolve("/work/repo")]);
  fake.folders = [];
  assert.deepEqual(folders(), []);
  fake.folders = null;
  assert.deepEqual(folders(), [], "no folder open");
});

test("the status command reports on the watcher activate() started", async () => {
  fake.infos.length = 0;
  await fake.commands.get("ghostBuddy.showStatus")!();
  const [message, options] = fake.infos[0];
  assert.match(message, /Ghost Buddy is following 1 Kiro session/);
  assert.ok(
    (options as { detail: string }).detail.includes(
      `Sessions folder: ${path.join("~", ".kiro", "sessions")}`,
    ),
  );
});
