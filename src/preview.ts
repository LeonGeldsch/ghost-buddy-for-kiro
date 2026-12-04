// The "Preview Pose" and "Stop Preview" commands. The entries come from the panel
// (previewList). While a preview runs, the ▶ title-bar button turns into ■.
import * as vscode from "vscode";
import type { GhostState } from "./transcript.ts";
import type { GhostViewProvider, PreviewEntry } from "./view.ts";

interface PickItem extends vscode.QuickPickItem {
  all?: boolean;
  preview?: PreviewEntry;
}

// The context key the title-bar menu reads (package.json, menus).
const PREVIEWING = "ghostBuddy.previewing";

function previewMessage(p: PreviewEntry): GhostState & { preview: true } {
  return {
    state: p.state,
    mood: p.mood,
    tool: "",
    detail: p.detail || "",
    ts: Date.now(),
    preview: true,
  };
}

export function registerPreview(
  provider: GhostViewProvider,
): vscode.Disposable {
  // "single": one picked preview; "tour": Play all.
  let running: "none" | "single" | "tour" = "none";
  const setRunning = (mode: typeof running) => {
    if (mode === running) return;
    running = mode;
    void vscode.commands.executeCommand(
      "setContext",
      PREVIEWING,
      mode !== "none",
    );
  };
  let previews: PreviewEntry[] = [];
  let next = 0;
  // However a preview ends, the ghost goes back to what the agent is really doing
  // (floating when it is idle). The panel keeps showing a preview until told.
  const showReal = () => {
    const current = provider.watcher.current;
    provider.post({ ...current, ts: current.ts || Date.now() });
  };

  // The panel says when a preview has had its time.
  provider.onPreviewDone = () => {
    if (running === "none") return;
    if (running === "single" || next >= previews.length) {
      setRunning("none");
      showReal();
      return;
    }
    provider.post(previewMessage(previews[next++]));
  };
  // Real agent activity, or the panel closing, ends any preview.
  provider.stopPreview = () => setRunning("none");

  const preview = vscode.commands.registerCommand(
    "ghostBuddy.previewPose",
    async () => {
      // Open the panel first: it shows the poses and sends the list of them.
      await vscode.commands.executeCommand("ghostBuddy.view.focus");
      const list = await provider.whenPreviews(5000);
      if (!list || !list.length) {
        // The message has no buttons, so there is no answer to wait for.
        void vscode.window.showErrorMessage(
          "Ghost Buddy: the panel did not load, so there is nothing to preview.",
        );
        return;
      }
      const items: PickItem[] = [
        {
          label: "$(play) Play all",
          description: `all ${list.length} poses and moods in turn`,
          all: true,
        },
      ];
      for (const p of list) {
        const last = items[items.length - 1];
        if (!last.preview || last.preview.group !== p.group) {
          items.push({
            label: p.group,
            kind: vscode.QuickPickItemKind.Separator,
          });
        }
        items.push({ label: p.label, description: p.description, preview: p });
      }
      const pick = await vscode.window.showQuickPick(items, {
        placeHolder: "Pick a pose for the ghost to act out",
      });
      if (!pick) return;
      if (pick.all) {
        previews = list;
        next = 1;
        setRunning("tour");
        provider.post(previewMessage(list[0]));
      } else if (pick.preview) {
        setRunning("single");
        provider.post(previewMessage(pick.preview));
      }
    },
  );

  const stop = vscode.commands.registerCommand("ghostBuddy.stopPreview", () => {
    if (running === "none") return;
    setRunning("none");
    showReal();
  });

  return vscode.Disposable.from(preview, stop);
}
