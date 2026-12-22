import { describe, expect, it } from "vitest";
import { planPath, proposeBranchLane, proposeDemolish } from "../src/sim/roads/roadEditing";
import { branchLaneOf } from "../src/sim/roads/branchLanes";
import { NORTH, SOUTH, type RoadTile } from "../src/sim/roads/roadTypes";
import { buildLaneGraph } from "../src/sim/traffic/laneGraph";
import { TrafficSystem } from "../src/sim/traffic/trafficSystem";
import { testCity } from "./support/testCity";
import { overlappingVehiclePairs } from "./support/trafficChecks";
import type { RoadNetwork } from "../src/sim/roads/roadNetwork";

function slip(network: RoadNetwork, points: Array<[number, number]>) {
  const path = points.slice(1).reduce((all, point, index) => [...all, ...planPath({ x: points[index][0], z: points[index][1] }, { x: point[0], z: point[1] }).slice(1)], [{ x: points[0][0], z: points[0][1] }]);
  const proposal = proposeBranchLane(network, path, 600);
  if (proposal.valid) network.apply(proposal.changes);
  return proposal;
}

function linksOn(network: RoadNetwork, key: string) {
  const graph = buildLaneGraph(network, network.all());
  return { graph, links: graph.links.filter((link) => link.tileKey === key) };
}

describe("slip lanes peeling off city roads", () => {
  it("lets eastbound avenue traffic leave by a one-way exit lane without a junction", () => {
    const network = testCity();
    const proposal = slip(network, [[4, 1], [6, 1], [6, 6]]);
    expect(proposal.reason).toBeNull();
    const branchTile = network.get(4, 1)!;
    expect(branchTile.slipSide).toBe(NORTH);
    expect(network.get(4, 0)!.connections & SOUTH).toBe(0);
    expect(branchLaneOf(network, branchTile)?.exit).toBe(true);
    const { graph, links } = linksOn(network, "4,1");
    expect(links).toHaveLength(1);
    const branch = links[0];
    expect(branch.previous.map((id) => graph.links[id].tileKey)).toContain("3,0");
    expect(branch.next.map((id) => graph.links[id].tileKey)).toEqual(["5,1"]);
    expect(branch.path.end.z - branch.path.start.z).toBeGreaterThanOrEqual(7.5);
  });

  it("lets traffic join westbound avenue traffic by an entry lane that merges in", () => {
    const network = testCity();
    const proposal = slip(network, [[4, -1], [5, -1], [5, -8]]);
    expect(proposal.reason).toBeNull();
    expect(branchLaneOf(network, network.get(4, -1)!)?.exit).toBe(false);
    const { graph, links } = linksOn(network, "4,-1");
    expect(links).toHaveLength(1);
    expect(new Set(links[0].previous.map((id) => graph.links[id].tileKey))).toEqual(new Set(["5,-1"]));
    expect(links[0].next.map((id) => graph.links[id].tileKey)).toContain("3,0");
  });

  it("refuses a slip lane beside a junction, away from any road, or one that leads nowhere", () => {
    const network = testCity();
    expect(slip(network, [[4, 3], [5, 3], [5, 6]]).valid).toBe(false);
    expect(slip(network, [[3, 1], [4, 1], [4, 5]]).valid).toBe(false);
    expect(slip(network, [[4, 1], [5, 1], [5, 3]]).reason).toContain("meets another road");
  });

  it("carries real traffic through both lanes without collisions and disappears cleanly when removed", () => {
    const network = testCity();
    expect(slip(network, [[4, 1], [6, 1], [6, 6]]).valid).toBe(true);
    expect(slip(network, [[4, -1], [5, -1], [5, -8]]).valid).toBe(true);
    const traffic = new TrafficSystem(3);
    traffic.sync(network);
    const branchIds = new Set(traffic.graph.links.filter((link) => link.tileKey === "4,1" || link.tileKey === "4,-1").map((link) => link.id));
    const used = new Set<number>();
    let overlaps = 0;
    for (let step = 0; step < 6000; step++) {
      traffic.step(0.1);
      for (const vehicle of traffic.vehicles.vehicles) if (branchIds.has(vehicle.linkId)) used.add(vehicle.linkId);
      if (step % 5 === 0) overlaps += overlappingVehiclePairs(traffic.vehicles.vehicles).length;
    }
    expect(used.size).toBe(2);
    expect(overlaps).toBe(0);
    const removal = proposeDemolish(network, [{ x: 4, z: 1 }]);
    expect(removal.valid).toBe(true);
    network.apply(removal.changes);
    expect(network.get(4, 1)).toBeUndefined();
    expect([...network.all()].filter((tile: RoadTile) => tile.slipSide !== undefined)).toHaveLength(1);
  });
});
