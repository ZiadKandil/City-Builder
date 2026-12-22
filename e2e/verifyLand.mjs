import { createChecker, openPhone, SHOT_DIRECTORY, startPreviewServer } from "./shared.mjs";

const server = await startPreviewServer(4192);
const { browser, page, consoleErrors } = await openPhone(server.url, 2);
const { check, failures } = createChecker();
const shot = (name) => page.screenshot({ path: `${SHOT_DIRECTORY}${name}.png` });
const tap = (testId) => page.locator(`[data-testid="${testId}"]`).click();
const screenOf = (x, z) => page.evaluate(([x, z]) => window.cityGame.debugTileToScreen(x, z), [x, z]);
const lookAt = (x, z, height, turns) => page.evaluate(([x, z, height, turns]) => window.cityGame.debugLookAt(x, z, height, turns), [x, z, height, turns]);
const paint = (toolId, from, to) => page.evaluate(([toolId, from, to]) => window.cityGame.debugPaintLand(toolId, from, to), [toolId, from, to]);
const road = (toolId, from, to) => page.evaluate(([toolId, from, to]) => window.cityGame.debugBuildRoad(toolId, from, to), [toolId, from, to]);
const landAt = (x, z) => page.evaluate(([x, z]) => window.cityGame.debugState.world.land.find((tile) => tile.x === x && tile.z === z) ?? null, [x, z]);
const toastText = () => page.evaluate(() => [...document.querySelectorAll(".toast")].map((element) => element.textContent).join(" | "));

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
await page.waitForSelector('[data-testid="biome-desert"]');
await shot("l01-choose-land");
await tap("biome-desert");
await page.waitForTimeout(1200);
check(await page.evaluate(() => window.cityGame.debugState.world.biome) === "desert", "new city starts on desert land");
await lookAt(8, 40, 260, 0);
await page.waitForTimeout(800);
await shot("l02-desert-city");

await tap("dock-land");
await page.waitForTimeout(300);
await shot("l03-land-tools");
await tap("tool-land-lake");
await page.waitForTimeout(200);
await lookAt(6 * 16, 8 * 16, 260, 0);
await page.waitForTimeout(300);
await dragTiles([2, 5], [9, 10]);
await page.waitForTimeout(400);
check(await page.locator('[data-testid="placement-card"]').isVisible(), "dragging the Lake tool asks before digging");
check((await landAt(5, 7))?.water !== true, "nothing changes until Build is tapped");
await shot("l03b-lake-confirm");
await tap("placement-confirm");
await page.waitForTimeout(400);
check((await landAt(5, 7))?.water === true, "tapping Build digs the lake");
await tap("tool-land-lake").catch(() => undefined);
await page.evaluate(() => document.querySelector('[data-testid="active-tool-close"]')?.click());

await tap("dock-land");
await page.waitForTimeout(300);
await tap("tool-land-sea");
await page.waitForTimeout(200);
check(await page.locator('[data-testid="tool-options"]').isVisible(), "painting tools show brush sizes");
await shot("l03c-brush-sizes");
await tap("brush-15");
await lookAt(20 * 16, 50 * 16, 420, 0);
await page.waitForTimeout(400);
{
  const points = [[8, 44], [16, 50], [26, 46], [34, 54], [26, 58], [12, 56]];
  const first = await screenOf(...points[0]);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (const point of points.slice(1)) {
    const screen = await screenOf(...point);
    await page.mouse.move(screen.x, screen.y, { steps: 8 });
  }
  await page.mouse.up();
}
await page.waitForTimeout(500);
const seaCard = await page.locator('[data-testid="placement-card"]').innerText();
check(/Sea · \d+ tiles · \d+ beach tiles/.test(seaCard), `free-hand sea stroke asks first (${seaCard.replace(/\s+/g, " ")})`);
await shot("l03d-sea-preview");
await tap("placement-confirm");
await page.waitForTimeout(800);
check((await landAt(16, 50))?.sea === true, "the painted sea is there");
await page.evaluate(() => document.querySelector('[data-testid="active-tool-close"]')?.click());
await page.waitForTimeout(600);
await shot("l03e-sea-built");
const farAway = await page.evaluate(() => window.cityGame.debugPaintLand("land-lake", [300, 300], [306, 306]));
check(farAway.valid, `land far from the centre can be shaped (${farAway.reason})`);

const blocked = await road("street", [5, 2], [5, 14]);
check(!blocked.valid && /bridge/i.test(blocked.reason ?? ""), `a street can't run across the lake (${blocked.reason})`);
const bridged = await page.evaluate(() => {
  const game = window.cityGame;
  return game.debugBuildRoad("street", [-3, 2], [-3, 3]);
});
check(bridged.valid !== false, "streets still build on dry land");

