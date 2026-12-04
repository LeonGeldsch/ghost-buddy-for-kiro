import * as vscode from "vscode";
import manifest from "../package.json" with { type: "json" };

// The pose time default is written once, in package.json; everything else reads it.
export const DEFAULT_POSE_SECONDS: number =
  manifest.contributes.configuration.properties["ghostBuddy.minPoseSeconds"]
    .default;

export function poseSeconds(): number {
  return vscode.workspace
    .getConfiguration("ghostBuddy")
    .get("minPoseSeconds", DEFAULT_POSE_SECONDS);
}
