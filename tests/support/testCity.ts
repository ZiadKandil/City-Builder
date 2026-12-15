import { RoadNetwork } from "../../src/sim/roads/roadNetwork";
import { planPath, proposeRoad, type RoadBuildSpec } from "../../src/sim/roads/roadEditing";

export const STREET: RoadBuildSpec = { kind: "street", parking: false, costPerTileUsd: 900 };
export const STREET_PARKING: RoadBuildSpec = { kind: "street", parking: true, costPerTileUsd: 1400 };
export const AVENUE: RoadBuildSpec = { kind: "avenue", parking: false, costPerTileUsd: 2200 };
export const SMALL: RoadBuildSpec = { kind: "small-street", parking: false, costPerTileUsd: 600 };

export function build(network: RoadNetwork, from: [number, number], to: [number, number], spec = STREET) {
  const proposal = proposeRoad(network, planPath({ x: from[0], z: from[1] }, { x: to[0], z: to[1] }), spec);
  if (proposal.valid) network.apply(proposal.changes);
  return proposal;
}

export function testCity(): RoadNetwork {
  const network = new RoadNetwork();
  build(network, [-6, 0], [14, 0], AVENUE);
  build(network, [-6, -8], [14, -8]);
  build(network, [-6, 6], [14, 6], STREET_PARKING);
  build(network, [-6, -8], [-6, 6]);
  build(network, [2, -8], [2, 6]);
  build(network, [8, -8], [8, 6]);
  build(network, [14, -8], [14, 6], SMALL);
  build(network, [-2, 6], [-2, 11], SMALL);
  build(network, [4, 6], [4, 10]);
  build(network, [4, 10], [10, 12]);
  return network;
}

