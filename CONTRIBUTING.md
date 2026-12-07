# Contributing

Thanks for helping with Ghost Buddy for Kiro. It is a small hobby project, so
issues and pull requests are welcome, and small ones are easiest to review.

## Reporting a bug

Open an issue with the bug form. The two most useful things in it:

- **Your Kiro version and platform.** The ghost reads Kiro's session
  transcripts, whose format is internal to Kiro and can change with any update.
  Linux and Windows are less tested than macOS.
- **The output of "Ghost Buddy: Show Status"** (Command Palette, or the panel's
  "..." menu). It says what the ghost follows and whether the transcripts still
  look as expected. It contains counts and times only, nothing from your sessions.

Please do not paste transcript files (`~/.kiro/sessions/**/messages.jsonl`):
they contain everything said in a session, including code and commands.

## Making a change

You need Node.js 22.18 or later (`.nvmrc` pins 22).

```sh
npm install
npm run check
```

`npm run check` runs the format check, ESLint, the type check, the build and
the tests. It has to pass before a pull request can be merged; CI runs it on
Linux, macOS and Windows.

- **Tests:** coverage of `src/` and `media/panel/` is 100% and enforced.
  A unit test sits next to the file it tests, with the same name and
  `.test.ts`. See `.kiro/steering/structure.md` for where things go.
- **Visual changes:** render the poses with `npm run render` and look at the
  images in `out/poses/`. If the icon or the README image changed, re-render them
  with `npm run icon` and `npm run readme-image`.
- **Trying it in Kiro:** package and install it, then reload the window:

  ```sh
  npx @vscode/vsce package -o ghost-buddy-for-kiro.vsix
  kiro --install-extension ghost-buddy-for-kiro.vsix --force
  ```

- **Design decisions** (poses, moods, timing, what the ghost must not do) are in
  `.kiro/steering/product.md`. Please keep to them, or say in the pull request
  why one should change.

## Releasing

Releases are published by `.github/workflows/release.yml` when a version tag is
pushed. Only the maintainer can push tags.

1. Set `"version"` in `package.json` to the new version, for example `0.0.2`.
2. In `CHANGELOG.md`, move the `[Unreleased]` entries under a new
   `## [0.0.2] - <date>` heading. The workflow uses that section as the release
   notes and stops if it is missing.
3. Commit (`chore: release 0.0.2`), push to `main` and wait for CI to pass.
4. Tag and push the tag:

   ```sh
   git tag -a v0.0.2 -m "v0.0.2"
   git push origin v0.0.2
   ```

The workflow checks that the tag matches the version and is on `main`, runs
`npm run check`, publishes the `.vsix` to Open VSX and creates the GitHub
release with the `.vsix` attached.

## Privacy

The extension only reads transcripts, on the user's machine. It writes nothing,
makes no network requests and has no runtime dependencies. Changes that would
break any of that will not be merged.