check((await paint("land-raise", [14, 2], [22, 9])).valid, "raise land works");
check((await paint("land-raise", [16, 3], [20, 8])).valid, "raise again for a taller hill");
check((await paint("land-raise", [17, 4], [19, 7])).valid, "raise a third time for a peak");
check((await paint("land-river", [-12, 16], [24, 16])).valid, "dig a river");
check((await paint("land-forest", [-14, 2], [-6, 12])).valid, "paint a forest");
check((await paint("land-snow", [26, 2], [32, 8])).valid, "paint snow");
await page.waitForTimeout(800);
await lookAt(6 * 16, 9 * 16, 330, 0);
await page.waitForTimeout(1200);
await shot("l04-lake-hill-river-forest");
const meshCount = await page.evaluate(() => window.cityGame.debugState.renderInfo.triangles);
check(meshCount > 0, `scene renders with terrain (${meshCount} triangles)`);

await tap("dock-undo");
await page.waitForTimeout(400);
check((await landAt(28, 4)) === null, "undo removes the last land paint");

await lookAt(18 * 16, 5 * 16, 140, 1);
await page.waitForTimeout(900);
await shot("l05-mountain-close");

const zoning = await page.evaluate(() => {
  const game = window.cityGame;
  const roads = [[[40, 20], [58, 20]], [[40, 28], [58, 28]], [[40, 20], [40, 28]], [[58, 20], [58, 28]], [[49, 20], [49, 28]]].map(([from, to]) => game.debugBuildRoad("street", from, to));
  const utilities = [game.debugPlaceBuilding("pumping-station", [42, 17]), game.debugPlaceBuilding("solar-farm", [47, 16]), game.debugPlaceBuilding("school", [53, 16]), game.debugPlaceBuilding("park", [57, 17])];
  const zones = [game.debugPaintLand("zone-homes", [41, 21], [48, 27]), game.debugPaintLand("zone-shops", [50, 21], [57, 23]), game.debugPaintLand("zone-industry", [50, 25], [57, 27])];
  return { roads, utilities, zones };
});
check(zoning.roads.every((entry) => entry.valid !== false) && zoning.zones.every((entry) => entry.valid), `zones painted beside new streets ${JSON.stringify(zoning.zones)}`);
await lookAt(49 * 16, 24 * 16, 260, 0);
await page.waitForTimeout(800);
await shot("l06-zones-painted");
const zonedBuildings = await page.evaluate(() => window.cityGame.debugState.world.buildings.filter((building) => building.grown).map((building) => building.typeId));
check(zonedBuildings.length >= 4, `marking zones puts buildings up straight away (${zonedBuildings.join(", ")})`);
await tap("dock-land");
await page.waitForTimeout(300);
await tap("tool-zone-homes");
await page.waitForTimeout(200);
await lookAt(45 * 16, 30 * 16, 220, 0);
await page.waitForTimeout(400);
const homesBefore = await page.evaluate(() => window.cityGame.debugState.world.buildings.length);
await dragTiles([41, 29], [48, 30]);
await page.waitForTimeout(500);
const cardText = await page.locator('[data-testid="placement-card"]').innerText();
check(/builds \d+ home building/.test(cardText), `the zone card says what will be built (${cardText.replace(/\s+/g, " ")})`);
check(await page.evaluate(() => window.cityGame.debugState.world.buildings.length) === homesBefore, "nothing is built before tapping Build");
await shot("l06b-zone-preview");
await tap("placement-confirm");
await page.waitForTimeout(600);
const homesAfter = await page.evaluate(() => window.cityGame.debugState.world.buildings.length);
check(homesAfter > homesBefore, `tapping Build puts the homes up (${homesBefore} → ${homesAfter})`);
await shot("l06c-zone-built");
await page.evaluate(() => document.querySelector('[data-testid="active-tool-close"]')?.click());
const zonedTotal = await page.evaluate(() => window.cityGame.debugState.world.buildings.filter((building) => building.grown).length);
await page.evaluate(() => window.cityGame.simulation.catchUpTimeAway(2 * 24 * 60));
await page.waitForTimeout(1500);
const afterTwoDays = await page.evaluate(() => window.cityGame.debugState.world.buildings.filter((building) => building.grown).length);
check(afterTwoDays === zonedTotal, `no extra buildings appear on their own (${zonedTotal} → ${afterTwoDays})`);
await shot("l07-zones-grown");
await tap("report-button");
await page.waitForTimeout(500);
const demandText = await page.locator('[data-testid="zone-demand"]').textContent();
check(/Homes/.test(demandText) && /Industry/.test(demandText), `the city report shows zone demand (${demandText})`);
await shot("l08-zone-demand");
await tap("report-button");

const performance = await page.evaluate(async () => {
  const frames = [];
  let last = performance.now();
  await new Promise((resolve) => {
    let count = 0;
    const tick = (now) => {
      frames.push(now - last);
      last = now;
      if (++count < 90) requestAnimationFrame(tick);
      else resolve();
    };
    requestAnimationFrame(tick);
  });
  return frames.sort((a, b) => a - b)[Math.floor(frames.length / 2)];
});
console.log(`median frame gap ${performance.toFixed(1)} ms (software rendering)`);

check(consoleErrors.length === 0, `no console errors (${consoleErrors.slice(0, 3).join(" | ")})`);
await browser.close();
server.stop();
if (failures.length) {
  console.log(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log("\nAll land checks passed");
