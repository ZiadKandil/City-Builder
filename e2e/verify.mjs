import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

const { chromium } = createRequire(import.meta.url)("playwright");
const PORT = 4179;
const BASE_URL = `http://localhost:${PORT}/city-builder/`;
const SHOT_DIRECTORY = new URL("./shots/", import.meta.url).pathname;
mkdirSync(SHOT_DIRECTORY, { recursive: true });

const failures = [];
function check(condition, message) {
  if (!condition) failures.push(message);
  console.log(`${condition ? "PASS" : "FAIL"}  ${message}`);
}

const server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort", "--bypass-lock"], { stdio: "pipe", detached: true });
await new Promise((resolve) => {
  server.stdout.on("data", (chunk) => String(chunk).includes("Local") && resolve());
  setTimeout(resolve, 6000);
});

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
const page = await context.newPage();
const consoleErrors = [];
page.on("console", (message) => message.type() === "error" && consoleErrors.push(message.text()));
page.on("pageerror", (error) => consoleErrors.push(String(error)));

const state = () => page.evaluate(() => window.cityGame.debugState);
const shot = (name) => page.screenshot({ path: `${SHOT_DIRECTORY}${name}.png` });
const tap = (testId) => page.locator(`[data-testid="${testId}"]`).click();

async function clippedElements() {
  return page.evaluate(() => {
    const selectors = [".chip:not(.chip-city) .chip-value", ".dock-label", ".tool-name", ".tool-cost", ".tool-upkeep", ".tool-people", ".menu-button-label", ".menu-button-detail", ".chip-brief span", ".chip-brief strong"];
    const problems = [];
    for (const selector of selectors) {
      for (const element of document.querySelectorAll(selector)) {
        const rect = element.getBoundingClientRect();
        if (rect.width === 0) continue;
        const parentRect = element.closest("button, .chip-brief, .tool-card")?.getBoundingClientRect();
        const overflowsSelf = element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflow !== "visible";
        const overflowsParent = parentRect && (rect.right > parentRect.right + 1 || rect.left < parentRect.left - 1);
        const offScreen = rect.right > window.innerWidth + 1 && !element.closest(".tray-cards");
        if (overflowsSelf || overflowsParent || offScreen) problems.push(`${selector}: "${element.textContent}"`);
      }
    }
    return problems;
  });
}

await page.goto(BASE_URL);
await page.waitForSelector('[data-testid="new-game-button"]');
await page.waitForTimeout(1500);
await shot("01-start-menu");
check((await page.locator('[data-testid="continue-button"]').count()) === 0, "fresh install shows no Continue button");

await tap("new-game-button");
await page.locator('[data-testid="biome-grassland"]').click();
await page.waitForTimeout(1500);
let current = await state();
check(current.playing, "New Game starts playing with one tap");
check(current.world.cityName.length > 0, `city got a name (${current.world.cityName})`);
await shot("02-new-city");
check((await clippedElements()).length === 0, `no clipped HUD/dock text ${JSON.stringify(await clippedElements())}`);

const hudBox = await page.locator(".hud").boundingBox();
const dockBox = await page.locator(".dock").boundingBox();
check(dockBox.y + dockBox.height >= 843, "dock is flush with the bottom");
const mapShare = (dockBox.y - (hudBox.y + hudBox.height)) / 844;
check(mapShare > 0.8, `map uses ${(mapShare * 100).toFixed(0)}% of the screen height`);

const minutesBefore = current.world.elapsedGameMinutes;
await page.waitForTimeout(8000);
current = await state();
check(current.world.elapsedGameMinutes > minutesBefore + 5, "game clock advances");

const cameraBefore = (await state()).camera;
await page.mouse.move(200, 420);
await page.mouse.down();
await page.mouse.move(120, 360, { steps: 8 });
await page.mouse.up();
const cameraAfterPan = (await state()).camera;
check(Math.hypot(cameraAfterPan.targetX - cameraBefore.targetX, cameraAfterPan.targetZ - cameraBefore.targetZ) > 10, "dragging pans the map");

