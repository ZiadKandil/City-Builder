import { describe, expect, it } from "vitest";

import { connectedRoadTiles, planPath, proposeCityGate, proposeCityGateRemoval, proposeRoad, proposeSlipRoads, proposeUpgrade } from "../src/sim/roads/roadEditing";
import { RoadNetwork } from "../src/sim/roads/roadNetwork";
import { NORTH, SOUTH } from "../src/sim/roads/roadTypes";
import { findHighwayConnections, HIGHWAY_LANES, isHighwayRow, rampSegments, NORTH_CONNECTION_ROW, SOUTH_CONNECTION_ROW } from "../src/sim/highway/highwayLayout";
import { TrafficSystem } from "../src/sim/traffic/trafficSystem";
import { migrateSave } from "../src/save/migrations";
import { AVENUE, build, STREET, testCity } from "./support/testCity";
import { overlappingVehiclePairs } from "./support/trafficChecks";

const FIRST_HIGHWAY_VEHICLE_ID = 10_000_000;

function connectedTestCity(): RoadNetwork {
  const network = testCity();
  build(network, [2, -8], [2, -12], AVENUE);
  return network;
}

interface HighwayRunSummary {
  overlaps: number;
  merges: number;
  arrivals: number;
  trucksOutsideRightLanes: number;
  slowestHighwaySpeed: number;
  highwayVehicles: number;
}

function runTraffic(network: RoadNetwork, steps: number): HighwayRunSummary {
  const traffic = new TrafficSystem(7);
  traffic.sync(network);
  const knownCityIds = new Set(traffic.vehicles.vehicles.map((vehicle) => vehicle.id));
  const knownHighwayIds = new Set(traffic.highway.vehicles.map((vehicle) => vehicle.id));
  const summary: HighwayRunSummary = { overlaps: 0, merges: 0, arrivals: 0, trucksOutsideRightLanes: 0, slowestHighwaySpeed: Infinity, highwayVehicles: 0 };
  for (let step = 0; step < steps; step++) {
    traffic.step(0.1);
    for (const vehicle of traffic.vehicles.vehicles) {
      if (knownCityIds.has(vehicle.id)) continue;
      knownCityIds.add(vehicle.id);
      if (vehicle.id >= FIRST_HIGHWAY_VEHICLE_ID) summary.arrivals++;
    }
    for (const vehicle of traffic.highway.vehicles) {
      if (knownHighwayIds.has(vehicle.id)) continue;
      knownHighwayIds.add(vehicle.id);
      if (vehicle.id < FIRST_HIGHWAY_VEHICLE_ID) summary.merges++;
    }
    if (step % 5 === 0) summary.overlaps += overlappingVehiclePairs([...traffic.vehicles.vehicles, ...traffic.highway.vehicles]).length;
  }
  for (const vehicle of traffic.highway.vehicles) {
    if (vehicle.kind === "truck" && vehicle.lane < 2) summary.trucksOutsideRightLanes++;
    summary.slowestHighwaySpeed = Math.min(summary.slowestHighwaySpeed, vehicle.speed);
  }
  summary.highwayVehicles = traffic.highway.vehicles.length;
  expect(traffic.arrivalsFromHighway).toBe(summary.arrivals);
  return summary;
}

describe("highway traffic", () => {
  it("keeps an empty map's highway busy and flowing", () => {
    const summary = runTraffic(new RoadNetwork(), 1200);
    expect(HIGHWAY_LANES).toBe(6);
    expect(summary.highwayVehicles).toBeGreaterThan(250);
    expect(summary.overlaps).toBe(0);
    expect(summary.slowestHighwaySpeed).toBeGreaterThan(10);
    expect(summary.trucksOutsideRightLanes).toBe(0);
  }, 60000);

  it("brings cars into the city and sends cars back out without collisions", () => {
    const summary = runTraffic(connectedTestCity(), 4000);
    expect(summary.overlaps).toBe(0);
    expect(summary.arrivals).toBeGreaterThan(0);
    expect(summary.merges).toBeGreaterThan(0);
    expect(summary.trucksOutsideRightLanes).toBe(0);
  }, 120000);

  it("fans the slip roads out to every lane of a widened avenue", () => {
    const network = connectedTestCity();
    for (let widening = 0; widening < 2; widening++) {
      const proposal = proposeUpgrade(network, connectedRoadTiles(network, network.get(2, -11)!), "widen");
      expect(proposal.valid).toBe(true);
      network.apply(proposal.changes);
    }
    const [connection] = findHighwayConnections(network.all());
    expect(connection.outboundOffsets).toHaveLength(4);
    expect(connection.inboundOffsets).toHaveLength(4);
    const roles = rampSegments(connection).map((segment) => segment.role);
    expect(roles.filter((role) => role === "exit-curve")).toHaveLength(4);
    expect(roles.filter((role) => role === "entry-curve")).toHaveLength(4);
    const summary = runTraffic(network, 4000);
    expect(summary.overlaps).toBe(0);
    expect(summary.arrivals).toBeGreaterThan(0);
    expect(summary.merges).toBeGreaterThan(0);
  }, 120000);

  it("runs closely spaced slip roads on both sides without collisions", () => {
    const network = connectedTestCity();
    build(network, [2, -6], [40, -6], AVENUE);
    for (const x of [17, 32]) build(network, [x, -6], [x, -12], AVENUE);
    build(network, [0, -32], [40, -32], AVENUE);
    for (const x of [6, 21, 36]) build(network, [x, -32], [x, -15], AVENUE);
    const connections = findHighwayConnections(network.all());
    expect(connections.filter((connection) => connection.carriageway === 0)).toHaveLength(3);
    expect(connections.filter((connection) => connection.carriageway === 1)).toHaveLength(3);
    const summary = runTraffic(network, 4000);
    expect(summary.overlaps).toBe(0);
    expect(summary.arrivals).toBeGreaterThan(0);
    expect(summary.merges).toBeGreaterThan(0);
  }, 180000);

  it("serves connections on the north side of the highway", () => {
    const network = new RoadNetwork();
    build(network, [0, -30], [20, -30], AVENUE);
    build(network, [10, -30], [10, -15], AVENUE);
    const connections = findHighwayConnections(network.all());
    expect(connections).toHaveLength(1);
    expect(connections[0].carriageway).toBe(1);
    const summary = runTraffic(network, 3000);
    expect(summary.overlaps).toBe(0);
    expect(summary.arrivals).toBeGreaterThan(0);
  }, 120000);
});

