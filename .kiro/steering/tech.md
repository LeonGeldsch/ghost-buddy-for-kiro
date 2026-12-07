---
inclusion: always
---

# Ghost Buddy for Kiro: code, build and testing

Where files are and where new ones go: `structure.md`.

TypeScript (strict), compiled and bundled by esbuild; `tsc` only type checks. No runtime dependencies: everything in `devDependencies` (esbuild, typescript, @types/\*, eslint, typescript-eslint) stays out of the package. Do not add runtime dependencies without asking.

The package is `"type": "module"`. Sources and tests are ES modules with `.ts` extensions in their imports. Only erasable TypeScript is allowed: no `enum`, `namespace` or constructor parameter properties (`erasableSyntaxOnly`), because Node runs the tests and the build script from `.ts` directly by stripping the types. The bundle is `dist/extension.cjs`, because Kiro loads extensions with `require`.

## Extension side (`src/`)

- One recursive `fs.watch` on `~/.kiro/sessions` (FSEvents on macOS), with a 1 s polling fallback if it errors.
- Each transcript is tracked by byte offset; only new bytes are read. A newly seen file is read from its last 64 KB only, the first partial line is skipped, and only the final state of that catch-up is shown, without its mood (old moods are not news).
- Only sessions of this window are followed: `isMine` reads `workspacePaths`/`rootPaths` from the session's `session.json` and keeps it if a path is an open workspace folder or inside one (`sessionInFolders`). With no folder open, every session counts. A missing `session.json` is asked again later, not cached. Folder changes re-decide (`foldersChanged`).
- Per-session context (`newSessionContext`): `pending` (running tool calls by id), `waiting` (approval prompt open), `reply` (the turn's `Say` text).
- When the last parallel tool call finishes, the ghost shows the previous still-running one, or thinking.
- Every state is sent to the panel, so the panel can give each quick tool call its screen time. Events older than the shown state (by more than 1 s) are dropped.
- The watcher forgets sessions quiet for longer than `RECENT_MS` (10 minutes), at most once a minute, so a window open for days does not keep every session it has seen. A later write follows the session again from its tail, like a new one.
- `status()` reports counts for the Show Status command: sessions followed and skipped, lines read, lines that were not JSON, and unknown payload types (`unknownEventType` in `transcript.ts`, at most 10 kept). An unknown type means Kiro changed its format; add it to `KNOWN_EVENT_TYPES` once it is understood.
- The extension only uses `fs.openSync/readSync/readFileSync/statSync/readdirSync/watch`. Keep it read-only and network-free; that is part of the privacy promise in the README.

## Panel side (`media/`)

- CSP is `default-src 'none'` with a per-load nonce for the inline style and script; `localResourceRoots: []`. The panel can only run inline code, so `scripts/build.ts` inlines `ghost.css` and the bundled `media/panel/main.ts` into `dist/ghost.html`. Do not load panel files as webview resources; that would need a looser CSP. The build fails if the CSS or script contains `</style` or `</script`.
- At load time the extension fills `{{nonce}}`, `{{cspSource}}` and `{{minPoseMs}}` (the latter as `data-min-pose-ms` on `<body>`, read by `main.ts`).
- The body's `data-pose`, `data-mood`, `data-eyes`, `data-brows`, `data-mouth`, `data-extra` attributes select which SVG parts show; everything hidden by default (`.prop`, `.eyes`, `.brows`, `.mouth`, `.extra`). To add a face part: add the element with that class in `ghost.html`, add a `[data-x="name"] #id` selector to the show list in `ghost.css`, and reference the name from `POSES` or `MOODS` in `poses.ts`.
- Layers inside `#ghost` (float): `#lean` (rotate toward the prop) → `#shake` (mood shakes) → `#tail` (wiggle), `#face` (shift toward the target) → `#gaze` (eyes shift) → highlight clip group → `#pupils` (highlight offset). Props that float freely beside the ghost sit outside `#ghost`.
- Look strength comes from `look: [x, y]` and `lean` per pose; `apply()` scales them (face ×0.7/×0.8, gaze ×0.3, highlights placed by `highlightOffset` in `media/panel/highlight.ts`, which keeps them inside the eye; the loading animation's end points in `ghost.css` are kept equal to it by a test). Raising `look` can push the outer eye past the body outline; render and check.
- Timing (`queue.ts`): the only default is `ghostBuddy.minPoseSeconds` in `package.json`; `src/settings.ts` reads it from there and the panel derives every hold from it. Do not hard-code pose times elsewhere. Tool poses, loading included, hold the pose time (default 2.5 s; the loading bar fills in 90% of it); thinking at most 1 s; `oops`/`denied` moods the same, moods with `turnEnd` (`crashed`/`done`/`stopped`) twice that (`TURN_END_FACTOR`); idle 0. Thinking/idle between two real states are dropped from the queue. Past `CATCH_UP_AFTER_MS` (8 s) of backlog, tool poses play faster in proportion to the backlog, down to `FASTEST` (40%) of their time, and speed back up to normal as the queue drains; moods always keep their full time. If even the sped-up queue would lag more than `MAX_LAG_MS` (15 s), the oldest non-mood poses are dropped; moods are never dropped. A failure replaces the still-queued pose of the same tool.
- `waiting` never goes stale or falls asleep; other poses go idle after 3 minutes without events, and idle turns into sleeping after 3 minutes.
- `prefers-reduced-motion` turns all animation off.
- SVG gotcha: a CSS `transform` replaces an element's `transform` attribute. Put attribute transforms (scaling, positioning) on a wrapper and animate the inner element. Use `transform-box: view-box` with an explicit `transform-origin` for spins around a point (the spiral eyes); `fill-box` spins around the bounding box and wobbles for asymmetric shapes.

## Build and install

```sh
npm install
npx --yes @vscode/vsce package -o ghost-buddy-for-kiro.vsix
kiro --install-extension ghost-buddy-for-kiro.vsix --force
```

`vsce package` runs `npm run build` first (`vscode:prepublish`). Then **Developer: Reload Window**. The `.vsix`, `dist/` and `out/` are gitignored.

## Checks

| Command             | Use                                                                                                                                                                                             |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`     | Everything below: format check, lint, type check, build and tests. Run before committing                                                                                                        |
| `npm test`          | Build, then all tests (unit tests next to their files, plus `test/extension.test.ts`) with coverage; fails below 100% of lines, branches and functions in `src/` and `media/panel/`. About 10 s |
| `npm run lint`      | ESLint with typescript-eslint, including type-aware promise rules (`eslint.config.js`)                                                                                                          |
| `npm run typecheck` | `tsc`, strict; nothing is emitted (`tsconfig.json`)                                                                                                                                             |
| `npm run format`    | Prettier 3.7.4 with default settings (`.prettierrc`), the version the editor's Prettier extension bundles                                                                                       |

- Type checking is fully `strict` and covers `src/`, `media/panel/`, `scripts/` and `test/`. `any` is only allowed in tests and their doubles (the ESLint rule is off for `test/**/*.ts` and `**/*.test.ts`) and for the raw transcript payload in `src/transcript.ts`.
- TypeScript is pinned to 6.0.x, because typescript-eslint does not support TypeScript 7 yet (its peer range ends below 6.1).
- Building needs Node 22.18 or later (`engines.node`, `.nvmrc`), because `scripts/build.ts`, the tools and the tests run as TypeScript through Node's type stripping. The bundle targets Kiro's extension host, not this Node.
- `test/extension.test.ts` runs the built `dist/extension.cjs` with the built page, a fake `vscode` module (`test/helpers/fake-vscode.ts`) and a 0.05 s pose time. `media/panel/queue.test.ts` runs the queue on a fake clock. New behaviour gets a test (where it goes: `structure.md`).
- Run tests through `npm test`; its patterns pick up only `*.test.ts` files.
- Commit messages use Conventional Commits (`feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`), lowercase, present tense.
- CI runs `npm run check` on Linux, macOS and Windows (`.github/workflows/check.yml`). Tests must not depend on the platform: build expected paths with `path.resolve`, and set up folders a watcher should see before starting it (Node's recursive watch on Linux adds new folders with a delay).
- ESLint also runs type-aware rules for promises (`no-floating-promises`, also for VS Code's `Thenable`; `no-misused-promises`; `await-thenable`). Drop a result only on purpose, with `void` and a comment saying why.
- Coverage is 100% and enforced. It counts the sources (`src/`, `media/panel/`), measured by the unit tests; the end-to-end test runs the bundle, which is not counted. New code needs tests that reach every line and branch. If a branch can only be reached by faking the file system or the platform, mark it `/* node:coverage ignore next */` with a comment saying why. So far none needed one, and dead checks were removed instead.
- Things that touch the outside world take it as a parameter, so tests can pass their own: `TranscriptWatcher` takes `sessionsDir` and `pollMs`, `startPanel` takes the page, window, webview API and interval function.

Developer tools (`render`, `icon` and `probe` build first; they need `dist/`):

| Command                                      | Use                                                                                                                                                                         |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run render [-- <dir>]`                  | Render every preview-menu entry to PNG plus `sheet.png` (default `out/poses`). Headless Chrome; set `CHROME_PATH` if it is not in the usual place (`scripts/lib/chrome.ts`) |
| `npm run icon`                               | Re-render `media/icon.png` from the built panel                                                                                                                             |
| `npm run readme-image`                       | Re-render `docs/poses.png` for the README (every pose plus a failure, a denial and a broken turn). Re-render after visual changes                                           |
| `npm run probe -- <pose> [mood]`             | Computed face, gaze, highlight and lean transforms for one pose                                                                                                             |
| `npm run replay -- <messages.jsonl> [lastN]` | Replay a transcript through `stateFromEvent`; best regression check for parser changes on real (private) transcripts                                                        |
| `npm run live [-- <seconds>]`                | Watch live pose changes from real sessions working in the current folder                                                                                                    |

Visual changes are only verified when rendered: run `npm run render` and look at the PNGs. It renders every entry of the panel's preview menu, so new poses and moods are included automatically.

## Working gotchas

- Kiro does not let the agent run `kiro --install-extension` or `git push`. Give the user the commands instead of retrying.
- Steps that depend on each other (render, then compare; create a worktree, then use it) go in one shell command. Tool calls sent together can run in any order.
- Headless Chrome's `--virtual-time-budget` does not advance CSS animations: they stay on their first frame. The renders freeze animations on purpose; checking an animation's timing (the loading bar) needs a page running in real time.
- `kiro --install-extension` prints a `url.parse` deprecation warning. It comes from Kiro's own CLI, not from the extension, which does not use `url`.
- Format-on-save rewrites `.ts`, `.html`, `.css`, `.md` and `package.json` files after edits (line wrapping, blank lines). An edit can silently not apply when a later replacement targets the pre-format text. Re-read or `grep` to confirm after editing, and prefer one scripted edit with asserts for multi-part changes.
- `read_file` on a PNG that was just overwritten can return a stale cached image or "not found". Copy renders to a new file name before viewing them.
- npm may warn that esbuild's install script was not approved (`allow-scripts`). The build still works, because esbuild finds its platform binary through its optional dependency.
