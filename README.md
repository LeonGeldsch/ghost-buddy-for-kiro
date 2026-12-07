# Ghost Buddy for Kiro

A small ghost in the Kiro IDE sidebar that acts out what the Kiro agent is doing.
It types on a laptop while the agent edits files, puts on glasses to read,
gazes at a floating browser during web searches, and turns toward a terminal
when a command runs. It reacts to errors, waves when it needs your input, and
naps when nothing has happened for a while.

![The ghost's poses and moods](docs/poses.png)

This is an unofficial hobby project. It is not made by, or affiliated with, the
Kiro team.

## Poses and moods

| Pose              | When                                                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------- |
| Thinking          | The agent is working between tool calls                                                              |
| Reading           | File reads, searches and directory listings                                                          |
| Writing code      | File writes and edits                                                                                |
| Browsing the web  | Web fetches, web searches and browser tools                                                          |
| Running a command | Shell commands                                                                                       |
| Using a tool      | MCP and other tools                                                                                  |
| Loading a tool    | The agent loads a tool's description before using it; "Loading instructions" for skills and steering |
| Summoning helpers | Workflows and sub-agents                                                                             |
| Waiting for you   | A tool approval prompt is open, or the agent's reply ends with a question                            |
| Napping           | Nothing has happened for 3 minutes                                                                   |

| Mood                           | When                                                                                                                       |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Command failed, Edit failed, … | A tool call fails. The label names what failed: a command, an edit, a read, a web request, a workflow call or another tool |
| Not allowed…                   | A tool call is denied or blocked                                                                                           |
| Something broke                | A turn ends in an error                                                                                                    |
| Stopped!                       | A turn is cancelled                                                                                                        |
| Done                           | A turn that ran tools finishes without asking you anything                                                                 |

## Install

In Kiro, open the Extensions view, search for **Ghost Buddy for Kiro** and click
**Install**. Kiro gets its extensions from
[Open VSX](https://open-vsx.org/extension/leongeldsch/ghost-buddy-for-kiro).
The **Ghost Buddy** panel appears in the Explorer sidebar; expand it and drag it
where you like.

Each version's `.vsix` is also attached to its
[GitHub release](https://github.com/LeonGeldsch/ghost-buddy-for-kiro/releases).
Install it with `kiro --install-extension ghost-buddy-for-kiro.vsix`, then run
**Developer: Reload Window**.

### From source

You need Node.js 22.18 or later (the build script runs TypeScript directly;
`.nvmrc` pins 22). The built extension itself runs in Kiro's own runtime.

```sh
git clone <this repo> ghost-buddy-for-kiro
cd ghost-buddy-for-kiro
npm install
npx @vscode/vsce package -o ghost-buddy-for-kiro.vsix
kiro --install-extension ghost-buddy-for-kiro.vsix --force
```

Then run **Developer: Reload Window**.

## Use

- **Preview a pose:** click ▶ in the panel's title bar, or run **Ghost Buddy:
  Preview Pose** from the Command Palette. Pick a pose or mood, or **Play all**.
  While a preview runs, the ▶ button turns into ■; click it to stop.
- **When the ghost stops moving:** run **Ghost Buddy: Show Status** from the
  Command Palette or the panel's "..." menu. It says which sessions the ghost
  follows, when it last saw an event, and whether Kiro's transcripts still look
  as expected. A Kiro update that changes their format shows up there first.
- **Minimum pose time:** set `ghostBuddy.minPoseSeconds` (default 2.5, range 0 to
  15). Quick tool calls are queued so each one stays visible at least that long.
  When the queue falls far behind, poses play faster until the ghost catches up.

## How it works

Kiro writes each session's events to
`~/.kiro/sessions/<group>/sess_<id>/messages.jsonl` as it runs. The extension
watches that folder, reads only the lines added since its last read, and maps
each event (tool call, tool result, approval prompt, turn end) to a pose or
mood. It needs no hooks and no changes to your Kiro configuration.

That file format is internal to Kiro and undocumented, so a Kiro update can
change it and break the ghost. The parsing lives in `stateFromEvent` in
`src/transcript.ts`.

## Privacy

The transcript files contain everything said in each session, including code,
commands and file contents. The extension only reads them, on your machine. It
writes nothing, makes no network requests, and keeps only the current pose, the
tool name and a short label (a file name, URL, query or command description) in
memory.

## Limitations

- Tested only in Kiro IDE on macOS. Linux may work; Windows and plain VS Code
  without Kiro are untested.
- The ghost follows only sessions that work in a folder of the open workspace
  (worktrees inside it count). Kiro Crew workers and other sessions elsewhere
  are ignored. When several matching sessions run at once, the most recent event
  wins, so there is one ghost for all of them.

## License

MIT. See [LICENSE](LICENSE).

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to report bugs and make changes.

The extension is TypeScript in `src/`, and the panel is `media/ghost.html`,
`media/ghost.css` and the TypeScript in `media/panel/`. `npm run build` bundles them
with esbuild into `dist/`, which is what the package ships; `vsce package` runs
the build automatically. The panel's CSS and script are inlined into the page,
because the panel only allows inline code. There are no runtime dependencies.

| Command             | What it does                                    |
| ------------------- | ----------------------------------------------- |
| `npm run check`     | Format check, lint, type check, build and tests |
| `npm test`          | Build and run the tests (`node:test`)           |
| `npm run lint`      | ESLint                                          |
| `npm run typecheck` | Type checks with TypeScript (`tsc`, strict)     |
| `npm run format`    | Formats everything with Prettier                |

Developer tools in `scripts/`:

| Command                              | What it does                                                                                                         |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `npm run render [-- <dir>]`          | Renders every pose and mood to PNG with headless Chrome, plus a contact sheet (`CHROME_PATH` if Chrome is not found) |
| `npm run readme-image`               | Re-renders `docs/poses.png`, the image at the top of this README                                                     |
| `npm run icon`                       | Re-renders `media/icon.png` from the panel                                                                           |
| `npm run probe -- <pose> [mood]`     | Prints the computed face, eye and body transforms for one pose                                                       |
| `npm run replay -- <messages.jsonl>` | Replays a transcript and prints the poses and moods it produces                                                      |
| `npm run live [-- <seconds>]`        | Prints live pose changes from real sessions in the current folder                                                    |
