import { createChecker, openPhone, SHOT_DIRECTORY, startPreviewServer } from "./shared.mjs";

const server = await startPreviewServer(4188);
const { browser, page, consoleErrors } = await openPhone(server.url);
const { check, failures } = createChecker();
const pause = (ms) => page.waitForTimeout(ms);
const lookAt = (x, z, height, turns) => page.evaluate(([x, z, height, turns]) => window.cityGame.debugLookAt(x, z, height, turns), [x, z, height, turns]);

const SIZES = { "residential-skyscraper": 2, "office-skyscraper": 2, villa: 2, "tech-park": [3, 2], "gated-compound": 5, workshop: 1, warehouse: 2, "logistics-depot": [3, 2], "food-processing": 3, "recycling-centre": 2, "chemical-plant": 3, "steel-mill": [4, 3], "car-plant": 4, "water-tower": 1, "pumping-station": 2, "water-treatment": 3, "wind-turbine": 1, "solar-farm": 3, "gas-power-plant": 3, playground: 1, "community-garden": [2, 1], "dog-park": 2, "skate-park": 2, "sports-field": [3, 2], pond: 2, "urban-forest": 3, "botanical-garden": 3, "parking-lot": 2, "parking-garage": [2, 3] };
const sizeOf = (typeId) => (Array.isArray(SIZES[typeId]) ? SIZES[typeId] : [SIZES[typeId], SIZES[typeId]]);
const GROUPS = [
  ["g1-towers-luxury", [["residential-skyscraper", [0, 1]], ["office-skyscraper", [3, 1]], ["villa", [6, 1]], ["villa", [9, 1]], ["tech-park", [12, 1]], ["gated-compound", [17, 1]]]],
  ["g2-industry", [["workshop", [0, 1]], ["warehouse", [2, 1]], ["logistics-depot", [5, 1]], ["food-processing", [9, 1]], ["recycling-centre", [13, 1]], ["chemical-plant", [16, 1]], ["steel-mill", [20, 1]], ["car-plant", [25, 1]]]],
  ["g3-utilities", [["water-tower", [0, 1]], ["pumping-station", [2, 1]], ["water-treatment", [5, 1]], ["wind-turbine", [9, 1]], ["wind-turbine", [11, 1]], ["solar-farm", [13, 1]], ["gas-power-plant", [17, 1]]]],
  ["g5-nature", [["playground", [0, 1]], ["community-garden", [1, 1]], ["dog-park", [3, 1]], ["skate-park", [5, 1]], ["sports-field", [7, 1]], ["pond", [10, 1]], ["urban-forest", [12, 1]], ["botanical-garden", [15, 1]]]],
  ["g7-parking", [["parking-lot", [0, 1]], ["parking-garage", [3, 1]], ["parking-lot", [6, 1]]]],
];

await page.waitForSelector('[data-testid="new-game-button"]');
await page.locator('[data-testid="new-game-button"]').click();
await page.locator('[data-testid="biome-grassland"]').click();
await pause(800);
let offsetZ = 0;
for (const [name, entries] of GROUPS) {
  const road = await page.evaluate(([z]) => window.cityGame.debugBuildRoad("street", [-1, z], [31, z]), [offsetZ]);
  check(road.valid, `${name} road built`);
  const placed = await page.evaluate(([entries, z]) => entries.map(([typeId, [x, dz, width, depth]]) => ({ typeId, ...window.cityGame.debugPlaceBuilding(typeId, [x + Math.floor((width - 1) / 2), z + dz + Math.floor((depth - 1) / 2)], null, true) })), [entries.map(([typeId, [x, dz]]) => [typeId, [x, dz, ...sizeOf(typeId)]]), offsetZ]);
  check(placed.every((entry) => entry.valid), `${name} all placed ${JSON.stringify(placed.filter((entry) => !entry.valid))}`);
  offsetZ += 14;
}
await page.evaluate(() => window.cityGame.debugFastForwardHours(2));
offsetZ = 0;
for (const [name] of GROUPS) {
  await lookAt(15 * 16, (offsetZ + 3) * 16, 300, 2);
  await pause(700);
  await page.screenshot({ path: `${SHOT_DIRECTORY}${name}.png` });
  offsetZ += 14;
}
await lookAt(5 * 16, (14 * 3 + 2) * 16, 150, 2);
await pause(700);
await page.screenshot({ path: `${SHOT_DIRECTORY}g6-close-nature.png` });
await lookAt(4 * 16, (14 * 4 + 2) * 16, 150, 2);
await pause(700);
await page.screenshot({ path: `${SHOT_DIRECTORY}g8-close-parking.png` });
await lookAt(3 * 16, 3 * 16, 140, 2);
await pause(700);
await page.screenshot({ path: `${SHOT_DIRECTORY}g4-close-towers.png` });
check(consoleErrors.length === 0, `no console errors ${JSON.stringify(consoleErrors)}`);
await browser.close();
server.stop();
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL CHECKS PASSED");
process.exit(failures.length ? 1 : 0);
