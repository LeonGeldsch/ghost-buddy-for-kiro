import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type * as vscode from "vscode";
import { fake } from "../test/helpers/vscode.ts";
import { GhostViewProvider } from "./view.ts";
import { TranscriptWatcher } from "./watcher.ts";

// The view reads the built page (dist/ghost.html); npm test builds first.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/** A webview view like Kiro passes in, recording what the provider does with it. */
function fakeWebviewView() {
  const posted: unknown[] = [];
  const on: {
    message?: (m: unknown) => void;
    visibility?: () => void;
    dispose?: () => void;
  } = {};
  const view = {
    visible: true,
    webview: {
      options: {},
      html: "",
      cspSource: "vscode-webview://test",
      postMessage: (m: unknown) => {
        posted.push(m);
        return Promise.resolve(true);
      },
      onDidReceiveMessage: (fn: (m: unknown) => void) => {
        on.message = fn;
      },
    },
    onDidChangeVisibility: (fn: () => void) => {
      on.visibility = fn;
    },
    onDidDispose: (fn: () => void) => {
      on.dispose = fn;
    },
  };
  return { view, posted, on };
}

function setup() {
  const watcher = new TranscriptWatcher(() => {});
  watcher.current = {
    state: "reading",
    tool: "read_file",
    detail: "a.md",
    ts: 1,
  };
  const provider = new GhostViewProvider(
    { fsPath: root } as vscode.Uri,
    watcher,
  );
  const wv = fakeWebviewView();
  provider.resolveWebviewView(wv.view as unknown as vscode.WebviewView);
  return { provider, watcher, ...wv };
}

test("the page gets a fresh nonce, the CSP source and the pose time", () => {
  fake.minPoseSeconds = 3;
  const { view } = setup();
  const html = view.webview.html;
  assert.doesNotMatch(html, /\{\{(nonce|cspSource|minPoseMs)\}\}/);
  assert.match(html, /data-min-pose-ms="3000"/);
  assert.deepEqual(view.webview.options, {
    enableScripts: true,
    localResourceRoots: [],
  });
  const nonces = new Set(html.match(/nonce-[^']+'/g));
  assert.equal(nonces.size, 1, "one nonce for style and script");
  assert.notEqual(
    setup().view.webview.html.match(/nonce-[^']+'/)![0],
    [...nonces][0],
  );
  fake.minPoseSeconds = undefined;
});

test("on ready it stores the preview list and sends config and the current state", async () => {
  const { provider, on, posted } = setup();
  const waiting = provider.whenPreviews(1000);
  on.message!({
    type: "ready",
    previews: [
      { group: "Poses", label: "Reading", state: "reading" },
      null,
      { label: "no state" },
      { state: "coding" },
    ],
  });
  assert.deepEqual(await waiting, [
    { group: "Poses", label: "Reading", state: "reading" },
  ]);
  // Once stored, the list is there straight away.
  assert.equal((await provider.whenPreviews(0))!.length, 1);
  assert.deepEqual(posted, [
    { type: "config", minPoseSeconds: 2.5 },
    { state: "reading", tool: "read_file", detail: "a.md", ts: 1 },
  ]);
});

test("a ready message without a list still sends config and state", () => {
  const { on, posted } = setup();
  on.message!({ type: "ready" });
  assert.equal(posted.length, 2);
});

test("without a panel, the preview list times out as null", async () => {
  const { provider } = setup();
  assert.equal(await provider.whenPreviews(5), null);
});

test("previewDone reaches the preview command; other messages are ignored", () => {
  const { provider, on, posted } = setup();
  let done = 0;
  provider.onPreviewDone = () => done++;
  on.message!({ type: "previewDone" });
  on.message!(null);
  on.message!("ready");
  on.message!({ type: "unknown" });
  assert.equal(done, 1);
  assert.equal(posted.length, 0);
});

test("the default preview hooks do nothing", () => {
  const { provider, on } = setup();
  on.message!({ type: "previewDone" });
  provider.stopPreview();
});

test("showing the panel again sends the current state; hiding it does not", () => {
  const { view, on, posted } = setup();
  on.visibility!();
  view.visible = false;
  on.visibility!();
  assert.deepEqual(posted, [
    { state: "reading", tool: "read_file", detail: "a.md", ts: 1 },
  ]);
});

test("closing the panel ends any preview and stops sending to it", () => {
  const { provider, on, posted } = setup();
  let stopped = 0;
  provider.stopPreview = () => stopped++;
  on.dispose!();
  assert.equal(stopped, 1);
  provider.post({ state: "idle", tool: "", detail: "", ts: 2 });
  provider.postConfig();
  assert.equal(posted.length, 0);
});
