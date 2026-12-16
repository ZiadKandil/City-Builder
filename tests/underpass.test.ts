import { describe, expect, it } from "vitest";
import { planPath, proposeDemolish, proposeRoad, type RoadBuildSpec } from "../src/sim/roads/roadEditing";
import { RoadNetwork } from "../src/sim/roads/roadNetwork";
import { bridgeElevationAt, BRIDGE_DECK_HEIGHT_METRES, indexUnderpasses, tunnelVisibilityAt } from "../src/sim/roads/underpass";
import { HIGHWAY_CENTRE_Z, isHighwayConnection } from "../src/sim/highway/highwayLayout";
import { TrafficSystem } from "../src/sim/traffic/trafficSystem";
import { build } from "./support/testCity";
import { overlappingVehiclePairs } from "./support/trafficChecks";

const STREET: RoadBuildSpec = { kind: "street", parking: false, costPerTileUsd: 900 };

function crossing(network: RoadNetwork, kind: "tunnel" | "bridge", x: number, fromZ: number, toZ: number) {
  const proposal = proposeRoad(network, planPath({ x, z: fromZ }, { x, z: toZ }), { ...STREET, underpass: kind, underpassCostPerTileUsd: 1000 });
  if (proposal.valid) network.apply(proposal.changes);
  return proposal;
}

function twoSidedCity(): RoadNetwork {
  const network = new RoadNetwork();
  build(network, [0, -24], [12, -24]);
  build(network, [0, -6], [12, -6]);
  build(network, [0, -24], [0, -20]);
  build(network, [12, -24], [12, -20]);
  build(network, [0, -6], [0, -9]);
  build(network, [12, -6], [12, -9]);
  return network;
}

describe("tunnels and bridges", () => {
  it("only crosses the highway straight and all the way", () => {
    const network = twoSidedCity();
    expect(crossing(network, "tunnel", 4, -20, -14).reason).toContain("all the way");
    expect(proposeRoad(network, planPath({ x: 4, z: -20 }, { x: 8, z: -8 }), { ...STREET, underpass: "tunnel" }).reason).toContain("straight");
  });

  it("builds a tunnel that is not a slip road, and removes it whole", () => {
    const network = twoSidedCity();
    const tunnel = crossing(network, "tunnel", 6, -24, -6);
    expect(tunnel.valid).toBe(true);
    expect(tunnel.costUsd).toBeGreaterThan(7 * 1000);
    expect(network.get(6, -14)!.underpass).toBe("tunnel");
    expect(network.get(6, -17)!.underpass).toBe("tunnel");
    expect(network.get(6, -18)!.underpass).toBeUndefined();
    expect([...network.all()].some((tile) => isHighwayConnection(tile))).toBe(false);
    const removal = proposeDemolish(network, [{ x: 6, z: -14 }]);
    network.apply(removal.changes);
    for (let z = -17; z <= -11; z++) expect(network.get(6, z)).toBeUndefined();
  });

  it("lifts a bridge over the highway with ramps on both sides", () => {
    const network = twoSidedCity();
    expect(crossing(network, "bridge", 6, -24, -6).valid).toBe(true);
    const index = indexUnderpasses(network.all());
    expect(bridgeElevationAt(index, 6 * 16 + 8, HIGHWAY_CENTRE_Z)).toBe(BRIDGE_DECK_HEIGHT_METRES);
    const halfway = bridgeElevationAt(index, 6 * 16 + 8, -17 * 16);
    expect(halfway).toBeGreaterThan(0);
    expect(halfway).toBeLessThan(BRIDGE_DECK_HEIGHT_METRES);
    expect(bridgeElevationAt(index, 6 * 16 + 8, -22 * 16)).toBe(0);
    expect(bridgeElevationAt(index, 3 * 16 + 8, HIGHWAY_CENTRE_Z)).toBe(0);
  });

  it("refuses a side road joining the bridge part-way", () => {
    const network = twoSidedCity();
    crossing(network, "bridge", 6, -24, -6);
    expect(proposeRoad(network, planPath({ x: 2, z: -10 }, { x: 6, z: -10 }), STREET).valid).toBe(false);
  });

  it("carries traffic both ways through a tunnel, hidden while underground", () => {
    const network = twoSidedCity();
    expect(crossing(network, "tunnel", 6, -24, -6).valid).toBe(true);
    const traffic = new TrafficSystem(9);
    traffic.sync(network);
    let overlaps = 0;
    let longestStop = 0;
    let seenNorthOfHighway = 0;
    let seenSouthOfHighway = 0;
    let visibleUnderground = 0;
    const throughTunnel = new Set<number>();
    const index = indexUnderpasses(network.all());
    for (let step = 0; step < 3000; step++) {
      traffic.step(0.1);
      for (const vehicle of traffic.vehicles.vehicles) {
        longestStop = Math.max(longestStop, vehicle.stoppedSeconds);
        if (vehicle.z < -18 * 16) seenNorthOfHighway++;
        if (vehicle.z > -10 * 16) seenSouthOfHighway++;
        if (tunnelVisibilityAt(index, vehicle.x, vehicle.z) === 0) {
          throughTunnel.add(vehicle.id);
          if (vehicle.opacity > 0) visibleUnderground++;
        }
      }
      if (step % 5 === 0) overlaps += overlappingVehiclePairs(traffic.vehicles.vehicles).length;
    }
    expect(seenNorthOfHighway).toBeGreaterThan(0);
    expect(seenSouthOfHighway).toBeGreaterThan(0);
    expect(throughTunnel.size).toBeGreaterThan(0);
    expect(visibleUnderground).toBe(0);
    expect(overlaps).toBe(0);
    expect(longestStop).toBeLessThan(140);
  }, 120000);
});
