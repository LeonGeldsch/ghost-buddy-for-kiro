// main.ts only starts the panel with the webview's globals; this checks it uses them.
import test from "node:test";
import assert from "node:assert/strict";

test("main.ts starts the panel with the page, the window and the webview API", async () => {
  const sent: any[] = [];
  let listened = "";
  let every = 0;
  const g = globalThis as any;
  const realSetInterval = globalThis.setInterval;
  g.document = {
    body: { dataset: {}, style: { setProperty() {} } },
    querySelector: () => ({
      textContent: "",
      style: {},
      getBoundingClientRect() {},
    }),
  };
  g.window = { addEventListener: (type: string) => (listened = type) };
  g.acquireVsCodeApi = () => ({ postMessage: (m: unknown) => sent.push(m) });
  g.setInterval = (_fn: () => void, ms: number) => (every = ms);
  try {
    await import("./main.ts");
  } finally {
    g.setInterval = realSetInterval;
  }
  assert.equal(listened, "message");
  assert.equal(every, 10000);
  assert.equal(sent[0].type, "ready");
});
