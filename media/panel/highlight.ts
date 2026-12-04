// Where the white highlight sits inside each eye when the ghost looks somewhere.
// The eye is an ellipse rx 6, ry 8; the highlight is a circle r 2 drawn 3 px above
// the eye's centre (ghost.html). Its offset is kept inside a smaller ellipse, so it
// never touches the eye's edge. One ellipse instead of separate x and y limits:
// separate limits let a diagonal glance reach the eye's corner, where it clips.

const EYE_RX = 6;
const EYE_RY = 8;
const HIGHLIGHT_R = 2;
const HIGHLIGHT_ABOVE_CENTRE = 3;
// Room kept between the highlight and the eye's edge, in px.
const MARGIN = 0.8;
const ROOM_X = EYE_RX - HIGHLIGHT_R - MARGIN;
const ROOM_Y = EYE_RY - HIGHLIGHT_R - MARGIN;
// How far the highlight follows the look: x a little, y more, as the eye is taller.
const FOLLOW_X = 0.25;
const FOLLOW_Y = 0.6;
// Sideways it moves at most this far, as before the room was an ellipse.
const MAX_X = 2.5;

/** Whether an offset keeps the highlight within its room inside the eye. */
function fits(x: number, y: number): boolean {
  const dy = y - HIGHLIGHT_ABOVE_CENTRE;
  return (x / ROOM_X) ** 2 + (dy / ROOM_Y) ** 2 <= 1 + 1e-9;
}

/**
 * The highlight offset in px for a look direction (the pose's `look`, in px).
 * The offset follows the look and is shortened, keeping its direction, where it
 * would leave the room inside the eye.
 */
export function highlightOffset(look: [number, number]): [number, number] {
  const x = Math.max(-MAX_X, Math.min(MAX_X, look[0] * FOLLOW_X));
  const y = look[1] * FOLLOW_Y;
  if (fits(x, y)) return [x, y];
  // Shorten the offset to where it meets the edge of the room (solve for t in 0..1).
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 30; i++) {
    const t = (lo + hi) / 2;
    if (fits(x * t, y * t)) lo = t;
    else hi = t;
  }
  return [x * lo, y * lo];
}
