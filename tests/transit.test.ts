import { describe, expect, it } from "vitest";
import { GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED } from "../src/sim/calendar";
import { Simulation } from "../src/sim/simulation";
import { migrateSave } from "../src/save/migrations";
import { livedInCity, placeFinished } from "./support/livedInCity";
import { overlappingVehiclePairs, pedestriansInsideVehicles } from "./support/trafficChecks";

const STEPS_PER_GAME_HOUR = 60 / (0.1 * GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED);
const BUS_DEPOT_ANCHOR: [number, number] = [19, 9];
const METRO_ANCHORS: Array<[number, number]> = [[4, 9], [17, 5]];

function runHours(simulation: Simulation, hours: number, eachStep: (simulation: Simulation) => void = () => {}): void {
  for (let step = 0; step < hours * STEPS_PER_GAME_HOUR; step++) {
    simulation.step(0.1);
    eachStep(simulation);
  }
}

function settledCity(seed: number): Simulation {
  const { simulation } = livedInCity(seed);
  runHours(simulation, 24);
  return simulation;
}

describe("public transport", () => {
  it("does nothing with a single metro station: a line needs two", () => {
    const simulation = settledCity(42);
    expect(placeFinished(simulation, "metro-station", METRO_ANCHORS[0])).not.toBeNull();
    runHours(simulation, 2);
    expect(simulation.life.transit.metroStations.length).toBe(1);
    expect(simulation.life.transit.metroRunning).toBe(false);
    expect(simulation.world.statistics.commuteMetroPercent).toBe(0);
  }, 120000);

  it("takes commuters out of cars and cuts parking demand once a metro line and buses run", () => {
    const simulation = settledCity(42);
    const before = { ...simulation.world.statistics };
    for (const anchor of METRO_ANCHORS) expect(placeFinished(simulation, "metro-station", anchor)).not.toBeNull();
    expect(placeFinished(simulation, "bus-depot", BUS_DEPOT_ANCHOR)).not.toBeNull();
    let busesSeen = 0;
    let metroRidersSeen = 0;
    let longestStop = 0;
    let overlapSamples = 0;
    let pedestrianHits = 0;
    let step = 0;
    runHours(simulation, 12, (current) => {
      const vehicles = current.traffic.vehicles.vehicles;
      busesSeen = Math.max(busesSeen, vehicles.filter((vehicle) => vehicle.kind === "bus").length);
      for (const vehicle of vehicles) longestStop = Math.max(longestStop, vehicle.stoppedSeconds);
      metroRidersSeen = Math.max(metroRidersSeen, current.traffic.pedestrians.pedestrians.filter((pedestrian) => pedestrian.errand).length);
      if (step++ % 5 === 0) {
        overlapSamples += overlappingVehiclePairs(vehicles).length;
        pedestrianHits += pedestriansInsideVehicles(vehicles, current.traffic.pedestrians.pedestrians).length;
      }
    });
    const after = simulation.world.statistics;
    expect(simulation.life.transit.metroRunning).toBe(true);
    expect(after.commuteMetroPercent).toBeGreaterThan(5);
    expect(after.commuteBusPercent).toBeGreaterThan(0);
    expect(after.commuteWalkPercent + after.commuteCarPercent + after.commuteMetroPercent + after.commuteBusPercent).toBe(100);
    expect(after.commuteCarPercent).toBeLessThan(before.commuteCarPercent);
    expect(after.parkingDemand).toBeLessThan(before.parkingDemand * (after.population / Math.max(1, before.population)) + 1);
    expect(busesSeen).toBeGreaterThanOrEqual(2);
    expect(simulation.traffic.vehicles.busStops.length).toBeGreaterThanOrEqual(2);
    expect(simulation.traffic.vehicles.busStops.every((stop) => stop.shelterX !== undefined)).toBe(true);
    expect(metroRidersSeen).toBeGreaterThan(0);
    expect(longestStop).toBeLessThan(150);
    expect(overlapSamples).toBe(0);
    expect(pedestrianHits).toBe(0);
  }, 240000);

  it("lets workplaces with no parking but a metro stop hire fully", () => {
    const simulation = settledCity(7);
    const office = [...simulation.buildings.all()].find((building) => building.typeId === "office-block")!;
    const life = () => simulation.life.byBuilding.get(office.id)!;
    for (const anchor of METRO_ANCHORS) placeFinished(simulation, "metro-station", anchor);
    runHours(simulation, 1);
    expect(life().metroAccess).toBe(true);
    expect(life().blocker).not.toBe("no-parking");
  }, 120000);

  it("upgrades older saves with empty transit statistics", () => {
    const upgraded = migrateSave({ version: 10, world: { statistics: { population: 0 }, buildings: [], roads: [] } }) as unknown as { world: { statistics: Record<string, number> } };
    expect(upgraded.world.statistics.commuteMetroPercent).toBe(0);
    expect(upgraded.world.statistics.commuteBusPercent).toBe(0);
  });
});
