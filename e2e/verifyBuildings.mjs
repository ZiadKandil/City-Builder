import { buildTestCity, createChecker, openPhone, SHOT_DIRECTORY, startPreviewServer } from "./shared.mjs";

const server = await startPreviewServer(4185);
const { browser, page, consoleErrors } = await openPhone(server.url);
const { check, failures } = createChecker();
const shot = (name) => page.screenshot({ path: `${SHOT_DIRECTORY}${name}.png` });
const tap = (testId) => page.locator(`[data-testid="${testId}"]`).click();
const visible = (testId) => page.locator(`[data-testid="${testId}"]`).isVisible();
const textOf = (testId) => page.locator(`[data-testid="${testId}"]`).textContent();
const screenOf = (x, z) => page.evaluate(([x, z]) => window.cityGame.debugTileToScreen(x, z), [x, z]);
const lookAt = (x, z, height, turns) => page.evaluate(([x, z, height, turns]) => window.cityGame.debugLookAt(x, z, height, turns), [x, z, height, turns]);
const buildings = () => page.evaluate(() => window.cityGame.debugBuildings());
const toastText = () => page.evaluate(() => [...document.querySelectorAll(".toast")].map((element) => element.textContent).join(" | "));
const confirmEnabled = () => page.locator('[data-testid="placement-confirm"]').isEnabled();
const pause = (ms) => page.waitForTimeout(ms);
const closeCards = async () => {
  await page.evaluate(() => document.querySelectorAll(".info-card.visible .tray-close").forEach((element) => element.click()));
  await pause(150);
};

async function tapTile(x, z) {
  const point = await screenOf(x, z);
  await page.mouse.click(point.x, point.y);
  await pause(250);
}

