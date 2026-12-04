// The panel's entry point in the webview: starts it with the page's globals.
import { startPanel } from "./panel.ts";

startPanel({
  document,
  window,
  vscode: acquireVsCodeApi(),
  every: (fn, ms) => setInterval(fn, ms),
});
