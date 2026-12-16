import { describe, expect, it } from "vitest";
import { RoadNetwork } from "../src/sim/roads/roadNetwork";
import { computeRoadTotals, planPath, proposeDemolish, proposeRoad, proposeTrafficControl, proposeTrafficControlRemoval, proposeUpgrade, connectedRoadTiles, continuesStraightFrom, extensionSpec, type RoadBuildSpec } from "../src/sim/roads/roadEditing";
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

describe("extending roads", () => {
  function widenedStreet(): RoadNetwork {
    const network = new RoadNetwork();
    build(network, [0, 0], [4, 0], STREET_PARKING);
    for (let times = 0; times < 2; times++) network.apply(proposeUpgrade(network, connectedRoadTiles(network, network.get(2, 0)!), "widen").changes);
    return network;
  }

  it("continues a widened street with the same lanes, parking and pavement", () => {
    const network = widenedStreet();
    const original = network.get(4, 0)!;
    const spec = extensionSpec(original);
    expect(spec.costPerTileUsd).toBe(1400 + 2 * 1000);
    const proposal = build(network, [4, 0], [8, 0], spec);
    expect(proposal.valid).toBe(true);
    expect(proposal.costUsd).toBe(4 * spec.costPerTileUsd);
    for (let x = 5; x <= 8; x++) {
      const tile = network.get(x, 0)!;
      expect(tile.lanesPerDirection).toBe(original.lanesPerDirection);
      expect(tile.parking).toBe(true);
      expect(tile.pavement).toBe(original.pavement);
    }
    expect(network.get(4, 0)!.connections).toBe(EAST | WEST);
  });

  it("recognises a drag that carries straight on from a road but not a branch off its side", () => {
    const network = widenedStreet();
    expect(continuesStraightFrom(network, planPath({ x: 4, z: 0 }, { x: 7, z: 0 }))).toBe(network.get(4, 0));
    expect(continuesStraightFrom(network, planPath({ x: 2, z: 0 }, { x: 2, z: 4 }))).toBeNull();
    expect(continuesStraightFrom(network, planPath({ x: 4, z: 3 }, { x: 7, z: 3 }))).toBeNull();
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

  it("curves every corner, with a wider sweep for wider roads", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [3, 3]);
    const streetCorner = layoutTile(network, network.get(3, 0)!);
    expect(streetCorner.shape).toBe("arc-corner");
    const avenues = new RoadNetwork();
    build(avenues, [0, 0], [3, 3], AVENUE);
    const avenueCorner = layoutTile(avenues, avenues.get(3, 0)!);
    expect(avenueCorner.shape).toBe("arc-corner");
    const avenueNeighbour = layoutTile(avenues, avenues.get(2, 0)!);
    expect(avenueNeighbour.arms.find((arm) => arm.direction === EAST)!.end).toBeLessThan(8);
  });

  it("ends parking lanes with a kerb build-out next to corners and junctions", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [6, 0], STREET_PARKING);
    build(network, [6, 0], [6, 4], STREET_PARKING);
    const nextToCorner = layoutTile(network, network.get(5, 0)!);
    expect(nextToCorner.arms.find((arm) => arm.direction === EAST)!.parkingBuildOut).toBe(true);
    expect(nextToCorner.arms.find((arm) => arm.direction === WEST)!.parkingBuildOut).toBe(false);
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
  it("widens lane by lane with no upper limit while there is room", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [5, 0]);
    const tiles = planPath({ x: 0, z: 0 }, { x: 5, z: 0 });
    for (let step = 0; step < 6; step++) {
      const widen = proposeUpgrade(network, tiles, "widen");
      expect(widen.valid).toBe(true);
      network.apply(widen.changes);
    }
    expect(network.get(2, 0)!.lanesPerDirection).toBe(7);
  });

  it("lays out very wide junctions without overlapping arms", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [12, 0]);
    build(network, [6, -6], [6, 6]);
    for (let step = 0; step < 5; step++) {
      const widen = proposeUpgrade(network, connectedRoadTiles(network, network.get(2, 0)!), "widen");
      expect(widen.valid).toBe(true);
      network.apply(widen.changes);
    }
    const swallowedByJunction = layoutTile(network, network.get(6, -1)!);
    for (const arm of swallowedByJunction.arms) expect(arm.end - arm.start).toBeLessThanOrEqual(0.01);
    const beyondJunction = layoutTile(network, network.get(6, -2)!);
    for (const arm of beyondJunction.arms) expect(arm.end).toBeGreaterThan(arm.start);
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
    expect(computeRoadTotals(network, network.all()).parkingBays).toBe(2 + 4 + 2);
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
    const segment = connectedRoadTiles(network, network.get(2, 0)!);
    expect(segment.map((tile) => tile.x).sort()).toEqual([0, 1, 2, 3]);
  });

  it("selects only the narrow extension of a widened avenue", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [4, 0], AVENUE);
    network.apply(proposeUpgrade(network, connectedRoadTiles(network, network.get(2, 0)!), "widen").changes);
    build(network, [4, 0], [9, 0], AVENUE);
    const extension = connectedRoadTiles(network, network.get(7, 0)!);
    expect(extension.map((tile) => tile.x).sort()).toEqual([5, 6, 7, 8, 9]);
    network.apply(proposeUpgrade(network, extension, "widen").changes);
    expect(network.get(7, 0)!.lanesPerDirection).toBe(3);
    expect(network.get(2, 0)!.lanesPerDirection).toBe(3);
    expect(connectedRoadTiles(network, network.get(7, 0)!)).toHaveLength(10);
  });

  it("treats a road with corners as one road, stopping at junctions", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [4, 0]);
    build(network, [4, 0], [4, 4]);
    build(network, [4, 2], [7, 2]);
    const road = connectedRoadTiles(network, network.get(1, 0)!);
    expect(road.map((tile) => `${tile.x},${tile.z}`).sort()).toEqual(["0,0", "1,0", "2,0", "3,0", "4,0", "4,1"]);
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


