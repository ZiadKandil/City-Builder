import { describe, expect, it } from "vitest";
import { RoadNetwork } from "../src/sim/roads/roadNetwork";
import { layoutTile, parkingBaysOf, roadCentreOf } from "../src/sim/roads/roadLayout";
import { EAST, SOUTH, tileCentre, WEST } from "../src/sim/roads/roadTypes";
import { buildLaneGraph, isMedianSideRoad, junctionArmGeometry } from "../src/sim/traffic/laneGraph";
import { TrafficSystem } from "../src/sim/traffic/trafficSystem";
import { AVENUE, build, SMALL, STREET, STREET_PARKING } from "./support/testCity";
import { overlappingVehiclePairs } from "./support/trafficChecks";
import { connectedRoadTiles, planPath, proposeRoad, proposeTrafficControl, proposeUpgrade, type RoadBuildSpec, type TrafficControl } from "../src/sim/roads/roadEditing";
import { rectanglesOverlap, roadFootprint } from "../src/sim/roads/roadFootprint";
import { solidRectangle } from "../src/sim/buildings/buildingTypes";
import { Simulation } from "../src/sim/simulation";
import { buildRoadSurface } from "../src/render/roads/roadGeometryBuilder";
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

function cityWithJunctionNearFlats(spec: RoadBuildSpec, control: TrafficControl | null): { simulation: Simulation; buildingIds: Array<number | null> } {
  const world = createNewWorld(5, "Testville", "test", "2027-01-01T00:00:00.000Z");
  world.roads = [];
  const simulation = new Simulation(world);
  for (const [from, to] of [[[0, 0], [16, 0]], [[0, -6], [0, 6]], [[10, -6], [10, 6]], [[16, -6], [16, 6]]] as Array<[[number, number], [number, number]]>) {
    const road = proposeRoad(simulation.roads, planPath({ x: from[0], z: from[1] }, { x: to[0], z: to[1] }), spec);
    simulation.applyRoadChanges(road.changes, road.title);
  }
  if (control) {
    const added = proposeTrafficControl(simulation.roads, { x: 10, z: 0 }, control);
    simulation.applyRoadChanges(added.changes, added.title);
  }
  const buildingIds = [3, 8].map((x) => placeFinished(simulation, "apartment-building", [x, 1]));
  return { simulation, buildingIds };
}

function widenTwice(simulation: Simulation): void {
  for (let widening = 0; widening < 2; widening++) {
    const widen = proposeUpgrade(simulation.roads, connectedRoadTiles(simulation.roads, simulation.roads.get(5, 0)!), "widen");
    expect(widen.valid, widen.reason ?? "").toBe(true);
    simulation.applyRoadChanges(widen.changes, widen.title);
  }
}

describe("junctions follow a road shifted toward its free side", () => {
  for (const control of ["roundabout", "traffic-light", null] as const) {
    it(`moves the ${control ?? "plain"} junction with the road, eases back beyond it and keeps traffic flowing`, () => {
      const { simulation, buildingIds } = cityWithJunctionNearFlats(STREET, control);
      expect(buildingIds.every((id) => id !== null)).toBe(true);
      widenTwice(simulation);
      const roads = simulation.roads;
      expect(roads.get(9, 0)!.shift).toBeLessThan(0);
      expect(roadCentreOf(roads, roads.get(10, 0)!).z).toBeCloseTo(tileCentre(0) + roads.get(9, 0)!.shift!, 5);
      const beyond = [11, 12, 13, 14].map((x) => Math.abs(roads.get(x, 0)!.shift ?? 0));
      for (let index = 1; index < beyond.length; index++) expect(beyond[index]).toBeLessThanOrEqual(beyond[index - 1]);
      expect(beyond[beyond.length - 1]).toBe(0);
      const footprints = [...roads.all()].flatMap((road) => roadFootprint(roads, road));
      for (const building of simulation.buildings.all()) expect(footprints.some((rectangle) => rectanglesOverlap(rectangle, solidRectangle(building)))).toBe(false);
      const traffic = new TrafficSystem(3);
      traffic.sync(roads);
      let overlaps = 0;
      let longestStop = 0;
      for (let step = 0; step < 3000; step++) {
        traffic.tick(0.1, 1);
        for (const vehicle of traffic.vehicles.vehicles) longestStop = Math.max(longestStop, vehicle.stoppedSeconds);
        if (step % 5 === 0) overlaps += overlappingVehiclePairs(traffic.vehicles.vehicles).length;
      }
      expect(overlaps).toBe(0);
      expect(longestStop).toBeLessThan(140);
    }, 120000);
  }

  it("refuses to grow a roundabout into a building", () => {
    const { simulation, buildingIds } = cityWithJunctionNearFlats(AVENUE, "roundabout");
    const widen = proposeUpgrade(simulation.roads, connectedRoadTiles(simulation.roads, simulation.roads.get(5, 0)!), "widen");
    expect(widen.valid).toBe(false);
    expect(widen.blockingBuildingIds).toContain(buildingIds[1]);
  });
});

