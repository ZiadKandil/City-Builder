import { createChecker, openPhone, SHOT_DIRECTORY, startPreviewServer } from "./shared.mjs";

const server = await startPreviewServer(4186);
const { browser, page, consoleErrors } = await openPhone(server.url);
const { check, failures } = createChecker();
const shot = (name) => page.screenshot({ path: `${SHOT_DIRECTORY}${name}.png` });
const tap = (testId) => page.locator(`[data-testid="${testId}"]`).click();
const textOf = (testId) => page.locator(`[data-testid="${testId}"]`).textContent();
const screenOf = (x, z) => page.evaluate(([x, z]) => window.cityGame.debugTileToScreen(x, z), [x, z]);
const lookAt = (x, z, height, turns) => page.evaluate(([x, z, height, turns]) => window.cityGame.debugLookAt(x, z, height, turns), [x, z, height, turns]);
const life = () => page.evaluate(() => window.cityGame.debugLife());
const pause = (ms) => page.waitForTimeout(ms);
const closeCards = async () => {
  await page.evaluate(() => document.querySelectorAll(".info-card.visible .tray-close").forEach((element) => element.click()));
  await pause(150);
};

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

await page.waitForSelector('[data-testid="new-game-button"]');
await tap("new-game-button");
await pause(800);

const empty = await life();
check(empty.statistics.population === 0, "a new city starts with nobody living in it");

const roads = await page.evaluate(([block, lines]) => {
  const results = [window.cityGame.debugBuildRoad("street", [0, -8], [0, 0])];
  for (const line of lines) {
    results.push(window.cityGame.debugBuildRoad(line % 2 === 0 ? "street-parking" : "street", [0, line * block], [3 * block, line * block]));
    results.push(window.cityGame.debugBuildRoad("street", [line * block, 0], [line * block, 3 * block]));
  }
  return results;
}, [BLOCK, LINES]);
check(roads.every((entry) => entry.valid), `city streets built ${JSON.stringify(roads.filter((entry) => !entry.valid))}`);

const placed = await page.evaluate((layout) => layout.map(([typeId, anchor]) => ({ typeId, ...window.cityGame.debugPlaceBuilding(typeId, anchor) })), LAYOUT);
const placedCount = placed.filter((entry) => entry.valid).length;
check(placedCount >= 10, `most buildings placed (${placedCount}/${LAYOUT.length}) ${JSON.stringify(placed.filter((entry) => !entry.valid))}`);

await page.evaluate(() => window.cityGame.debugFastForwardHours(20));
await pause(4000);
const lived = await life();
const statistics = lived.statistics;
check(statistics.population > 300, `people moved in (${statistics.population}/${statistics.housingCapacity})`);
check(statistics.jobsFilled > 0 && statistics.jobsFilled <= statistics.jobsTotal, `jobs filled ${statistics.jobsFilled}/${statistics.jobsTotal}`);
check(statistics.parkingDemand > 0, `parking demand tracked (${statistics.parkingDemand})`);
check(statistics.parkingUsed > 0 && statistics.parkingUsed <= statistics.parkingTotal, `cars parked in real bays ${statistics.parkingUsed}/${statistics.parkingTotal}`);
check(lived.buses.length > 0 && lived.busStops.length >= 2, `buses run between stops (${lived.buses.length} buses, ${lived.busStops.length} stops)`);
check(statistics.happinessPercent !== null, `happiness computed (${statistics.happinessPercent}%)`);
const noParkingHome = lived.buildings.find((entry) => entry.role === "home" && entry.blocker === "no-parking");
check(!!noParkingHome || statistics.homesWithoutParking > 0, `a home without nearby parking is flagged (${statistics.homesWithoutParking})`);

const hudPopulation = await textOf("chip-population");
check(hudPopulation.includes(String(statistics.population).slice(0, 2)), `HUD shows population (${hudPopulation})`);

await lookAt(8 * 16, 6 * 16, 300, 0);
await pause(1500);
await shot("l01-lived-in-city");

await tap("chip-parking");
await pause(300);
const parkingBrief = await textOf("chip-brief");
check(parkingBrief.includes("spaces at busy times") && parkingBrief.includes("Street parking"), `parking brief explains demand (${parkingBrief})`);
await shot("l02-parking-brief");
await tap("chip-population");
await pause(300);
const populationBrief = await textOf("chip-brief");
check(populationBrief.includes("Getting to work"), `population brief shows how people commute (${populationBrief})`);
await page.mouse.click(195, 600);
await pause(300);

const placedApartment = placed.find((entry) => entry.typeId === "apartment-building" && entry.valid);
const apartment = lived.buildings.find((entry) => entry.id === placedApartment.id);
await lookAt(3 * 16, 2 * 16, 200, 0);
await pause(600);
const apartmentPoint = await screenOf(2, 1);
await page.mouse.click(apartmentPoint.x, apartmentPoint.y);
await pause(500);
const apartmentCard = await textOf("building-card").catch(() => "");
check(apartmentCard.includes("residents") && apartmentCard.includes("Parking"), `apartment card shows residents and parking (${apartmentCard}) occupants ${apartment?.occupants}`);
const cardHeight = await page.locator('[data-testid="building-card"]').evaluate((element) => element.getBoundingClientRect().height).catch(() => 999);
check(cardHeight <= 844 * 0.26, `building card stays brief (${Math.round(cardHeight)}px)`);
await shot("l03-apartment-card");
await closeCards();

