import { describe, expect, it } from "vitest";
import { proposeTrafficControl, type TrafficControl } from "../src/sim/roads/roadEditing";
import type { RoadNetwork } from "../src/sim/roads/roadNetwork";
import { TrafficSystem } from "../src/sim/traffic/trafficSystem";
import { testCity } from "./support/testCity";
import { overlappingVehiclePairs } from "./support/trafficChecks";

function addControl(network: RoadNetwork, x: number, z: number, control: TrafficControl) {
  const proposal = proposeTrafficControl(network, { x, z }, control);
  if (proposal.valid) network.apply(proposal.changes);
  return proposal;
}

interface RunReport {
  overlaps: number;
  longestStop: number;
  linksUsed: Set<number>;
  traffic: TrafficSystem;
}

function run(network: RoadNetwork, seed: number, steps: number, busCount = 0, everyStep: (traffic: TrafficSystem) => void = () => {}): RunReport {
  const traffic = new TrafficSystem(seed);
  traffic.sync(network);
  if (busCount > 0) traffic.setTripPlan({ places: [], fleetTarget: 45, busCount, servicePlaces: [], schoolBusCount: 0, ambulanceCount: 0, errandCount: 0 }, null);
  const linksUsed = new Set<number>();
  let overlaps = 0;
  let longestStop = 0;
  for (let step = 0; step < steps; step++) {
    traffic.step(0.1);
    for (const vehicle of traffic.vehicles.vehicles) {
      linksUsed.add(vehicle.linkId);
      if (vehicle.state !== "parked" && vehicle.dwellUntil === 0) longestStop = Math.max(longestStop, vehicle.stoppedSeconds);
    }
    if (step % 5 === 0) overlaps += overlappingVehiclePairs(traffic.vehicles.vehicles).length;
    everyStep(traffic);
  }
  return { overlaps, longestStop, linksUsed, traffic };
}

describe("roundabouts", () => {
  it("fit junctions of one-lane streets and replace traffic lights", () => {
    const network = testCity();
    expect(addControl(network, 2, 0, "roundabout").reason).toContain("Avenues");
    expect(addControl(network, 2, 3, "roundabout").reason).toContain("junction");
    expect(addControl(network, 2, -8, "traffic-light").valid).toBe(true);
    expect(addControl(network, 2, -8, "roundabout").valid).toBe(true);
    expect(network.get(2, -8)!.trafficLights).toBe(false);
    expect(addControl(network, 2, -8, "traffic-light").reason).toContain("roundabout");
  });

  it("send every movement anticlockwise around the island without collisions or jams", () => {
    const network = testCity();
    for (const [x, z] of [[2, -8], [8, -8], [2, 6], [8, 6]]) expect(addControl(network, x, z, "roundabout").valid).toBe(true);
    expect(addControl(network, 4, 6, "roundabout").reason).toContain("Too close");
    const traffic = new TrafficSystem(1);
    traffic.sync(network);
    const ringLinks = traffic.graph.links.filter((link) => link.junction?.roundabout);
    expect(ringLinks.length).toBeGreaterThan(16);
    for (const link of ringLinks) {
      const sample = { x: 0, z: 0, headingX: 0, headingZ: 0 };
      const [tileX, tileZ] = link.tileKey.split(",").map(Number);
      const centreX = tileX * 16 + 8;
      const centreZ = tileZ * 16 + 8;
      link.path.sample(link.path.length / 2, sample);
      const cross = (sample.x - centreX) * sample.headingZ - (sample.z - centreZ) * sample.headingX;
      if (link.turn !== "right") expect(cross).toBeLessThan(0);
    }
    const report = run(network, 1, 3000);
    expect(report.overlaps).toBe(0);
    expect(report.longestStop).toBeLessThan(140);
    expect(ringLinks.filter((link) => report.linksUsed.has(link.id)).length).toBeGreaterThan(6);
  }, 120000);
});

describe("U-turns", () => {
  it("go only on straight avenue pieces", () => {
    const network = testCity();
    expect(addControl(network, 2, 3, "u-turn").reason).toContain("avenue");
    expect(addControl(network, 5, 0, "u-turn").valid).toBe(true);
    expect(addControl(network, 5, 0, "u-turn").reason).toContain("already");
  });

  it("link each inner lane to the opposite inner lane and keep traffic flowing", () => {
    const network = testCity();
    expect(addControl(network, 5, 0, "u-turn").valid).toBe(true);
    expect(addControl(network, 11, 0, "u-turn").valid).toBe(true);
    const traffic = new TrafficSystem(9);
    traffic.sync(network);
    const turns = traffic.graph.links.filter((link) => link.turn === "u-turn" && link.junction && link.tileKey === "5,0");
    expect(turns).toHaveLength(2);
    for (const turn of turns) {
      expect(turn.previous.length).toBeGreaterThan(0);
      expect(turn.next.length).toBeGreaterThan(0);
      const heading = turn.path.startHeading();
      const exitHeading = turn.path.endHeading();
      expect(heading.x * exitHeading.x + heading.z * exitHeading.z).toBeLessThan(-0.9);
    }
    const report = run(network, 9, 3000);
    expect(report.overlaps).toBe(0);
    expect(report.longestStop).toBeLessThan(140);
  }, 120000);
});

describe("bus bays", () => {
  it("need a straight road with a pavement", () => {
    const network = testCity();
    expect(addControl(network, 2, 0, "bus-bay").reason).toContain("straight");
    expect(addControl(network, 1, 9, "bus-bay").valid).toBe(false);
    expect(addControl(network, 2, 3, "bus-bay").valid).toBe(true);
  });

  it("let buses wait off the lane while cars pass", () => {
    const network = testCity();
    expect(addControl(network, 2, 3, "bus-bay").valid).toBe(true);
    expect(addControl(network, 8, -3, "bus-bay").valid).toBe(true);
    let busesInBay = 0;
    let carsPassingBus = 0;
    const report = run(network, 4, 4000, 2, (traffic) => {
      const vehicles = traffic.vehicles.vehicles;
      for (const bus of vehicles) {
        if (bus.kind !== "bus" || bus.dwellUntil === 0 || Math.abs(bus.lateral) < 2.5) continue;
        busesInBay++;
        if (vehicles.some((car) => car !== bus && car.linkId === bus.linkId && car.speed > 1.5 && Math.abs(car.distance - bus.distance) < 4)) carsPassingBus++;
      }
    });
    expect(report.traffic.graph.busBays).toHaveLength(4);
    expect(report.traffic.vehicles.busStops.filter((stop) => stop.pullIn > 0)).toHaveLength(4);
    expect(busesInBay).toBeGreaterThan(0);
    expect(carsPassingBus).toBeGreaterThan(0);
    expect(report.overlaps).toBe(0);
    expect(report.longestStop).toBeLessThan(140);
  }, 120000);
});
