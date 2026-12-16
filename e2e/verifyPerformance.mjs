import { createChecker, openPhone, SHOT_DIRECTORY, startPreviewServer } from "./shared.mjs";

const server = await startPreviewServer(4189);
const { browser, page, consoleErrors } = await openPhone(server.url, 2);
const { check, failures } = createChecker();
const shot = (name) => page.screenshot({ path: `${SHOT_DIRECTORY}${name}.png` });
const lookAt = (x, z, height, turns) => page.evaluate(([x, z, height, turns]) => window.cityGame.debugLookAt(x, z, height, turns), [x, z, height, turns]);

await page.waitForSelector('[data-testid="new-game-button"]');
await page.locator('[data-testid="new-game-button"]').click();
await page.waitForTimeout(800);

const BLOCKS = 8;
const SPACING = 6;
const extent = BLOCKS * SPACING;
const setup = await page.evaluate(([blocks, spacing, extent]) => {
  const game = window.cityGame;
  const roads = [];
  for (let line = 0; line <= blocks; line++) {
    const tool = line === blocks / 2 ? "avenue" : line % 2 === 0 ? "street-parking" : "street";
    roads.push(game.debugBuildRoad(tool, [0, line * spacing], [extent, line * spacing]));
    roads.push(game.debugBuildRoad(line === blocks / 2 ? "avenue" : "street", [line * spacing, 0], [line * spacing, extent]));
  }
  roads.push(game.debugBuildRoad("avenue", [0, -9], [0, 0]));
  const types = ["apartment-building", "apartment-tower", "office-block", "corner-shops", "villa", "supermarket", "cafe", "school", "apartment-building", "office-skyscraper", "residential-skyscraper", "restaurant"];
  let placed = 0;
  let attempted = 0;
  for (let bz = 0; bz < blocks; bz++) {
    for (let bx = 0; bx < blocks; bx++) {
      for (const [dx, dz] of [[1, 1], [4, 1], [1, 4], [4, 4]]) {
        const type = types[(bx * 7 + bz * 3 + dx + dz) % types.length];
        attempted++;
        if (game.debugPlaceBuilding(type, [bx * spacing + dx, bz * spacing + dz], null, true).valid) placed++;
      }
    }
  }
  const utilities = ["water-treatment", "gas-power-plant", "water-treatment", "gas-power-plant", "pumping-station", "solar-farm"];
  let utilitiesPlaced = 0;
  for (let index = 0; index < utilities.length; index++) {
    for (const x of [-2, -3, -4, -5]) {
      if (game.debugPlaceBuilding(utilities[index], [x, 2 + index * 7], null, true).valid) {
        utilitiesPlaced++;
        break;
      }
    }
  }
  return { utilitiesPlaced, roadsValid: roads.filter((entry) => entry.valid).length, roads: roads.length, placed, attempted };
}, [BLOCKS, SPACING, extent]);
console.log(JSON.stringify(setup));
check(setup.utilitiesPlaced >= 4, `water and power are built (${setup.utilitiesPlaced})`);
check(setup.placed > 80, `a big city is built (${setup.placed} of ${setup.attempted} buildings, ${setup.roadsValid}/${setup.roads} roads)`);
await page.evaluate(() => window.cityGame.debugFastForwardHours(30));
await page.waitForTimeout(3000);
const life = await page.evaluate(() => { const life = window.cityGame.debugLife(); const traffic = window.cityGame.debugTraffic(); return { statistics: life.statistics, minuteOfDay: life.minuteOfDay, roles: life.buildings.reduce((counts, entry) => ({ ...counts, [entry.blocker ?? "ok"]: (counts[entry.blocker ?? "ok"] ?? 0) + 1 }), {}), states: traffic.vehicles.reduce((counts, vehicle) => ({ ...counts, [vehicle.state]: (counts[vehicle.state] ?? 0) + 1 }), {}) }; });
console.log(JSON.stringify(life));
check(life.statistics.population > 1000, `people move in (${life.statistics.population})`);

