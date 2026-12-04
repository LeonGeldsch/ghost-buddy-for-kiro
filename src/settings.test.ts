import test from "node:test";
import assert from "node:assert/strict";
import manifest from "../package.json" with { type: "json" };
import { fake } from "../test/helpers/vscode.ts";
import { DEFAULT_POSE_SECONDS, poseSeconds } from "./settings.ts";

test("the default pose time comes from package.json", () => {
  const declared =
    manifest.contributes.configuration.properties["ghostBuddy.minPoseSeconds"]
      .default;
  assert.equal(DEFAULT_POSE_SECONDS, declared);
  fake.minPoseSeconds = undefined;
  assert.equal(poseSeconds(), declared);
});

test("the user's setting wins over the default", () => {
  fake.minPoseSeconds = 4;
  assert.equal(poseSeconds(), 4);
});
