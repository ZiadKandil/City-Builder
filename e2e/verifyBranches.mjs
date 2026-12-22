import { buildTestCity, createChecker, openPhone, SHOT_DIRECTORY, startPreviewServer } from "./shared.mjs";

const server = await startPreviewServer(4191);
const { browser, page, consoleErrors } = await openPhone(server.url, 2);
const { check, failures } = createChecker();
const shot = (name) => page.screenshot({ path: `${SHOT_DIRECTORY}${name}.png` });
const tap = (testId) => page.locator(`[data-testid="${testId}"]`).click();
const roadAt = (x, z) => page.evaluate(([x, z]) => window.cityGame.debugState.world.roads.find((tile) => tile.x === x && tile.z === z) ?? null, [x, z]);
const screenOf = (x, z) => page.evaluate(([x, z]) => window.cityGame.debugTileToScreen(x, z), [x, z]);
const lookAt = (x, z, height, turns) => page.evaluate(([x, z, height, turns]) => window.cityGame.debugLookAt(x, z, height, turns), [x, z, height, turns]);
const toastText = () => page.evaluate(() => [...document.querySelectorAll(".toast")].map((element) => element.textContent).join(" | "));
const gameMinutes = () => page.evaluate(() => window.cityGame.debugState.world.elapsedGameMinutes);

async function dragTiles(from, to) {
  const start = await screenOf(...from);
  const end = await screenOf(...to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move((start.x + end.x) / 2, (start.y + end.y) / 2, { steps: 6 });
  await page.mouse.move(end.x, end.y, { steps: 6 });
  await page.mouse.up();
}

await page.waitForSelector('[data-testid="new-game-button"]');
await tap("new-game-button");
await page.locator('[data-testid="biome-grassland"]').click();
await page.waitForTimeout(800);
const built = await buildTestCity(page);
check(built.every((entry) => entry.valid), "test city roads all built");

await lookAt(5 * 16 + 8, 3 * 16 + 8, 170, 0);
await page.waitForTimeout(400);
await tap("dock-traffic");
await page.waitForTimeout(200);
await tap("tool-slip-lane");
await page.waitForTimeout(200);
await dragTiles([4, 1], [6, 6]);
await page.waitForTimeout(300);
const exitCard = await page.locator('[data-testid="placement-card"]').textContent();
check(/Slip Lane/.test(exitCard) && /Exit/.test(exitCard), `dragging beside the avenue proposes an exit slip lane (${exitCard.slice(0, 120)})`);
await shot("b01-exit-preview");
await tap("placement-confirm");
await page.waitForTimeout(300);
const exitTile = await roadAt(4, 1);
const parentTile = await roadAt(4, 0);
check(exitTile?.slipSide === 1 && (parentTile.connections & 4) === 0, `the exit lane peels off without a junction ${JSON.stringify({ exitTile, parentTile })}`);
await tap("dock-traffic");
await page.waitForTimeout(200);
await tap("tool-slip-lane");
await page.waitForTimeout(200);
await lookAt(4.5 * 16 + 8, -4.5 * 16 + 8, 220, 0);
await page.waitForTimeout(400);
await dragTiles([4, -1], [5, -8]);
await page.waitForTimeout(300);
const entryCard = await page.locator('[data-testid="placement-card"]').textContent();
check(/Entry/.test(entryCard), `dragging against the traffic proposes an entry lane (${entryCard.slice(0, 120)})`);
await tap("placement-confirm");
await page.waitForTimeout(300);
check((await roadAt(4, -1))?.slipSide === 4, "the entry lane is built");

const seen = new Set();
for (let sample = 0; sample < 300 && seen.size < 2; sample++) {
  const vehicles = (await page.evaluate(() => window.cityGame.debugTraffic())).vehicles;
  for (const vehicle of vehicles) {
    if ((vehicle.x > 64 && vehicle.x < 80 && vehicle.z > 16 && vehicle.z < 32) || (vehicle.x > 96 && vehicle.x < 112 && vehicle.z > 36 && vehicle.z < 96)) seen.add("exit");
    if ((vehicle.x > 64 && vehicle.x < 80 && vehicle.z > -16 && vehicle.z < 0) || (vehicle.x > 80 && vehicle.x < 96 && vehicle.z > -124 && vehicle.z < -20)) seen.add("entry");
  }
  await page.waitForTimeout(500);
}
check(seen.size === 2, `cars drive along both slip lanes (${[...seen].join(", ")})`);
await lookAt(4 * 16 + 8, 8, 60, 0);
await page.waitForTimeout(600);
await shot("b02-slip-lanes");

const placed = await page.evaluate(() => window.cityGame.debugPlaceBuilding("office-block", [24, 20], null, true));
check(placed.valid, `an office is placed far from any road ${JSON.stringify(placed)}`);
await page.evaluate(() => window.cityGame.debugFastForwardHours(3));
await page.waitForTimeout(800);
await tap("chip-jobs");
await page.waitForTimeout(300);
const showButton = page.locator('[data-testid="brief-show-work-no-road"]');
check(await showButton.isVisible(), `the jobs brief offers to show workplaces without a road (${await page.locator('[data-testid="chip-brief"]').textContent()})`);
await showButton.click();
await page.waitForTimeout(800);
const camera = await page.evaluate(() => window.cityGame.debugState.camera ?? null);
check(/1 of 1 workplaces with no road/.test(await toastText()), `the game names the workplace and flies there (${await toastText()})`);
await shot("b03-show-problem");
console.log(`camera ${JSON.stringify(camera)}`);

const before = await gameMinutes();
await page.evaluate(() => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
  document.dispatchEvent(new Event("visibilitychange"));
  const realNow = Date.now.bind(Date);
  Date.now = () => realNow() + 2 * 3600 * 1000;
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
  document.dispatchEvent(new Event("visibilitychange"));
});
await page.waitForTimeout(500);
const afterAway = await gameMinutes();
check(afterAway - before >= 2 * 3600 - 5, `two hours away moves the city on by two hours of play (${before.toFixed(0)} → ${afterAway.toFixed(0)} game minutes)`);
check(/passed while you were away/.test(await toastText()), `a toast says how much time passed (${await toastText()})`);

check(consoleErrors.length === 0, `no console errors ${JSON.stringify(consoleErrors)}`);
await browser.close();
server.stop();
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL CHECKS PASSED");
process.exit(failures.length ? 1 : 0);
