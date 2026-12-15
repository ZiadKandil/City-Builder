import { describe, expect, it } from "vitest";
import { RoadNetwork } from "../src/sim/roads/roadNetwork";
import { computeRoadTotals, planPath, proposeDemolish, proposeRoad, proposeUpgrade, straightSegmentTiles, type RoadBuildSpec } from "../src/sim/roads/roadEditing";
import { EAST, NORTH, SOUTH, WEST } from "../src/sim/roads/roadTypes";
import { layoutTile } from "../src/sim/roads/roadLayout";
import { pointInsideRoad } from "../src/sim/roads/roadFootprint";

const STREET: RoadBuildSpec = { kind: "street", parking: false, costPerTileUsd: 900 };
const STREET_PARKING: RoadBuildSpec = { kind: "street", parking: true, costPerTileUsd: 1400 };
const AVENUE: RoadBuildSpec = { kind: "avenue", parking: false, costPerTileUsd: 2200 };

function build(network: RoadNetwork, from: [number, number], to: [number, number], spec = STREET) {
  const proposal = proposeRoad(network, planPath({ x: from[0], z: from[1] }, { x: to[0], z: to[1] }), spec);
  if (proposal.valid) network.apply(proposal.changes);
  return proposal;
}

describe("road paths", () => {
  it("plans a right-angled L path along the longer axis first", () => {
    const path = planPath({ x: 0, z: 0 }, { x: 3, z: 1 });
    expect(path).toEqual([{ x: 0, z: 0 }, { x: 1, z: 0 }, { x: 2, z: 0 }, { x: 3, z: 0 }, { x: 3, z: 1 }]);
  });

  it("shortens when the drag comes back", () => {
    expect(planPath({ x: 0, z: 0 }, { x: 2, z: 0 })).toHaveLength(3);
    expect(planPath({ x: 0, z: 0 }, { x: 1, z: 0 })).toHaveLength(2);
  });
});

describe("building roads", () => {
  it("connects consecutive tiles and charges per tile", () => {
    const network = new RoadNetwork();
    const proposal = build(network, [0, 0], [4, 0]);
    expect(proposal.valid).toBe(true);
    expect(proposal.costUsd).toBe(5 * 900);
    expect(network.get(2, 0)!.connections).toBe(EAST | WEST);
    expect(network.get(0, 0)!.connections).toBe(EAST);
  });

  it("refuses a lone single tile", () => {
    expect(build(new RoadNetwork(), [0, 0], [0, 0]).valid).toBe(false);
  });

  it("makes a junction when a road crosses another", () => {
    const network = new RoadNetwork();
    build(network, [0, 2], [6, 2]);
    const crossing = build(network, [3, 0], [3, 5]);
    expect(crossing.valid).toBe(true);
    expect(network.get(3, 2)!.connections).toBe(NORTH | EAST | SOUTH | WEST);
    expect(layoutTile(network, network.get(3, 2)!).shape).toBe("junction");
    expect(crossing.costUsd).toBe(5 * 900);
  });

  it("joins a road drawn up to the side of another", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [6, 0]);
    build(network, [3, 4], [3, 1]);
    expect(network.get(3, 0)!.connections & SOUTH).toBeTruthy();
    expect(network.get(3, 1)!.connections & NORTH).toBeTruthy();
  });

  it("rounds street corners and squares off wide ones", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [3, 3]);
    expect(layoutTile(network, network.get(3, 0)!).shape).toBe("arc-corner");
    const avenues = new RoadNetwork();
    build(avenues, [0, 0], [3, 3], AVENUE);
    expect(layoutTile(avenues, avenues.get(3, 0)!).shape).toBe("junction");
  });

  it("refuses a parallel road whose corridor would overlap", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [6, 0], STREET_PARKING);
    const tooClose = build(network, [0, 1], [6, 1], STREET_PARKING);
    expect(tooClose.valid).toBe(false);
    expect(tooClose.reason).toContain("Too close");
    expect(tooClose.blockers.length).toBeGreaterThan(0);
    const fine = build(network, [0, 2], [6, 2], STREET);
    expect(fine.valid).toBe(true);
  });

  it("re-paves a straight road with a new kind along the same axis", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [6, 0]);
    const upgrade = build(network, [1, 0], [4, 0], STREET_PARKING);
    expect(upgrade.valid).toBe(true);
    expect(network.get(2, 0)!.parking).toBe(true);
    expect(network.get(5, 0)!.parking).toBe(false);
  });
});

describe("upgrades and removal", () => {
  it("widens lane by lane up to the limit", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [5, 0]);
    const tiles = planPath({ x: 0, z: 0 }, { x: 5, z: 0 });
    network.apply(proposeUpgrade(network, tiles, "widen").changes);
    network.apply(proposeUpgrade(network, tiles, "widen").changes);
    expect(network.get(2, 0)!.lanesPerDirection).toBe(3);
    const tooMany = proposeUpgrade(network, tiles, "widen");
    expect(tooMany.valid).toBe(false);
    expect(tooMany.reason).toContain("most lanes");
  });

  it("refuses widening into a neighbouring road and names the blocker", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [6, 0]);
    build(network, [0, 1], [6, 1]);
    const widen = proposeUpgrade(network, planPath({ x: 0, z: 0 }, { x: 6, z: 0 }), "widen");
    expect(widen.valid).toBe(true);
    network.apply(widen.changes);
    const again = proposeUpgrade(network, planPath({ x: 0, z: 0 }, { x: 6, z: 0 }), "widen");
    expect(again.valid).toBe(false);
    expect(again.reason).toContain("Remove or move");
    expect(again.blockers.some((tile) => tile.z === 1)).toBe(true);
  });

  it("adds parking bays and counts them", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [4, 0]);
    network.apply(proposeUpgrade(network, planPath({ x: 0, z: 0 }, { x: 4, z: 0 }), "parking").changes);
    expect(computeRoadTotals(network.all()).parkingBays).toBe(3 * 4);
  });

  it("removes tiles and disconnects neighbours", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [6, 0]);
    network.apply(proposeDemolish(network, [{ x: 3, z: 0 }]).changes);
    expect(network.get(3, 0)).toBeUndefined();
    expect(network.get(2, 0)!.connections).toBe(WEST);
    expect(network.get(4, 0)!.connections).toBe(EAST);
  });

  it("finds the straight stretch between junctions", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [8, 0]);
    build(network, [4, 0], [4, 3]);
    const segment = straightSegmentTiles(network, network.get(2, 0)!);
    expect(segment.map((tile) => tile.x).sort()).toEqual([1, 2, 3]);
  });

  it("undo data restores the previous state exactly", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [6, 0]);
    const snapshot = network.serialise();
    const before = network.apply(build(new RoadNetwork(network.serialise()), [3, 0], [3, 4]).changes);
    network.apply(before);
    expect(network.serialise()).toEqual(snapshot);
  });

  it("knows which ground points the road covers", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [4, 0]);
    expect(pointInsideRoad(network, 40, 8, 0)).toBe(true);
    expect(pointInsideRoad(network, 40, 30, 0)).toBe(false);
  });
});

describe("junction spacing", () => {
  it("refuses wide avenue junctions on neighbouring tiles", () => {
    const network = new RoadNetwork();
    build(network, [0, 2], [8, 2], AVENUE);
    build(network, [3, 0], [3, 6], AVENUE);
    const crowded = build(network, [4, 0], [4, 1], AVENUE);
    expect(crowded.valid).toBe(false);
  });
});