function streetLoopBetweenAvenues(): RoadNetwork {
  const network = new RoadNetwork();
  build(network, [0, 0], [16, 0], AVENUE);
  build(network, [0, 10], [16, 10], AVENUE);
  build(network, [4, 1], [4, 9]);
  build(network, [12, 1], [12, 9]);
  build(network, [5, 5], [11, 5]);
  return network;
}

describe("side streets meeting a divided avenue", () => {
  it("keeps the median across and allows only right turns in and out", () => {
    const network = streetLoopBetweenAvenues();
    for (const [x, z] of [[4, 0], [12, 0], [4, 10], [12, 10]]) expect(isMedianSideRoad(network, network.get(x, z)!)).toBe(true);
    const plainStreets = new RoadNetwork();
    build(plainStreets, [0, 0], [10, 0]);
    build(plainStreets, [5, 1], [5, 6]);
    expect(isMedianSideRoad(plainStreets, plainStreets.get(5, 0)!)).toBe(false);
    const graph = buildLaneGraph(network, network.all());
    const sideRoadLinks = graph.links.filter((link) => ["4,0", "12,0", "4,10", "12,10"].includes(link.tileKey) && link.junction);
    expect(sideRoadLinks.length).toBeGreaterThan(0);
    expect(sideRoadLinks.filter((link) => link.turn === "left")).toHaveLength(0);
    expect(sideRoadLinks.filter((link) => link.turn === "right").length).toBeGreaterThan(0);
  });

  it.each([3, 11])("moves traffic through right-in right-out junctions without stopping or touching (seed %i)", (seed) => {
    const traffic = new TrafficSystem(seed);
    traffic.sync(streetLoopBetweenAvenues());
    let overlaps = 0;
    let longestStop = 0;
    for (let step = 0; step < 3000; step++) {
      traffic.tick(0.1, 1);
      for (const vehicle of traffic.vehicles.vehicles) longestStop = Math.max(longestStop, vehicle.stoppedSeconds);
      if (step % 5 === 0) overlaps += overlappingVehiclePairs(traffic.vehicles.vehicles).length;
    }
    expect(overlaps).toBe(0);
    expect(longestStop).toBeLessThan(140);
  }, 60000);
});

function topSurfaceHeight(positions: number[], x: number, z: number): number | null {
  let top: number | null = null;
  for (let index = 0; index < positions.length; index += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = positions.slice(index, index + 9);
    const determinant = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(determinant) < 1e-9) continue;
    const first = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / determinant;
    const second = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / determinant;
    const third = 1 - first - second;
    if (first < 0 || second < 0 || third < 0) continue;
    const height = first * ay + second * by + third * cy;
    if (top === null || height > top) top = height;
  }
  return top;
}

describe("junctions between roads of different widths", () => {
  it("leave no bare asphalt beside the pavement where a widened road meets a narrow one", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [14, 0]);
    build(network, [0, -4], [0, 4]);
    build(network, [7, -4], [7, 4]);
    build(network, [14, -4], [14, 4]);
    for (const [x, z] of [[3, 0], [3, 0], [7, 2]]) {
      const widened = proposeUpgrade(network, connectedRoadTiles(network, network.get(x, z)!), "widen");
      expect(widened.valid).toBe(true);
      network.apply(widened.changes);
    }
    const positions: number[] = (buildRoadSurface(network, network.all()).surface as unknown as { positions: number[] }).positions;
    const graph = buildLaneGraph(network, network.all());
    const centreX = tileCentre(7);
    const centreZ = tileCentre(0);
    const bare: string[] = [];
    for (let z = centreZ - 22; z <= centreZ + 22; z += 1) {
      for (let x = centreX - 22; x <= centreX + 22; x += 1) {
        const height = topSurfaceHeight(positions, x, z);
        if (height === null || height > 0.1) continue;
        if (graph.links.some((link) => link.path.closestDistanceTo({ x, z }).distance < 2.5)) continue;
        bare.push(`${x},${z}`);
      }
    }
    expect(bare.length, bare.join(" ")).toBeLessThanOrEqual(2);
  });
});

