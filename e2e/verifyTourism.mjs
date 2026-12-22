import { createChecker, openPhone, SHOT_DIRECTORY, startPreviewServer } from "./shared.mjs";

const server = await startPreviewServer(4194);
const { browser, page, consoleErrors } = await openPhone(server.url, 2);
const { check, failures } = createChecker();
const shot = (name) => page.screenshot({ path: `${SHOT_DIRECTORY}${name}.png` });
const tap = (testId) => page.locator(`[data-testid="${testId}"]`).click();
const lookAt = (x, z, height, turns) => page.evaluate(([x, z, height, turns]) => window.cityGame.debugLookAt(x, z, height, turns), [x, z, height, turns]);
const pause = (ms) => page.waitForTimeout(ms);
const tileCentre = (tile) => tile * 16 + 8;

await page.waitForSelector('[data-testid="new-game-button"]');
await tap("new-game-button");
await page.locator('[data-testid="biome-grassland"]').click();
await pause(800);

const roads = await page.evaluate(() => [
  window.cityGame.debugBuildRoad("street", [0, 20], [60, 20]),
  window.cityGame.debugBuildRoad("street", [0, -4], [60, -4]),
  window.cityGame.debugBuildRoad("street", [60, -4], [60, 20]),
]);
check(roads.every((road) => road.valid), "streets built");
const lakes = await page.evaluate(() => [
  window.cityGame.debugPaintLand("land-lake", [0, 27], [19, 42]),
  window.cityGame.debugPaintLand("land-lake", [20, 24], [47, 42]),
  window.cityGame.debugPaintLand("land-beach", [36, 21], [47, 23]),
]);
check(lakes.every((lake) => lake.valid), `lake and beach painted ${JSON.stringify(lakes)}`);

const dryPort = await page.evaluate(() => window.cityGame.debugPlaceBuilding("port", [10, 16], null, true));
check(!dryPort.valid && /water behind/.test(dryPort.reason), `a port away from water is refused (${dryPort.reason})`);
const placed = await page.evaluate(() => {
  const game = window.cityGame;
  return {
    port: game.debugPlaceBuilding("port", [10, 23], null, true),
    marina: game.debugPlaceBuilding("yacht-marina", [24, 22], null, true),
    resort: game.debugPlaceBuilding("beach-resort", [40, 22], null, true),
    hotel: game.debugPlaceBuilding("city-hotel", [44, 18], null, true),
    guesthouse: game.debugPlaceBuilding("guesthouse", [48, 19], null, true),
    airport: game.debugPlaceBuilding("airport", [20, 0], null, true),
    pump: game.debugPlaceBuilding("pumping-station", [52, 18], null, true),
    solar: game.debugPlaceBuilding("solar-farm", [55, 17], null, true),
    museum: game.debugPlaceBuilding("museum", [40, -2], null, true),
    theatre: game.debugPlaceBuilding("theatre", [44, -2], null, true),
  };
});
for (const [name, result] of Object.entries(placed)) check(result.valid, `${name} placed (${result.reason ?? "ok"})`);
await page.evaluate(() => window.cityGame.debugFastForwardHours(2));

await tap("report-button");
await pause(500);
const value = async (testId) => (await page.locator(`[data-testid="${testId}"] .tourism-value`).textContent()).trim();
const tourists = await value("tourists-staying");
const flights = await value("flights-per-day");
const ships = await value("cargo-ships");
const yachts = await value("yachts-visiting");
check(Number.parseFloat(tourists) > 0, `tourists are staying in town (${tourists})`);
check(Number.parseInt(flights, 10) >= 6, `the airport has daily flights (${flights})`);
check(Number.parseInt(ships, 10) >= 2, `cargo ships call at the port (${ships})`);
check(yachts !== "–", `yachts visit the marina (${yachts})`);
await page.locator('[data-testid="tourism"]').scrollIntoViewIfNeeded();
await shot("t01-tourism-report");
await tap("report-button");

await lookAt(tileCentre(13), tileCentre(26), 230, 0);
await pause(1200);
await shot("t02-port-and-marina");
await lookAt(tileCentre(42), tileCentre(21), 170, 0);
await pause(1200);
await shot("t03-hotels-and-resort");
await lookAt(tileCentre(25), tileCentre(23), 110, 0);
await pause(1200);
await shot("t06-yacht-marina");
await lookAt(tileCentre(20), tileCentre(1), 300, 0);
await pause(1200);
await shot("t04-airport");

let plane = null;
for (let step = 0; step < 120 && !plane; step++) {
  await page.evaluate(() => window.cityGame.debugFastForwardHours(0.05));
  await pause(250);
  plane = (await page.evaluate(() => window.cityGame.debugFlights())).planes.find((entry) => entry);
}
check(!!plane, `a plane lands or takes off (${JSON.stringify(plane)})`);
if (plane) {
  await lookAt(plane.x, plane.z, 180, 0);
  await pause(300);
  await shot("t05-plane");
}

check(consoleErrors.length === 0, `no console errors (${consoleErrors.slice(0, 3).join(" | ")})`);
await browser.close();
server.stop();
if (failures.length) {
  console.log(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log("\nAll tourism checks passed");
