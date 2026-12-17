import { describe, expect, it } from "vitest";
import { RoadNetwork } from "../src/sim/roads/roadNetwork";
import { layoutTile, parkingBaysOf } from "../src/sim/roads/roadLayout";
import { EAST, SOUTH, WEST } from "../src/sim/roads/roadTypes";
import { junctionArmGeometry } from "../src/sim/traffic/laneGraph";
import { TrafficSystem } from "../src/sim/traffic/trafficSystem";
import { AVENUE, build, SMALL, STREET, STREET_PARKING } from "./support/testCity";
import { overlappingVehiclePairs } from "./support/trafficChecks";
import { connectedRoadTiles, planPath, proposeRoad, proposeUpgrade } from "../src/sim/roads/roadEditing";
import { rectanglesOverlap, roadFootprint } from "../src/sim/roads/roadFootprint";
import { solidRectangle } from "../src/sim/buildings/buildingTypes";
import { Simulation } from "../src/sim/simulation";
import { createNewWorld } from "../src/sim/worldState";
import { placeFinished } from "./support/livedInCity";

function taperedCity(): RoadNetwork {
  const network = new RoadNetwork();
  build(network, [0, 0], [6, 0], AVENUE);
  build(network, [7, 0], [16, 0], STREET_PARKING);
  build(network, [0, 0], [0, 10], SMALL);
  build(network, [16, 0], [16, 10]);
  build(network, [0, 10], [16, 10]);
  build(network, [8, 0], [8, 10]);
  return network;
}

describe("roads that meet", () => {
  it("gives the through road priority where a side road joins it, whatever the road kinds", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [10, 0], SMALL);
    build(network, [5, 1], [5, 6], AVENUE);
    const junction = network.get(5, 0)!;
    const stemRank = junctionArmGeometry(network, junction, SOUTH).rank;
    expect(junctionArmGeometry(network, junction, EAST).rank).toBeGreaterThan(stemRank);
    expect(junctionArmGeometry(network, junction, WEST).rank).toBeGreaterThan(stemRank);
  });

  it("tapers a narrower road into a wider one end to end, without parking on the taper", () => {
    const network = taperedCity();
    const narrow = layoutTile(network, network.get(7, 0)!);
    expect(narrow.shape).toBe("straight");
    expect(narrow.arms.find((arm) => arm.direction === WEST)?.taper?.medianHalf).toBeGreaterThan(0);
    expect(narrow.arms.find((arm) => arm.direction === EAST)?.taper).toBeNull();
    expect(layoutTile(network, network.get(6, 0)!).arms.every((arm) => arm.taper === null)).toBe(true);
    expect(parkingBaysOf(network, network.get(7, 0)!)).toBe(0);
    expect(parkingBaysOf(network, network.get(10, 0)!)).toBeGreaterThan(0);
    const sameWidth = new RoadNetwork();
    build(sameWidth, [0, 0], [10, 0], STREET);
    expect(layoutTile(sameWidth, sameWidth.get(4, 0)!).arms.every((arm) => arm.taper === null)).toBe(true);
  });

  it.each([7, 19])("lets traffic merge through a taper without stopping or touching (seed %i)", (seed) => {
    const traffic = new TrafficSystem(seed);
    traffic.sync(taperedCity());
    let overlaps = 0;
    let longestStop = 0;
    let passedTaper = 0;
    const lastSide = new Map<number, number>();
    for (let step = 0; step < 3000; step++) {
      traffic.tick(0.1, 1);
      for (const vehicle of traffic.vehicles.vehicles) {
        longestStop = Math.max(longestStop, vehicle.stoppedSeconds);
        if (Math.abs(vehicle.z - 8) > 20) continue;
        const side = Math.sign(vehicle.x - 7 * 16);
        const before = lastSide.get(vehicle.id);
        if (before !== undefined && before !== side) passedTaper++;
        lastSide.set(vehicle.id, side);
      }
      if (step % 5 === 0) overlaps += overlappingVehiclePairs(traffic.vehicles.vehicles).length;
    }
    expect(overlaps).toBe(0);
    expect(longestStop).toBeLessThan(140);
    expect(passedTaper).toBeGreaterThan(5);
  }, 60000);

  it("widens a road toward its free side when buildings stand on the other", () => {
    const world = createNewWorld(5, "Testville", "test", "2027-01-01T00:00:00.000Z");
    world.roads = [];
    const simulation = new Simulation(world);
    for (const [from, to] of [[[0, 0], [10, 0]], [[0, -4], [0, 4]], [[10, -4], [10, 4]]] as Array<[[number, number], [number, number]]>) {
      const road = proposeRoad(simulation.roads, planPath({ x: from[0], z: from[1] }, { x: to[0], z: to[1] }), STREET);
      simulation.applyRoadChanges(road.changes, road.title);
    }
    const buildingIds = [2, 5].map((x) => placeFinished(simulation, "apartment-building", [x, 1]));
    expect(buildingIds.every((id) => id !== null)).toBe(true);
    let shiftedWidenings = 0;
    for (let widening = 0; widening < 2; widening++) {
      const widen = proposeUpgrade(simulation.roads, connectedRoadTiles(simulation.roads, simulation.roads.get(5, 0)!), "widen");
      expect(widen.valid, widen.reason ?? "").toBe(true);
      if (widen.title.includes("north")) shiftedWidenings++;
      simulation.applyRoadChanges(widen.changes, widen.title);
    }
    expect(shiftedWidenings).toBeGreaterThan(0);
    expect(simulation.roads.get(5, 0)!.shift).toBeLessThan(0);
    for (const id of buildingIds) {
      const building = [...simulation.buildings.all()].find((candidate) => candidate.id === id)!;
      const footprints = [...simulation.roads.all()].flatMap((road) => roadFootprint(simulation.roads, road));
      expect(footprints.some((rectangle) => rectanglesOverlap(rectangle, solidRectangle(building)))).toBe(false);
    }
    const traffic = new TrafficSystem(3);
    traffic.sync(simulation.roads);
    let overlaps = 0;
    let longestStop = 0;
    for (let step = 0; step < 2000; step++) {
      traffic.tick(0.1, 1);
      for (const vehicle of traffic.vehicles.vehicles) longestStop = Math.max(longestStop, vehicle.stoppedSeconds);
      if (step % 5 === 0) overlaps += overlappingVehiclePairs(traffic.vehicles.vehicles).length;
    }
    expect(overlaps).toBe(0);
    expect(longestStop).toBeLessThan(140);
  }, 60000);
});