const tower = placed.find((entry) => entry.typeId === "apartment-tower" && entry.valid);
if (tower) {
  const towerLife = lived.buildings.find((entry) => entry.id === tower.id);
  if (towerLife?.blocker === "no-parking") {
    await lookAt(3 * 16, 7 * 16, 200, 0);
    await pause(600);
    const towerPoint = await screenOf(2, 6);
    await page.mouse.click(towerPoint.x, towerPoint.y);
    await pause(500);
    const towerCard = await textOf("building-card").catch(() => "");
    check(towerCard.includes("No parking"), `a home without parking says so (${towerCard})`);
    await shot("l04-no-parking-card");
    await closeCards();
  }
}

const busNow = (await life()).buses[0];
if (busNow) {
  await lookAt(busNow.x, busNow.z, 90, 0);
  await pause(800);
  await shot("l05-bus");
}

const before = await page.evaluate(() => window.cityGame.debugTraffic());
await pause(3000);
const after = await page.evaluate(() => window.cityGame.debugTraffic());
const moved = after.vehicles.filter((vehicle) => {
  const previous = before.vehicles.find((entry) => entry.id === vehicle.id);
  return previous && Math.hypot(previous.x - vehicle.x, previous.z - vehicle.z) > 2;
}).length;
check(moved > 5, `vehicles keep moving (${moved})`);
await lookAt(8 * 16, 10 * 16, 140, 1);
await pause(1200);
await shot("l06-street-life");

const findService = async (kind, role, hours) => {
  for (let attempt = 0; attempt < hours * 4; attempt++) {
    const found = (await life()).serviceVehicles.find((vehicle) => vehicle.kind === kind && vehicle.dwelling && role.includes(vehicle.stopRole));
    if (found) return found;
    await page.evaluate(() => window.cityGame.debugFastForwardHours(0.25));
  }
  const stuck = (await page.evaluate(() => window.cityGame.debugTraffic())).vehicles.filter((vehicle) => vehicle.stoppedSeconds > 60).map((vehicle) => `${vehicle.id}:${vehicle.kind}:${vehicle.state}@${Math.round(vehicle.x)},${Math.round(vehicle.z)} ${Math.round(vehicle.stoppedSeconds)}s`);
  console.log(`stuck vehicles ${JSON.stringify(stuck)}`);
  const snapshot = await life();
  console.log(`no ${kind} at ${role}: minute ${Math.round(snapshot.minuteOfDay)} ${JSON.stringify(snapshot.serviceVehicles)}`);
  return null;
};
const untilMorning = await page.evaluate(() => {
  const minute = window.cityGame.debugLife().minuteOfDay;
  return ((6.6 * 60 - minute + 1440) % 1440) / 60;
});
await page.evaluate((hours) => window.cityGame.debugFastForwardHours(hours), untilMorning);
const schoolBusAtHome = await findService("school-bus", ["home"], 6);
check(!!schoolBusAtHome, "a school bus stops in front of a home to pick up children");
const schoolBusAtSchool = await findService("school-bus", ["school"], 36);
check(!!schoolBusAtSchool, "a school bus stops in front of the school");
if (schoolBusAtSchool) {
  await lookAt(schoolBusAtSchool.x, schoolBusAtSchool.z, 70, 0);
  await pause(900);
  await shot("l07-school-bus");
}
const ambulanceAtHome = await findService("ambulance", ["home", "hospital"], 30);
check(!!ambulanceAtHome, `an ambulance stops in front of a home or the hospital (${ambulanceAtHome?.stopRole})`);
if (ambulanceAtHome) {
  await lookAt(ambulanceAtHome.x, ambulanceAtHome.z, 60, 0);
  await pause(900);
  await shot("l08-ambulance");
}

const liveBeforeClosing = await page.evaluate(() => window.cityGame.debugTraffic());
const visibleCars = (traffic) => traffic.vehicles.filter((vehicle) => vehicle.state !== "merged").length;
await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
await pause(1500);
await page.reload();
await page.waitForSelector('[data-testid="continue-button"]');
const tappedContinueAt = Date.now();
await page.locator('[data-testid="continue-button"]').click();
await page.waitForFunction(() => window.cityGame.debugLife().statistics.population > 0, null, { timeout: 15000, polling: 50 });
const openingMilliseconds = Date.now() - tappedContinueAt;
check(openingMilliseconds < 4000, `the saved city opens quickly (${openingMilliseconds} ms)`);
const liveAfterOpening = await page.evaluate(() => window.cityGame.debugTraffic());
const fadingIn = liveAfterOpening.vehicles.filter((vehicle) => vehicle.state === "appearing").length;
check(visibleCars(liveAfterOpening) >= visibleCars(liveBeforeClosing) * 0.7, `the city is already busy when reopened (${visibleCars(liveAfterOpening)} cars now, ${visibleCars(liveBeforeClosing)} before closing, ${fadingIn} still fading in)`);
check(liveAfterOpening.pedestrians.length >= liveBeforeClosing.pedestrians.length * 0.7, `people are already walking when reopened (${liveAfterOpening.pedestrians.length} now, ${liveBeforeClosing.pedestrians.length} before)`);
await lookAt(8 * 16, 6 * 16, 220, 0);
await pause(500);
await shot("l09-busy-on-reopen");

check(consoleErrors.length === 0, `no console errors ${consoleErrors.join(" | ")}`);
await browser.close();
server.stop();
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed`);
  process.exit(1);
}
console.log("all life checks passed");
