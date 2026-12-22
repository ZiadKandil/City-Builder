import { buildTestCity, createChecker, openPhone, SHOT_DIRECTORY, startPreviewServer } from "./shared.mjs";

const server = await startPreviewServer(4193);
const { browser, page, consoleErrors } = await openPhone(server.url, 2);
const { check, failures } = createChecker();
const shot = (name) => page.screenshot({ path: `${SHOT_DIRECTORY}${name}.png` });
const tap = (testId) => page.locator(`[data-testid="${testId}"]`).click();
const lookAt = (x, z, height, turns) => page.evaluate(([x, z, height, turns]) => window.cityGame.debugLookAt(x, z, height, turns), [x, z, height, turns]);
const toastText = () => page.evaluate(() => window.toastLog.join(" | "));

await page.waitForSelector('[data-testid="new-game-button"]');
await tap("new-game-button");
await page.locator('[data-testid="biome-grassland"]').click();
await page.waitForTimeout(800);
const built = await buildTestCity(page);
check(built.every((entry) => entry.valid), "test city roads all built");
const placed = await page.evaluate(() => {
  const game = window.cityGame;
  return {
    pump: game.debugPlaceBuilding("pumping-station", [-4, -6]),
    solar: game.debugPlaceBuilding("solar-farm", [-1, -6]),
    fireStation: game.debugPlaceBuilding("fire-station", [9, 1]),
    police: game.debugPlaceBuilding("police-station", [9, -6]),
    tower: game.debugPlaceBuilding("apartment-tower", [3, 1]),
    homes: game.debugPlaceBuilding("apartment-building", [-5, 1]),
    shops: game.debugPlaceBuilding("supermarket", [11, 1]),
  };
});
check(Object.values(placed).every((entry) => entry.valid), `stations and homes placed ${JSON.stringify(placed)}`);
await page.evaluate(() => window.cityGame.debugFastForwardHours(2));

await page.evaluate(() => {
  window.toastLog = [];
  const toast = document.querySelector(".toast");
  new MutationObserver(() => window.toastLog.push(toast.textContent)).observe(toast, { childList: true, characterData: true, subtree: true });
});
const fire = await page.evaluate((id) => window.cityGame.debugStartIncident("fire", id), placed.tower.id);
check(fire?.stage === "dispatched", `a fire starts and a truck is sent (${JSON.stringify(fire)})`);
const crime = await page.evaluate((id) => window.cityGame.debugStartIncident("crime", id), placed.shops.id);
check(crime?.stage === "dispatched", "a break-in calls the police");
await lookAt(64, 30, 170, 0);
let sawTruck = false;
let sawPolice = false;
for (let sample = 0; sample < 80 && !(sawTruck && sawPolice); sample++) {
  const kinds = await page.evaluate(() => window.cityGame.debugTraffic().vehicles.map((vehicle) => vehicle.kind));
  sawTruck ||= kinds.includes("fire-truck");
  sawPolice ||= kinds.includes("police-car");
  if (sample === 6) await shot("i01-fire-and-responders");
  await page.waitForTimeout(400);
}
check(sawTruck, "a fire truck drives out");
check(sawPolice, "a police car drives out");
let stages = [];
for (let sample = 0; sample < 480; sample++) {
  stages = await page.evaluate(() => window.cityGame.debugIncidents());
  if (stages.some((incident) => incident.kind === "fire" && incident.stage === "on-scene")) break;
  await page.waitForTimeout(500);
}
check(stages.some((incident) => incident.kind === "fire" && incident.stage === "on-scene"), `the fire truck reaches the fire (${JSON.stringify(stages)})`);
await shot("i02-truck-at-the-fire");
await page.evaluate(() => window.cityGame.debugFastForwardHours(1));
const leftOver = await page.evaluate(() => window.cityGame.debugIncidents());
check(leftOver.length === 0, `both emergencies settle by themselves (${JSON.stringify(leftOver)})`);
check(!/Fire at|Break-in at/.test(await toastText()), `handled emergencies need no attention from the player (${await toastText()})`);

await tap("report-button");
await page.waitForTimeout(500);
const tally = await page.locator('[data-testid="incident-tally"]').textContent();
check(/1 fire/.test(tally) && /1 break-in/.test(tally) && /2 answered/.test(tally) && /0 with no help/.test(tally), `the city report counts this month's emergencies (${tally})`);
await tap("report-button");

check(consoleErrors.length === 0, `no console errors (${consoleErrors.slice(0, 3).join(" | ")})`);
await browser.close();
server.stop();
if (failures.length) {
  console.log(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log("\nAll incident checks passed");
