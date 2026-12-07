---
inclusion: always
---

# Ghost Buddy for Kiro: product and design decisions

Ghost Buddy for Kiro is a Kiro IDE extension that shows a ghost in a sidebar panel (Explorer view `ghostBuddy.view`, styled like the Houston panel). The ghost acts out what the Kiro agent is doing, live, by reading Kiro's session transcripts. It is an unofficial hobby project, not affiliated with Kiro.

## Poses

A pose is driven by the tool the agent is running. The ghost turns its face and leans toward the prop it uses.

| Pose                                              | Triggered by                                                                                         | Prop and direction                                              |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `idle` (Floating around)                          | Turn ended                                                                                           | none, looks straight ahead                                      |
| `thinking`                                        | Between tool calls, user prompt                                                                      | thought bubble with "?", hand on chin                           |
| `reading`                                         | `read`, `grep`, `glob`, `search`, `list`, `find` tools                                               | book and round glasses, eyes scan, looks down                   |
| `coding` (Writing code)                           | `write`, `str_replace`, `edit`, `rename`, `relocate`, `append` tools                                 | laptop, typing hands, code symbols rise, looks down             |
| `browsing`                                        | `web_fetch`, web search, browser and Playwright tools                                                | floating browser, upper right                                   |
| `terminal`                                        | `bash`, `shell`, `command`, `process` tools                                                          | terminal with blinking cursor, upper left                       |
| `tinkering` (Using a tool)                        | MCP and any other tool                                                                               | two meshing gears, right                                        |
| `loading` (Loading a tool / Loading instructions) | `load_resource` (exact name); "instructions" when the id is a skill, steering or power, not `tool::` | progress bar fills over the head, eyes follow its end, looks up |
| `summoning`                                       | `workflow`, `subagent`, `send_message` tools                                                         | mini ghosts orbit, ghost looks around                           |
| `waiting` (Waiting for you)                       | tool approval prompt open, or the reply ends with a question                                         | waves next to an amber "!", smiles                              |
| `sleeping` (Napping)                              | 3 minutes of idle                                                                                    | closed eyes, Zzz                                                |

`classifyTool` in `src/transcript.ts` maps tool names to poses with ordered regexes. Browsing is checked first, so `playwright_browser_*` is browsing, not tinkering.

## Moods

A mood is layered on top of a pose for a few seconds, then fades back to the pose.

| Mood                        | Triggered by                                    | Look                                                                                    |
| --------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------- |
| `oops`                      | A tool result with `success: false`             | `>_<` eyes, frown, sweat drop, short shake, prop outline turns red                      |
| `denied` (Not allowed…)     | A tool denied by the user or blocked by Kiro    | sad brows, tears, pale body, prop outline red                                           |
| `crashed` (Something broke) | Turn ends with `session_pause` status `failed`  | spinning spiral eyes, stars circling the head, sticking plaster, wavy mouth, woozy sway |
| `done` (Done)               | Turn ran a tool, ends without error or question | happy arc eyes, smile, green check pops in upper right, green label, small hop          |
| `stopped` (Stopped!)        | Turn ends with `session_pause` status `aborted` | normal eyes with raised brows, small "o" mouth, red "!", small jump                     |

The `oops` label names what failed, from the pose of the tool that failed (`FAILED` in `media/panel/poses.ts`, the only copy):

| Pose      | Label                  |
| --------- | ---------------------- |
| terminal  | Command failed         |
| coding    | Edit failed            |
| reading   | Couldn't read that     |
| browsing  | Couldn't load that     |
| summoning | Workflow call failed   |
| tinkering | Tool failed            |
| loading   | Couldn't load the tool |

On the gears pose, both `oops` and `denied` freeze the gears (`animation-play-state: paused`). Only `oops` adds smoke and sparks, because a denied tool never ran, so nothing broke.

## Decisions the owner made (keep these)

- **Less cute.** Eyes are `rx 6 ry 8` with `r 2` highlights, cheeks are small and faint (opacity about .45), the smile is narrow. Do not bring back big shiny eyes or bright cheeks.
- **Subtle motion.** Movements were toned down twice: float 6 px over 3.4 s, tail wiggle `skewX(1.5deg)` over 2.2 s, lean at most 10°. Prefer smaller and slower when adding motion.
- **No X eyes.** X eyes read as dead. "Something broke" uses spiral eyes, which must be true Archimedean spirals (generated, about 1.6 turns) spinning around each eye's own centre.
- **"Stopped!" must not look scary.** Big white staring eyes were rejected. It uses the normal eyes plus raised brows.
- **"Waiting for you" smiles.** An "o" mouth was rejected as odd for waiting.
- **No repeated-failure mood.** An earlier "Ugh/Hmm, not again" mood for two or more failures in a row was removed. Every failure uses `oops`, with a label that says what failed. Do not reintroduce failure counting.
- **Labels must say what happened**, not express a feeling ("Command failed", not "Oops!").
- **Waiting counts both** numbered choices and replies ending in a question.
- **Minimum pose time is a setting** (`ghostBuddy.minPoseSeconds`, default 2.5, lowered from 3), because fast tool calls were otherwise invisible.
- **Only this workspace's sessions.** The ghost follows only sessions working in a folder of the open workspace, so Kiro Crew workers and other projects' sessions do not move it. A setting to follow every session was offered and declined; do not add one.
- **The highlight on the head** follows the head curve (`A34,34` arc) and must stay inside the purple outline. It is meant to be subtle.
- **White eye highlights** must stay inside the eyes when the ghost looks sideways; they are clipped to the eye shape (`#eye-clip`) and their offset is kept inside a smaller ellipse within the eye (`highlightOffset` in `media/panel/highlight.ts`), so diagonal glances (terminal, browsing) do not touch the edge. Looking down (coding, reading) puts the highlight below the eye's middle.

## Preview menu

`Ghost Buddy: Preview Pose` (▶ in the panel title bar) lists every combination, built by `previewList()` in `media/panel/poses.ts` from `POSES`, `MOODS` and `FAILED`: Poses (every pose), Tool failed and Not allowed (every pose with a `FAILED` label), Turn ended (every mood with `turnEnd`). That is 28 entries today. "Play all" goes through all of them. A new pose or mood appears in the menu and in `test/preview.js` on its own; add an `example` (and `kind` for a tool pose) so its preview has a detail line. Previews replace whatever is queued in the panel. While any preview runs (a single one or Play all), the ▶ title-bar button turns into ■ (`ghostBuddy.stopPreview`, context key `ghostBuddy.previewing`); stopping shows what the agent is doing. A real agent event or closing the panel also ends the preview.

## Name, icon and license

- The name is "Ghost Buddy for Kiro" (IDs `ghostBuddy.*`, extension `ghost-buddy-for-kiro`): "for Kiro" says what it works with, without looking like an official Kiro product. It is unofficial and not affiliated with Kiro; the README says so.
- The icon is the waving pose without the "!", which sets it apart from Kiro's plain ghost logo.
- License: MIT, copyright "LeonGeldsch".
- Published on Open VSX in the namespace `leongeldsch` (`"publisher"` in `package.json`), so the extension ID is `leongeldsch.ghost-buddy-for-kiro`. It can never change without losing the installs.
