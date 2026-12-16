import { buildTestCity, createChecker, openPhone, SHOT_DIRECTORY, startPreviewServer } from "./shared.mjs";

const server = await startPreviewServer(4183);
const { browser, page, consoleErrors } = await openPhone(server.url, 2);
const { check, failures } = createChecker();
const shot = (name) => page.screenshot({ path: `${SHOT_DIRECTORY}${name}.png` });
const tap = (testId) => page.locator(`[data-testid="${testId}"]`).click();
const visible = (testId) => page.locator(`[data-testid="${testId}"]`).isVisible();
const roadAt = (x, z) => page.evaluate(([x, z]) => window.cityGame.debugState.world.roads.find((tile) => tile.x === x && tile.z === z) ?? null, [x, z]);
const screenOf = (x, z) => page.evaluate(([x, z]) => window.cityGame.debugTileToScreen(x, z), [x, z]);
const lookAt = (x, z, height, turns) => page.evaluate(([x, z, height, turns]) => window.cityGame.debugLookAt(x, z, height, turns), [x, z, height, turns]);
const traffic = () => page.evaluate(() => window.cityGame.debugTraffic());

async function tapTile(x, z) {
  const point = await screenOf(x, z);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.up();
}

await page.waitForSelector('[data-testid="new-game-button"]');
await tap("new-game-button");
await page.waitForTimeout(800);
const built = await buildTestCity(page);
check(built.every((entry) => entry.valid), "test city roads all built");
const controls = await page.evaluate(() => [
  window.cityGame.debugSetTrafficControl(8, 0, "traffic-light"),
  window.cityGame.debugSetTrafficControl(5, 0, "crosswalk"),
  window.cityGame.debugSetTrafficControl(2, 3, "crosswalk"),
]);
check(controls.every((entry) => entry.valid), `debug lights and crosswalks placed ${JSON.stringify(controls)}`);

await page.waitForTimeout(12000);
const first = await traffic();
check(first.vehicles.length > 20, `vehicles spawned (${first.vehicles.length})`);
check(first.pedestrians.length > 10, `pedestrians spawned (${first.pedestrians.length})`);
await page.waitForFunction((startTime) => window.cityGame.debugTraffic().time > startTime + 4, first.time, { timeout: 30000, polling: 200 });
const second = await traffic();
const statesNow = second.vehicles.reduce((counts, vehicle) => ({ ...counts, [vehicle.state]: (counts[vehicle.state] ?? 0) + 1 }), {});
console.log(`vehicle states ${JSON.stringify(statesNow)}`);
check(second.time > first.time + 2, `traffic time advances (${first.time.toFixed(1)} → ${second.time.toFixed(1)})`);
const moved = second.vehicles.filter((vehicle) => {
  const before = first.vehicles.find((entry) => entry.id === vehicle.id);
  return before && Math.hypot(vehicle.x - before.x, vehicle.z - before.z) > 3;
}).length;
check(moved >= Math.min(8, second.vehicles.length / 4), `vehicles visibly move (${moved} of ${second.vehicles.length} moved more than 3 m in ${(second.time - first.time).toFixed(1)} s)`);

await lookAt(5 * 16 + 8, 8, 90, 0);
await page.waitForTimeout(600);
await shot("t01-avenue-traffic");
await lookAt(8 * 16 + 8, 8, 70, 1);
await page.waitForTimeout(600);
await shot("t02-signal-junction");
await lookAt(2 * 16 + 8, 3 * 16 + 8, 60, 0);
await page.waitForTimeout(600);
await shot("t03-zebra");

await lookAt(2 * 16 + 8, 8, 160, 0);
await page.waitForTimeout(400);
await tap("dock-traffic");
await page.waitForTimeout(200);
await shot("t04-traffic-tray");
await tap("tool-traffic-light");
await page.waitForTimeout(200);
check(await visible("active-tool"), "Traffic Light tool becomes active");
await tapTile(3, 0);
await page.waitForTimeout(300);
check(await visible("placement-card"), "tapping a straight road shows the card");
check(!(await page.locator('[data-testid="placement-confirm"]').isEnabled()), "lights cannot go on a straight road");
await shot("t05-light-refused");
await tapTile(2, 0);
await page.waitForTimeout(300);
check(await page.locator('[data-testid="placement-confirm"]').isEnabled(), "lights can go on the junction at 2,0");
await shot("t06-light-card");
await tap("placement-confirm");
await page.waitForTimeout(300);
check((await roadAt(2, 0))?.trafficLights === true, "Build puts traffic lights on the junction");

