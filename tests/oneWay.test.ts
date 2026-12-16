import { describe, expect, it } from "vitest";
import { oneWayStateOf, proposeDemolish, proposeOneWay } from "../src/sim/roads/roadEditing";
import { RoadNetwork } from "../src/sim/roads/roadNetwork";
import { NORTH, SOUTH } from "../src/sim/roads/roadTypes";
import { TrafficSystem } from "../src/sim/traffic/trafficSystem";
import { build, testCity } from "./support/testCity";
import { overlappingVehiclePairs } from "./support/trafficChecks";

function makeOneWay(network: RoadNetwork, x: number, z: number, presses = 1) {
  let proposal = null as ReturnType<typeof proposeOneWay> | null;
  for (let press = 0; press < presses; press++) {
    proposal = proposeOneWay(network, network.get(x, z)!);
    if (proposal.valid) network.apply(proposal.changes);
  }
  return proposal!;
}

function linkHeadingsOnTile(traffic: TrafficSystem, x: number, z: number): Array<{ x: number; z: number }> {
  return traffic.graph.links.filter((link) => link.tileKey === `${x},${z}`).map((link) => link.path.startHeading());
}

describe("one-way streets", () => {
  it("turns a stretch between two junctions one-way, then reverses it, then makes it two-way again", () => {
    const network = testCity();
    expect(makeOneWay(network, 2, 3).valid).toBe(true);
    const direction = network.get(2, 3)!.oneWayFrom;
    expect([NORTH, SOUTH]).toContain(direction);
    for (let z = 1; z <= 5; z++) expect(network.get(2, z)!.oneWayFrom).toBe(direction);
    expect(oneWayStateOf(network, network.get(2, 3)!)).toBe("forward");
    makeOneWay(network, 2, 3);
    expect(network.get(2, 3)!.oneWayFrom).toBe(direction === NORTH ? SOUTH : NORTH);
    makeOneWay(network, 2, 3);
    expect(network.get(2, 3)!.oneWayFrom).toBeUndefined();
  });

  it("refuses dead ends and avenues", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [6, 0]);
    expect(proposeOneWay(network, network.get(3, 0)!).reason).toContain("junction");
    const city = testCity();
    expect(proposeOneWay(city, city.get(5, 0)!).reason).toContain("Avenues");
  });

  it("builds every lane in the one direction, using the whole road", () => {
    const network = testCity();
    makeOneWay(network, 2, 3);
    const traffic = new TrafficSystem(3);
    traffic.sync(network);
    const travel = network.get(2, 3)!.oneWayFrom === NORTH ? 1 : -1;
    const headings = linkHeadingsOnTile(traffic, 2, 3);
    expect(headings).toHaveLength(2);
    for (const heading of headings) expect(Math.sign(heading.z)).toBe(travel);
  });

  it("goes back to two-way when the stretch is cut into a dead end", () => {
    const network = testCity();
    makeOneWay(network, 2, 3);
    const cut = proposeDemolish(network, [{ x: 2, z: 5 }]);
    expect(cut.valid).toBe(true);
    network.apply(cut.changes);
    expect(network.get(2, 3)!.oneWayFrom).toBeUndefined();
  });

  it("keeps traffic flowing without collisions, with parking on both kerbs", () => {
    const network = testCity();
    expect(makeOneWay(network, 2, 3).valid).toBe(true);
    expect(makeOneWay(network, 6, 6).valid).toBe(true);
    const traffic = new TrafficSystem(11);
    traffic.sync(network);
    const oneWayBays = traffic.graph.bays.filter((bay) => Math.floor(bay.z / 16) === 6 && Math.floor(bay.x / 16) === 6);
    expect(oneWayBays.some((bay) => bay.sideOffset > 0)).toBe(true);
    expect(oneWayBays.some((bay) => bay.sideOffset < 0)).toBe(true);
    let overlaps = 0;
    let longestStop = 0;
    let wrongWay = 0;
    const travel = network.get(2, 3)!.oneWayFrom === NORTH ? 1 : -1;
    for (let step = 0; step < 2500; step++) {
      traffic.step(0.1);
      for (const vehicle of traffic.vehicles.vehicles) {
        longestStop = Math.max(longestStop, vehicle.stoppedSeconds);
        const onStretch = Math.floor(vehicle.x / 16) === 2 && Math.floor(vehicle.z / 16) >= 2 && Math.floor(vehicle.z / 16) <= 4;
        if (onStretch && vehicle.state === "driving" && vehicle.speed > 1 && Math.sign(vehicle.headingZ) === -travel && Math.abs(vehicle.headingZ) > 0.9) wrongWay++;
      }
      if (step % 5 === 0) overlaps += overlappingVehiclePairs(traffic.vehicles.vehicles).length;
    }
    expect(overlaps).toBe(0);
    expect(wrongWay).toBe(0);
    expect(longestStop).toBeLessThan(140);
  }, 120000);
});
