import { createChecker, openPhone, SHOT_DIRECTORY, startPreviewServer } from "./shared.mjs";

const server = await startPreviewServer(4199);
const { browser, page, consoleErrors } = await openPhone(server.url);
const { check, failures } = createChecker();
const shot = (name) => page.screenshot({ path: `${SHOT_DIRECTORY}${name}.png` });
const tap = (testId) => page.locator(`[data-testid="${testId}"]`).click();
const visible = (testId) => page.locator(`[data-testid="${testId}"]`).isVisible();
const textOf = (testId) => page.locator(`[data-testid="${testId}"]`).textContent();
const screenOf = (x, z) => page.evaluate(([x, z]) => window.cityGame.debugTileToScreen(x, z), [x, z]);
const lookAt = (x, z, height, turns) => page.evaluate(([x, z, height, turns]) => window.cityGame.debugLookAt(x, z, height, turns), [x, z, height, turns]);
const rail = () => page.evaluate(() => window.cityGame.debugRail());
const pause = (ms) => page.waitForTimeout(ms);
const centre = (tile) => tile * 16 + 8;
const closeCards = async () => {
  await page.evaluate(() => document.querySelectorAll(".info-card.visible .tray-close").forEach((element) => element.click()));
  await pause(150);
};

const BLOCK = 8;
const LINES = [0, 1, 2, 3];
const RAIL_ROW = 13;
const LAYOUT = [
  ["pumping-station", [1, -3]],
  ["solar-farm", [2, -6]],
  ["apartment-building", [2, 1]],
  ["apartment-building", [5, 1]],
  ["apartment-tower", [2, 6]],
  ["office-block", [10, 1]],
  ["supermarket", [13, 1]],
  ["school", [19, 2]],
  ["factory", [6, 4]],
  ["apartment-building", [2, 18]],
  ["apartment-building", [5, 18]],
  ["office-block", [18, 18]],
];

await page.waitForSelector('[data-testid="new-game-button"]');
await tap("new-game-button");
await page.locator('[data-testid="biome-grassland"]').click();
await pause(800);
const roads = await page.evaluate(([block, lines]) => {
  const results = [window.cityGame.debugBuildRoad("street", [0, -8], [0, 0])];
  for (const line of lines) {
    results.push(window.cityGame.debugBuildRoad(line % 2 === 0 ? "street-parking" : "street", [0, line * block], [3 * block, line * block]));
    results.push(window.cityGame.debugBuildRoad("street", [line * block, 0], [line * block, 3 * block]));
  }
  return results;
}, [BLOCK, LINES]);
check(roads.every((entry) => entry.valid), "city streets built");
const placed = await page.evaluate((layout) => layout.map(([typeId, anchor]) => ({ typeId, ...window.cityGame.debugPlaceBuilding(typeId, anchor) })), LAYOUT);
check(placed.filter((entry) => entry.valid).length >= 10, `the test city is placed ${JSON.stringify(placed.filter((entry) => !entry.valid))}`);

await tap("dock-roads");
await pause(250);
check(await visible("tool-rail"), "the Roads tab lists the Railway");
await tap("tool-rail");
await pause(200);
await closeCards();
await lookAt(centre(12), centre(RAIL_ROW), 700, 0);
await pause(600);
const from = await screenOf(5, RAIL_ROW);
const to = await screenOf(19, RAIL_ROW);
check(from.x > 0 && from.x < 390 && to.x > 0 && to.x < 390 && from.y > 90 && to.y < 740, `the railway ends are on screen ${JSON.stringify([from, to])}`);
await page.mouse.move(from.x, from.y);
await page.mouse.down();
await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 6 });
await page.mouse.move(to.x, to.y, { steps: 6 });
await page.mouse.up();
await pause(300);
await shot("rl01-rail-preview");
let cardText = await textOf("placement-card");
check(cardText.includes("2 level crossings") && cardText.includes("Train Stations"), `the railway card explains crossings and stations (${cardText})`);
check(await page.locator('[data-testid="placement-confirm"]').isEnabled(), "the railway can be built across the streets");
await tap("placement-confirm");
await pause(400);
const extended = await page.evaluate(([row]) => [window.cityGame.debugBuildRail([1, row], [5, row]), window.cityGame.debugBuildRail([19, row], [23, row])], [RAIL_ROW]);
check(extended.every((entry) => entry.valid), `the railway is extended to the edge streets ${JSON.stringify(extended)}`);
let state = await rail();
check(state.lines.length === 1 && !state.lines[0].running, `a railway without stations has no trains (${JSON.stringify(state.lines)})`);

