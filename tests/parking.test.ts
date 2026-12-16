import { GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED } from "../src/sim/calendar";
import { describe, expect, it } from "vitest";
import { livedInCity, placeFinished } from "./support/livedInCity";
import { overlappingVehiclePairs } from "./support/trafficChecks";
import type { Simulation } from "../src/sim/simulation";

const STEPS_PER_GAME_HOUR = 60 / (0.1 * GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED);

function runHours(simulation: Simulation, hours: number, eachStep: (simulation: Simulation) => void = () => {}): void {
  for (let step = 0; step < hours * STEPS_PER_GAME_HOUR; step++) {
    simulation.step(0.1);
    eachStep(simulation);
  }
}

function homesWithoutParking(simulation: Simulation) {
  return [...simulation.life.byBuilding.values()].filter((life) => life.role === "home" && life.complete && life.nearbyBayIds.length === 0);
}

function placeNear(simulation: Simulation, typeId: string, anchors: Array<[number, number]>): number | null {
  for (const anchor of anchors) {
    const id = placeFinished(simulation, typeId, anchor);
    if (id !== null) return id;
  }
  return null;
}

const ANCHORS_NEAR_STRANDED_TOWER: Array<[number, number]> = [[2, 9], [5, 9], [2, 8], [5, 8], [0, 9], [7, 9], [2, 10], [5, 10], [7, 8]];

describe("parking lots and garages", () => {
  it("gives homes with no street parking somewhere to park, and cars drive in and out", () => {
    const { simulation } = livedInCity();
    runHours(simulation, 2);
    const stranded = homesWithoutParking(simulation);
    expect(stranded.length).toBeGreaterThan(0);
    const lotId = placeNear(simulation, "parking-lot", ANCHORS_NEAR_STRANDED_TOWER);
    expect(lotId).not.toBeNull();
    const use = simulation.traffic.parkingLotUse(lotId!);
    expect(use.stalls).toBe(48);
    expect(simulation.world.statistics.parkingTotal).toBeGreaterThanOrEqual(48);
    expect(homesWithoutParking(simulation).length).toBeLessThan(stranded.length);
    let overlaps = 0;
    let mostParkedInLot = 0;
    let longestStop = 0;
    runHours(simulation, 30, (current) => {
      overlaps += overlappingVehiclePairs(current.traffic.vehicles.vehicles).length;
      mostParkedInLot = Math.max(mostParkedInLot, current.traffic.parkingLotUse(lotId!).used);
      for (const vehicle of current.traffic.vehicles.vehicles) longestStop = Math.max(longestStop, vehicle.stoppedSeconds);
    });
    expect(mostParkedInLot).toBeGreaterThan(0);
    expect(overlaps).toBe(0);
    expect(longestStop).toBeLessThan(150);
  }, 240000);

  it("hides cars inside a garage and drops its spaces when it is removed", () => {
    const { simulation } = livedInCity();
    const garageId = placeNear(simulation, "parking-garage", ANCHORS_NEAR_STRANDED_TOWER);
    expect(garageId).not.toBeNull();
    expect(simulation.traffic.parkingLotUse(garageId!).stalls).toBe(220);
    runHours(simulation, 24);
    const garageBays = new Set(simulation.traffic.graph.bays.filter((bay) => bay.lotBuildingId === garageId).map((bay) => bay.id));
    const insideGarage = simulation.traffic.vehicles.vehicles.filter((vehicle) => vehicle.state === "parked" && vehicle.bayId !== null && garageBays.has(vehicle.bayId));
    for (const vehicle of insideGarage) expect(vehicle.opacity).toBe(0);
    const garage = simulation.buildings.get(garageId!)!;
    simulation.applyBuildingChanges(new Map([[garage.id, null]]), "Remove");
    expect(simulation.traffic.parkingLotUse(garageId!).stalls).toBe(0);
    runHours(simulation, 1);
    expect(simulation.traffic.vehicles.vehicles.some((vehicle) => vehicle.state === "parked" && vehicle.bayId !== null && simulation.traffic.graph.bays[vehicle.bayId]?.lotBuildingId === garageId)).toBe(false);
  }, 240000);
});
