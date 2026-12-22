import { buildTestCity, createChecker, openPhone, SHOT_DIRECTORY, startPreviewServer } from "./shared.mjs";

const server = await startPreviewServer(4182);
const { browser, page, consoleErrors } = await openPhone(server.url);
const { check, failures } = createChecker();
const shot = (name) => page.screenshot({ path: `${SHOT_DIRECTORY}${name}.png` });
const tap = (testId) => page.locator(`[data-testid="${testId}"]`).click();
const roadAt = (x, z) => page.evaluate(([x, z]) => window.cityGame.debugState.world.roads.find((tile) => tile.x === x && tile.z === z) ?? null, [x, z]);
const screenOf = (x, z) => page.evaluate(([x, z]) => window.cityGame.debugTileToScreen(x, z), [x, z]);
const lookAt = (x, z, height, turns) => page.evaluate(([x, z, height, turns]) => window.cityGame.debugLookAt(x, z, height, turns), [x, z, height, turns]);
const visible = (testId) => page.locator(`[data-testid="${testId}"]`).isVisible();

async function dragTiles(from, to, { release = true } = {}) {
  const start = await screenOf(...from);
  const end = await screenOf(...to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move((start.x + end.x) / 2, (start.y + end.y) / 2, { steps: 6 });
  await page.mouse.move(end.x, end.y, { steps: 6 });
  if (release) await page.mouse.up();
}

async function clippedCardText() {
  return page.evaluate(() =>
    [...document.querySelectorAll(".info-card.visible *, .drag-label.visible, .active-tool.visible *")]
      .filter((element) => element.children.length === 0 && element.textContent.trim())
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        return element.scrollWidth > element.clientWidth + 1 || rect.right > window.innerWidth + 1 || rect.left < -1;
      })
      .map((element) => element.textContent),
  );
}

await page.waitForSelector('[data-testid="new-game-button"]');
await tap("new-game-button");
await page.locator('[data-testid="biome-grassland"]').click();
await page.waitForTimeout(800);
const built = await buildTestCity(page);
check(built.every((entry) => entry.valid), `test city roads all built ${JSON.stringify(built.filter((entry) => !entry.valid))}`);
check((await page.evaluate(() => window.cityGame.debugState.world.statistics.parkingTotal)) > 0, "street parking adds parking bays to the HUD total");

await lookAt(330, -60, 260, 0);
await page.waitForTimeout(400);
await tap("dock-roads");
await page.waitForTimeout(200);
await shot("r01-roads-tray");
await tap("tool-street");
await page.waitForTimeout(200);
check(await visible("active-tool"), "choosing Street shows the active tool bar with Deselect");
check(!(await visible("tool-tray")), "the tray closes so the map is free to draw on");
const cameraBefore = await page.evaluate(() => window.cityGame.debugState.camera);
await dragTiles([18, -4], [24, -4], { release: false });
await page.waitForTimeout(250);
check(await visible("drag-label"), "a cost label follows the finger while dragging");
const dragText = await page.locator('[data-testid="drag-label"]').textContent();
check(dragText.includes("7 tiles") && dragText.includes("$6,300"), `drag label shows tiles and cost (${dragText})`);
await shot("r02-dragging-street");
await page.mouse.up();
await page.waitForTimeout(250);
const cameraAfter = await page.evaluate(() => window.cityGame.debugState.camera);
check(cameraAfter.targetX === cameraBefore.targetX && cameraAfter.targetZ === cameraBefore.targetZ, "one-finger drag draws instead of moving the map");
check(await visible("placement-card"), "releasing shows the Build / Cancel card");
check(await page.locator('[data-testid="placement-confirm"]').isEnabled(), "Build is enabled for a valid road");
check((await roadAt(20, -4)) === null, "nothing is built before pressing Build");
await shot("r03-confirm-card");
const cardBox = await page.locator('[data-testid="placement-card"]').boundingBox();
check(cardBox.height <= 844 * 0.2, `placement card is short (${Math.round(cardBox.height)}px)`);
check((await clippedCardText()).length === 0, `no clipped text in the card ${JSON.stringify(await clippedCardText())}`);
await tap("placement-confirm");
await page.waitForTimeout(300);
check((await roadAt(20, -4))?.kind === "street", "Build lays the street on the dragged tiles");
check(!(await visible("active-tool")), "the tool deselects after building");
check(await page.locator('[data-testid="dock-undo"]').getAttribute("aria-disabled") === "false", "Undo becomes available");