if (process.env.WORK_PROBE) {
  const probe = (await import("node:fs")).readFileSync(process.env.WORK_PROBE, "utf8");
  for (const hours of [0, 3, 3]) {
    await page.evaluate((hours) => window.cityGame.debugFastForwardHours(hours), hours);
    console.log(JSON.stringify(await page.evaluate(probe)));
  }
}
const centre = (extent / 2) * 16;
if (process.env.PROFILE) {
  await lookAt(centre, centre, 300, 0);
  const session = await page.context().newCDPSession(page);
  await session.send("Profiler.enable");
  await session.send("Profiler.setSamplingInterval", { interval: 200 });
  await session.send("Profiler.start");
  await page.waitForTimeout(8000);
  const { profile } = await session.send("Profiler.stop");
  const selfTime = new Map();
  const byId = new Map(profile.nodes.map((node) => [node.id, node]));
  const counts = new Map();
  for (const sample of profile.samples) counts.set(sample, (counts.get(sample) ?? 0) + 1);
  for (const [id, count] of counts) {
    const frame = byId.get(id).callFrame;
    const key = `${frame.functionName || "(anon)"} ${frame.url.split("/").pop()}:${frame.lineNumber}`;
    selfTime.set(key, (selfTime.get(key) ?? 0) + count);
  }
  for (const key of [...selfTime.keys()]) if (key.startsWith("(program)") || key.startsWith("(idle)")) selfTime.delete(key);
  const total = [...selfTime.values()].reduce((sum, count) => sum + count, 0);
  console.log([...selfTime].sort((first, second) => second[1] - first[1]).slice(0, 40).map(([key, count]) => `${((count / total) * 100).toFixed(1)}% ${key}`).join("\n"));
}
const views = [
  ["overview", centre, centre, 700, 0],
  ["street-level", centre, centre, 120, 1],
  ["edge", 8, 8, 260, 2],
];
const results = {};
for (const [name, x, z, height, turns] of views) {
  await lookAt(x, z, height, turns);
  await page.waitForTimeout(6000);
  const performance = await page.evaluate(() => window.cityGame.debugPerformance());
  results[name] = performance;
  console.log(`${name}: ${JSON.stringify(Object.fromEntries(Object.entries(performance).map(([key, value]) => [key, Math.round(value * 100) / 100])))}`);
  await shot(`p-${name}`);
}
const untilNight = await page.evaluate(() => ((22 * 60 - window.cityGame.debugLife().minuteOfDay + 1440) % 1440) / 60);
await page.evaluate((hours) => window.cityGame.debugFastForwardHours(hours), untilNight);
await lookAt(centre, centre, 120, 1);
await page.waitForTimeout(6000);
results.night = await page.evaluate(() => window.cityGame.debugPerformance());
console.log(`night: ${JSON.stringify(Object.fromEntries(Object.entries(results.night).map(([key, value]) => [key, Math.round(value * 100) / 100])))}`);
await shot("p-night-street-level");
await lookAt(centre, centre, 400, 0);
await page.waitForTimeout(3000);
await shot("p-night-overview");
const worstSimulation = Math.max(...Object.values(results).map((entry) => entry.simulationMs));
const worstSceneUpdate = Math.max(...Object.values(results).map((entry) => entry.sceneUpdateMs));
check(worstSimulation < 8, `simulation stays under 8 ms a frame (${worstSimulation.toFixed(2)} ms)`);
check(worstSceneUpdate < 6, `scene updates stay under 6 ms a frame (${worstSceneUpdate.toFixed(2)} ms)`);
check(Math.max(...Object.values(results).map((entry) => entry.drawCalls)) < 400, `draw calls stay low (${Object.values(results).map((entry) => entry.drawCalls).join(", ")})`);
check(consoleErrors.length === 0, `no console errors ${JSON.stringify(consoleErrors)}`);
await browser.close();
server.stop();
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL CHECKS PASSED");
process.exit(failures.length ? 1 : 0);
