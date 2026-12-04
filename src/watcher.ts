// Watches Kiro's session transcripts and turns new lines into ghost states.
// Kiro appends one JSON event per line to
// ~/.kiro/sessions/<hash>/sess_<uuid>/messages.jsonl while a session runs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  newSessionContext,
  stateFromEvent,
  unknownEventType,
  type GhostState,
  type SessionContext,
  type TranscriptEvent,
} from "./transcript.ts";

/** Where Kiro writes session transcripts. */
export const SESSIONS_DIR = path.join(os.homedir(), ".kiro", "sessions");
const TRANSCRIPT = "messages.jsonl";
const TAIL_BYTES = 64 * 1024;
// Sessions quieter than this are not news: they are not caught up on at start,
// and the watcher forgets them (a later write follows them again from the tail).
export const RECENT_MS = 10 * 60 * 1000;
const PRUNE_EVERY_MS = 60 * 1000;
// Enough to recognise a format change without growing without end.
const MAX_UNKNOWN_TYPES = 10;

interface TrackedFile {
  offset: number;
  /** The unfinished last line of the previous read. */
  partial: string;
  /** A tail read starts mid-line, so its first line is dropped. */
  skipFirst: boolean;
  ctx: SessionContext;
  /** When new lines last arrived. */
  activeAt: number;
}

/** What the watcher has seen, for the status command. Counts only, no content. */
export interface WatcherStatus {
  sessionsDir: string;
  sessionsDirExists: boolean;
  /** "watch": file system events; "poll": scanning every second, because watching failed. */
  mode: "watch" | "poll" | "stopped";
  /** Sessions in this window's folders, active in the last 10 minutes. */
  followed: number;
  /** Recent sessions that belong to other folders. */
  skipped: number;
  lines: number;
  notJson: number;
  unknownTypes: string[];
  /** When the last event arrived, or null. */
  lastEventAt: number | null;
}

// Whether a session works in one of the given folders: one of its workspace paths
// is a folder or lies inside one (worktrees under the repo count). With no folders
// open, every session counts, so an empty window still has a ghost.
export function sessionInFolders(
  sessionPaths: string[],
  folders: string[],
): boolean {
  if (!folders.length) return true;
  const open = folders.map((f) => path.resolve(f));
  return sessionPaths.some((p) => {
    const sp = path.resolve(String(p));
    return open.some((f) => sp === f || sp.startsWith(f + path.sep));
  });
}

// The session's workspace paths from session.json beside the transcript, or null
// when that file is missing or unreadable (it may not be written yet).
function sessionPaths(transcript: string): string[] | null {
  try {
    const meta = JSON.parse(
      fs.readFileSync(
        path.join(path.dirname(transcript), "session.json"),
        "utf8",
      ),
    );
    const paths: unknown[] = [].concat(
      meta.workspacePaths || [],
      meta.rootPaths || [],
    );
    return paths.filter((p): p is string => typeof p === "string" && !!p);
  } catch {
    return null;
  }
}

export class TranscriptWatcher {
  private readonly onState: (state: GhostState) => void;
  // Returns the open workspace folders; only sessions in them are shown.
  private readonly folders: () => string[];
  /** transcript path -> whether it belongs to this window, and when that was decided */
  private readonly mine = new Map<string, { mine: boolean; at: number }>();
  private readonly files = new Map<string, TrackedFile>();
  private watcher: fs.FSWatcher | null = null;
  private poll: NodeJS.Timeout | null = null;
  /** The latest state, without its mood; sent to a panel that opens later. */
  current: GhostState = { state: "idle", tool: "", detail: "", ts: 0 };

  private readonly sessionsDir: string;
  private readonly pollMs: number;
  private readonly now: () => number;
  private prunedAt: number;
  private readonly counts = {
    lines: 0,
    notJson: 0,
    unknownTypes: new Set<string>(),
    lastEventAt: null as number | null,
  };

  constructor(
    onState: (state: GhostState) => void,
    folders: () => string[] = () => [],
    // Tests point these at a temporary folder, a short interval and their own clock.
    { sessionsDir = SESSIONS_DIR, pollMs = 1000, now = Date.now } = {},
  ) {
    this.onState = onState;
    this.folders = folders;
    this.sessionsDir = sessionsDir;
    this.pollMs = pollMs;
    this.now = now;
    this.prunedAt = now();
  }

  status(): WatcherStatus {
    let skipped = 0;
    for (const { mine } of this.mine.values()) if (!mine) skipped++;
    return {
      sessionsDir: this.sessionsDir,
      sessionsDirExists: fs.existsSync(this.sessionsDir),
      mode: this.poll ? "poll" : this.watcher ? "watch" : "stopped",
      followed: this.files.size,
      skipped,
      lines: this.counts.lines,
      notJson: this.counts.notJson,
      unknownTypes: [...this.counts.unknownTypes],
      lastEventAt: this.counts.lastEventAt,
    };
  }

  // Forgets sessions that have been quiet for longer than RECENT_MS, so a window
  // open for days does not keep every session it has ever seen.
  private prune(): void {
    const now = this.now();
    if (now - this.prunedAt < PRUNE_EVERY_MS) return;
    this.prunedAt = now;
    const cutoff = now - RECENT_MS;
    for (const [file, entry] of this.files) {
      if (entry.activeAt < cutoff) this.files.delete(file);
    }
    for (const [file, { at }] of this.mine) {
      if (at < cutoff && !this.files.has(file)) this.mine.delete(file);
    }
  }

