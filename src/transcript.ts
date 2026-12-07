// Turns one Kiro transcript event into a ghost state (pose and mood).
// The format is internal to Kiro and undocumented, so parse defensively.
import path from "node:path";

/** What the ghost shows: a pose, optionally with a mood on top. */
export interface GhostState {
  state: string;
  tool: string;
  detail: string;
  ts: number;
  mood?: string;
  /** For the loading pose: whether a tool or instructions (skill, steering) load. */
  loads?: "tool" | "instructions";
  /** The tool call was denied before it ran. */
  denied?: boolean;
}

/** Per-session parsing state. */
export interface SessionContext {
  /** toolCallId -> pose of each tool call still running */
  pending: Map<string, GhostState>;
  /** an approval prompt is open */
  waiting: boolean;
  /** the text the agent has said to the user this turn */
  reply: string;
  /** a tool ran this turn (denied calls do not count) */
  ranTool: boolean;
  /** the turn already ended in an error or was cancelled */
  broken: boolean;
}

/** One line of messages.jsonl. Only the fields the ghost reads are listed. */
export interface TranscriptEvent {
  timestamp?: string;
  // Raw JSON from an undocumented format; every field is checked where it is read.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload?: Record<string, any>;
}

// Every payload type seen in real transcripts: the ones stateFromEvent reads and
// the ones it ignores on purpose. Any other type means Kiro changed its format,
// which the status command reports.
const KNOWN_EVENT_TYPES = new Set([
  "turn_start",
  "user",
  "assistant",
  "pending_interaction",
  "interaction_resolved",
  "tool_call",
  "tool_result",
  "session_event",
  "turn_end",
  "session_metadata",
  "usage_summary",
  "session_start",
  "steering_inclusion",
  "agent_note",
  "sub_agent_start",
  "sub_agent_complete",
]);

/** The event's payload type, if it has one the ghost does not know. */
export function unknownEventType(event: TranscriptEvent): string | null {
  const type = event && event.payload && event.payload.type;
  if (typeof type !== "string") return "(none)";
  return KNOWN_EVENT_TYPES.has(type) ? null : type;
}

export function classifyTool(name: string): string {
  const n = name.toLowerCase();
  if (n === "load_resource") return "loading";
  if (/web_fetch|web_search|websearch|browser|playwright/.test(n))
    return "browsing";
  if (
    /write|str_replace|replace|edit|rename|relocate|create_file|append/.test(n)
  )
    return "coding";
  if (/read|grep|glob|search|list|find/.test(n)) return "reading";
  if (/bash|shell|command|terminal|process/.test(n)) return "terminal";
  if (/workflow|subagent|send_message/.test(n)) return "summoning";
  return "tinkering";
}

function describe(args: unknown): string {
  if (!args || typeof args !== "object") return "";
  const a = args as Record<string, unknown>;
  if (a.description) return String(a.description);
  for (const key of ["path", "url", "query", "pattern", "command", "title"]) {
    const value = a[key];
    if (typeof value === "string" && value) {
      return key === "path" ? path.basename(value) : value;
    }
  }
  return "";
}

export function newSessionContext(): SessionContext {
  return {
    pending: new Map(),
    waiting: false,
    reply: "",
    ranTool: false,
    broken: false,
  };
}

