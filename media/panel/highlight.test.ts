import test from "node:test";
import assert from "node:assert/strict";
import { highlightOffset } from "./highlight.ts";
import { MOODS, POSES } from "./poses.ts";

// The eye (rx 6, ry 8) and the highlight (r 2, 3 px above the eye's centre), as in ghost.html.
function insideEye([x, y]: [number, number]): boolean {
  const dy = y - 3;
  return (x / (6 - 2)) ** 2 + (dy / (8 - 2)) ** 2 <= 1;
}

test("the highlight stays inside the eye for every pose and mood", () => {
  const looks = [
    ...Object.values(POSES).map((p) => p.look),
    ...Object.values(MOODS).flatMap((m) => (m.look ? [m.look] : [])),
  ];
  for (const look of looks) {
    assert.ok(insideEye(highlightOffset(look)), `look ${look}`);
  }
});

test("looking down while coding puts the highlight below the eye's middle", () => {
  const [, y] = highlightOffset(POSES.coding.look);
  // y is relative to the highlight's rest spot, 3 px above the eye's centre.
  assert.ok(y - 3 > 0, `highlight at ${y - 3} px from the centre`);
});

test("a diagonal glance keeps the highlight away from the eye's edge", () => {
  for (const pose of ["terminal", "browsing"]) {
    const [x, y] = highlightOffset(POSES[pose].look);
    const reach = (x / 4) ** 2 + ((y - 3) / 6) ** 2;
    assert.ok(
      reach < 0.75,
      `${pose}: ${reach.toFixed(2)} of the way to the edge`,
    );
  }
});

test("the loading animation's end points match the rule", () => {
  // Kept by hand in ghost.css (@keyframes follow-pupils).
  const [x, y] = highlightOffset([10, -4.17]);
  assert.deepEqual([x.toFixed(2), y.toFixed(2)], ["1.55", "-1.55"]);
});
