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


export function setTileFlags(network: RoadNetwork, x: number, z: number, flags: { trafficLights?: boolean; crossing?: boolean }): void {
  const tile = network.get(x, z);
  if (!tile) throw new Error(`no road at ${x},${z}`);
  network.apply(new Map([[`${x},${z}`, { ...tile, ...flags }]]));
}

export function signalisedTestCity(): RoadNetwork {
  const network = testCity();
  setTileFlags(network, 2, 0, { trafficLights: true });
  setTileFlags(network, 8, 0, { trafficLights: true });
  setTileFlags(network, 5, 0, { crossing: true });
  setTileFlags(network, 2, 3, { crossing: true });
  setTileFlags(network, 11, 6, { crossing: true });
  return network;
}

export function gridCity(blocks: number, spacing: number): RoadNetwork {
  const network = new RoadNetwork();
  const extent = blocks * spacing;
  for (let line = 0; line <= blocks; line++) {
    const spec = line === Math.floor(blocks / 2) ? AVENUE : line % 2 === 0 ? STREET_PARKING : STREET;
    build(network, [0, line * spacing], [extent, line * spacing], spec);
    build(network, [line * spacing, 0], [line * spacing, extent], line === 0 || line === blocks ? SMALL : STREET);
  }
  return network;
}