// Returns the question when a reply ends by asking the user something:
// a numbered choice list in a quote block, or a final paragraph ending in "?".
// Returns "" otherwise. Only the end of the reply counts, so a question
// asked earlier and then answered does not make the ghost wait.
export function questionAtEnd(reply: string): string {
  const clean = (line: string) =>
    line.replace(/^>\s?/, "").replace(/[*_`]/g, "").trim();
  const lines = reply.trim().split("\n");
  // split() always returns at least one line, possibly empty.
  const last = clean(lines[lines.length - 1]);

  // Numbered choices: the reply ends on a "> 1. ..." style line.
  if (/^\d+\.\s/.test(last) && /^>/.test(lines[lines.length - 1].trim())) {
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = clean(lines[i]);
      if (line.endsWith("?")) return line;
      if (!lines[i].trim().startsWith(">")) break;
    }
    return "Pick an option";
  }
  // A plain question: the last line ends with "?".
  if (last.endsWith("?")) {
    // Always matches: the line ends with "?", so at least that character.
    const sentence = (last.match(/[^.!?]*\?$/) as RegExpMatchArray)[0];
    return sentence.trim();
  }
  return "";
}

// Approval prompts use ids like "run_command_<toolCallId>".
function findPending(
  pending: Map<string, GhostState>,
  id: unknown,
): GhostState | undefined {
  if (typeof id !== "string" || !id) return undefined;
  if (pending.has(id)) return pending.get(id);
  for (const [key, value] of pending) if (id.endsWith(key)) return value;
  return undefined;
}

/** Returns the ghost state for one transcript event, or null to keep the current one. */
export function stateFromEvent(
  event: TranscriptEvent,
  ctx: SessionContext = newSessionContext(),
): GhostState | null {
  const p = event && event.payload;
  if (!p || typeof p !== "object") return null;
  const ts = Date.parse(event.timestamp || "") || Date.now();
  const { pending } = ctx;
  const idle = (state: string, mood?: string): GhostState => ({
    state,
    tool: "",
    detail: "",
    ts,
    ...(mood ? { mood } : {}),
  });
  const stillRunning = (): GhostState => {
    const last = [...pending.values()].pop();
    return last ? { ...last, ts } : idle("thinking");
  };

  switch (p.type) {
    case "turn_start":
      ctx.waiting = false;
      ctx.reply = "";
      ctx.ranTool = false;
      ctx.broken = false;
    // falls through
    case "user":
      // Rejecting an approval also logs a user entry; it is not a new prompt.
      if (ctx.waiting) return null;
      pending.clear();
      return idle("thinking");
    case "assistant":
      // "Say" entries are the reply text; "Reasoning" entries are not shown to the user.
      if (p.operationType === "Say" && typeof p.content === "string") {
        ctx.reply += p.content;
      }
      return pending.size || ctx.waiting ? null : idle("thinking");
    case "pending_interaction": {
      ctx.waiting = true;
      const tool = findPending(pending, p.toolCallId);
      return {
        state: "waiting",
        tool: tool ? tool.tool : "",
        detail: String(p.question || "")
          .replace(/\s+/g, " ")
          .slice(0, 80),
        ts,
      };
    }
    case "interaction_resolved":
      ctx.waiting = false;
      // A rejection shows up as a denied tool call right after.
      return /reject/.test(String(p.selectedOption)) ? null : stillRunning();
    case "tool_result": {
      const tool = findPending(pending, p.toolCallId);
      pending.delete(p.toolCallId);
      if (p.success === false) {
        const mood =
          p.status === "denied" || (tool && tool.denied) ? "denied" : "oops";
        return {
          state: tool ? tool.state : "tinkering",
          mood,
          tool: tool ? tool.tool : "",
          detail: tool ? tool.detail : "",
          ts,
        };
      }
      return stillRunning();
    }
    case "session_event": {
      if (p.category !== "session_pause") return null;
      const status = p.context && p.context.status;
      if (status !== "failed" && status !== "aborted") return null;
      ctx.broken = true;
      return idle("idle", status === "failed" ? "crashed" : "stopped");
    }
    case "turn_end": {
      pending.clear();
      const question = questionAtEnd(ctx.reply);
      // Only a turn that did some work is "done"; a plain chat reply is not news.
      // Most turns write no session_pause at all, so success is the absence of
      // a failed or aborted one.
      const done = ctx.ranTool && !ctx.broken;
      ctx.reply = "";
      ctx.ranTool = false;
      ctx.broken = false;
      if (question) {
        return {
          state: "waiting",
          tool: "",
          detail: question.replace(/\s+/g, " ").slice(0, 80),
          ts,
        };
      }
      return done ? idle("idle", "done") : idle("idle");
    }
    case "tool_call": {
      let name = String(p.toolName || "");
      let args = p.args;
      // Deferred tools run through a generic "tool_call" wrapper.
      if (name === "tool_call" && args && args.tool_id) {
        name = String(args.tool_id).split("::").pop() || "";
        args = args.arguments;
      }
      const state: GhostState = {
        state: classifyTool(name),
        tool: name,
        detail: describe(args).replace(/\s+/g, " ").slice(0, 80),
        ts,
      };
      if (state.state === "loading") {
        // The id says what is loaded: "tool::server::name" or "skill::name", "steering::name".
        const id = String((args && args.id) || "");
        state.detail = (id.split("::").pop() || "").slice(0, 80);
        state.loads = /(^|::)tool::/.test(id) ? "tool" : "instructions";
      }
      ctx.waiting = false;
      if (p.status !== "denied") ctx.ranTool = true;
      if (p.toolCallId) {
        pending.set(
          p.toolCallId,
          p.status === "denied" ? { ...state, denied: true } : state,
        );
      }
      return state;
    }
    default:
      return null;
  }
}