describe("traffic controls", () => {
  function crossroads(): RoadNetwork {
    const network = new RoadNetwork();
    build(network, [0, 2], [6, 2]);
    build(network, [3, 0], [3, 5]);
    return network;
  }

  it("puts traffic lights only on junctions and charges the catalog price", () => {
    const network = crossroads();
    expect(proposeTrafficControl(network, { x: 1, z: 2 }, "traffic-light").valid).toBe(false);
    const proposal = proposeTrafficControl(network, { x: 3, z: 2 }, "traffic-light");
    expect(proposal.valid).toBe(true);
    expect(proposal.costUsd).toBe(4500);
    network.apply(proposal.changes);
    expect(network.get(3, 2)!.trafficLights).toBe(true);
    expect(proposeTrafficControl(network, { x: 3, z: 2 }, "traffic-light").valid).toBe(false);
  });

  it("puts crosswalks only on straight road", () => {
    const network = crossroads();
    expect(proposeTrafficControl(network, { x: 3, z: 2 }, "crosswalk").valid).toBe(false);
    const proposal = proposeTrafficControl(network, { x: 1, z: 2 }, "crosswalk");
    expect(proposal.valid).toBe(true);
    network.apply(proposal.changes);
    expect(network.get(1, 2)!.crossing).toBe(true);
  });

  it("removes lights and crosswalks for free", () => {
    const network = crossroads();
    network.apply(proposeTrafficControl(network, { x: 3, z: 2 }, "traffic-light").changes);
    const removal = proposeTrafficControlRemoval(network, { x: 3, z: 2 }, "traffic-light");
    expect(removal.valid).toBe(true);
    expect(removal.costUsd).toBe(0);
    network.apply(removal.changes);
    expect(network.get(3, 2)!.trafficLights).toBe(false);
    expect(proposeTrafficControlRemoval(network, { x: 3, z: 2 }, "traffic-light").valid).toBe(false);
  });

  it("drops lights when a junction stops being a junction and crosswalks when a road starts to bend", () => {
    const network = crossroads();
    network.apply(proposeTrafficControl(network, { x: 3, z: 2 }, "traffic-light").changes);
    network.apply(proposeTrafficControl(network, { x: 1, z: 2 }, "crosswalk").changes);
    network.apply(proposeDemolish(network, planPath({ x: 3, z: 0 }, { x: 3, z: 1 })).changes);
    network.apply(proposeDemolish(network, planPath({ x: 3, z: 3 }, { x: 3, z: 5 })).changes);
    expect(network.get(3, 2)!.trafficLights).toBe(false);
    build(network, [1, 2], [1, 4]);
    expect(network.get(1, 2)!.crossing).toBe(false);
  });
});
