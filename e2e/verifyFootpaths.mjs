import { buildTestCity, createChecker, openPhone, SHOT_DIRECTORY, startPreviewServer } from "./shared.mjs";

const server = await startPreviewServer(4190);
const { browser, page, consoleErrors } = await openPhone(server.url, 2);
const { check, failures } = createChecker();
const shot = (name) => page.screenshot({ path: `${SHOT_DIRECTORY}${name}.png` });
const tap = (testId) => page.locator(`[data-testid="${testId}"]`).click();
const layeredRoadAt = (x, z, level) => page.evaluate(([x, z, level]) => window.cityGame.debugState.world.roads.find((tile) => tile.x === x && tile.z === z && (tile.level ?? 0) === level) ?? null, [x, z, level]);
const screenOf = (x, z) => page.evaluate(([x, z]) => window.cityGame.debugTileToScreen(x, z), [x, z]);
const lookAt = (x, z, height, turns) => page.evaluate(([x, z, height, turns]) => window.cityGame.debugLookAt(x, z, height, turns), [x, z, height, turns]);
const traffic = () => page.evaluate(() => window.cityGame.debugTraffic());
const centre = (tile) => tile * 16 + 8;

async function dragTiles(from, to) {
  const start = await screenOf(...from);
  const end = await screenOf(...to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move((start.x + end.x) / 2, (start.y + end.y) / 2, { steps: 6 });
  await page.mouse.move(end.x, end.y, { steps: 6 });
  await page.mouse.up();
}

async function selectTool(toolId) {
  if (!(await page.evaluate(() => document.body.classList.contains("tray-open")))) {
    await tap("dock-roads");
    await page.waitForTimeout(200);
  }
  const card = page.locator(`[data-testid="tool-${toolId}"]`);
  const before = (await card.getAttribute("class")) ?? "";
  if (!before.includes("selected")) await card.click();
  await page.waitForTimeout(200);
}

async function confirmPlacement(label) {
  await page.waitForTimeout(300);
  const card = await page.locator('[data-testid="placement-card"]').textContent();
  const allowed = await page.locator('[data-testid="placement-confirm"]').isEnabled();
  check(allowed, `${label} (${card.slice(0, 170)})`);
  await tap(allowed ? "placement-confirm" : "placement-cancel");
  await page.waitForTimeout(300);
}

await page.waitForSelector('[data-testid="new-game-button"]');
await tap("new-game-button");
await page.locator('[data-testid="biome-grassland"]').click();
await page.waitForTimeout(800);
const built = await buildTestCity(page);
check(built.every((entry) => entry.valid), "test city roads all built");

await lookAt(centre(-3), centre(3), 150, 0);
await page.waitForTimeout(300);
await selectTool("footpath");
await dragTiles([-3, 1], [-3, 5]);
await confirmPlacement("a footpath can be drawn on its own between two roads");
const footpath = await layeredRoadAt(-3, 3, 0);
check(footpath?.kind === "footpath", `the footpath is stored ${JSON.stringify(footpath)}`);
await selectTool("footpath");
await lookAt(centre(12), centre(0), 150, 0);
await page.waitForTimeout(300);
await dragTiles([12, -3], [12, 3]);
await page.waitForTimeout(300);
const overRoad = await page.locator('[data-testid="placement-confirm"]').isEnabled();
const overRoadCard = await page.locator('[data-testid="placement-card"]').textContent();
check(!overRoad && /cannot run over roads/.test(overRoadCard), `a footpath cannot be drawn over a road (${overRoadCard.slice(0, 160)})`);
await tap("placement-cancel");
await page.waitForTimeout(200);
await selectTool("footpath");
await lookAt(centre(22), centre(20), 150, 0);
await page.waitForTimeout(300);
await dragTiles([20, 20], [24, 20]);
await confirmPlacement("a footpath can stand alone away from any road");

await selectTool("bridge");
await lookAt(centre(2), centre(0), 320, 0);
await page.waitForTimeout(300);
await dragTiles([2, -3], [2, 3]);
await confirmPlacement("the selected tiles of a street become a bridge over the avenue");
const deck = await layeredRoadAt(2, 0, 1);
const under = await layeredRoadAt(2, 0, 0);
const rampStart = await layeredRoadAt(2, -3, 1);
const untouched = await layeredRoadAt(2, -4, 0);
check(deck?.kind === "street" && deck?.connections === 5 && under?.kind === "avenue" && under?.connections === 10, `the street keeps its profile on the bridge and the avenue runs beneath ${JSON.stringify({ deck, under })}`);
check(rampStart?.kind === "street" && untouched?.ramp !== undefined, `the first selected tile is already lifted and the ramp climbs just outside it ${JSON.stringify({ firstSelected: rampStart?.kind, untouched: untouched?.ramp })}`);
await page.waitForTimeout(15000);
let carsOnBridge = 0;
let walkersOnFootpath = 0;
for (let sample = 0; sample < 40 && (carsOnBridge === 0 || walkersOnFootpath === 0 || sample < 20); sample++) {
  const state = await traffic();
  carsOnBridge += state.vehicles.filter((vehicle) => vehicle.elevation > 6 && Math.abs(vehicle.x - centre(2)) < 8).length;
  walkersOnFootpath += state.pedestrians.filter((walker) => Math.abs(walker.x - centre(-3)) < 2 && walker.z > centre(1) && walker.z < centre(5)).length;
  await page.waitForTimeout(500);
}
const lastState = await traffic();
check(carsOnBridge > 0, `cars drive over the new bridge (${carsOnBridge} samples, ${lastState.vehicles.length} vehicles, ${lastState.vehicles.filter((vehicle) => vehicle.elevation > 1).length} raised)`);
check(walkersOnFootpath > 0, `people walk along the footpath (${walkersOnFootpath} samples)`);

await lookAt(centre(-3), centre(3), 90, 0);
await page.waitForTimeout(500);
await shot("f1-footpath");
await lookAt(centre(2), centre(0), 120, 1);
await page.waitForTimeout(500);
await shot("f2-bridge-from-road");

await page.evaluate(() => document.querySelectorAll(".info-card.visible .tray-close").forEach((element) => element.click()));
await lookAt(centre(2), centre(-1), 90, 0);
await page.waitForTimeout(500);
const deckPoint = await screenOf(2, -0.9);
await page.mouse.click(deckPoint.x, deckPoint.y);
await page.waitForTimeout(400);
const widenOffered = await page.locator('[data-testid="road-action-widen"]').isVisible().catch(() => false);
check(widenOffered, "the bridge card offers Widen");
if (widenOffered) {
  await tap("road-action-widen");
  await page.waitForTimeout(600);
  const widenedDeck = await layeredRoadAt(2, 0, 1);
  const avenueBelow = await layeredRoadAt(2, 0, 0);
  const rampFoot = await layeredRoadAt(2, -4, 0);
  check(widenedDeck?.lanesPerDirection === 2 && rampFoot?.lanesPerDirection === 2 && avenueBelow?.kind === "avenue" && avenueBelow?.lanesPerDirection === 2, `widening a bridge widens its deck and ramps but not the road beneath ${JSON.stringify({ widenedDeck, rampFoot, avenueBelow })}`);
  await page.waitForTimeout(800);
  await shot("f3-widened-bridge");
}
await page.evaluate(() => document.querySelectorAll(".info-card.visible .tray-close").forEach((element) => element.click()));
await page.waitForTimeout(300);

const towers = await page.evaluate(() => [
  window.cityGame.debugPlaceBuilding("apartment-tower", [4, 1], null, true),
  window.cityGame.debugPlaceBuilding("office-skyscraper", [9, 1], null, true),
  window.cityGame.debugPlaceBuilding("apartment-tower", [4, -3], null, true),
]);
check(towers.every((entry) => entry.valid), `tall buildings placed for the view check ${JSON.stringify(towers)}`);
await page.waitForTimeout(500);
await lookAt(centre(6), centre(1), 140, 0);
await page.waitForTimeout(500);
const modes = [];
const viewButton = page.locator('[data-testid="building-view-button"]');
check(await viewButton.isVisible(), "the building view button sits beside the rotate button");
modes.push(await viewButton.getAttribute("data-mode"));
await shot("f3-view-solid");
for (const name of ["f4-view-see-through", "f5-view-low", "f6-view-solid-again"]) {
  await viewButton.click();
  await page.waitForTimeout(500);
  modes.push(await viewButton.getAttribute("data-mode"));
  await shot(name);
}
check(JSON.stringify(modes) === JSON.stringify(["solid", "see-through", "low", "solid"]), `the view cycles solid, see-through, low ${JSON.stringify(modes)}`);

check(consoleErrors.length === 0, `no console errors ${JSON.stringify(consoleErrors)}`);
await browser.close();
server.stop();
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL CHECKS PASSED");
process.exit(failures.length ? 1 : 0);