await lookAt(64, 120, 260, 0);
await page.waitForTimeout(400);
await tap("dock-roads");
await tap("tool-street-parking");
await dragTiles([2, 7], [6, 7]);
await page.waitForTimeout(300);
const problemText = await page.locator(".placement-problem").textContent().catch(() => "");
check(problemText.includes("Too close"), `a road squeezed beside another is refused with a reason (${problemText})`);
check(!(await page.locator('[data-testid="placement-confirm"]').isEnabled()), "Build is disabled for an invalid road");
await shot("r04-invalid-red-ghost");
await tap("placement-cancel");
await tap("active-tool");
check(!(await visible("active-tool")), "tapping Deselect clears the tool");

await page.evaluate(() => window.cityGame.debugBuildRoad("street", [3, -9], [7, -9]));
await lookAt(80, -136, 180, 0);
await page.waitForTimeout(400);
const segmentPoint = await screenOf(5, -8);
await page.mouse.click(segmentPoint.x, segmentPoint.y);
await page.waitForTimeout(300);
check(await visible("road-card"), "tapping a road opens its card");
const roadCardText = await page.locator('[data-testid="road-card"]').textContent();
check(roadCardText.includes("Street") && roadCardText.includes("2 lanes"), `road card names the road and lanes (${roadCardText.slice(0, 80)})`);
const roadCardBox = await page.locator('[data-testid="road-card"]').boundingBox();
check(roadCardBox.height <= 844 * 0.2, `road card is short (${Math.round(roadCardBox.height)}px)`);
check((await clippedCardText()).length === 0, `no clipped text in the road card ${JSON.stringify(await clippedCardText())}`);
await shot("r05-road-card");
await tap("road-action-widen");
await page.waitForTimeout(300);
check((await roadAt(5, -8)).lanesPerDirection === 2, "Widen adds a lane in each direction");
await tap("road-action-widen");
await page.waitForTimeout(300);
const movedAway = await roadAt(5, -8);
check(movedAway.lanesPerDirection === 3 && movedAway.shift > 0, `with a road right beside it, widening moves the street toward its free side (${JSON.stringify(movedAway)})`);
await page.waitForFunction(() => document.querySelector(".toast").textContent.includes("south"), null, { timeout: 8000 }).catch(() => undefined);
const toastText = await page.locator(".toast").textContent();
check(toastText.includes("toward the south"), `the message says which way the street moved (${toastText})`);
await shot("r06-widen-toward-free-side");
await tap("dock-undo");
await page.waitForTimeout(300);
const undone = await roadAt(5, -8);
check(undone.lanesPerDirection === 2 && !undone.shift, "Undo restores the previous lanes and position");

await page.mouse.click(5, 300);
await lookAt(344, -152, 220, 1);
await page.waitForTimeout(900);
await tap("dock-roads");
await tap("tool-avenue");
await dragTiles([18, -10], [24, -10]);
await page.waitForTimeout(300);
await tap("placement-confirm");
await page.waitForTimeout(300);
check((await roadAt(21, -10))?.kind === "avenue", "drawing works correctly after rotating the view");
await shot("r07-rotated-avenue");

const avenuePoint = await screenOf(21, -10);
await page.mouse.click(avenuePoint.x, avenuePoint.y);
await page.waitForTimeout(300);
await tap("road-action-widen");
await page.waitForTimeout(300);
const widenedLanes = (await roadAt(21, -10)).lanesPerDirection;
check(widenedLanes === 3, `the avenue is widened before extending (${widenedLanes} lanes each way)`);
check(await visible("road-action-extend"), "the road card offers Extend");
check((await clippedCardText()).length === 0, `no clipped text in the road card with Extend ${JSON.stringify(await clippedCardText())}`);
await shot("r07b-road-card-extend");
await tap("road-action-extend");
await page.waitForTimeout(300);
const extendBar = await page.locator('[data-testid="active-tool"]').textContent();
check(extendBar.includes("Extend Avenue"), `Extend arms a tool named after the road (${extendBar})`);
await lookAt(25.5 * 16, -152, 220, 1);
await page.waitForTimeout(900);
await dragTiles([24, -10], [26, -10]);
await page.waitForTimeout(300);
check(await page.locator('[data-testid="placement-confirm"]').isEnabled(), "Build is enabled for the extension");
await shot("r07c-extend-preview");
await tap("placement-confirm");
await page.waitForTimeout(300);
const extended = await roadAt(26, -10);
check(extended?.kind === "avenue" && extended.lanesPerDirection === widenedLanes, `the extension keeps the widened profile (${JSON.stringify(extended && { kind: extended.kind, lanes: extended.lanesPerDirection })})`);
await page.mouse.click(5, 300);
const avenueEndX = await page.evaluate(() => Math.max(...window.cityGame.debugState.world.roads.filter((tile) => tile.z === -10 && tile.lanesPerDirection === 3 && tile.connections === 8).map((tile) => tile.x)));
await lookAt((avenueEndX + 1.5) * 16, -152, 220, 1);
await page.waitForTimeout(900);
await tap("dock-roads");
await tap("tool-avenue");
await dragTiles([avenueEndX, -10], [avenueEndX + 1, -10]);
await page.waitForTimeout(300);
await shot("r07d-continue-preview");
await tap("placement-confirm");
await page.waitForTimeout(300);
check((await roadAt(avenueEndX + 1, -10))?.lanesPerDirection === widenedLanes, "drawing the same road type straight on from its end continues the widening");
await shot("r07d-extended");

