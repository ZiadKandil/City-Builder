import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

export const { chromium } = createRequire(import.meta.url)("playwright");
export const SHOT_DIRECTORY = new URL("./shots/", import.meta.url).pathname;
mkdirSync(SHOT_DIRECTORY, { recursive: true });

export async function startPreviewServer(port) {
  const server = spawn("npx", ["vite", "preview", "--port", String(port), "--strictPort", "--bypass-lock"], { stdio: "pipe", detached: true });
  await new Promise((resolve) => {
    server.stdout.on("data", (chunk) => String(chunk).includes("Local") && resolve());
    setTimeout(resolve, 6000);
  });
  return { url: `http://localhost:${port}/city-builder/`, stop: () => { try { process.kill(-server.pid); } catch { return; } } };
}

export async function openPhone(url, scale = 1) {
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: scale, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (message) => message.type() === "error" && consoleErrors.push(message.text()));
  page.on("pageerror", (error) => consoleErrors.push(String(error)));
  await page.goto(url);
  return { browser, page, consoleErrors };
}

export function createChecker() {
  const failures = [];
  return {
    check(condition, message) {
      if (!condition) failures.push(message);
      console.log(`${condition ? "PASS" : "FAIL"}  ${message}`);
    },
    failures,
  };
}

export const TEST_CITY_ROADS = [
  ["avenue", [-6, 0], [14, 0]],
  ["street", [-6, -8], [14, -8]],
  ["street-parking", [-6, 6], [14, 6]],
  ["street", [-6, -8], [-6, 6]],
  ["street", [2, -8], [2, 6]],
  ["street", [8, -8], [8, 6]],
  ["small-street", [14, -8], [14, 6]],
  ["small-street", [-2, 6], [-2, 11]],
  ["street", [4, 6], [4, 10]],
  ["street", [4, 10], [10, 12]],
  ["street-parking", [-12, 3], [-7, 3]],
];

export async function buildTestCity(page) {
  return page.evaluate((roads) => roads.map(([tool, from, to]) => ({ tool, from, to, ...window.cityGame.debugBuildRoad(tool, from, to) })), TEST_CITY_ROADS);
}