await tap("dock-traffic");
await page.waitForTimeout(200);
await tap("tool-crosswalk");
await tapTile(2, -2);
await page.waitForTimeout(300);
check(await page.locator('[data-testid="placement-confirm"]').isEnabled(), "a crosswalk can go on a straight street");
await tap("placement-confirm");
await page.waitForTimeout(300);
check((await roadAt(2, -2))?.crossing === true, "Build paints the crosswalk");

await tapTile(2, 0);
await page.waitForTimeout(300);
check(await visible("road-card"), "tapping the junction opens the road card");
const cardText = await page.locator('[data-testid="road-card"]').textContent();
check(cardText.includes("Flow:") && cardText.includes("traffic lights"), `road card shows flow and lights (${cardText.slice(0, 160)})`);
await shot("t07-road-card");
await page.locator('[data-testid="road-card"] button', { hasText: "Lights" }).click();
await page.waitForTimeout(300);
check((await roadAt(2, 0))?.trafficLights === false, "the road card removes the lights");
await tap("dock-undo");
await page.waitForTimeout(300);
check((await roadAt(2, 0))?.trafficLights === true, "undo brings the lights back");

const beforeDemolish = await traffic();
await tap("dock-roads");
await tap("tool-remove-road");
const from = await screenOf(2, 1);
const to = await screenOf(2, 5);
await page.mouse.move(from.x, from.y);
await page.mouse.down();
await page.mouse.move(to.x, to.y, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(300);
await tap("placement-confirm");
await page.waitForTimeout(4000);
const afterDemolish = await traffic();
check(afterDemolish.vehicles.length > beforeDemolish.vehicles.length * 0.7, `traffic keeps running after demolishing a road (${beforeDemolish.vehicles.length} → ${afterDemolish.vehicles.length})`);
await lookAt(5 * 16 + 8, 8, 120, 0);
await page.waitForTimeout(500);
await shot("t08-after-demolish");

await lookAt(2 * 16 + 8, -8 * 16 + 8, 120, 0);
await page.waitForTimeout(300);
await tap("dock-traffic");
await tap("tool-roundabout");
await page.waitForTimeout(200);
await tapTile(2, -8);
await page.waitForTimeout(300);
const roundaboutCard = await page.locator('[data-testid="placement-card"]').textContent();
const roundaboutAllowed = await page.locator('[data-testid="placement-confirm"]').isEnabled();
check(roundaboutAllowed, `a roundabout can be placed on a street junction (${roundaboutCard.slice(0, 110)})`);
if (roundaboutAllowed) await tap("placement-confirm");
await page.waitForTimeout(300);
check((await page.evaluate(() => window.cityGame.debugState.world.roads.find((tile) => tile.x === 2 && tile.z === -8)?.roundabout)) === true, "the junction becomes a roundabout");
const extraControls = await page.evaluate(() => [window.cityGame.debugSetTrafficControl(11, 0, "u-turn"), window.cityGame.debugSetTrafficControl(8, -3, "bus-bay")]);
check(extraControls.every((entry) => entry.valid), `a U-turn and a bus bay are built ${JSON.stringify(extraControls)}`);
await page.waitForTimeout(8000);
await lookAt(2 * 16 + 8, -8 * 16 + 8, 55, 0);
await page.waitForTimeout(600);
await shot("t09-roundabout");
await lookAt(11 * 16 + 8, 8, 55, 1);
await page.waitForTimeout(600);
await shot("t10-u-turn");
await lookAt(8 * 16 + 8, -3 * 16 + 8, 45, 0);
await page.waitForTimeout(600);
await shot("t11-bus-bay");
const afterTools = await traffic();
check(afterTools.vehicles.length > 15, `traffic keeps running with the new tools (${afterTools.vehicles.length} vehicles)`);

const layeredRoadAt = (x, z, level) => page.evaluate(([x, z, level]) => window.cityGame.debugState.world.roads.find((tile) => tile.x === x && tile.z === z && (tile.level ?? 0) === level) ?? null, [x, z, level]);

async function dragTiles(from, to) {
  const start = await screenOf(...from);
  const end = await screenOf(...to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move((start.x + end.x) / 2, (start.y + end.y) / 2, { steps: 6 });
  await page.mouse.move(end.x, end.y, { steps: 6 });
  await page.mouse.up();
}

await lookAt(8 * 16 + 8, 8, 200, 0);
await page.waitForTimeout(300);
await tap("dock-roads");
await page.waitForTimeout(200);
await tap("tool-bridge");
await page.waitForTimeout(200);
await dragTiles([5, 0], [11, 0]);
await page.waitForTimeout(300);
const bridgeCard = await page.locator('[data-testid="placement-card"]').textContent();
const bridgeAllowed = await page.locator('[data-testid="placement-confirm"]').isEnabled();
check(bridgeAllowed, `a bridge can be drawn along the avenue over the crossroads (${bridgeCard.slice(0, 160)})`);
await tap(bridgeAllowed ? "placement-confirm" : "placement-cancel");
await page.waitForTimeout(300);
const deck = await layeredRoadAt(8, 0, 1);
const under = await layeredRoadAt(8, 0, 0);
check(deck?.connections === 10 && under?.connections === 5 && !under.trafficLights, `the avenue passes over the junction on a bridge ${JSON.stringify({ deck, under })}`);
const placedUnder = await page.evaluate(() => window.cityGame.debugPlaceBuilding("apartment-building", [-4, -3], 2, true));
check(placedUnder.valid, `a building stands where the tunnel will pass ${JSON.stringify(placedUnder)}`);
const tunnel = await page.evaluate(() => window.cityGame.debugBuildStructure([-4, -8], [-4, 6], "tunnel"));
check(tunnel.valid, `a tunnel is drawn under the avenue and the building ${JSON.stringify(tunnel)}`);
const footbridge = await page.evaluate(() => window.cityGame.debugBuildStructure([11, -8], [11, 6], "bridge"));
check(footbridge.valid, `a street bridge with pavements crosses the avenue ${JSON.stringify(footbridge)}`);
await page.waitForTimeout(12000);
let layeredTraffic = await traffic();
const seenOnBridges = new Set();
const seenInTunnel = new Set();
const walkersOnBridges = new Set();
for (let sample = 0; sample < 30; sample++) {
  layeredTraffic = await traffic();
  for (const vehicle of layeredTraffic.vehicles) {
    if (vehicle.elevation > 3) seenOnBridges.add(vehicle.id);
    if (vehicle.elevation < -3) seenInTunnel.add(vehicle.id);
  }
  for (const pedestrian of layeredTraffic.pedestrians) if (pedestrian.elevation > 3) walkersOnBridges.add(pedestrian.id);
  await page.waitForTimeout(500);
}
check(seenOnBridges.size > 0 && walkersOnBridges.size > 0, `cars and walkers use the bridges (${seenOnBridges.size} vehicles, ${walkersOnBridges.size} walkers)`);
console.log(`vehicles seen in the tunnel: ${seenInTunnel.size}`);
check(layeredTraffic.vehicles.length > 15, `traffic keeps running with bridges and tunnels (${layeredTraffic.vehicles.length} vehicles)`);
await lookAt(8 * 16 + 8, 8, 60, 1);
await page.waitForTimeout(600);
await shot("t12-bridge");
await lookAt(8 * 16 + 8, 8, 34, 2);
await page.waitForTimeout(600);
await shot("t13-bridge-close");
await lookAt(-4 * 16 + 8, -6 * 16 + 8, 90, 0);
await page.waitForTimeout(600);
await shot("t14-tunnel");
await lookAt(11 * 16 + 8, 8, 55, 3);
await page.waitForTimeout(600);
await shot("t15-street-bridge");
await lookAt(8 * 16 + 8, 8, 120, 0);
await page.waitForTimeout(400);
await tapTile(5, 4);
await page.waitForTimeout(300);
await tapTile(8, 0);
await page.waitForTimeout(400);
await shot("t16-bridge-card");
const structureCard = await page.locator('[data-testid="road-card"]').textContent().catch(() => "");
check(/Bridge/.test(structureCard), `tapping the bridge opens its card (${structureCard.slice(0, 120)})`);

check(consoleErrors.length === 0, `no console errors ${JSON.stringify(consoleErrors)}`);
await browser.close();
server.stop();
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL CHECKS PASSED");
process.exit(failures.length ? 1 : 0);
