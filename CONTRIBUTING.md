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

You need Node.js 22.18 or later (`.nvmrc` pins 22); `npm install` stops on
older versions.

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
pushed. Only the maintainer can push tags and approve a release. In Kiro, asking
the agent to "release 0.0.3" runs these steps through the `release` skill
(`.kiro/skills/release/SKILL.md`); only the approval in step 5 is left to you.

1. Set the new version, for example `0.0.3`:

   ```sh
   npm version 0.0.3 --no-git-tag-version
   ```

   `--no-git-tag-version`, because plain `npm version` commits and tags before
   the changelog is dated.

2. In `CHANGELOG.md`, add a `## [0.0.3] - <date>` heading right below
   `## [Unreleased]`, so the entries move under it. The workflow uses that
   section as the release notes and stops if it is missing.
3. Run `npm run check`, commit (`chore: release 0.0.3`), push to `main` and
   wait for CI to pass.
4. Tag and push the tag:

   ```sh
   git tag -a v0.0.3 -m "v0.0.3"
   git push origin v0.0.3
   ```

5. Approve the Release run: in the Actions tab, open it, then **Review
   deployments**, tick `release` and **Approve and deploy**.

The workflow checks that the tag matches the version and is on `main`, runs
`npm run check`, publishes the `.vsix` to Open VSX and creates the GitHub
release with the `.vsix` attached.

If the run fails before the Open VSX step, nothing is published: delete the tag
(`git push origin :v0.0.3`, `git tag -d v0.0.3`), fix the problem and tag again.
If it fails after publishing, do not publish the same version again (Open VSX
rejects it); create the GitHub release by hand from the tag instead.

## Privacy

The extension only reads transcripts, on the user's machine. It writes nothing,
makes no network requests and has no runtime dependencies. Changes that would
break any of that will not be merged.