async function dragTiles(from, to) {
  const start = await screenOf(...from);
  const end = await screenOf(...to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up();
  await pause(250);
}

async function holdAndDrag(from, to) {
  const start = await screenOf(...from);
  const end = await screenOf(...to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await pause(750);
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up();
  await pause(250);
}

await page.waitForSelector('[data-testid="new-game-button"]');
await tap("new-game-button");
await page.locator('[data-testid="biome-grassland"]').click();
await page.waitForTimeout(800);
const built = await buildTestCity(page);
check(built.every((entry) => entry.valid), "test city roads built");
const helperRoads = await page.evaluate(() => [window.cityGame.debugBuildRoad("street", [30, 4], [50, 4]), window.cityGame.debugBuildRoad("street", [30, 4], [30, 12])]);
check(helperRoads.every((entry) => entry.valid), `helper streets built ${JSON.stringify(helperRoads)}`);
await lookAt(36 * 16, 6 * 16, 260, 2);
await pause(400);

await tap("dock-homes");
await pause(200);
check(await visible("tool-apartment-building"), "Homes tray lists the Apartment Building");
const trayText = await textOf("tool-apartment-building");
check(trayText.includes("$85,000") && trayText.includes("120"), `tool card shows cost and residents (${trayText})`);
await shot("b01-homes-tray");
await tap("tool-apartment-building");
await pause(200);
check(await visible("active-tool"), "choosing a building shows the active tool bar");

await tapTile(34, 5);
check(await visible("placement-card"), "tapping the map shows the placement card");
let cardText = await textOf("placement-card");
check(cardText.includes("$85,000") && cardText.includes("/mo") && cardText.includes("120"), `placement card shows cost, upkeep and residents (${cardText})`);
check(await confirmEnabled(), "Build is enabled beside a road");
check(await visible("placement-rotate"), "the placement card has a Rotate button");
const cardHeight = await page.locator('[data-testid="placement-card"]').evaluate((element) => element.getBoundingClientRect().height);
check(cardHeight <= 844 * 0.22, `placement card is brief (${Math.round(cardHeight)}px)`);
await shot("b02-ghost-valid");

await dragTiles([34, 5], [36, 4]);
cardText = await textOf("placement-card");
check(!(await confirmEnabled()), "Build is disabled on top of a road");
check(cardText.includes("road is in the way"), `red ghost explains the road (${cardText})`);
await shot("b03-ghost-on-road");

await dragTiles([36, 4], [34, 5]);
check(await confirmEnabled(), "dragging back beside the road makes it valid again");
await tap("placement-rotate");
await pause(200);
cardText = await textOf("placement-card");
check((await confirmEnabled()) && cardText.includes("No road at the entrance"), `turning the entrance away from the road is allowed with a warning (${cardText})`);
await shot("b04-rotated-away");
for (let turn = 0; turn < 3; turn++) {
  await tap("placement-rotate");
  await pause(150);
}
check((await confirmEnabled()) && !(await textOf("placement-card")).includes("No road"), "turning back to the road clears the warning");

await tap("placement-confirm");
await pause(300);
let list = await buildings();
check(list.length === 1 && list[0].typeId === "apartment-building", "the apartment building is placed");
check((await toastText()).includes("construction started for $85,000"), "a toast confirms construction started and its cost");
check(!(await visible("active-tool")), "the tool is put away after building");
await pause(1500);
check(list[0].progress < 1, `construction is in progress (${list[0].progress})`);
await shot("b05-construction-site");

await tapTile(34, 5);
check(await visible("building-card"), "tapping the building opens its card");
cardText = await textOf("building-card");
check(cardText.includes("Under construction") && cardText.includes("120"), `building card shows progress and homes (${cardText})`);
const buildingCardHeight = await page.locator('[data-testid="building-card"]').evaluate((element) => element.getBoundingClientRect().height);
check(buildingCardHeight <= 844 * 0.22, `building card is brief (${Math.round(buildingCardHeight)}px)`);
await shot("b06-building-card");

await tap("building-action-move");
await pause(200);
check(await visible("placement-card"), "Move shows the placement card");
check((await textOf("placement-card")).includes("Free"), "moving is free");
await dragTiles([34, 5], [37, 5]);
await tap("placement-confirm");
await pause(300);
list = await buildings();
check(list[0].x === 37, `the building moved to x=37 (x=${list[0].x})`);
check(list[0].progress > 0, "moving keeps construction progress");
await tap("dock-undo");
await pause(300);
list = await buildings();
check(list[0].x === 34, `Undo puts it back (x=${list[0].x})`);
await closeCards();

await holdAndDrag([34, 5], [31, 5]);
check(await visible("placement-card"), "holding a building picks it up");
check((await textOf("placement-card")).includes("Move here"), "the card offers Move here");
await shot("b07-hold-move");
await tap("placement-confirm");
await pause(300);
list = await buildings();
check(list[0].x === 31, `hold and drag relocated the building (x=${list[0].x})`);
const facingBefore = list[0].facing;

await tapTile(31, 5);
await tap("building-action-rotate");
await pause(300);
list = await buildings();
check(list[0].facing !== facingBefore, `Rotate turns it towards the other road (${facingBefore} → ${list[0].facing})`);

await tap("dock-services");
await pause(200);
await tap("tool-police-station");
await pause(200);
await tapTile(35, 5);
cardText = await textOf("placement-card");
check(cardText.includes("Police:"), `placing a police station shows how many residents the police can handle (${cardText})`);
await lookAt(40 * 16, 8 * 16, 380, 2);
await pause(300);
await shot("b08-capacity-placing");
await lookAt(36 * 16, 6 * 16, 260, 2);
await pause(300);
await tap("placement-confirm");
await pause(300);
await page.evaluate(() => window.cityGame.debugPlaceBuilding("apartment-tower", [47, 5], null, true));
await page.evaluate(() => window.cityGame.debugPlaceBuilding("apartment-building", [48, 10], null, true));
await page.evaluate(() => window.cityGame.debugBuildRoad("street", [44, 12], [52, 12]));
await page.evaluate(() => window.cityGame.debugPlaceBuilding("apartment-building", [56, 5], null, true));
await page.evaluate(() => window.cityGame.debugBuildRoad("street", [50, 4], [62, 4]));
await page.evaluate(() => window.cityGame.debugPlaceBuilding("apartment-building", [60, 5], null, true));
await lookAt(36 * 16, 6 * 16, 260, 2);
await pause(300);
const police = (await buildings()).find((entry) => entry.typeId === "police-station");
await tapTile(police.x, police.z);
await lookAt(44 * 16, 8 * 16, 420, 2);
await pause(300);
cardText = await textOf("building-card");
check(cardText.includes("Police Station") && cardText.includes("Handles") && cardText.includes("residents"), `a selected police station shows how many residents it handles (${cardText})`);
await shot("b09-capacity-selected");

await closeCards();
const firstWiden = await page.evaluate(() => window.cityGame.debugWidenConnectedRoad(36, 4));
const secondWiden = await page.evaluate(() => window.cityGame.debugWidenConnectedRoad(36, 4));
check(firstWiden.valid !== secondWiden.valid || !firstWiden.valid, "widening eventually runs into the buildings");
const refused = firstWiden.valid ? secondWiden : firstWiden;
check(!refused.valid && (refused.reason ?? "").includes("building is in the way"), `widening into a building is refused (${refused.reason})`);
await lookAt(36 * 16, 6 * 16, 260, 2);
await pause(300);
await tapTile(36, 4);
check(await visible("road-card"), "tapping the road opens its card");
await tap("road-action-widen");
await pause(300);
check((await toastText()).includes("Remove or move it first"), "the widen button explains the blocking building");
await shot("b10-widen-blocked");

const before = (await buildings()).length;
await closeCards();
await pause(200);
await tapTile(31, 5);
await tap("building-action-remove");
await pause(300);
check((await buildings()).length === before - 1, "Remove takes the building away");
await tap("dock-undo");
await pause(300);
check((await buildings()).length === before, "Undo brings the removed building back");

await closeCards();
const wideStreet = await page.evaluate(() => window.cityGame.debugBuildRoad("street-parking", [30, 24], [46, 24]));
check(wideStreet.valid, `a street with parking is built (${wideStreet.reason})`);
for (let widening = 0; widening < 2; widening++) {
  const widened = await page.evaluate(() => window.cityGame.debugWidenConnectedRoad(38, 24));
  check(widened.valid, `the parking street widens (${widened.reason})`);
}
await lookAt(38 * 16, 24 * 16, 300, 2);
await pause(400);
await tap("dock-homes");
await pause(200);
await tap("tool-apartment-building");
await pause(200);
await tapTile(37, 25);
cardText = await textOf("placement-card");
check((await confirmEnabled()) && !cardText.includes("No road"), `a building fits on the square right beside the widened street (${cardText})`);
await tap("placement-confirm");
await pause(300);
const besideWide = await page.evaluate(() => window.cityGame.debugPlaceBuilding("villa", [41, 22], null, true));
check(besideWide.valid, `a villa fits on the other side of the widened street (${besideWide.reason})`);
await lookAt(38 * 16, 24 * 16, 220, 2);
await pause(400);
await shot("b11-beside-widened-street");

check(consoleErrors.length === 0, `no console errors ${JSON.stringify(consoleErrors.slice(0, 3))}`);
await browser.close();
server.stop();
if (failures.length > 0) {
  console.log(`\n${failures.length} FAILED`);
  process.exit(1);
}
console.log("\nALL PASSED");
