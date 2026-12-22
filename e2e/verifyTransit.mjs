import { createChecker, openPhone, SHOT_DIRECTORY, startPreviewServer } from "./shared.mjs";

const server = await startPreviewServer(4198);
const { browser, page, consoleErrors } = await openPhone(server.url);
const { check, failures } = createChecker();
const shot = (name) => page.screenshot({ path: `${SHOT_DIRECTORY}${name}.png` });
const tap = (testId) => page.locator(`[data-testid="${testId}"]`).click();
const visible = (testId) => page.locator(`[data-testid="${testId}"]`).isVisible();
const textOf = (testId) => page.locator(`[data-testid="${testId}"]`).textContent();
const screenOf = (x, z) => page.evaluate(([x, z]) => window.cityGame.debugTileToScreen(x, z), [x, z]);
const lookAt = (x, z, height, turns) => page.evaluate(([x, z, height, turns]) => window.cityGame.debugLookAt(x, z, height, turns), [x, z, height, turns]);
const life = () => page.evaluate(() => window.cityGame.debugLife());
const pause = (ms) => page.waitForTimeout(ms);
const centre = (tile) => tile * 16 + 8;
const closeCards = async () => {
  await page.evaluate(() => document.querySelectorAll(".info-card.visible .tray-close").forEach((element) => element.click()));
  await pause(150);
};

async function tapTile(x, z) {
  const point = await screenOf(x, z);
  await page.mouse.click(point.x, point.y);
  await pause(300);
}

const BLOCK = 8;
const LINES = [0, 1, 2, 3];
const LAYOUT = [
  ["pumping-station", [1, -3]],
  ["solar-farm", [2, -6]],
  ["apartment-building", [2, 1]],
  ["apartment-building", [5, 1]],
  ["apartment-tower", [2, 6]],
  ["office-block", [10, 1]],
  ["supermarket", [13, 1]],
  ["police-station", [10, 6]],
  ["fire-station", [13, 6]],
  ["school", [19, 2]],
  ["hospital", [22, 2]],
  ["cafe", [1, 4]],
  ["cinema", [25, 0]],
  ["factory", [6, 4]],
  ["apartment-building", [2, 14]],
  ["apartment-building", [5, 14]],
];
const METRO_BY_HAND = [4, 9];
const METRO_BY_SCRIPT = [17, 5];
const BUS_DEPOT = [19, 9];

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
check(placed.filter((entry) => entry.valid).length >= 12, "the test city is placed");
await page.evaluate(() => window.cityGame.debugFastForwardHours(20));
await pause(1500);
const before = (await life()).statistics;
check(before.population > 300 && before.commuteMetroPercent === 0 && before.commuteBusPercent === 0, `a car city before transit (${before.population} people · ${before.commuteCarPercent}% car)`);

await tap("dock-utilities");
await pause(250);
check(await visible("tool-bus-depot"), "the Utility tab lists the Bus Depot");
check(await visible("tool-metro-station"), "the Utility tab lists the Metro Station");
await shot("tr01-utility-tray");
await tap("tool-metro-station");
await pause(200);
await lookAt(centre(METRO_BY_HAND[0]), centre(METRO_BY_HAND[1]), 160, 0);
await pause(400);
await tapTile(...METRO_BY_HAND);
let cardText = await textOf("placement-card");
check(cardText.includes("$1.2M") && cardText.includes("needs 2+ stations"), `the metro placement card explains the line (${cardText})`);
check(await page.locator('[data-testid="placement-confirm"]').isEnabled(), "the metro station can be built beside the street");
await shot("tr02-metro-placement");
await tap("placement-confirm");
await pause(300);
const scripted = await page.evaluate(([metro, depot]) => [window.cityGame.debugPlaceBuilding("metro-station", metro), window.cityGame.debugPlaceBuilding("bus-depot", depot)], [METRO_BY_SCRIPT, BUS_DEPOT]);
check(scripted.every((entry) => entry.valid), `a second station and a bus depot are placed ${JSON.stringify(scripted)}`);
await page.evaluate(() => window.cityGame.debugFastForwardHours(8));
await pause(3000);
const after = await life();
const statistics = after.statistics;
check(statistics.commuteMetroPercent > 0, `commuters ride the metro (${statistics.commuteMetroPercent}%)`);
check(statistics.commuteBusPercent > 0, `commuters ride the bus (${statistics.commuteBusPercent}%)`);
check(statistics.commuteCarPercent < before.commuteCarPercent, `fewer people drive (${before.commuteCarPercent}% → ${statistics.commuteCarPercent}%)`);
check(after.buses.length >= 2, `buses are running (${after.buses.length})`);
check(after.busStops.length >= 2, `buses have stops (${after.busStops.length})`);

await closeCards();
await lookAt(centre(METRO_BY_HAND[0]), centre(METRO_BY_HAND[1]), 70, 0);
await pause(1200);
await shot("tr03-metro-station");
await tapTile(...METRO_BY_HAND);
check(await visible("building-card"), "tapping the metro station opens its card");
cardText = await textOf("building-card");
check(cardText.includes("Line links 2 stations") && cardText.includes("commuters ride"), `the station card shows the line and riders (${cardText})`);
await shot("tr04-metro-card");
await closeCards();

await lookAt(centre(BUS_DEPOT[0]), centre(BUS_DEPOT[1]), 90, 0);
await pause(1200);
await shot("tr05-bus-depot");
await tapTile(...BUS_DEPOT);
cardText = await textOf("building-card");
check(/\d+ bus(es)? · \d+ stops · [\d,]+ commuters ride/.test(cardText), `the depot card shows buses, stops and riders (${cardText})`);
await closeCards();

const stop = after.busStops[0];
await lookAt(stop.x, stop.z, 45, 0);
await pause(1500);
await shot("tr06-bus-stop");

await tap("chip-population");
await pause(300);
const brief = await page.evaluate(() => document.body.innerText);
check(/metro/.test(brief) && /bus/.test(brief), "the population brief shows the transit share");
await shot("tr07-commute-brief");

check(consoleErrors.length === 0, `no console errors ${JSON.stringify(consoleErrors)}`);
await browser.close();
server.stop();
console.log(failures.length === 0 ? "\nALL CHECKS PASSED" : `\n${failures.length} FAILED`);
process.exit(failures.length === 0 ? 0 : 1);
