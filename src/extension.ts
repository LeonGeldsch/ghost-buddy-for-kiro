import path from "node:path";
import * as vscode from "vscode";
import { registerPreview } from "./preview.ts";
import { registerStatus } from "./status.ts";
import { GhostViewProvider } from "./view.ts";
import { TranscriptWatcher } from "./watcher.ts";

export function activate(context: vscode.ExtensionContext): void {
  const openFolders = () =>
    (vscode.workspace.workspaceFolders || [])
      .filter((f) => f.uri.scheme === "file")
      .map((f) => path.resolve(f.uri.fsPath));
  // The callback uses the view created below; it only runs after watcher.start().
  const watcher = new TranscriptWatcher((state) => {
    view.stopPreview();
    view.post(state);
  }, openFolders);
  const view = new GhostViewProvider(context.extensionUri, watcher);
  watcher.start();

  context.subscriptions.push(
    registerPreview(view),
    registerStatus(() => watcher.status()),
    { dispose: () => watcher.dispose() },
    vscode.workspace.onDidChangeWorkspaceFolders(() =>
      watcher.foldersChanged(),
    ),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("ghostBuddy")) view.postConfig();
    }),
    vscode.window.registerWebviewViewProvider("ghostBuddy.view", view, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
  );
}

export function deactivate(): void {}