  start(): void {
    for (const file of this.recentTranscripts()) this.track(file);
    try {
      // Recursive watching uses FSEvents on macOS, so one watcher covers every session.
      this.watcher = fs.watch(
        this.sessionsDir,
        { recursive: true },
        (_type, rel) => {
          if (rel && rel.toString().endsWith(TRANSCRIPT)) {
            this.read(path.join(this.sessionsDir, rel.toString()));
          }
        },
      );
      this.watcher.on("error", () => this.startPolling());
    } catch {
      this.startPolling();
    }
  }

  private startPolling(): void {
    if (this.poll) return;
    if (this.watcher) this.watcher.close();
    this.watcher = null;
    this.poll = setInterval(() => {
      for (const file of this.recentTranscripts()) this.read(file);
    }, this.pollMs);
  }

  private recentTranscripts(): string[] {
    const found: string[] = [];
    const cutoff = Date.now() - RECENT_MS;
    let groups: string[];
    try {
      groups = fs.readdirSync(this.sessionsDir);
    } catch {
      return found;
    }
    for (const group of groups) {
      const groupDir = path.join(this.sessionsDir, group);
      try {
        // A folder's mtime does not change when a transcript inside it grows,
        // so every session folder's transcript has to be checked.
        for (const sess of fs.readdirSync(groupDir)) {
          const file = path.join(groupDir, sess, TRANSCRIPT);
          try {
            if (fs.statSync(file).mtimeMs >= cutoff) found.push(file);
          } catch {
            // no transcript in this folder
          }
        }
      } catch {
        // not a session group
      }
    }
    return found;
  }

  // Decided once per session; an unreadable session.json is asked again next time.
  isMine(file: string): boolean {
    const known = this.mine.get(file);
    if (known !== undefined) {
      known.at = this.now();
      return known.mine;
    }
    const paths = sessionPaths(file);
    const folders = this.folders();
    if (paths === null) return !folders.length;
    const mine = sessionInFolders(paths, folders);
    this.mine.set(file, { mine, at: this.now() });
    return mine;
  }

  // The workspace folders changed: decide again, and stop following the sessions
  // that no longer belong here.
  foldersChanged(): void {
    this.mine.clear();
    for (const file of [...this.files.keys()]) {
      if (!this.isMine(file)) this.files.delete(file);
    }
  }

  // A newly seen transcript is read from its tail only, to find its latest state.
  private track(file: string): void {
    if (!this.isMine(file)) return;
    let size: number;
    try {
      size = fs.statSync(file).size;
    } catch {
      return;
    }
    const start = Math.max(0, size - TAIL_BYTES);
    this.files.set(file, {
      offset: start,
      partial: "",
      skipFirst: start > 0,
      ctx: newSessionContext(),
      activeAt: this.now(),
    });
    this.read(file, true);
  }

  // catchUp: the lines are history, so only the resulting state matters.
  read(file: string, catchUp = false): void {
    this.prune();
    if (!this.isMine(file)) return;
    const entry = this.files.get(file);
    if (!entry) return this.track(file);

    let size: number;
    try {
      size = fs.statSync(file).size;
    } catch {
      this.files.delete(file);
      return;
    }
    if (size < entry.offset) entry.offset = 0; // file was rewritten
    if (size === entry.offset) return;

    const fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(size - entry.offset);
    fs.readSync(fd, buf, 0, buf.length, entry.offset);
    fs.closeSync(fd);
    entry.offset = size;
    entry.activeAt = this.now();

    const lines = (entry.partial + buf.toString("utf8")).split("\n");
    entry.partial = lines.pop() || "";
    if (entry.skipFirst) {
      lines.shift(); // tail reads usually start mid-line
      entry.skipFirst = false;
    }

    const states: GhostState[] = [];
    for (const line of lines) {
      if (!line.trim()) continue;
      this.counts.lines++;
      let event: TranscriptEvent;
      try {
        event = JSON.parse(line);
      } catch {
        this.counts.notJson++;
        continue;
      }
      this.counts.lastEventAt = this.now();
      const unknown = unknownEventType(event);
      if (unknown && this.counts.unknownTypes.size < MAX_UNKNOWN_TYPES) {
        this.counts.unknownTypes.add(unknown);
      }
      const s = stateFromEvent(event, entry.ctx);
      if (s) states.push(s);
    }
    if (catchUp) {
      // Old moods are not news; show only where the session ended up.
      const last = states.pop();
      if (last) this.emit({ ...last, mood: undefined });
      return;
    }
    // Every state is sent, so the panel can give quick tool calls their screen time.
    for (const s of states) this.emit(s);
  }

  // Sessions run side by side; an event older than what is shown is skipped.
  emit(state: GhostState): void {
    if (state.ts < this.current.ts - 1000) return;
    this.current = state.mood ? { ...state, mood: undefined } : state;
    this.onState(state);
  }

  dispose(): void {
    if (this.watcher) this.watcher.close();
    if (this.poll) clearInterval(this.poll);
    this.watcher = null;
    this.poll = null;
  }
}
