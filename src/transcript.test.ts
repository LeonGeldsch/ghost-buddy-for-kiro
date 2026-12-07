import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyTool,
  newSessionContext,
  questionAtEnd,
  unknownEventType,
  stateFromEvent,
  type GhostState,
  type SessionContext,
} from "./transcript.ts";

const at = "2026-11-27T14:00:00Z";
// Every event in these tests produces a state, except where the test checks for null.
const event = (payload: Record<string, unknown>, ctx?: SessionContext) =>
  stateFromEvent({ timestamp: at, payload }, ctx) as GhostState;

test("tool names map to poses", () => {
  const cases = {
    fs_write: "coding",
    str_replace: "coding",
    semantic_rename: "coding",
    read_file: "reading",
    grep_search: "reading",
    list_directory: "reading",
    web_fetch: "browsing",
    remote_web_search: "browsing",
    // Browsing is checked first, so browser tools are not "reading" or "tinkering".
    playwright_browser_navigate: "browsing",
    execute_bash: "terminal",
    run_workflow: "summoning",
    send_message: "summoning",
    load_resource: "loading",
    memory: "tinkering",
    "context-7_resolve-library-id": "tinkering",
  };
  for (const [name, pose] of Object.entries(cases)) {
    assert.equal(classifyTool(name), pose, name);
  }
});

test("only load_resource is a load, not tools with 'load' in their name", () => {
  assert.notEqual(classifyTool("upload_file"), "loading");
  assert.notEqual(classifyTool("download"), "loading");
});

test("deferred tools are unwrapped to the real tool and its arguments", () => {
  const s = event({
    type: "tool_call",
    toolName: "tool_call",
    args: {
      tool_id: "tool::remote_web_search",
      arguments: { query: "ghosts" },
    },
  });
  assert.equal(s.state, "browsing");
  assert.equal(s.tool, "remote_web_search");
  assert.equal(s.detail, "ghosts");
});

test("a load says whether it loads a tool or instructions", () => {
  const tool = event({
    type: "tool_call",
    toolName: "load_resource",
    args: { id: "tool::gc-devx::jenkins_getJob" },
  });
  assert.deepEqual(
    [tool.state, tool.detail, tool.loads],
    ["loading", "jenkins_getJob", "tool"],
  );
  const skill = event({
    type: "tool_call",
    toolName: "load_resource",
    args: { id: "skill::code-walkthrough" },
  });
  assert.deepEqual(
    [skill.detail, skill.loads],
    ["code-walkthrough", "instructions"],
  );
});

test("a failed tool shows oops on the pose of the tool that failed", () => {
  const ctx = newSessionContext();
  event(
    {
      type: "tool_call",
      toolCallId: "t1",
      toolName: "execute_bash",
      args: { command: "npm test" },
    },
    ctx,
  );
  const s = event(
    { type: "tool_result", toolCallId: "t1", success: false, status: "failed" },
    ctx,
  );
  assert.deepEqual(
    [s.state, s.mood, s.detail],
    ["terminal", "oops", "npm test"],
  );
});

test("a denied tool shows the denied mood, not oops", () => {
  const ctx = newSessionContext();
  event(
    {
      type: "tool_call",
      toolCallId: "t1",
      toolName: "execute_bash",
      status: "denied",
      args: {},
    },
    ctx,
  );
  const s = event(
    { type: "tool_result", toolCallId: "t1", success: false },
    ctx,
  );
  assert.equal(s.mood, "denied");
});

test("when the last parallel tool finishes, the still-running one shows again", () => {
  const ctx = newSessionContext();
  event(
    {
      type: "tool_call",
      toolCallId: "a",
      toolName: "read_file",
      args: { path: "/x/a.js" },
    },
    ctx,
  );
  event(
    { type: "tool_call", toolCallId: "b", toolName: "execute_bash", args: {} },
    ctx,
  );
  const afterB = event(
    { type: "tool_result", toolCallId: "b", success: true },
    ctx,
  );
  assert.deepEqual([afterB.state, afterB.detail], ["reading", "a.js"]);
  const afterA = event(
    { type: "tool_result", toolCallId: "a", success: true },
    ctx,
  );
  assert.equal(afterA.state, "thinking");
});

test("an open approval prompt waits and ignores assistant lines until answered", () => {
  const ctx = newSessionContext();
  event(
    { type: "tool_call", toolCallId: "t1", toolName: "execute_bash", args: {} },
    ctx,
  );
  const w = event(
    {
      type: "pending_interaction",
      toolCallId: "run_command_t1",
      question: "Run it?",
    },
    ctx,
  );
  assert.deepEqual([w.state, w.tool], ["waiting", "execute_bash"]);
  assert.equal(
    event({ type: "assistant", operationType: "Say", content: "x" }, ctx),
    null,
  );
  const r = event(
    {
      type: "interaction_resolved",
      toolCallId: "run_command_t1",
      selectedOption: "accept",
    },
    ctx,
  );
  assert.equal(r.state, "terminal");
});

