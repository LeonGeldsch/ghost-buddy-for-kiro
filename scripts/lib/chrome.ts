// Headless Chrome for the render scripts. Set CHROME_PATH to override; otherwise
// the usual install location for this platform is tried.
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const CANDIDATES: Record<string, string[]> = {
  darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"],
  linux: [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ],
  win32: [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ],
};

export function findChrome(): string {
  const forced = process.env.CHROME_PATH;
  if (forced) {
    if (!fs.existsSync(forced)) {
      throw new Error(`CHROME_PATH points to ${forced}, which does not exist.`);
    }
    return forced;
  }
  const found = (CANDIDATES[process.platform] || []).find((p) =>
    fs.existsSync(p),
  );
  if (!found) {
    throw new Error(
      "Chrome not found. Set CHROME_PATH to the Chrome or Chromium binary.",
    );
  }
  return found;
}

const HEADLESS = ["--headless=new", "--disable-gpu", "--hide-scrollbars"];

/** Screenshots a local HTML file. Both paths must be absolute. */
export function screenshot(
  htmlFile: string,
  pngFile: string,
  width: number,
  height: number,
  extra: string[] = [],
): void {
  execFileSync(
    findChrome(),
    [
      ...HEADLESS,
      `--window-size=${width},${height}`,
      ...extra,
      `--screenshot=${pngFile}`,
      `file://${htmlFile}`,
    ],
    { stdio: "ignore" },
  );
}

/** Loads a local HTML file and returns the DOM after its scripts have run. */
export function dumpDom(htmlFile: string): string {
  return execFileSync(
    findChrome(),
    [
      ...HEADLESS,
      "--virtual-time-budget=2000",
      "--dump-dom",
      `file://${htmlFile}`,
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  );
}
