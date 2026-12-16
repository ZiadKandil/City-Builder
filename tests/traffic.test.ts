import { describe, expect, it } from "vitest";
import { proposeDemolish } from "../src/sim/roads/roadEditing";
import type { RoadNetwork } from "../src/sim/roads/roadNetwork";
import { TrafficSystem } from "../src/sim/traffic/trafficSystem";
import type { Vehicle } from "../src/sim/traffic/vehicles";
import { gridCity, signalisedTestCity, testCity } from "./support/testCity";
import { overlappingVehiclePairs, pedestriansInsideVehicles } from "./support/trafficChecks";

const STEP_SECONDS = 0.1;
const LONGEST_ACCEPTABLE_STOP_SECONDS = 140;

interface RunReport {
  overlapSamples: number;
  pedestrianHits: number;
  longestStopSeconds: number;
  redLightEntries: number;
  zebraIntrusions: number;
  parkedAtSomePoint: Set<number>;
  leftParking: Set<number>;
  trucksParked: number;
  distanceTravelled: number;
}

function frontAlong(vehicle: Vehicle): number {
  return vehicle.distance + vehicle.length / 2;
}

function run(traffic: TrafficSystem, steps: number): RunReport {
  const report: RunReport = {
    overlapSamples: 0,
    pedestrianHits: 0,
    longestStopSeconds: 0,
    redLightEntries: 0,
    zebraIntrusions: 0,
    parkedAtSomePoint: new Set(),
    leftParking: new Set(),
    trucksParked: 0,
    distanceTravelled: 0,
  };
  const previousCommit = new Map<number, number | null>();
  const previousFront = new Map<number, { linkId: number; front: number }>();
  const previousPosition = new Map<number, { x: number; z: number }>();
  for (let step = 0; step < steps; step++) {
    const zebraOccupiedBefore = traffic.graph.crossings.map((crossing) => crossing.kind === "zebra" && (traffic.crossingState(crossing.id)?.pedestriansOn ?? 0) > 0);
    traffic.step(STEP_SECONDS);
    const graph = traffic.graph;
    for (const vehicle of traffic.vehicles.vehicles) {
      report.longestStopSeconds = Math.max(report.longestStopSeconds, vehicle.stoppedSeconds);
      if (vehicle.state === "parked") {
        report.parkedAtSomePoint.add(vehicle.id);
        if (vehicle.kind === "truck") report.trucksParked++;
      }
      if (vehicle.state === "leaving") report.leftParking.add(vehicle.id);
      const committed = vehicle.committedLinkId;
      if (committed !== null && committed !== (previousCommit.get(vehicle.id) ?? null) && traffic.signalAspectFor(graph.links[committed]) === "red") report.redLightEntries++;
      previousCommit.set(vehicle.id, committed);
      const before = previousFront.get(vehicle.id);
      if (before && before.linkId === vehicle.linkId) {
        for (const crossingOnLink of graph.links[vehicle.linkId].crossings) {
          if (!zebraOccupiedBefore[crossingOnLink.crossingId]) continue;
          if (before.front <= crossingOnLink.enter && frontAlong(vehicle) > crossingOnLink.enter + 0.5) report.zebraIntrusions++;
        }
      }
      previousFront.set(vehicle.id, { linkId: vehicle.linkId, front: frontAlong(vehicle) });
      const position = previousPosition.get(vehicle.id);
      if (position) report.distanceTravelled += Math.hypot(vehicle.x - position.x, vehicle.z - position.z);
      previousPosition.set(vehicle.id, { x: vehicle.x, z: vehicle.z });
    }
    if (step % 5 === 0) {
      report.overlapSamples += overlappingVehiclePairs(traffic.vehicles.vehicles).length;
      report.pedestrianHits += pedestriansInsideVehicles(traffic.vehicles.vehicles, traffic.pedestrians.pedestrians).length;
    }
  }
  return report;
}

function started(network: RoadNetwork, seed: number): TrafficSystem {
  const traffic = new TrafficSystem(seed);
  traffic.sync(network);
  return traffic;
}

