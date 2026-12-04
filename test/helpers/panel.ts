// Runs the built panel page's script (dist/ghost.html) with a stub DOM, so tests
// can send it messages and read what it shows. Run `npm run build` first.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PAGE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "dist",
  "ghost.html",
);

/** Reads the inline panel script out of a page. */
export function panelScript(html: string): string {
  const m = html.match(/<script nonce="[^"]*">([\s\S]*?)<\/script>/);
  if (!m) throw new Error("no inline script in the panel page");
  return m[1];
}

export interface Panel {
  body: { dataset: Record<string, string> };
  label: { textContent: string };
  detail: { textContent: string };
  /** Messages the panel sent to the extension. */
  sent: unknown[];
  send(message: unknown): void;
  /** The shown pose, with "+mood" when a mood is on top. */
  readonly pose: string;
}

export function loadPanel({
  html = fs.readFileSync(PAGE, "utf8"),
  minPoseMs,
  onMessage = () => {},
}: {
  html?: string;
  minPoseMs: number;
  onMessage?: (message: any) => void;
}): Panel {
  const body = {
    dataset: { minPoseMs: String(minPoseMs) } as Record<string, string>,
    style: { setProperty() {} },
  };
  const label = { textContent: "" };
  const detail = { textContent: "" };
  const element = () => ({
    textContent: "",
    style: {},
    getBoundingClientRect() {},
  });
  const listeners: ((e: { data: unknown }) => void)[] = [];
  const sent: unknown[] = [];
  new Function(
    "document",
    "window",
    "acquireVsCodeApi",
    "setInterval",
    panelScript(html),
  )(
    {
      body,
      querySelector: (sel: string) =>
        sel.endsWith(".what")
          ? label
          : sel.endsWith(".detail")
            ? detail
            : element(),
    },
    {
      addEventListener: (_type: string, fn: (e: { data: unknown }) => void) =>
        listeners.push(fn),
    },
    () => ({
      postMessage: (message: unknown) => {
        sent.push(message);
        onMessage(message);
      },
    }),
    // The panel's 10 s refresh would keep the test process alive.
    () => 0,
  );
  return {
    body,
    label,
    detail,
    sent,
    send(message) {
      for (const fn of listeners) fn({ data: message });
    },
    get pose() {
      const { pose, mood } = body.dataset;
      return mood ? `${pose}+${mood}` : pose;
    },
  };
}
