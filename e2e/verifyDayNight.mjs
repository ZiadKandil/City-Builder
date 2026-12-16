import { buildTestCity, createChecker, openPhone, SHOT_DIRECTORY, startPreviewServer } from "./shared.mjs";

const server = await startPreviewServer(4191);
const { browser, page, consoleErrors } = await openPhone(server.url, 2);
const { check, failures } = createChecker();
const shot = (name) => page.screenshot({ path: `${SHOT_DIRECTORY}${name}.png` });
const tap = (testId) => page.locator(`[data-testid="${testId}"]`).click();
const lookAt = (x, z, height, turns) => page.evaluate(([x, z, height, turns]) => window.cityGame.debugLookAt(x, z, height, turns), [x, z, height, turns]);
const centre = (tile) => tile * 16 + 8;
const sky = () => page.evaluate(() => ({ minute: window.cityGame.debugLife().minuteOfDay, night: window.cityGame.view.lighting.nightAmount, background: window.cityGame.view.scene.background.getHexString(), sun: window.cityGame.view.lighting.sun.intensity }));
const brightness = (buffer) => page.evaluate(async (base64) => {
  const image = new Image();
  image.src = `data:image/png;base64,${base64}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = 120;
  canvas.height = 260;
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0, 120, 260);
  const pixels = context.getImageData(0, 40, 120, 180).data;
  let total = 0;
  for (let index = 0; index < pixels.length; index += 4) total += pixels[index] + pixels[index + 1] + pixels[index + 2];
  return total / (pixels.length / 4) / 3;
}, buffer.toString("base64"));

async function hoursUntil(targetMinute) {
  const now = (await sky()).minute;
  return (((targetMinute - now) % 1440) + 1440) % 1440 / 60;
}

await page.waitForSelector('[data-testid="new-game-button"]');
await tap("new-game-button");
await page.waitForTimeout(800);
const built = await buildTestCity(page);
check(built.every((entry) => entry.valid), "test city roads all built");
const placed = await page.evaluate(() => [
  window.cityGame.debugPlaceBuilding("apartment-tower", [4, 1], null, true),
  window.cityGame.debugPlaceBuilding("office-skyscraper", [9, 1], null, true),
  window.cityGame.debugPlaceBuilding("apartment-building", [4, -3], null, true),
  window.cityGame.debugPlaceBuilding("office-block", [9, -4], null, true),
]);
check(placed.every((entry) => entry.valid), `buildings placed ${JSON.stringify(placed)}`);
await page.waitForTimeout(8000);

await page.evaluate((hours) => window.cityGame.debugFastForwardHours(hours), await hoursUntil(12 * 60));
await lookAt(centre(6), centre(0), 170, 0);
await page.waitForTimeout(1500);
const noon = await sky();
const noonShot = await page.screenshot({ path: `${SHOT_DIRECTORY}n1-noon.png` });
check(noon.night < 0.05 && noon.sun > 2, `midday is bright ${JSON.stringify(noon)}`);

await page.evaluate((hours) => window.cityGame.debugFastForwardHours(hours), await hoursUntil(19 * 60 + 20));
await page.waitForTimeout(1500);
const dusk = await sky();
await shot("n2-dusk");
check(dusk.night > 0.2 && dusk.night < 0.95, `dusk is in between ${JSON.stringify(dusk)}`);

await page.evaluate((hours) => window.cityGame.debugFastForwardHours(hours), await hoursUntil(22 * 60));
await page.waitForTimeout(3000);
const night = await sky();
const nightShot = await page.screenshot({ path: `${SHOT_DIRECTORY}n3-night.png` });
check(night.night > 0.95 && night.sun < 0.8, `late evening is night ${JSON.stringify(night)}`);
const noonLight = await brightness(noonShot);
const nightLight = await brightness(nightShot);
check(nightLight < noonLight * 0.6, `the city is darker at night (${noonLight.toFixed(0)} by day, ${nightLight.toFixed(0)} by night)`);
await lookAt(centre(2), centre(0), 70, 1);
await page.waitForTimeout(1500);
await shot("n4-night-street");

const performance = await page.evaluate(() => window.cityGame.debugPerformance());
check(performance.drawCalls < 400, `night adds few draw calls (${performance.drawCalls})`);

await page.evaluate((hours) => window.cityGame.debugFastForwardHours(hours), await hoursUntil(7 * 60 + 30));
await page.waitForTimeout(1500);
const morning = await sky();
await shot("n5-morning");
check(morning.night < 0.5, `morning brings the light back ${JSON.stringify(morning)}`);

check(consoleErrors.length === 0, `no console errors ${JSON.stringify(consoleErrors)}`);
await browser.close();
server.stop();
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL CHECKS PASSED");
process.exit(failures.length ? 1 : 0);
