import { createChecker, openPhone, SHOT_DIRECTORY, startPreviewServer } from "./shared.mjs";

const server = await startPreviewServer(4203);
const { browser, page, consoleErrors } = await openPhone(server.url);
const { check, failures } = createChecker();
const shot = (name) => page.screenshot({ path: `${SHOT_DIRECTORY}${name}.png` });
const lookAt = (x, z, height) => page.evaluate(([x, z, height]) => window.cityGame.debugLookAt(x, z, height, 0), [x, z, height]);
const pause = (ms) => page.waitForTimeout(ms);

await page.waitForSelector('[data-testid="new-game-button"]');
await page.locator('[data-testid="new-game-button"]').click();
await page.locator('[data-testid="biome-grassland"]').click();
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
const widened = await page.evaluate(() => [
  window.cityGame.debugBuildRoad("street", [0, 12], [10, 12]),
  window.cityGame.debugBuildRoad("street", [0, 8], [0, 16]),
  window.cityGame.debugBuildRoad("street", [10, 8], [10, 16]),
  window.cityGame.debugPlaceBuilding("apartment-building", [2, 13]),
  window.cityGame.debugPlaceBuilding("apartment-building", [5, 13]),
  window.cityGame.debugWidenConnectedRoad(5, 12),
  window.cityGame.debugWidenConnectedRoad(5, 12),
]);
check(widened.every((entry) => entry.valid), `a street with flats along one side widens toward its free side ${JSON.stringify(widened)}`);
const shifted = await page.evaluate(() => window.cityGame.debugState.world.roads.find((tile) => tile.x === 5 && tile.z === 12));
check(shifted && shifted.shift < 0 && shifted.lanesPerDirection === 3, `the widened street moved north, away from the flats (${JSON.stringify(shifted)})`);
await page.evaluate(() => window.cityGame.debugFastForwardHours(1));
await pause(1500);
const afterWidening = await page.evaluate(() => window.cityGame.debugTraffic());
check(afterWidening.vehicles.filter((vehicle) => vehicle.stoppedSeconds > 120).length === 0, "nobody is stuck on the shifted street");
await lookAt(1 * 16 + 4, 12 * 16, 75);
await page.evaluate(() => window.cityGame.debugLookAt(1 * 16 + 4, 12 * 16, 75, 2));
await pause(1200);
await shot("mg04-widened-toward-free-side");

const roundabout = await page.evaluate(() => [
  window.cityGame.debugBuildRoad("street", [0, 26], [16, 26]),
  window.cityGame.debugBuildRoad("street", [0, 20], [0, 32]),
  window.cityGame.debugBuildRoad("street", [10, 20], [10, 32]),
  window.cityGame.debugSetTrafficControl(10, 26, "roundabout"),
  window.cityGame.debugPlaceBuilding("apartment-building", [3, 27]),
  window.cityGame.debugPlaceBuilding("apartment-building", [8, 27]),
  window.cityGame.debugWidenConnectedRoad(5, 26),
  window.cityGame.debugWidenConnectedRoad(5, 26),
]);
check(roundabout.every((entry) => entry.valid), `a street with flats near a roundabout widens toward its free side ${JSON.stringify(roundabout)}`);
const ringTile = await page.evaluate(() => window.cityGame.debugState.world.roads.find((tile) => tile.x === 9 && tile.z === 26));
check(ringTile && ringTile.shift < 0, `the street beside the roundabout moved north (${JSON.stringify(ringTile)})`);
await page.evaluate(() => window.cityGame.debugFastForwardHours(1));
await pause(1500);
const aroundRing = await page.evaluate(() => window.cityGame.debugTraffic());
check(aroundRing.vehicles.filter((vehicle) => vehicle.stoppedSeconds > 120).length === 0, "nobody is stuck at the moved roundabout");
await lookAt(10 * 16, 26 * 16, 140);
await pause(1200);
await shot("mg05-roundabout-follows-widened-street");

const sideStreets = await page.evaluate(() => [
  window.cityGame.debugBuildRoad("avenue", [20, 0], [36, 0]),
  window.cityGame.debugBuildRoad("avenue", [20, 10], [36, 10]),
  window.cityGame.debugBuildRoad("street", [24, 1], [24, 9]),
  window.cityGame.debugBuildRoad("street", [32, 1], [32, 9]),
  window.cityGame.debugBuildRoad("street", [25, 5], [31, 5]),
]);
check(sideStreets.every((entry) => entry.valid), `a street loop joins two avenues from one side ${JSON.stringify(sideStreets)}`);
await page.evaluate(() => window.cityGame.debugFastForwardHours(1));
await pause(1500);
const sideTraffic = await page.evaluate(() => window.cityGame.debugTraffic());
check(sideTraffic.vehicles.filter((vehicle) => vehicle.stoppedSeconds > 120).length === 0, "nobody is stuck where side streets join the avenues");
await page.evaluate(() => window.cityGame.debugLookAt(24 * 16, 8, 55, 0));
await pause(1200);
await shot("mg06-side-street-meets-divided-avenue");

check(consoleErrors.length === 0, `no console errors ${JSON.stringify(consoleErrors)}`);
await browser.close();
server.stop();
console.log(failures.length === 0 ? "\nALL CHECKS PASSED" : `\n${failures.length} FAILED`);
process.exit(failures.length === 0 ? 0 : 1);