await page.mouse.move(195, 420);
await page.mouse.wheel(0, -400);
await page.waitForTimeout(200);
const cameraAfterZoom = (await state()).camera;
check(cameraAfterZoom.viewHeightMetres < cameraAfterPan.viewHeightMetres, "zooming in works");

await tap("rotate-button");
await page.waitForTimeout(900);
const cameraAfterRotate = (await state()).camera;
check(cameraAfterRotate.rotationQuarterTurns === (cameraAfterZoom.rotationQuarterTurns + 1) % 4, "rotate button turns the view 90 degrees");
await shot("03-rotated-zoomed");

for (const category of ["roads", "traffic", "homes", "work", "services", "fun", "places"]) {
  await tap(`dock-${category}`);
  await page.waitForTimeout(150);
  check(await page.locator('[data-testid="tool-tray"]').isVisible(), `${category} tray opens`);
  const clipped = await clippedElements();
  check(clipped.length === 0, `${category} tray has no clipped text ${JSON.stringify(clipped)}`);
  if (category === "homes") await shot("04-homes-tray");
}
await tap("dock-places");
check(!(await page.locator('[data-testid="tool-tray"]').isVisible()), "tapping the open category closes the tray");

await page.locator('[data-testid="chip-population"]').click();
await page.waitForTimeout(150);
check(await page.locator('[data-testid="chip-brief"]').isVisible(), "tapping a chip shows its brief");
await shot("05-chip-brief");
const briefBox = await page.locator('[data-testid="chip-brief"]').boundingBox();
check(briefBox.height < 844 * 0.2, "chip brief is short");

await page.mouse.move(300, 30);
const rankChip = page.locator('[data-testid="chip-rank"]');
const rankBox = await rankChip.boundingBox();
await page.mouse.move(rankBox.x + 10, rankBox.y + 10);
await page.mouse.down();
await page.waitForTimeout(600);
check((await page.locator('[data-testid="chip-brief"]').textContent()).includes("World rank"), "holding the rank chip shows the ranking brief");
await page.mouse.up();

await tap("speed-button");
check((await state()).world.speed === 2, "speed button switches to fast");

await tap("chip-city");
await page.waitForTimeout(150);
check(await page.locator('[data-testid="rename-card"]').isVisible(), "tapping the city name opens rename");
await page.locator(".rename-card input").fill("Test Harbour");
await page.locator(".rename-card .primary").click();
check((await state()).world.cityName === "Test Harbour", "city can be renamed");

await tap("menu-button");
await page.waitForTimeout(300);
await shot("06-city-menu");
await tap("save-city-button");
await page.waitForTimeout(300);
await tap("save-slot-1");
await page.waitForTimeout(400);
check((await state()).playing, "saving returns to the game");

const savedMinutes = (await state()).world.elapsedGameMinutes;
await page.reload();
await page.waitForSelector('[data-testid="continue-button"]');
await page.waitForTimeout(800);
await shot("07-continue-menu");
check((await page.locator('[data-testid="continue-button"]').textContent()).includes("Test Harbour"), "Continue City shows the saved city after reload");
await tap("continue-button");
await page.waitForTimeout(2500);
current = await state();
check(current.world.cityName === "Test Harbour" && current.world.elapsedGameMinutes >= savedMinutes - 30, `Continue restores the city (${current.world.cityName}, ${current.world.elapsedGameMinutes} vs ${savedMinutes}, playing ${current.playing})`);

