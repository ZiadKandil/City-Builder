import { describe, expect, it } from "vitest";
import { GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED } from "../src/sim/calendar";
import type { Simulation } from "../src/sim/simulation";
import { proposeRail, proposeRailRemoval, type RailProposal } from "../src/sim/rail/railEditing";
import { connectedRoadTiles, planPath, proposeRoad, proposeUpgrade } from "../src/sim/roads/roadEditing";
import { crossSectionOf, HALF_TILE } from "../src/sim/roads/roadTypes";
import { proposeBuilding } from "../src/sim/buildings/buildingPlacement";
import { migrateSave } from "../src/save/migrations";
import { createNewWorld } from "../src/sim/worldState";
import { Simulation as SimulationClass } from "../src/sim/simulation";
import { livedInCity, placeFinished } from "./support/livedInCity";
import { CAR_LENGTH_METRES } from "../src/sim/rail/railLines";
import { EAST, SOUTH, WEST } from "../src/sim/roads/roadTypes";
import { STREET_PARKING } from "./support/testCity";

const STEPS_PER_GAME_HOUR = 60 / (0.1 * GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED);
const RAIL_ROW = 13;
const STATION_ANCHORS: Array<[number, number]> = [[10, 14], [18, 14]];
const TRAIN_HALF_WIDTH_METRES = 1.5;

function railWorld(simulation: Simulation) {
  return { roads: simulation.roads, rails: simulation.rails, buildingAt: (x: number, z: number) => simulation.buildings.atTile(x, z)?.id };
}

function layRail(simulation: Simulation, from: [number, number], to: [number, number]): RailProposal {
  const proposal = proposeRail(railWorld(simulation), planPath({ x: from[0], z: from[1] }, { x: to[0], z: to[1] }));
  if (proposal.valid) simulation.applyRailProposal(proposal);
  return proposal;
}

function placeStation(simulation: Simulation, anchor: [number, number]): number | null {
  const proposal = proposeBuilding(simulation, { typeId: "train-station", anchor: { x: anchor[0], z: anchor[1] }, facing: SOUTH, existing: null, newId: simulation.allocateBuildingId(), elapsedMinutes: -100000, variant: 1 });
  if (!proposal.valid) return null;
  simulation.applyBuildingChanges(new Map([[proposal.building.id, proposal.building]]), "Train Station");
  return proposal.building.id;
}

function railCity(): Simulation {
  const { simulation } = livedInCity(42);
  expect(layRail(simulation, [1, RAIL_ROW], [23, RAIL_ROW]).valid).toBe(true);
  for (const anchor of STATION_ANCHORS) expect(placeStation(simulation, anchor)).not.toBeNull();
  simulation.refreshInfrastructureStatistics();
  return simulation;
}

function trainHitsSomething(simulation: Simulation): string | null {
  const trains = simulation.traffic.trains.trains(simulation.traffic.time);
  for (const train of trains) {
    for (const car of train.cars) {
      for (const vehicle of simulation.traffic.vehicles.vehicles) {
        if (vehicle.state === "parked" || Math.abs(vehicle.elevation) > 2) continue;
        const offsetX = vehicle.x - car.x;
        const offsetZ = vehicle.z - car.z;
        const along = Math.abs(offsetX * car.headingX + offsetZ * car.headingZ);
        const across = Math.abs(-offsetX * car.headingZ + offsetZ * car.headingX);
        const vehicleAlongTrack = Math.abs(vehicle.headingX * car.headingX + vehicle.headingZ * car.headingZ);
        const vehicleHalfAlong = (vehicle.length / 2) * vehicleAlongTrack + (vehicle.width / 2) * (1 - vehicleAlongTrack);
        const vehicleHalfAcross = (vehicle.width / 2) * vehicleAlongTrack + (vehicle.length / 2) * (1 - vehicleAlongTrack);
        if (along < CAR_LENGTH_METRES / 2 + vehicleHalfAlong - 0.2 && across < TRAIN_HALF_WIDTH_METRES + vehicleHalfAcross - 0.2) return `${vehicle.kind} ${vehicle.id} at ${vehicle.x.toFixed(1)},${vehicle.z.toFixed(1)}`;
      }
      for (const walker of simulation.traffic.pedestrians.pedestrians) {
        const offsetX = walker.x - car.x;
        const offsetZ = walker.z - car.z;
        const along = Math.abs(offsetX * car.headingX + offsetZ * car.headingZ);
        const across = Math.abs(-offsetX * car.headingZ + offsetZ * car.headingX);
        if (along < CAR_LENGTH_METRES / 2 && across < TRAIN_HALF_WIDTH_METRES + 0.2) return `walker ${walker.id} at ${walker.x.toFixed(1)},${walker.z.toFixed(1)}`;
      }
    }
  }
  return null;
}

