---
name: release
description: Releases a new version of Ghost Buddy for Kiro to Open VSX and GitHub. Use when asked to "release", "cut a release" or "publish 0.0.x".
---

# Release Ghost Buddy for Kiro

Pushing a `v*` tag runs `.github/workflows/release.yml`, which publishes to Open VSX
(trusted publishing) and creates the GitHub release. This skill gets the repo to that
tag. The user's request to release is the permission to commit, push and tag.

## Steps

1. **Start clean.** On `main`, `git pull --ff-only`, working tree clean. If not, stop and ask.
2. **Check there is something to release.** `[Unreleased]` in `CHANGELOG.md` must have
   entries. If it is empty, say so and stop: a version needs a user-visible change.
3. **Pick the version.** Use the one the user named. Otherwise propose one from the
   entries (Semantic Versioning: Fixed only → patch, Added/Changed → minor; while below
   1.0.0 the user has bumped the patch) and ask.
4. **Bump and date.**
   - `npm version <v> --no-git-tag-version` (updates `package.json` and the lockfile).
     Not plain `npm version`: it would commit and tag before the changelog is dated, and
     the release workflow rejects a tag whose commit has no changelog section for it.
   - In `CHANGELOG.md`, add `## [<v>] - <today>` right below `## [Unreleased]`, so the
     entries move under it and `[Unreleased]` stays, empty.
5. **Check.** `npm run check`. On failure, stop and report; do not commit.
6. **Commit and push.** `git commit -am "chore: release <v>"`, `git push`. If Kiro
   blocks the push, give the user the command and wait.
7. **Wait for CI.** Poll
   `https://api.github.com/repos/LeonGeldsch/ghost-buddy-for-kiro/actions/runs?head_sha=<full sha>`
   until the Check run is `completed`. Anything but `success`: stop, report, do not tag.
8. **Tag.** `git tag -a v<v> -m "v<v>"`, `git push origin v<v>`. Tag last, so the tag
   only ever points at a commit that passed CI.
9. **Hand over the approval.** Find the Release run (`/actions/runs?event=push`) and
   give the user its link: Review deployments → tick `release` → Approve and deploy.
10. **Verify** once the run is `completed success`:
    - `https://open-vsx.org/api/leongeldsch/ghost-buddy-for-kiro`: `version` is `<v>`,
      `publishedWithTrustedPublishing` is `true`.
    - `https://api.github.com/repos/LeonGeldsch/ghost-buddy-for-kiro/releases/tags/v<v>`:
      has `ghost-buddy-for-kiro.vsix`, notes equal the changelog section.

## If the Release run fails

- **Before the Open VSX step** (tag/version/changelog check, `npm run check`,
  packaging): nothing is published. Delete the tag (`git push origin :v<v>`,
  `git tag -d v<v>`), fix, commit, and tag again.
- **"No trusted publisher matches the presented token":** the open-vsx.org
  registration differs from the workflow. The user checks owner `LeonGeldsch`, repo
  `ghost-buddy-for-kiro`, workflow `release.yml`, environment `release` (exact case).
- **After the Open VSX publish:** never publish the same version again; Open VSX
  rejects it. Create the GitHub release by hand from the tag with the `.vsix` from the
  run.
