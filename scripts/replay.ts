// Replays a transcript through the event parser and prints the states it produces.
// The best regression check for parser changes, on real transcripts (which stay
// private, so they cannot be committed as test fixtures).
// Usage: npm run replay -- <messages.jsonl> [lastNLines]
import fs from "node:fs";
import {
  newSessionContext,
  stateFromEvent,
  type TranscriptEvent,
} from "../src/transcript.ts";

const [file, lastN] = process.argv.slice(2);
if (!file) {
  console.error("Usage: npm run replay -- <messages.jsonl> [lastNLines]");
  process.exit(1);
}
let lines = fs.readFileSync(file, "utf8").trim().split("\n");
if (lastN) lines = lines.slice(-Number(lastN));

const ctx = newSessionContext();
for (const line of lines) {
  let event: TranscriptEvent;
  try {
    event = JSON.parse(line);
  } catch {
    continue;
  }
  const s = stateFromEvent(event, ctx);
  if (!s) continue;
  console.log(
    (event.timestamp || "").slice(11, 19),
    s.state.padEnd(10),
    (s.mood || "").padEnd(10),
    s.tool.padEnd(18),
    s.detail.slice(0, 50),
  );
}
