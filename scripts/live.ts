// Prints the ghost states from real Kiro sessions as they happen, the way the
// extension sees them. Follows sessions working in the current folder, like a
// Kiro window open on it. Usage: npm run live [-- <seconds>]   (default 20)
import { TranscriptWatcher } from "../src/watcher.ts";

const seconds = Number(process.argv[2]) || 20;
const time = () => new Date().toISOString().slice(11, 19);

const watcher = new TranscriptWatcher(
  (s) =>
    console.log(
      time(),
      s.state.padEnd(10),
      (s.mood || "").padEnd(8),
      s.tool,
      "|",
      s.detail,
    ),
  () => [process.cwd()],
);
watcher.start();
console.log(
  `${time()} following sessions in ${process.cwd()} for ${seconds} s; latest state:`,
  watcher.current.state,
);
setTimeout(() => {
  watcher.dispose();
  process.exit(0);
}, seconds * 1000);