const stations = await page.evaluate(() => [window.cityGame.debugPlaceBuilding("train-station", [10, 14], 4), window.cityGame.debugPlaceBuilding("train-station", [18, 14], 4)]);
check(stations.every((entry) => entry.valid), `two train stations are placed ${JSON.stringify(stations)}`);
await page.evaluate(() => window.cityGame.debugFastForwardHours(2));
await pause(1500);
state = await rail();
check(state.lines[0].running && state.lines[0].trains >= 1, `trains run between the stations (${JSON.stringify(state.lines)})`);
check(state.trains.length >= 1, `trains are on the line (${state.trains.length})`);

let sawClosed = false;
for (let attempt = 0; attempt < 120 && !sawClosed; attempt++) {
  state = await rail();
  sawClosed = state.crossings.some((crossing) => crossing.tileKey === "16,13" && crossing.lowered > 0.95);
  if (!sawClosed) await pause(500);
}
check(sawClosed, "the barriers at a level crossing come down for a train");
await lookAt(centre(16), centre(RAIL_ROW), 55, 0);
await pause(1200);
await shot("rl02-level-crossing-closed");

const train = (await rail()).trains[0];
await lookAt(train.x, train.z, 60, 0);
await pause(600);
await shot("rl03-train");
await lookAt(centre(12), centre(14), 90, 0);
await pause(1200);
await shot("rl04-station");

await page.evaluate(() => window.cityGame.debugFastForwardHours(8));
await pause(2000);
state = await rail();
check(state.commuteRailPercent > 0, `commuters ride the trains (${state.commuteRailPercent}%)`);

await closeCards();
await lookAt(centre(4), centre(RAIL_ROW), 120, 0);
await pause(600);
const railTile = await screenOf(4, RAIL_ROW - 0.2);
await page.mouse.click(railTile.x, railTile.y);
await pause(300);
const inspectorOpen = await visible("road-card");
check(inspectorOpen, "tapping the railway opens its card");
if (inspectorOpen) {
  cardText = await textOf("road-card");
  check(cardText.includes("Railway") && cardText.includes("2 stations") && cardText.includes("level crossing"), `the railway card shows stations, trains and crossings (${cardText})`);
}
await shot("rl05-rail-card");
await closeCards();

const dragTiles = async (fromTile, toTile) => {
  const start = await screenOf(fromTile[0], fromTile[1]);
  const end = await screenOf(toTile[0], toTile[1]);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move((start.x + end.x) / 2, (start.y + end.y) / 2, { steps: 6 });
  await page.mouse.move(end.x, end.y, { steps: 6 });
  await page.mouse.up();
  await pause(300);
};
const hasRailAt = async (x, z) => (await rail()).tileKeys.includes(`${x},${z}`);
const tapTile = async (x, z) => {
  const point = await screenOf(x, z - 0.2);
  await page.mouse.click(point.x, point.y);
  await pause(300);
};
await tapTile(3, RAIL_ROW);
check(await visible("road-action-remove-tile") && await visible("road-action-extend"), "the railway card offers Extend, Remove tile and Remove all");
await tap("road-action-remove-tile");
await pause(400);
check(!(await hasRailAt(3, RAIL_ROW)) && (await hasRailAt(2, RAIL_ROW)) && (await hasRailAt(4, RAIL_ROW)), "Remove tile takes out only the tapped railway tile");
await shot("rl07-rail-tile-removed");

