import { describe, expect, it } from "vitest";
import { gridCity } from "./support/testCity";
import { addUtilities, placeFinished, simulationWithRoads } from "./support/livedInCity";

describe("time keeps passing while the app is closed", () => {
  it("moves the clock on by the time away and lets people move in, but not when paused", () => {
    const simulation = simulationWithRoads(gridCity(3, 8));
    addUtilities(simulation);
    placeFinished(simulation, "apartment-building", [1, 1]);
    placeFinished(simulation, "office-block", [9, 1]);
    const start = simulation.world.elapsedGameMinutes;
    const away = simulation.catchUpTimeAway(3 * 3600);
    expect(away).toBeCloseTo(3 * 3600, 0);
    expect(simulation.world.elapsedGameMinutes - start).toBeCloseTo(away, 3);
    expect(simulation.world.statistics.population).toBeGreaterThan(0);
    expect(simulation.traffic.vehicles.vehicles.length).toBeGreaterThan(0);
    const longAway = simulation.catchUpTimeAway(365 * 24 * 3600);
    expect(longAway).toBe(30 * 24 * 60);
    simulation.setSpeed(0);
    const paused = simulation.world.elapsedGameMinutes;
    expect(simulation.catchUpTimeAway(3600)).toBe(0);
    expect(simulation.world.elapsedGameMinutes).toBe(paused);
  });
});