await page.mouse.click(5, 300);
for (const [from, to] of [[[3, -22], [3, -17]], [[9, -22], [9, -17]], [[3, -20], [9, -20]]]) await page.evaluate(([from, to]) => window.cityGame.debugBuildRoad("street", from, to), [from, to]);
await lookAt(6.5 * 16, -19.5 * 16, 160, 0);
await page.waitForTimeout(700);
const oneWayPoint = await screenOf(6, -20);
await page.mouse.click(oneWayPoint.x, oneWayPoint.y + 4);
await page.waitForTimeout(300);
check(await visible("road-action-one-way"), "a street between two junctions offers One-way");
const streetCardBox = await page.locator('[data-testid="road-card"]').boundingBox();
check(streetCardBox.height <= 844 * 0.24, `road card with One-way stays compact (${Math.round(streetCardBox.height)}px)`);
check((await clippedCardText()).length === 0, `no clipped text in the road card with One-way ${JSON.stringify(await clippedCardText())}`);
await shot("r08-one-way-card");
await tap("road-action-one-way");
await page.waitForTimeout(300);
const oneWayTile = await roadAt(6, -20);
check(oneWayTile?.oneWayFrom === 2 || oneWayTile?.oneWayFrom === 8, `the street becomes one-way (${JSON.stringify(oneWayTile?.oneWayFrom)})`);
check((await roadAt(4, -20))?.oneWayFrom === oneWayTile?.oneWayFrom, "the whole stretch between the junctions turns one-way together");
await page.mouse.click(5, 300);
await page.waitForTimeout(300);
await shot("r09-one-way-arrows");

await lookAt(344, -64, 220, 1);
await page.waitForTimeout(700);
await tap("dock-roads");
await tap("tool-remove-road");
await dragTiles([20, -4], [22, -4]);
await page.waitForTimeout(300);
await tap("placement-confirm");
await page.waitForTimeout(300);
check((await roadAt(21, -4)) === null && (await roadAt(24, -4)) !== null, "Remove Road clears only the dragged tiles");

await lookAt(64, 24, 420, 0);
await page.waitForTimeout(600);
await shot("r08-test-city-overview");
const roadCount = (await page.evaluate(() => window.cityGame.debugState.world.roads.length));
await tap("menu-button");
await page.waitForTimeout(300);
await tap("save-city-button");
await page.waitForTimeout(300);
await tap("save-slot-2");
await page.waitForTimeout(400);
await page.reload();
await page.waitForSelector('[data-testid="continue-button"]');
await tap("continue-button");
await page.waitForTimeout(1200);
check((await page.evaluate(() => window.cityGame.debugState.world.roads.length)) === roadCount, "roads survive saving and reloading");
const fps = await page.evaluate(async () => {
  const start = window.cityGame.debugState.framesRendered;
  await new Promise((resolve) => setTimeout(resolve, 2000));
  return (window.cityGame.debugState.framesRendered - start) / 2;
});
console.log(`frames per second in headless software rendering: ${fps}`);

check(consoleErrors.length === 0, `no console errors ${JSON.stringify(consoleErrors)}`);
await browser.close();
server.stop();
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL CHECKS PASSED");
process.exit(failures.length ? 1 : 0);