describe("traffic simulation", () => {
  it.each([1, 42, 2024])("keeps vehicles apart, away from pedestrians and moving in the test city (seed %i)", (seed) => {
    const traffic = started(testCity(), seed);
    const report = run(traffic, 3000);
    expect(report.overlapSamples).toBe(0);
    expect(report.pedestrianHits).toBe(0);
    expect(report.longestStopSeconds).toBeLessThan(LONGEST_ACCEPTABLE_STOP_SECONDS);
    expect(traffic.vehicles.vehicles.length).toBeGreaterThan(traffic.vehicles.fleetTarget * 0.8);
    expect(traffic.pedestrians.pedestrians.length).toBeGreaterThan(traffic.pedestrians.target * 0.8);
    expect(report.distanceTravelled / traffic.vehicles.vehicles.length).toBeGreaterThan(400);
    expect(traffic.summary().congestionPercent).toBeLessThan(80);
  }, 60000);

  it.each([3, 11])("obeys red lights and gives way at zebra crossings (seed %i)", (seed) => {
    const traffic = started(signalisedTestCity(), seed);
    const report = run(traffic, 3000);
    expect(traffic.graph.junctions.get("2,0")?.signalised).toBe(true);
    expect(traffic.graph.crossings.filter((crossing) => crossing.kind === "zebra").length).toBe(3);
    expect(report.redLightEntries).toBe(0);
    expect(report.zebraIntrusions).toBe(0);
    expect(report.overlapSamples).toBe(0);
    expect(report.pedestrianHits).toBe(0);
    expect(report.longestStopSeconds).toBeLessThan(LONGEST_ACCEPTABLE_STOP_SECONDS);
  }, 60000);

  it.each([3, 5, 11])("keeps zebra crossings clear and lets waiting pedestrians go first (seed %i)", (seed) => {
    const traffic = started(signalisedTestCity(), seed);
    let cutInFrontOfWaitingPedestrians = 0;
    let stoppedOnZebraSamples = 0;
    let longestPedestrianWait = 0;
    const previous = new Map<number, { linkId: number; front: number; speed: number }>();
    for (let step = 0; step < 4000; step++) {
      const statesBefore = traffic.graph.crossings.map((crossing) => ({ ...traffic.crossingState(crossing.id)! }));
      traffic.step(STEP_SECONDS);
      const graph = traffic.graph;
      for (const pedestrian of traffic.pedestrians.pedestrians) if (pedestrian.state === "waiting") longestPedestrianWait = Math.max(longestPedestrianWait, pedestrian.waitingSeconds);
      for (const vehicle of traffic.vehicles.vehicles) {
        const front = frontAlong(vehicle);
        const rear = vehicle.distance - vehicle.length / 2;
        const before = previous.get(vehicle.id);
        for (const onLink of graph.links[vehicle.linkId].crossings) {
          if (graph.crossings[onLink.crossingId].kind !== "zebra") continue;
          if (vehicle.state !== "parked" && vehicle.speed < 0.2 && front > onLink.enter && rear < onLink.exit) stoppedOnZebraSamples++;
          if (!before || before.linkId !== vehicle.linkId || before.front > onLink.enter || front <= onLink.enter) continue;
          const couldStopComfortably = onLink.enter - before.front > (before.speed * before.speed) / (2 * 2.2) + 0.5;
          if (statesBefore[onLink.crossingId].pedestriansWaiting > 0 && couldStopComfortably) cutInFrontOfWaitingPedestrians++;
        }
        previous.set(vehicle.id, { linkId: vehicle.linkId, front, speed: vehicle.speed });
      }
    }
    expect(stoppedOnZebraSamples).toBe(0);
    expect(cutInFrontOfWaitingPedestrians).toBe(0);
    expect(longestPedestrianWait).toBeLessThan(150);
  }, 120000);

  it("stays collision free in a larger grid", () => {
    const traffic = started(gridCity(4, 6), 5);
    const report = run(traffic, 2000);
    expect(report.overlapSamples).toBe(0);
    expect(report.pedestrianHits).toBe(0);
    expect(report.longestStopSeconds).toBeLessThan(LONGEST_ACCEPTABLE_STOP_SECONDS);
  }, 60000);

  it("parks cars and vans in bays, lets them pull out again and never parks trucks", () => {
    const traffic = started(testCity(), 8);
    const report = run(traffic, 3000);
    expect(report.parkedAtSomePoint.size).toBeGreaterThan(10);
    expect(report.leftParking.size).toBeGreaterThan(5);
    expect(report.trucksParked).toBe(0);
  }, 60000);

  it("gives the bigger road priority at junctions without lights", () => {
    const traffic = started(testCity(), 1);
    const junction = traffic.graph.junctions.get("2,0");
    expect(junction?.signalised).toBe(false);
    const movements = (junction?.links ?? []).map((id) => traffic.graph.links[id].junction!);
    const avenueRank = Math.max(...movements.filter((movement) => movement.approach === 2 || movement.approach === 8).map((movement) => movement.approachRank));
    const streetRank = Math.max(...movements.filter((movement) => movement.approach === 1 || movement.approach === 4).map((movement) => movement.approachRank));
    expect(avenueRank).toBeGreaterThan(streetRank);
  });

  it("replans live when a road is removed under moving traffic", () => {
    const network = testCity();
    const traffic = started(network, 17);
    run(traffic, 600);
    const demolition = proposeDemolish(network, [1, 2, 3, 4, 5].map((z) => ({ x: 2, z })));
    expect(demolition.valid).toBe(true);
    network.apply(demolition.changes);
    expect(traffic.sync(network)).toBe(true);
    const graph = traffic.graph;
    for (const vehicle of traffic.vehicles.vehicles) {
      expect(graph.links[vehicle.linkId]).toBeDefined();
      for (const linkId of vehicle.route) expect(graph.links[linkId]).toBeDefined();
    }
    const report = run(traffic, 1500);
    expect(report.overlapSamples).toBe(0);
    expect(report.pedestrianHits).toBe(0);
    expect(report.longestStopSeconds).toBeLessThan(LONGEST_ACCEPTABLE_STOP_SECONDS);
    expect(traffic.vehicles.vehicles.every((vehicle) => !graph.links[vehicle.linkId].tileKey.startsWith("2,") || ["2,0", "2,6", "2,-1", "2,-2", "2,-3", "2,-4", "2,-5", "2,-6", "2,-7", "2,-8"].includes(graph.links[vehicle.linkId].tileKey))).toBe(true);
  }, 60000);
});
