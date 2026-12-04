// Checks that the page has the parts every pose and mood needs. Each part is hidden
// until a rule like `[data-pose="reading"] #p-book` in ghost.css shows it, and the
// element must exist in ghost.html. Coverage cannot catch a forgotten rule or
// element: the panel runs fine without them, the ghost just looks wrong.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { MOODS, POSES } from "./poses.ts";

const read = (file: string) =>
  fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const css = read("ghost.css");
const html = read("ghost.html");

const ids = new Set([...html.matchAll(/\bid="([\w-]+)"/g)].map((m) => m[1]));

// The selectors of rules that show a part (display: inline). Other rules, like
// animations, mention parts too but do not make them visible.
const showSelectors = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter((m) => /display:\s*inline\b/.test(m[2]))
  .flatMap((m) => m[1].split(","))
  .map((sel) => sel.trim());

/** The ids that show rules like `[data-<attr>="<value>"] #id` make visible. */
function shown(attr: string, value: string): string[] {
  const rule = new RegExp(
    String.raw`^\[data-${attr}="${value}"\](?::not\(\[data-mood\]\))? #([\w-]+)$`,
  );
  return showSelectors.flatMap((sel) => {
    const m = sel.match(rule);
    return m ? [m[1]] : [];
  });
}

// Floating around is the bare ghost: no prop.
const WITHOUT_PROP = new Set(["idle"]);

test("every pose except floating shows its own prop, which exists on the page", () => {
  for (const pose of Object.keys(POSES)) {
    const props = shown("pose", pose).filter((id) => id.startsWith("p-"));
    if (WITHOUT_PROP.has(pose)) {
      assert.deepEqual(props, [], `${pose} has no prop`);
      continue;
    }
    assert.ok(props.length > 0, `no rule shows a prop (#p-…) for "${pose}"`);
    for (const id of shown("pose", pose)) {
      assert.ok(ids.has(id), `#${id} for "${pose}" is missing from ghost.html`);
    }
  }
});

test("every prop on the page belongs to a pose", () => {
  const props = [...html.matchAll(/id="(p-[\w-]+)"/g)].map((m) => m[1]);
  assert.ok(props.length > 0);
  const used = new Set(
    Object.keys(POSES).flatMap((pose) => shown("pose", pose)),
  );
  for (const id of props) assert.ok(used.has(id), `#${id} is never shown`);
});

test("every face part a pose or mood uses is shown by a rule and exists", () => {
  const used = new Map<string, Set<string>>();
  const use = (attr: string, value: string | undefined) => {
    if (!value) return;
    if (!used.has(attr)) used.set(attr, new Set());
    used.get(attr)!.add(value);
  };
  // The panel's defaults when a pose sets none (panel.ts, apply).
  use("eyes", "open");
  use("mouth", "smile");
  for (const p of Object.values(POSES)) {
    use("eyes", p.eyes);
    use("mouth", p.mouth);
  }
  for (const m of Object.values(MOODS)) {
    use("eyes", m.eyes);
    use("brows", m.brows);
    use("mouth", m.mouth);
    use("extra", m.extra);
  }
  for (const [attr, values] of used) {
    for (const value of values) {
      const parts = shown(attr, value);
      assert.ok(parts.length > 0, `no rule shows data-${attr}="${value}"`);
      for (const id of parts) {
        assert.ok(
          ids.has(id),
          `#${id} for data-${attr}="${value}" is missing from ghost.html`,
        );
      }
    }
  }
});

test("the page's placeholders are in place", () => {
  for (const marker of [
    "/* {{style}} */",
    "/* {{script}} */",
    "{{nonce}}",
    "{{minPoseMs}}",
  ]) {
    assert.ok(html.includes(marker), marker);
  }
});
