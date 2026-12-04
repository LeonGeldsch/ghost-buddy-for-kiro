// The "Show Status" command: says what the ghost follows and whether Kiro's
// transcripts still look the way the ghost expects. For when the ghost stops
// moving. It shows counts and times only, never transcript content.
import os from "node:os";
import * as vscode from "vscode";
import { RECENT_MS, type WatcherStatus } from "./watcher.ts";

const plural = (n: number, one: string, many = one + "s") =>
  `${n} ${n === 1 ? one : many}`;

function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return plural(s, "second");
  const m = Math.round(s / 60);
  if (m < 60) return plural(m, "minute");
  return plural(Math.round(m / 60), "hour");
}

/** The status as a headline and the lines below it. */
export function formatStatus(
  status: WatcherStatus,
  now: number,
  home = os.homedir(),
): { message: string; detail: string } {
  const where = status.sessionsDir.startsWith(home)
    ? "~" + status.sessionsDir.slice(home.length)
    : status.sessionsDir;
  if (!status.sessionsDirExists) {
    return {
      message: "Ghost Buddy has nothing to follow yet.",
      detail: `Kiro's session folder (${where}) does not exist. It appears once Kiro has run a session.`,
    };
  }
  const minutes = RECENT_MS / 60000;
  const message = status.followed
    ? `Ghost Buddy is following ${plural(status.followed, "Kiro session")} in this workspace.`
    : `No Kiro session in this workspace has been active in the last ${minutes} minutes.`;
  const detail: string[] = [];
  if (status.skipped) {
    detail.push(
      `${plural(status.skipped, "other recent session")} ${status.skipped === 1 ? "belongs" : "belong"} to other folders, so the ghost ignores ${status.skipped === 1 ? "it" : "them"}.`,
    );
  }
  detail.push(
    status.lastEventAt === null
      ? "No events yet."
      : `Last event: ${ago(now - status.lastEventAt)} ago.`,
  );
  if (status.lines) {
    const problems: string[] = [];
    if (status.notJson) {
      problems.push(`${plural(status.notJson, "line")} could not be read`);
    }
    if (status.unknownTypes.length) {
      problems.push(`unknown event types: ${status.unknownTypes.join(", ")}`);
    }
    detail.push(
      problems.length
        ? `Of ${plural(status.lines, "line")} read, ${problems.join("; ")}. Kiro may have changed its transcript format, so the ghost may miss what the agent does.`
        : `${plural(status.lines, "line")} read, all in the expected format.`,
    );
  }
  if (status.mode === "poll") {
    detail.push(
      "Watching the folder failed, so the ghost checks it every second instead.",
    );
  }
  detail.push(`Sessions folder: ${where}`);
  return { message, detail: detail.join("\n") };
}

export function registerStatus(status: () => WatcherStatus): vscode.Disposable {
  return vscode.commands.registerCommand("ghostBuddy.showStatus", () => {
    const { message, detail } = formatStatus(status(), Date.now());
    void vscode.window.showInformationMessage(message, { modal: true, detail });
  });
}