describe("railway", () => {
  it("lays double track across streets and wide avenues as level crossings", () => {
    const { simulation } = livedInCity(42);
    const acrossStreets = layRail(simulation, [1, RAIL_ROW], [23, RAIL_ROW]);
    expect(acrossStreets.valid).toBe(true);
    expect(acrossStreets.crossings).toBe(2);
    expect(simulation.rails.size).toBe(23);
    const acrossAvenue = proposeRail(railWorld(simulation), planPath({ x: 4, z: 3 }, { x: 4, z: 11 }));
    expect(acrossAvenue.reason).toBeNull();
    expect(acrossAvenue.crossings).toBe(1);
    const parallelToRoad = proposeRail(railWorld(simulation), planPath({ x: 9, z: 15 }, { x: 14, z: 15 }));
    expect(parallelToRoad.valid).toBe(true);
    const branch = proposeRail(railWorld(simulation), planPath({ x: 12, z: 10 }, { x: 12, z: 13 }));
    expect(branch.reason ?? "").not.toContain("split");
    const crossingRails = proposeRail(railWorld(simulation), planPath({ x: 12, z: 10 }, { x: 12, z: 16 }));
    expect(crossingRails.valid).toBe(false);
    const roadOverRail = proposeRoad(simulation.roads, planPath({ x: 4, z: 11 }, { x: 4, z: 15 }), STREET_PARKING);
    expect(roadOverRail.valid).toBe(true);
    expect(roadOverRail.changes.get("4,13")?.parking).toBe(false);
    expect(placeFinished(simulation, "apartment-building", [12, 12])).toBeNull();
    const removal = proposeRailRemoval(simulation.rails, [{ x: 12, z: RAIL_ROW }]);
    simulation.applyRailProposal(removal);
    expect(simulation.rails.get(12, RAIL_ROW)).toBeUndefined();
    expect(simulation.rails.get(11, RAIL_ROW)!.connections & 2).toBe(0);
    simulation.undo();
    expect(simulation.rails.get(12, RAIL_ROW)).toBeDefined();
  });

  it("needs two stations beside the line before trains run", () => {
    const { simulation } = livedInCity(42);
    layRail(simulation, [1, RAIL_ROW], [23, RAIL_ROW]);
    placeStation(simulation, STATION_ANCHORS[0]);
    simulation.refreshInfrastructureStatistics();
    expect(simulation.railLines[0].stations.length).toBe(1);
    expect(simulation.railLines[0].running).toBe(false);
    expect(simulation.traffic.trains.trainCount).toBe(0);
    placeStation(simulation, STATION_ANCHORS[1]);
    simulation.refreshInfrastructureStatistics();
    expect(simulation.railLines[0].running).toBe(true);
    expect(simulation.traffic.trains.trainCount).toBeGreaterThan(0);
  });

  it("runs trains between the stations, closes the level crossings for them and never hits a car or walker", () => {
    const simulation = railCity();
    let closedSteps = 0;
    let carsWaitedAtCrossing = 0;
    let dwellsSeen = 0;
    let longestStop = 0;
    let firstHit: string | null = null;
    const crossingKey = "16,13";
    for (let step = 0; step < 6 * STEPS_PER_GAME_HOUR; step++) {
      simulation.step(0.1);
      if (simulation.traffic.levelCrossingClosed(crossingKey)) {
        closedSteps++;
        carsWaitedAtCrossing = Math.max(carsWaitedAtCrossing, simulation.traffic.vehicles.vehicles.filter((vehicle) => vehicle.state === "driving" && vehicle.speed < 0.3 && Math.abs(vehicle.x - 264) < 4 && Math.abs(vehicle.z - 216) < 20).length);
      }
      if (step % 5 === 0) {
        dwellsSeen += simulation.traffic.trains.trains(simulation.traffic.time).filter((train) => train.dwelling).length > 0 ? 1 : 0;
        firstHit ??= trainHitsSomething(simulation);
      }
      for (const vehicle of simulation.traffic.vehicles.vehicles) longestStop = Math.max(longestStop, vehicle.stoppedSeconds);
    }
    expect(firstHit).toBeNull();
    expect(closedSteps).toBeGreaterThan(50);
    expect(closedSteps).toBeLessThan(6 * STEPS_PER_GAME_HOUR * 0.6);
    expect(carsWaitedAtCrossing).toBeGreaterThan(0);
    expect(dwellsSeen).toBeGreaterThan(10);
    expect(longestStop).toBeLessThan(150);
  }, 240000);

  it("keeps a level crossing when the road across the railway is widened past a tile, and trains still never hit anything", () => {
    const simulation = railCity();
    for (let widening = 0; widening < 2; widening++) {
      const crossed = simulation.roads.get(16, RAIL_ROW)!;
      const widen = proposeUpgrade(simulation.roads, connectedRoadTiles(simulation.roads, crossed), "widen");
      expect(widen.reason).toBeNull();
      simulation.applyRoadChanges(widen.changes, "widen");
    }
    const crossed = simulation.roads.get(16, RAIL_ROW)!;
    expect(crossSectionOf(crossed).corridorHalf).toBeGreaterThan(HALF_TILE);
    let closedSteps = 0;
    let firstHit: string | null = null;
    for (let step = 0; step < 3 * STEPS_PER_GAME_HOUR; step++) {
      simulation.step(0.1);
      if (simulation.traffic.levelCrossingClosed("16,13")) closedSteps++;
      if (step % 5 === 0) firstHit ??= trainHitsSomething(simulation);
    }
    expect(firstHit).toBeNull();
    expect(closedSteps).toBeGreaterThan(50);
  }, 240000);

  it("splits a railway into branches and runs a train line for each pair of ends without trains ever meeting", () => {
    const world = createNewWorld(3, "Branchville", "branch", "2026-12-17T00:00:00.000Z");
    world.roads = [];
    const simulation = new SimulationClass(world);
    expect(layRail(simulation, [0, 30], [34, 30]).valid).toBe(true);
    const branch = layRail(simulation, [17, 30], [17, 58]);
    expect(branch.reason).toBeNull();
    expect(simulation.rails.get(17, 30)!.connections).toBe(EAST | WEST | SOUTH);
    for (const [from, to] of [[[0, 33], [8, 33]], [[26, 33], [34, 33]], [[20, 46], [20, 56]]] as Array<[[number, number], [number, number]]>) {
      const street = proposeRoad(simulation.roads, planPath({ x: from[0], z: from[1] }, { x: to[0], z: to[1] }), STREET_PARKING);
      expect(street.reason).toBeNull();
      simulation.applyRoadChanges(street.changes, "street");
    }
    const stationAt = (anchor: [number, number], facing: number) => {
      const proposal = proposeBuilding(simulation, { typeId: "train-station", anchor: { x: anchor[0], z: anchor[1] }, facing: facing as typeof SOUTH, existing: null, newId: simulation.allocateBuildingId(), elapsedMinutes: -100000, variant: 1 });
      if (!proposal.valid) return null;
      simulation.applyBuildingChanges(new Map([[proposal.building.id, proposal.building]]), "Train Station");
      return proposal.building.id;
    };
    const placedStations = [stationAt([2, 31], SOUTH), stationAt([28, 31], SOUTH), stationAt([18, 50], EAST) ?? stationAt([18, 50], WEST)];
    expect(placedStations.every((id) => id !== null)).toBe(true);
    simulation.refreshInfrastructureStatistics();
    const running = simulation.railLines.filter((line) => line.running);
    expect(running.length).toBe(3);
    for (const id of placedStations) expect(simulation.railLines.some((line) => line.running && line.stations.some((station) => station.buildingId === id))).toBe(true);
    expect(simulation.traffic.trains.trainCount).toBeGreaterThanOrEqual(3);
    let closestApproach = Infinity;
    const linesSeenMoving = new Set<number>();
    for (let step = 0; step < 2 * STEPS_PER_GAME_HOUR; step++) {
      simulation.step(0.1);
      if (step % 3 !== 0) continue;
      const trains = simulation.traffic.trains.trains(simulation.traffic.time);
      for (const train of trains) if (!train.dwelling && train.speed > 1) linesSeenMoving.add(train.lineId);
      for (let first = 0; first < trains.length; first++) {
        for (let second = first + 1; second < trains.length; second++) {
          for (const carA of trains[first].cars) {
            for (const carB of trains[second].cars) {
              const offsetX = carB.x - carA.x;
              const offsetZ = carB.z - carA.z;
              const along = Math.abs(offsetX * carA.headingX + offsetZ * carA.headingZ);
              const across = Math.abs(-offsetX * carA.headingZ + offsetZ * carA.headingX);
              if (along < CAR_LENGTH_METRES) closestApproach = Math.min(closestApproach, across);
            }
          }
        }
      }
    }
    expect(linesSeenMoving.size).toBe(3);
    expect(closestApproach).toBeGreaterThan(2 * TRAIN_HALF_WIDTH_METRES);
  }, 240000);

  it("moves commuters near the stations from cars onto trains", () => {
    const simulation = railCity();
    for (let step = 0; step < 4 * STEPS_PER_GAME_HOUR; step++) simulation.step(0.1);
    expect(simulation.life.transit.railStations.length).toBe(2);
    expect(simulation.world.statistics.commuteRailPercent).toBeGreaterThan(0);
    expect(simulation.life.commute.railRiders).toBeGreaterThan(0);
  }, 240000);

  it("keeps railways in saves and upgrades older saves", () => {
    const world = createNewWorld(1, "Rail Town", "rail", "2026-12-17T00:00:00.000Z");
    const simulation = new SimulationClass(world);
    expect(world.rails).toEqual([]);
    const upgraded = migrateSave({ version: 11, slotId: "auto", savedAtIso: "", summary: { cityName: "Old", population: 0, dateLabel: "" }, world: { ...world, rails: undefined, statistics: { ...world.statistics, commuteRailPercent: undefined } } });
    expect(upgraded.world.rails).toEqual([]);
    expect(upgraded.world.statistics.commuteRailPercent).toBe(0);
    expect(simulation.rails.size).toBe(0);
  });
});