describe("building next to the highway", () => {
  it("refuses roads that start on the highway", () => {
    const proposal = proposeRoad(new RoadNetwork(), planPath({ x: 0, z: -14 }, { x: 0, z: -6 }), STREET);
    expect(proposal.valid).toBe(false);
    expect(proposal.reason).toMatch(/highway runs here/i);
  });

  it("only lets roads meet the highway head-on", () => {
    const proposal = proposeRoad(new RoadNetwork(), planPath({ x: -6, z: -12 }, { x: 6, z: -12 }), STREET);
    expect(proposal.valid).toBe(false);
  });

  it("stops a road at the highway edge and adds slip roads", () => {
    const network = new RoadNetwork();
    const proposal = build(network, [4, -4], [4, -16], AVENUE);
    expect(proposal.valid).toBe(true);
    expect(proposal.title).toMatch(/Slip Roads/);
    expect([...network.all()].some((tile) => isHighwayRow(tile.z))).toBe(false);
    expect(network.get(4, SOUTH_CONNECTION_ROW)!.connections & NORTH).toBe(NORTH);
  });

  it("keeps slip roads at least 15 tiles apart on the same side", () => {
    const network = new RoadNetwork();
    build(network, [0, -4], [0, -12], AVENUE);
    const tooClose = proposeSlipRoads(network, { x: 8, z: -13 });
    expect(tooClose.valid).toBe(false);
    expect(tooClose.reason).toMatch(/15 tiles/);
    const farEnough = proposeSlipRoads(network, { x: 16, z: -13 });
    expect(farEnough.valid).toBe(true);
    const otherSide = proposeSlipRoads(network, { x: 10, z: -15 });
    expect(otherSide.valid).toBe(true);
    network.apply(otherSide.changes);
    expect(network.get(10, NORTH_CONNECTION_ROW)!.connections & SOUTH).toBe(SOUTH);
  });
});

describe("city gate", () => {
  it("is built on a straight road, moved, and removed", () => {
    const network = new RoadNetwork();
    build(network, [0, -4], [0, -12], AVENUE);
    build(network, [-4, -4], [4, -4], STREET);
    expect(proposeCityGate(network, { x: 0, z: -4 }, null).valid).toBe(false);
    const first = proposeCityGate(network, { x: 0, z: -8 }, null);
    expect(first.valid).toBe(true);
    expect(first.costUsd).toBe(75_000);
    network.apply(first.changes);
    const moved = proposeCityGate(network, { x: 0, z: -9 }, network.get(0, -8)!);
    network.apply(moved.changes);
    expect(network.get(0, -8)!.cityGate).toBe(false);
    expect(network.get(0, -9)!.cityGate).toBe(true);
    network.apply(proposeCityGateRemoval(network, { x: 0, z: -9 }).changes);
    expect([...network.all()].some((tile) => tile.cityGate)).toBe(false);
  });
});

describe("highway save migration", () => {
  it("clears old roads from the highway corridor", () => {
    const save = {
      version: 4,
      world: {
        roads: [
          { x: 0, z: -13, connections: 5 },
          { x: 0, z: -11, connections: 5 },
          { x: 0, z: -10, connections: 5 },
        ],
      },
    };
    const upgraded = migrateSave(save) as unknown as { world: { roads: Array<{ z: number; connections: number; cityGate: boolean }> } };
    expect(upgraded.world.roads.map((tile) => tile.z)).toEqual([-11, -10]);
    expect(upgraded.world.roads[0].connections & NORTH).toBe(0);
    expect(upgraded.world.roads.every((tile) => tile.cityGate === false)).toBe(true);
  });
});
