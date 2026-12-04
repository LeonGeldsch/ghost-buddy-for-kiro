// The panel's behaviour: draws the ghost state on the page and talks to the
// extension. main.ts starts it with the webview's globals; tests start it with a
// stub page.
import { FAILED, MOODS, POSES, previewList, type Mood } from "./poses.ts";
import { highlightOffset } from "./highlight.ts";
import { createQueue, type GhostState } from "./queue.ts";

/** What the panel needs from the webview; the real ones come from main.ts. */
export interface PanelEnv {
  document: Pick<Document, "body" | "querySelector">;
  window: Pick<Window, "addEventListener">;
  vscode: { postMessage(message: unknown): void };
  /** setInterval; the panel uses it to re-apply the shown state. */
  every: (fn: () => void, ms: number) => unknown;
}

const SLEEP_AFTER_MS = 3 * 60 * 1000;
const STALE_AFTER_MS = 3 * 60 * 1000;

function moodLabel(s: GhostState, pose: string, m: Mood): string {
  if (s.mood === "oops") return FAILED[pose] || m.label;
  return m.label;
}

export function startPanel({
  document,
  window: win,
  vscode,
  every,
}: PanelEnv): void {
  const what = document.querySelector("#label .what") as HTMLElement;
  const detailEl = document.querySelector("#label .detail") as HTMLElement;
  function apply(s: GhostState): void {
    let pose = POSES[s.state] ? s.state : "tinkering";
    const age = Date.now() - (s.ts || 0);
    // Waiting for the user lasts as long as the user takes, so it never goes stale.
    if (
      !s.mood &&
      pose !== "idle" &&
      pose !== "waiting" &&
      age > STALE_AFTER_MS
    )
      pose = "idle";
    if (!s.mood && pose === "idle" && age > SLEEP_AFTER_MS) pose = "sleeping";

    const p = POSES[pose];
    const m = (s.mood && MOODS[s.mood]) || null;
    const look = (m && m.look) || p.look;
    const lean = m && m.lean !== undefined ? m.lean : p.lean;
    const b = document.body;

    b.dataset.pose = pose;
    if (m) b.dataset.mood = s.mood || "";
    else delete b.dataset.mood;
    b.dataset.eyes = (m && m.eyes) || p.eyes || "open";
    b.dataset.mouth = (m && m.mouth) || p.mouth || "smile";
    b.dataset.brows = (m && m.brows) || "";
    b.dataset.extra = (m && m.extra) || "";
    // Keeps the outer eye inside the body outline at the strongest turn.
    b.style.setProperty("--look-x", look[0] * 0.7 + "px");
    b.style.setProperty("--look-y", look[1] * 0.8 + "px");
    // The face shifts toward the target, the eyes shift further inside it,
    // and the highlights move to the edge of each eye (eye radius is 7 by 9).
    b.style.setProperty("--gaze-x", look[0] * 0.3 + "px");
    b.style.setProperty("--gaze-y", look[1] * 0.3 + "px");
    // The highlight follows the look but stays inside the eye (highlight.ts).
    const [hx, hy] = highlightOffset(look);
    b.style.setProperty("--pupil-x", hx + "px");
    b.style.setProperty("--pupil-y", hy + "px");
    b.style.setProperty("--lean", lean + "deg");

    what.textContent = m
      ? moodLabel(s, pose, m)
      : pose === "loading" && s.loads === "instructions"
        ? "Loading instructions"
        : p.label;
    detailEl.textContent =
      s.detail || (pose === "tinkering" ? s.tool || "" : "");
  }

  // The bar fills once per load, so it restarts for each new load, but not when
  // a failure mood lands on the load already showing (the bar stops where it is).
  const LOADING_PARTS = ["#p-progress .fill", "#gaze", "#pupils"];
  function restartLoading(prev: GhostState, s: GhostState, hold: number): void {
    if (s.state !== "loading") return;
    if (prev.state === "loading" && prev.detail === s.detail && s.mood) return;
    document.body.style.setProperty(
      "--fill-ms",
      Math.max(400, hold * 0.9) + "ms",
    );
    for (const sel of LOADING_PARTS) {
      const el = document.querySelector(sel) as HTMLElement;
      el.style.animation = "none";
      void el.getBoundingClientRect();
      el.style.animation = "";
    }
  }

  const queue = createQueue({
    // The extension fills in the user's ghostBuddy.minPoseSeconds on the page and
    // sends it again when it changes.
    poseMs: Number(document.body.dataset.minPoseMs) || 0,
    isTurnEnd: (mood) => Boolean(MOODS[mood] && MOODS[mood].turnEnd),
    onShow(s, prev, hold) {
      apply(s);
      restartLoading(prev, s, hold);
    },
  });

  win.addEventListener("message", (e) => {
    const msg = e.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "config") {
      const seconds = Number(msg.minPoseSeconds);
      if (Number.isFinite(seconds) && seconds >= 0)
        queue.setPoseMs(seconds * 1000);
      return;
    }
    if (msg.preview) {
      queue.preview(msg, () => vscode.postMessage({ type: "previewDone" }));
      return;
    }
    queue.receive(msg);
  });

  // Re-applies the shown state now and then, so stale poses turn idle and idle naps.
  every(() => {
    if (!queue.queued) apply(queue.shown);
  }, 10000);
  apply(queue.shown);
  vscode.postMessage({ type: "ready", previews: previewList() });
}