test("turn end: failed is 'crashed', aborted is 'stopped'", () => {
  const pause = (status: string) =>
    event({
      type: "session_event",
      category: "session_pause",
      context: { status },
    });
  assert.equal(pause("failed").mood, "crashed");
  assert.equal(pause("aborted").mood, "stopped");
  assert.equal(pause("success"), null);
});

test("a turn that ran a tool ends as done", () => {
  const turn = (...payloads: Record<string, unknown>[]) => {
    const ctx = newSessionContext();
    event({ type: "turn_start" }, ctx);
    for (const p of payloads)
      stateFromEvent({ timestamp: at, payload: p }, ctx);
    return event({ type: "turn_end" }, ctx);
  };
  const ran = { type: "tool_call", toolCallId: "t", toolName: "read_file" };
  const pause = (status: string) => ({
    type: "session_event",
    category: "session_pause",
    context: { status },
  });
  assert.deepEqual(
    [turn(ran).state, turn(ran).mood],
    ["idle", "done"],
    "a tool ran, no pause written",
  );
  assert.equal(turn(ran, pause("success")).mood, "done");
  assert.equal(turn().mood, undefined, "a chat reply without tools");
  assert.equal(
    turn({ ...ran, status: "denied" }).mood,
    undefined,
    "the only tool was denied",
  );
  assert.equal(turn(ran, pause("failed")).mood, undefined, "already crashed");
  assert.equal(turn(ran, pause("aborted")).mood, undefined, "already stopped");
  const asks = turn(ran, {
    type: "assistant",
    operationType: "Say",
    content: "Should I commit?",
  });
  assert.deepEqual([asks.state, asks.mood], ["waiting", undefined]);
});
test("the next turn starts without the last turn's tools or failure", () => {
  const ctx = newSessionContext();
  event({ type: "tool_call", toolCallId: "t", toolName: "read_file" }, ctx);
  event(
    {
      type: "session_event",
      category: "session_pause",
      context: { status: "failed" },
    },
    ctx,
  );
  event({ type: "turn_start" }, ctx);
  assert.deepEqual([ctx.ranTool, ctx.broken], [false, false]);
  event({ type: "tool_call", toolCallId: "u", toolName: "read_file" }, ctx);
  assert.equal(event({ type: "turn_end" }, ctx).mood, "done");
  assert.equal(
    event({ type: "turn_end" }, ctx).mood,
    undefined,
    "turn_end resets too",
  );
});
test("a reply that ends with a question makes the ghost wait", () => {
  const ctx = newSessionContext();
  event(
    {
      type: "assistant",
      operationType: "Say",
      content: "Done. Should I commit?",
    },
    ctx,
  );
  const s = event({ type: "turn_end" }, ctx);
  assert.deepEqual([s.state, s.detail], ["waiting", "Should I commit?"]);
});

test("questionAtEnd: numbered choices, plain questions and statements", () => {
  assert.equal(
    questionAtEnd("> **Which one?**\n>\n> 1. A\n> 2. B"),
    "Which one?",
  );
  assert.equal(questionAtEnd("> 1. A\n> 2. B"), "Pick an option");
  assert.equal(
    questionAtEnd("All set. Want me to ship it?"),
    "Want me to ship it?",
  );
  // A question earlier in the reply that is then answered does not count.
  assert.equal(questionAtEnd("Why? Because it was stale.\nFixed it."), "");
});

test("events without a usable payload keep the current state", () => {
  assert.equal(stateFromEvent({}), null);
  assert.equal(stateFromEvent({ payload: "text" as never }), null);
  assert.equal(
    event({ type: "session_metadata" }),
    null,
    "types the ghost ignores",
  );
  assert.equal(event({ type: "session_event", category: "steering" }), null);
});

test("an event without a timestamp is dated now", () => {
  const before = Date.now();
  const s = stateFromEvent({ payload: { type: "user" } })!;
  assert.ok(s.ts >= before);
});

test("a new turn or prompt clears running tools and the reply", () => {
  const ctx = newSessionContext();
  event(
    { type: "tool_call", toolCallId: "t", toolName: "read_file", args: {} },
    ctx,
  );
  ctx.reply = "old text?";
  ctx.waiting = true;
  assert.equal(event({ type: "turn_start" }, ctx).state, "thinking");
  assert.equal(ctx.pending.size, 0);
  assert.equal(ctx.reply, "");
  event(
    { type: "tool_call", toolCallId: "u", toolName: "read_file", args: {} },
    ctx,
  );
  assert.equal(event({ type: "user" }, ctx).state, "thinking");
  assert.equal(ctx.pending.size, 0);
});