await tap("menu-button");
await page.waitForTimeout(200);
await page.locator(".menu-button", { hasText: "New Game" }).click();
await page.locator('[data-testid="biome-forest"]').click();
await page.waitForTimeout(600);
check((await state()).world.cityName !== "Test Harbour", "New Game from the city menu starts fresh without prompts");
await tap("menu-button");
await page.waitForTimeout(200);
await page.locator(".menu-button", { hasText: "Load City" }).click();
await page.waitForTimeout(400);
await shot("08-load-list");
check((await page.locator('[data-testid="load-previous-auto"]').textContent()).includes("Test Harbour"), "previous city is kept after New Game");
check((await page.locator('[data-testid="load-slot-1"]').textContent()).includes("Test Harbour"), "slot 1 holds the saved city");
await tap("load-slot-1");
await page.waitForTimeout(500);
check((await state()).world.cityName === "Test Harbour", "loading a slot works");

await tap("report-button");
await page.waitForTimeout(300);
check(await page.locator('[data-testid="city-report"]').isVisible(), "report button opens the City Report");
check((await page.locator(".metric-row").count()) === 13, "City Report lists 13 aspects");
await page.evaluate(() => {
  window.cityGame.debugState.world.speed = 0;
  const statistics = window.cityGame.debugState.world.statistics;
  Object.assign(statistics, { workforce: 4600, parkingDemand: 2300, population: 8400, housingCapacity: 9600, jobsTotal: 5200, jobsFilled: 4300, parkingTotal: 2600, parkingUsed: 2450, entertainmentVarietyCount: 4, trafficCongestionPercent: 38, pollutionPercent: 22, povertyPercent: 14, waterSupply: 2400, waterDemand: 2100, powerSupply: 20, powerDemand: 21 });
  statistics.services.police = { capacity: 8820, capacityPercent: 105 };
  statistics.services.fire = { capacity: 8400, capacityPercent: 100 };
  statistics.services.health = { capacity: 4872, capacityPercent: 58 };
  statistics.services.education = { capacity: 8064, capacityPercent: 96 };
  statistics.services.parks = { capacity: 8400, capacityPercent: 100 };
  statistics.services.civic = { capacity: 8400, capacityPercent: 100 };
  statistics.services.entertainment = { capacity: 6720, capacityPercent: 80 };
});
await page.waitForTimeout(500);
await page.locator('[data-testid="metric-safety"]').click();
await page.waitForTimeout(300);
await shot("10-city-report");
const reportText = await page.locator('[data-testid="city-report"]').textContent();
check(reportText.includes("The police can handle 8,820 of 8,400 residents (105%)") && reportText.includes("The fire service can handle 8,400 of 8,400 residents (100%)"), `Safety details mirror police and fire capacity (${reportText})`);
const reportBox = await page.locator('[data-testid="city-report"]').boundingBox();
check(reportBox.height < 844 * 0.6, `City Report height ${Math.round(reportBox.height)}px stays compact`);
const reportClipped = await page.evaluate(() => [...document.querySelectorAll(".metric-name, .metric-value, .metric-grade, .report-header span")].filter((element) => element.scrollWidth > element.clientWidth + 1).map((element) => element.textContent));
check(reportClipped.length === 0, `no clipped text in the City Report ${JSON.stringify(reportClipped)}`);
await page.locator('[data-testid="chip-happiness"]').click();
await page.waitForTimeout(200);
const happinessBrief = await page.locator('[data-testid="chip-brief"]').textContent();
check(happinessBrief.includes("Safety") && happinessBrief.includes("Weakest"), "happiness brief names safety, health and the weakest aspect");
await shot("11-happiness-brief");
await tap("report-button");
check(!(await page.locator('[data-testid="city-report"]').isVisible()), "report button closes the report");

await page.mouse.wheel(0, 2400);
await page.waitForTimeout(400);
await shot("09-zoomed-out");
current = await state();
console.log("render info", JSON.stringify(current.renderInfo));

check(consoleErrors.length === 0, `no console errors ${JSON.stringify(consoleErrors)}`);
await browser.close();
try { process.kill(-server.pid); } catch {}
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL CHECKS PASSED");
process.exit(failures.length ? 1 : 0);
