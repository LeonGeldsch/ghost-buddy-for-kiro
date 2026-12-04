// The sidebar panel: loads the built page and passes messages both ways.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type * as vscode from "vscode";
import type { PreviewEntry } from "../media/panel/poses.ts";
import { poseSeconds } from "./settings.ts";
import type { GhostState } from "./transcript.ts";
import type { TranscriptWatcher } from "./watcher.ts";

export type { PreviewEntry };

/** What the extension sends to the panel. */
export type PanelMessage =
  | (GhostState & { preview?: boolean })
  | { type: "config"; minPoseSeconds: number };

export class GhostViewProvider implements vscode.WebviewViewProvider {
  private readonly extensionUri: vscode.Uri;
  readonly watcher: TranscriptWatcher;
  private view: vscode.WebviewView | null = null;
  // The preview menu entries, sent by the panel; it is the only place poses are defined.
  private previews: PreviewEntry[] | null = null;
  private previewWaiters: (() => void)[] = [];
  // Set by the preview command (src/preview.ts).
  onPreviewDone: () => void = () => {};
  stopPreview: () => void = () => {};

  constructor(extensionUri: vscode.Uri, watcher: TranscriptWatcher) {
    this.extensionUri = extensionUri;
    this.watcher = watcher;
  }

  whenPreviews(timeoutMs: number): Promise<PreviewEntry[] | null> {
    if (this.previews) return Promise.resolve(this.previews);
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        resolve(this.previews);
      };
      const timer = setTimeout(done, timeoutMs);
      this.previewWaiters.push(done);
    });
  }

  post(message: PanelMessage): void {
    // Resolves false when the panel is not there to receive it; the next state,
    // or the current one sent when the panel opens, makes up for it.
    if (this.view) void this.view.webview.postMessage(message);
  }

  postConfig(): void {
    this.post({ type: "config", minPoseSeconds: poseSeconds() });
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    const webview = webviewView.webview;
    webview.options = { enableScripts: true, localResourceRoots: [] };

    const nonce = crypto.randomBytes(16).toString("base64");
    const htmlPath = path.join(this.extensionUri.fsPath, "dist", "ghost.html");
    webview.html = fs
      .readFileSync(htmlPath, "utf8")
      .replace(/\{\{nonce\}\}/g, nonce)
      .replace(/\{\{cspSource\}\}/g, webview.cspSource)
      .replace(/\{\{minPoseMs\}\}/g, String(poseSeconds() * 1000));

    webview.onDidReceiveMessage((msg: unknown) => {
      if (!msg || typeof msg !== "object") return;
      const m = msg as { type?: unknown; previews?: unknown };
      if (m.type === "ready") {
        if (Array.isArray(m.previews)) {
          this.previews = m.previews.filter(
            (p): p is PreviewEntry =>
              !!p && typeof p.state === "string" && typeof p.label === "string",
          );
          this.previewWaiters.splice(0).forEach((done) => done());
        }
        this.postConfig();
        this.post(this.watcher.current);
      }
      if (m.type === "previewDone") this.onPreviewDone();
    });
    webviewView.onDidChangeVisibility(() => {
      if (webviewView.visible) this.post(this.watcher.current);
    });
    webviewView.onDidDispose(() => {
      this.view = null;
      this.stopPreview();
    });
  }
}
