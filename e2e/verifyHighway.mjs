import { createChecker, openPhone, SHOT_DIRECTORY, startPreviewServer } from "./shared.mjs";

const server = await startPreviewServer(4184);
const { browser, page, consoleErrors } = await openPhone(server.url, 2);
const { check, failures } = createChecker();
const shot = (name) => page.screenshot({ path: `${SHOT_DIRECTORY}${name}.png` });
const tap = (testId) => page.locator(`[data-testid="${testId}"]`).click();
const visible = (testId) => page.locator(`[data-testid="${testId}"]`).isVisible();
const roadAt = (x, z) => page.evaluate(([x, z]) => window.cityGame.debugState.world.roads.find((tile) => tile.x === x && tile.z === z) ?? null, [x, z]);
const screenOf = (x, z) => page.evaluate(([x, z]) => window.cityGame.debugTileToScreen(x, z), [x, z]);
const lookAt = (x, z, height, turns) => page.evaluate(([x, z, height, turns]) => window.cityGame.debugLookAt(x, z, height, turns), [x, z, height, turns]);
const highway = () => page.evaluate(() => window.cityGame.debugHighway());

async function dragTiles(from, to) {
  const start = await screenOf(...from);
  const end = await screenOf(...to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move((start.x + end.x) / 2, (start.y + end.y) / 2, { steps: 6 });
  await page.mouse.move(end.x, end.y, { steps: 6 });
  await page.mouse.up();
}

async function tapTile(x, z) {
  const point = await screenOf(x, z);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.up();
}

await page.waitForSelector('[data-testid="new-game-button"]');
await tap("new-game-button");
await page.locator('[data-testid="biome-grassland"]').click();
await page.waitForTimeout(2500);
await shot("h01-new-city-by-the-highway");
check((await roadAt(0, -11))?.kind === "avenue", "a new city starts with an entrance avenue joined to the highway");
const first = await highway();
check(first.vehicles.length > 200, `the highway is busy from the start (${first.vehicles.length} vehicles)`);
await page.waitForTimeout(3000);
const second = await highway();
const moved = second.vehicles.filter((vehicle) => {
  const before = first.vehicles.find((entry) => entry.id === vehicle.id);
  return before && Math.hypot(vehicle.x - before.x, vehicle.z - before.z) > 10;
}).length;
check(moved > 100, `highway traffic flows at speed (${moved} vehicles moved more than 10 m)`);
const lanesOfTrucks = second.vehicles.filter((vehicle) => vehicle.kind === "truck").map((vehicle) => vehicle.lane);
check(lanesOfTrucks.every((lane) => lane >= 2), `trucks keep to the two right-hand lanes (${[...new Set(lanesOfTrucks)].join(",")})`);

await lookAt(8, -200, 110, 0);
await page.waitForTimeout(800);
await shot("h02-slip-roads");
await lookAt(-497, -205, 50, 2);
await page.waitForTimeout(800);
await shot("h03-exit-sign-gantry");

await lookAt(40, -200, 160, 0);
await page.waitForTimeout(400);
await tap("dock-roads");
await tap("tool-slip-roads");
await page.waitForTimeout(200);
await tapTile(2, -13);
await page.waitForTimeout(300);
check(await visible("placement-card"), "tapping the highway with Slip Roads shows a card");
check(!(await page.locator('[data-testid="placement-confirm"]').isEnabled()), "slip roads too close to the entrance are refused");
const refusal = await page.locator('[data-testid="placement-card"]').textContent();
check(refusal.includes("Too close"), `the card explains the spacing rule (${refusal.slice(0, 120)})`);
await shot("h04-slip-roads-too-close");
await tap("placement-cancel");
await page.waitForTimeout(200);
await page.evaluate(() => window.cityGame.debugBuildRoad("street", [-2, -8], [30, -8]));
await lookAt(16 * 16 + 8, -200, 160, 0);
await page.waitForTimeout(400);
check(await visible("active-tool"), "Slip Roads stays selected after cancelling");
await tapTile(16, -12);
await page.waitForTimeout(300);
check(await page.locator('[data-testid="placement-confirm"]').isEnabled(), "slip roads 16 tiles away are allowed");
await tap("placement-confirm");
await page.waitForTimeout(400);
check((await roadAt(16, -11))?.connections & 1, "the new slip roads connect the avenue to the highway");
await page.evaluate(() => window.cityGame.debugBuildRoad("street", [0, -9], [0, -8]));

await lookAt(8, -152, 120, 0);
await page.waitForTimeout(300);
await tap("dock-places");
await tap("tool-city-gate");
await tapTile(0, -10);
await page.waitForTimeout(300);
check(await page.locator('[data-testid="placement-confirm"]').isEnabled(), "the City Gate fits over the entrance avenue");
await tap("placement-confirm");
await page.waitForTimeout(500);
check((await roadAt(0, -10))?.cityGate === true, "the City Gate is built over the avenue");
await lookAt(8, -152, 50, 0);
await page.waitForTimeout(800);
await shot("h05-city-gate");
await lookAt(8, -160, 50, 2);
await page.waitForTimeout(800);
await shot("h06-city-gate-other-side");

await page.waitForFunction(() => window.cityGame.debugHighway().arrivals > 0, null, { timeout: 150000, polling: 1000 }).catch(() => null);
const later = await highway();
check(later.arrivals > 0, `cars leave the highway into the city (${later.arrivals} so far)`);
await lookAt(8, -195, 90, 0);
await page.waitForTimeout(800);
await shot("h07-traffic-on-ramps");

await page.evaluate(() => window.cityGame.debugBuildRoad("street", [-12, -8], [0, -8]));
for (const [toolId, column] of [["tunnel", -6], ["bridge", -11]]) {
  await lookAt(column * 16 + 8, -215, 520, 0);
  await page.waitForTimeout(400);
  await tap("dock-roads");
  await tap(`tool-${toolId}`);
  await page.waitForTimeout(200);
  const ends = [await screenOf(column, -9), await screenOf(column, -19)];
  check(ends.every((point) => point.y > 120 && point.y < 700), `both ends of the ${toolId} drag are on screen (${JSON.stringify(ends)})`);
  await dragTiles([column, -9], [column, -19]);
  await page.waitForTimeout(300);
  const cardText = await page.locator('[data-testid="placement-card"]').textContent();
  const buildable = await page.locator('[data-testid="placement-confirm"]').isEnabled();
  check(buildable, `a ${toolId} can be drawn across the highway (${cardText.slice(0, 100)})`);
  await tap(buildable ? "placement-confirm" : "placement-cancel");
  await page.waitForTimeout(400);
  check((await roadAt(column, -14))?.underpass === toolId, `the ${toolId} is built under or over the highway`);
}
await page.waitForTimeout(6000);
await lookAt(-8 * 16 + 8, -216, 70, 1);
await page.waitForTimeout(800);
await shot("h08-bridge-and-tunnel");
await lookAt(-6 * 16 + 8, -150, 45, 0);
await page.waitForTimeout(800);
await shot("h09-tunnel-portal");
await lookAt(-11 * 16 + 8, -230, 55, 3);
await page.waitForTimeout(800);
await shot("h10-bridge-deck");

check(consoleErrors.length === 0, `no console errors ${JSON.stringify(consoleErrors)}`);
await browser.close();
server.stop();
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL CHECKS PASSED");
process.exit(failures.length ? 1 : 0);