test("rejecting an approval logs a user entry, which is not a new prompt", () => {
  const ctx = newSessionContext();
  event({ type: "pending_interaction", toolCallId: "x", question: "?" }, ctx);
  assert.equal(
    stateFromEvent({ timestamp: at, payload: { type: "user" } }, ctx),
    null,
  );
  const rejected = stateFromEvent(
    {
      timestamp: at,
      payload: { type: "interaction_resolved", selectedOption: "reject" },
    },
    ctx,
  );
  assert.equal(
    rejected,
    null,
    "the denied tool call that follows says what happened",
  );
});

test("reasoning is not reply text, and assistant lines wait while tools run", () => {
  const ctx = newSessionContext();
  assert.equal(
    event(
      { type: "assistant", operationType: "Reasoning", content: "Hmm?" },
      ctx,
    ).state,
    "thinking",
  );
  assert.equal(ctx.reply, "");
  event({ type: "assistant", operationType: "Say", content: 7 }, ctx);
  assert.equal(ctx.reply, "", "non-text content is skipped");
  event(
    { type: "tool_call", toolCallId: "t", toolName: "read_file", args: {} },
    ctx,
  );
  assert.equal(
    stateFromEvent({ timestamp: at, payload: { type: "assistant" } }, ctx),
    null,
  );
});

test("approval prompts match a running tool by id suffix, or none", () => {
  const ctx = newSessionContext();
  event(
    {
      type: "tool_call",
      toolCallId: "abc",
      toolName: "execute_bash",
      args: {},
    },
    ctx,
  );
  assert.equal(
    event({ type: "pending_interaction", toolCallId: "run_command_abc" }, ctx)
      .tool,
    "execute_bash",
  );
  const none = event({ type: "pending_interaction", toolCallId: "other" }, ctx);
  assert.deepEqual([none.tool, none.detail], ["", ""]);
  assert.equal(
    event({ type: "pending_interaction" }, ctx).tool,
    "",
    "no id at all",
  );
});

test("a result for an unknown tool call shows a generic failure", () => {
  const s = event({ type: "tool_result", toolCallId: "ghost", success: false });
  assert.deepEqual([s.state, s.mood, s.tool], ["tinkering", "oops", ""]);
  assert.equal(
    event({ type: "tool_result", toolCallId: "ghost", success: true }).state,
    "thinking",
  );
});

test("the detail line comes from the first useful argument", () => {
  const detail = (args: unknown) =>
    event({ type: "tool_call", toolName: "execute_bash", args }).detail;
  assert.equal(
    detail({ description: "Run tests", command: "npm test" }),
    "Run tests",
  );
  assert.equal(detail({ path: "/a/b/c.ts" }), "c.ts");
  assert.equal(detail({ url: "https://x.dev" }), "https://x.dev");
  assert.equal(
    detail({ path: "", query: "q" }),
    "q",
    "empty values are skipped",
  );
  assert.equal(detail({ other: 1 }), "");
  assert.equal(detail(null), "");
  assert.equal(detail("text"), "");
  assert.equal(
    detail({ command: "a  \n  b" }),
    "a b",
    "whitespace is collapsed",
  );
  assert.equal(detail({ command: "x".repeat(100) }).length, 80);
});

test("deferred tools without a tool id, and odd loads, are handled", () => {
  assert.equal(
    event({ type: "tool_call", toolName: "tool_call", args: {} }).tool,
    "tool_call",
  );
  assert.equal(
    event({
      type: "tool_call",
      toolName: "tool_call",
      args: { tool_id: "tool::" },
    }).tool,
    "",
  );
  const bare = event({ type: "tool_call", toolName: "load_resource" });
  assert.deepEqual(
    [bare.state, bare.detail, bare.loads],
    ["loading", "", "instructions"],
  );
  assert.equal(event({ type: "tool_call" }).tool, "", "no tool name");
});

test("a numbered list after a plain paragraph asks to pick an option", () => {
  assert.equal(
    questionAtEnd("Here are the options.\n> 1. A\n> 2. B"),
    "Pick an option",
  );
});

test("event types the ghost does not know are recognised", () => {
  assert.equal(unknownEventType({ payload: { type: "tool_call" } }), null);
  assert.equal(
    unknownEventType({ payload: { type: "session_metadata" } }),
    null,
    "known, but ignored",
  );
  assert.equal(
    unknownEventType({ payload: { type: "tool_started" } }),
    "tool_started",
  );
  assert.equal(unknownEventType({ payload: {} }), "(none)");
  assert.equal(unknownEventType({}), "(none)");
});
