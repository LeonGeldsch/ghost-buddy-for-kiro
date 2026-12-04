---
inclusion: always
---

# Kiro transcript format (what the ghost reads)

The ghost has no API from Kiro. It reads the session transcripts Kiro writes to disk. This format is internal to Kiro and undocumented; everything below was found by inspecting real files on macOS with Kiro IDE in November 2026. Re-verify against real transcripts before relying on a detail, and parse defensively.

## Why transcripts and not hooks

Kiro hooks (`PreToolUse`, `PostToolUse`, `Stop` in `.kiro/hooks/*.json`) were tried first. They start a shell process on every tool call, their stdout is added to the agent's context, and a non-zero exit blocks the tool. Global hooks in `~/.kiro/hooks/` are only documented for CLI V3. Transcripts cost nothing per call and need no setup, which is the same fallback Pixel Agents uses for Claude Code. There is no extension API: `kiro.kiro-agent` exports nothing and has no event commands.

## Location

`~/.kiro/sessions/<16-hex group>/sess_<uuid>/messages.jsonl`, one JSON object per line, appended live. A `tool_call` line is written before the tool runs. A group folder's mtime does not change when a transcript inside it grows, so every session folder has to be checked when scanning for recent files. `session.json` beside it holds the title and workspace paths.

## Line shape

```json
{ "id": "...", "timestamp": "2026-11-27T14:30:57.347Z", "payload": { "type": "...", ... } }
```

## Payload types the ghost uses

| `payload.type`         | Fields used                                                                    | Meaning                                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `turn_start`           |                                                                                | A turn begins                                                                                                                                                                  |
| `user`                 |                                                                                | User message. Also logged when the user rejects an approval prompt, which is not a new prompt                                                                                  |
| `assistant`            | `operationType` (`Reasoning` or `Say`), `content`                              | Model output. Only `Say` is shown to the user                                                                                                                                  |
| `tool_call`            | `toolCallId`, `toolName`, `args`, `status`                                     | A tool call. Deferred tools appear as `toolName: "tool_call"` with the real id in `args.tool_id` (for example `tool::remote_web_search`) and the real args in `args.arguments` |
| `tool_result`          | `toolCallId`, `status`, `success`, `content`, `kind`                           | Result. `status: "approved"` only records a granted permission; the tool is still running                                                                                      |
| `pending_interaction`  | `interactionType: "tool_approval"`, `toolCallId`, `question`, `options`        | An approval prompt is open. `toolCallId` may carry a prefix such as `run_command_<toolCallId>`                                                                                 |
| `interaction_resolved` | `toolCallId`, `selectedOption` (`accept`, `always-accept`, `reject`)           | The prompt was answered                                                                                                                                                        |
| `session_event`        | `category: "session_pause"`, `context.status` (`success`, `failed`, `aborted`) | Turn end status                                                                                                                                                                |
| `turn_end`             |                                                                                | The turn is over                                                                                                                                                               |

Other types seen and ignored: `session_metadata` (very frequent: `creditSplit`, `contextUsage`), `usage_summary`, `session_start`, `steering_inclusion`, `agent_note`, `sub_agent_start`, `sub_agent_complete`. Both lists together are `KNOWN_EVENT_TYPES` in `src/transcript.ts`; any other type is reported by Show Status as a sign of a format change. In 604 transcripts (December 2026) no other type occurred.

## Facts the parser depends on

- A failed tool has `success: false`; `status` may be `failed` or missing.
- A blocked or rejected tool shows `tool_call` with `status: "denied"`, then a `tool_result` with `success: false`. Kiro's own command blocks (for example on `~/.ssh`) look the same as a user rejection.
- Exit codes of shell commands are only in the result text (`Exit Code: N`); `success` already reflects them.
- `pending_interaction` is often followed within milliseconds by `assistant` lines while the prompt is still open, so the ghost ignores `assistant` and `user` while `ctx.waiting` is set.
- A reply that asks the user something is detected at `turn_end` from the concatenated `Say` text of the turn (`questionAtEnd`): a final `> 1. …` quoted numbered list, or a last line ending in `?`.
- Session folders also exist for workflow step sessions, Kiro CLI and Kiro Crew agents. The ghost keeps only those whose `session.json` `workspacePaths` (or `rootPaths`) lie in the open workspace; Crew workers run in `~/workplace/kirocrew-workspace` and are skipped. Among matching sessions, the most recent event wins.

## Privacy

Transcripts contain everything in a session (code, commands, file contents). The extension only reads them, keeps only the pose, tool name and a short detail string in memory, writes nothing and makes no network requests.
