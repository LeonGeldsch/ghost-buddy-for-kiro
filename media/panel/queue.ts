// When each ghost state is shown and for how long. It knows nothing about the page:
// it calls onShow(state, previous, holdMs) and the panel draws the state.
// Clock and timers can be passed in, so tests can run it with a fake clock.

export const HOLD_THINKING_MS = 1000;
// A turn that ended badly is the last news of the turn, so it stays longer.
export const TURN_END_FACTOR = 2;
// Each queued pose waits its turn, so a long queue makes the ghost lag behind
// the agent. Past CATCH_UP_AFTER_MS of backlog, tool poses play faster, down to
// FASTEST of their normal time; moods keep their full time, they are the news.
// If even that would lag more than MAX_LAG_MS, the oldest poses are dropped.
export const CATCH_UP_AFTER_MS = 8000;
export const FASTEST = 0.4;
export const MAX_LAG_MS = 15000;

/** A state as the panel receives it from the extension. */
export interface GhostState {
  state: string;
  mood?: string | null;
  detail?: string;
  tool?: string;
  ts?: number;
  preview?: boolean;
  loads?: string;
}

/** Whatever setTimer returns; the queue only hands it back to clearTimer. */
type Timer = unknown;

export interface QueueOptions {
  onShow: (state: GhostState, previous: GhostState, holdMs: number) => void;
  isTurnEnd: (mood: string) => boolean;
  poseMs: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => Timer;
  clearTimer?: (timer: Timer) => void;
}

export function createQueue({
  onShow,
  isTurnEnd,
  poseMs,
  now = Date.now,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
}: QueueOptions) {
  // The user's ghostBuddy.minPoseSeconds; every hold below is derived from it.
  let holdPoseMs = poseMs;
  let shown: GhostState = { state: "idle", mood: null, detail: "", ts: now() };
  let shownAt = 0;
  let shownHold = 0;
  let queue: GhostState[] = [];
  let timer: Timer = null;

  function holdFor(s: GhostState): number {
    if (s.mood && isTurnEnd(s.mood)) return holdPoseMs * TURN_END_FACTOR;
    if (s.mood) return holdPoseMs;
    if (s.state === "idle") return 0;
    if (s.state === "thinking") return Math.min(HOLD_THINKING_MS, holdPoseMs);
    return holdPoseMs;
  }

  function speedFor(backlogMs: number): number {
    if (backlogMs <= CATCH_UP_AFTER_MS) return 1;
    return Math.max(FASTEST, CATCH_UP_AFTER_MS / backlogMs);
  }

  // How long to show s, given how far behind the queue is.
  function catchUpHold(s: GhostState): number {
    const base = holdFor(s);
    if (s.mood) return base;
    return base * speedFor(base + queuedMs());
  }

  function queuedMs(): number {
    return queue.reduce((sum, q) => sum + holdFor(q), 0);
  }

  // How long the queue takes to play out, with the catch-up speed applied.
  // Mirrors catchUpHold: the speed-up wears off as the queue drains.
  function playOutMs(): number {
    let left = queuedMs();
    let total = 0;
    for (const q of queue) {
      const base = holdFor(q);
      left -= base;
      total += q.mood ? base : base * speedFor(base + left);
    }
    return total;
  }

  function isFiller(s: GhostState): boolean {
    return !s.mood && (s.state === "thinking" || s.state === "idle");
  }

  function show(s: GhostState, hold = holdFor(s)): void {
    const previous = shown;
    shown = s;
    shownAt = now();
    shownHold = hold;
    onShow(s, previous, hold);
  }

  function pump(): void {
    clearTimer(timer);
    timer = null;
    const wait = shownHold - (now() - shownAt);
    if (wait > 0) {
      timer = setTimer(pump, wait);
      return;
    }
    if (queue.length) {
      const next = queue.shift() as GhostState;
      show(next, catchUpHold(next));
      if (queue.length || shown.mood) timer = setTimer(pump, shownHold);
    } else if (shown.mood) {
      // A mood fades once it has been seen, keeping the pose.
      show({ ...shown, mood: null, detail: "" });
    }
  }

  function enqueue(s: GhostState): void {
    const last = queue.length ? queue[queue.length - 1] : shown;
    if (
      last.state === s.state &&
      last.mood === s.mood &&
      last.detail === s.detail
    )
      return;
    // A failure replaces the still-queued pose of the tool that failed;
    // the mood shows the same prop, so nothing is lost.
    if (
      s.mood &&
      last !== shown &&
      !last.mood &&
      last.state === s.state &&
      last.detail === s.detail
    ) {
      queue[queue.length - 1] = s;
    } else {
      queue.push(s);
    }
    // Filler states between two real ones are not worth showing.
    queue = queue.filter(
      (q, i) => i === queue.length - 1 || q.mood || !isFiller(q),
    );
    while (playOutMs() > MAX_LAG_MS) {
      const i = queue.findIndex((q) => !q.mood && !isFiller(q));
      if (i === -1) break;
      queue.splice(i, 1);
    }
    pump();
  }

  return {
    holdFor,
    get shown() {
      return shown;
    },
    get queued() {
      return queue.length;
    },
    setPoseMs(ms: number) {
      holdPoseMs = ms;
    },
    // A state from the agent.
    receive(s: GhostState) {
      if (shown.preview) {
        // Real agent activity takes over from a preview straight away, even when it
        // looks the same (enqueue would drop it as a repeat of what is shown).
        queue = [];
        clearTimer(timer);
        show(s);
        timer = s.mood ? setTimer(pump, shownHold) : null;
        return;
      }
      enqueue(s);
    },
    // A preview replaces whatever is showing or queued; onDone is called once it
    // has had its time, so "Play all" can send the next one.
    preview(s: GhostState, onDone: () => void) {
      queue = [];
      clearTimer(timer);
      // Idle and thinking normally hold briefly; a preview of them gets the full time.
      const hold = Math.max(holdFor(s), holdPoseMs);
      show(s, hold);
      timer = setTimer(() => {
        onDone();
        // The mood fades unless the next preview arrives first and clears this.
        if (s.mood) timer = setTimer(pump, 200);
      }, hold);
    },
  };
}
