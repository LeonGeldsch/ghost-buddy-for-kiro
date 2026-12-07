// Every pose and mood the ghost knows. This is the only place they are defined:
// the preview menu and the test renders are built from it (previewList).

export interface Pose {
  label: string;
  /** Where the face turns, in px. */
  look: [number, number];
  /** Body tilt toward the prop, in degrees. */
  lean: number;
  eyes?: string;
  mouth?: string;
  /** Preview menu only: a sample detail line. */
  example?: string;
  /** Preview menu only: what kind of tool a tool pose stands for. */
  kind?: string;
}

export interface Mood {
  label: string;
  eyes?: string;
  brows?: string;
  mouth?: string;
  extra?: string;
  look?: [number, number];
  lean?: number;
  /** Set for moods that end a turn: why it ended. They hold twice as long. */
  turnEnd?: string;
}

/** One entry of the preview menu. The extension shows these (src/preview.ts). */
export interface PreviewEntry {
  group: string;
  label: string;
  state: string;
  description?: string;
  mood?: string;
  detail?: string;
}

export const POSES: Record<string, Pose> = {
  idle: { label: "Floating around", look: [0, 0], lean: 0 },
  thinking: { label: "Thinking…", look: [4, -5], lean: 3, mouth: "flat" },
  reading: {
    label: "Reading",
    look: [0, 6],
    lean: 0,
    example: "package.json",
    kind: "File read",
  },
  coding: {
    label: "Writing code",
    look: [0, 6],
    lean: 0,
    example: "ghost.ts",
    kind: "File edit",
  },
  browsing: {
    label: "Browsing the web",
    look: [14, -4],
    lean: 10,
    example: "https://kiro.dev",
    kind: "Web request",
  },
  terminal: {
    label: "Running a command",
    look: [-14, -4],
    lean: -10,
    example: "npm test",
    kind: "Command",
  },
  tinkering: {
    label: "Using a tool",
    look: [14, 3],
    lean: 8,
    example: "memory",
    kind: "Other tool",
  },
  loading: {
    label: "Loading a tool",
    look: [0, -6],
    lean: 0,
    example: "context-7_resolve-library-id",
    kind: "Tool load",
  },
  summoning: {
    label: "Summoning helpers",
    look: [0, 0],
    lean: 0,
    example: "review-and-fix",
    kind: "Workflow",
  },
  waiting: {
    label: "Waiting for you",
    look: [0, -3],
    lean: -3,
    mouth: "smile",
    example: "git push",
  },
  sleeping: { label: "Napping", look: [0, 2], lean: 0, eyes: "closed" },
};

export const MOODS: Record<string, Mood> = {
  oops: {
    label: "Something failed",
    eyes: "squeeze",
    mouth: "frown",
    extra: "sweat",
  },
  denied: {
    label: "Not allowed…",
    brows: "sad",
    mouth: "frown",
    extra: "tears",
    look: [0, 5],
    lean: 0,
  },
  crashed: {
    label: "Something broke",
    turnEnd: "turn ended in an error",
    eyes: "dizzy",
    mouth: "wavy",
    extra: "stars",
  },
  done: {
    label: "Done",
    turnEnd: "turn finished after running tools",
    eyes: "happy",
    mouth: "smile",
    extra: "check",
    look: [0, 0],
    lean: 0,
  },
  stopped: {
    label: "Stopped!",
    turnEnd: "turn was cancelled",
    eyes: "open",
    brows: "raised",
    mouth: "o",
    extra: "alert",
    look: [0, 0],
    lean: 0,
  },
};

// A failure says what failed, based on the pose of the tool that failed.
export const FAILED: Record<string, string> = {
  terminal: "Command failed",
  reading: "Couldn't read that",
  coding: "Edit failed",
  browsing: "Couldn't load that",
  summoning: "Workflow call failed",
  tinkering: "Tool failed",
  loading: "Couldn't load the tool",
};

// The preview menu, built from POSES, MOODS and FAILED, so a new pose or mood
// shows up there on its own. Sent to the extension with the ready message.
export function previewList(): PreviewEntry[] {
  const list: PreviewEntry[] = [];
  for (const [state, p] of Object.entries(POSES)) {
    const label = p.label.replace(/…$/, "");
    list.push({ group: "Poses", label, state, detail: p.example || "" });
  }
  // Every pose with a failure label is a tool pose.
  const tools = Object.keys(POSES).filter((state) => FAILED[state]);
  for (const [group, mood] of [
    ["Tool failed", "oops"],
    ["Not allowed", "denied"],
  ]) {
    for (const state of tools) {
      list.push({
        group,
        label: mood === "oops" ? FAILED[state] : MOODS[mood].label,
        description: POSES[state].kind || "",
        state,
        mood,
        detail: POSES[state].example || "",
      });
    }
  }
  for (const [mood, m] of Object.entries(MOODS)) {
    if (!m.turnEnd) continue;
    list.push({
      group: "Turn ended",
      label: m.label,
      description: m.turnEnd,
      state: "idle",
      mood,
    });
  }
  return list;
}
