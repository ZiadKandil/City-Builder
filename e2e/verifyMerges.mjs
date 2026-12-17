import { createChecker, openPhone, SHOT_DIRECTORY, startPreviewServer } from "./shared.mjs";

const server = await startPreviewServer(4203);
const { browser, page, consoleErrors } = await openPhone(server.url);
const { check, failures } = createChecker();
const shot = (name) => page.screenshot({ path: `${SHOT_DIRECTORY}${name}.png` });
const lookAt = (x, z, height) => page.evaluate(([x, z, height]) => window.cityGame.debugLookAt(x, z, height, 0), [x, z, height]);
const pause = (ms) => page.waitForTimeout(ms);

await page.waitForSelector('[data-testid="new-game-button"]');
await page.locator('[data-testid="new-game-button"]').click();
await pause(800);
const built = await page.evaluate(() => [
  window.cityGame.debugBuildRoad("avenue", [0, 0], [6, 0]),
  window.cityGame.debugBuildRoad("street", [7, 0], [14, 0]),
  window.cityGame.debugBuildRoad("street", [10, 1], [10, 6]),
  window.cityGame.debugBuildRoad("avenue", [3, 1], [3, 6]),
]);
check(built.every((entry) => entry.valid), `an avenue narrows into a street, and side roads join them ${JSON.stringify(built)}`);
await page.evaluate(() => window.cityGame.debugFastForwardHours(1));
await pause(1500);
const traffic = await page.evaluate(() => window.cityGame.debugTraffic());
check(traffic.vehicles.length > 0, `traffic runs (${traffic.vehicles.length} vehicles)`);
const stuck = traffic.vehicles.filter((vehicle) => vehicle.stoppedSeconds > 120);
check(stuck.length === 0, `nobody is stuck at the taper or the side roads ${JSON.stringify(stuck)}`);
for (const [name, x, z, height] of [["mg01-taper", 7 * 16, 8, 60], ["mg02-side-street-joins", 10 * 16 + 8, 16, 60], ["mg03-side-avenue-joins", 3 * 16 + 8, 16, 70]]) {
  await lookAt(x, z, height);
  await pause(1200);
  await shot(name);
}
check(consoleErrors.length === 0, `no console errors ${JSON.stringify(consoleErrors)}`);
await browser.close();
server.stop();
console.log(failures.length === 0 ? "\nALL CHECKS PASSED" : `\n${failures.length} FAILED`);
process.exit(failures.length === 0 ? 0 : 1);