await lookAt(centre(22), centre(RAIL_ROW), 160, 0);
await pause(500);
await tapTile(23, RAIL_ROW);
await tap("road-action-extend");
await pause(300);
await dragTiles([23, RAIL_ROW], [26, RAIL_ROW]);
await tap("placement-confirm");
await pause(400);
check((await hasRailAt(26, RAIL_ROW)) && (await rail()).lines.some((line) => line.running), "Extend lays more track from the end of the railway and trains keep running");
if (await visible("active-tool")) await tap("active-tool");
await closeCards();

await lookAt(centre(8), centre(RAIL_ROW), 160, 0);
await pause(500);
await tap("dock-roads");
await pause(250);
await tap("tool-remove-road");
await pause(200);
await closeCards();
await dragTiles([7, RAIL_ROW], [9, RAIL_ROW]);
await tap("placement-confirm");
await pause(400);
const roadKept = await page.evaluate((row) => window.cityGame.debugState.world.roads.some((tile) => tile.x === 8 && tile.z === row), RAIL_ROW);
check(!(await hasRailAt(7, RAIL_ROW)) && !(await hasRailAt(9, RAIL_ROW)) && (await hasRailAt(6, RAIL_ROW)) && (await hasRailAt(10, RAIL_ROW)) && roadKept, "dragging Remove along the railway takes out just that piece, even across a level crossing, and keeps the street");
await shot("rl08-rail-piece-removed");
if (await visible("active-tool")) await tap("active-tool");
await closeCards();

const wideCrossing = await page.evaluate(() => [
  window.cityGame.debugBuildRoad("avenue", [30, 40], [50, 40]),
  window.cityGame.debugWidenConnectedRoad(35, 40),
  window.cityGame.debugBuildRail([40, 34], [40, 46]),
]);
check(wideCrossing.every((entry) => entry.valid) && wideCrossing[2].crossings === 1, `a railway crosses a widened avenue on a level crossing ${JSON.stringify(wideCrossing)}`);
await lookAt(centre(40), centre(40), 70, 0);
await pause(1200);
await shot("rl06-rail-across-wide-avenue");

const linesBefore = (await rail()).lines.filter((line) => line.running).length;
const branched = await page.evaluate(() => [
  window.cityGame.debugBuildRail([40, 60], [74, 60]),
  window.cityGame.debugBuildRail([57, 60], [57, 88]),
  window.cityGame.debugBuildRoad("street", [40, 63], [48, 63]),
  window.cityGame.debugBuildRoad("street", [66, 63], [74, 63]),
  window.cityGame.debugBuildRoad("street", [60, 76], [60, 86]),
  window.cityGame.debugPlaceBuilding("train-station", [42, 61], 4),
  window.cityGame.debugPlaceBuilding("train-station", [68, 61], 4),
  window.cityGame.debugPlaceBuilding("train-station", [58, 80], 2),
]);
check(branched.every((entry) => entry.valid), `a railway branches off another one ${JSON.stringify(branched)}`);
await page.evaluate(() => window.cityGame.debugFastForwardHours(1));
await pause(800);
const branchedLines = (await rail()).lines.filter((line) => line.running).length - linesBefore;
check(branchedLines === 3, `each pair of branch ends with stations gets its own train line (${branchedLines})`);
await lookAt(centre(57), centre(60), 70, 0);
await pause(1200);
await shot("rl09-railway-branch");

check(consoleErrors.length === 0, `no console errors ${JSON.stringify(consoleErrors)}`);
await browser.close();
server.stop();
console.log(failures.length === 0 ? "\nALL CHECKS PASSED" : `\n${failures.length} FAILED`);
process.exit(failures.length === 0 ? 0 : 1);
