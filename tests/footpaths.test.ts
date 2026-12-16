import { describe, expect, it } from "vitest";
import { TrafficSystem } from "../src/sim/traffic/trafficSystem";
import type { WalkGraph } from "../src/sim/traffic/walkGraph";
import { build, STREET, testCity } from "./support/testCity";
import type { RoadBuildSpec } from "../src/sim/roads/roadEditing";
import { tileCentre } from "../src/sim/roads/roadTypes";

const FOOTPATH: RoadBuildSpec = { kind: "footpath", parking: false, costPerTileUsd: 250 };

function reachableFrom(walk: WalkGraph, start: number): Set<number> {
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length > 0) {
    const node = walk.nodes[queue.pop()!];
    for (const edgeId of node.edges) {
      const edge = walk.edges[edgeId];
      const other = edge.from === node.id ? edge.to : edge.from;
      if (!seen.has(other)) {
        seen.add(other);
        queue.push(other);
      }
    }
  }
  return seen;
}

function nodeNear(walk: WalkGraph, x: number, z: number): number {
  let best = -1;
  let bestDistance = Infinity;
  for (const node of walk.nodes) {
    const distance = Math.hypot(node.x - x, node.z - z);
    if (distance < bestDistance) {
      best = node.id;
      bestDistance = distance;
    }
  }
  return best;
}

describe("footpaths", () => {
  it("can be built alone or up to a road, but never over one", () => {
    const network = testCity();
    expect(build(network, [20, 20], [24, 20], FOOTPATH).valid).toBe(true);
    expect(build(network, [-3, 1], [-3, 5], FOOTPATH).valid).toBe(true);
    expect(build(network, [5, -3], [5, 3], FOOTPATH).reason).toContain("cannot run over roads");
    expect(build(network, [-4, 3], [-2, 3], STREET).valid).toBe(false);
    expect(network.get(-3, 1)!.connections & 1).toBe(0);
  });

  it("carry walkers between the pavements they touch and keep cars off", () => {
    const network = testCity();
    expect(build(network, [-3, 1], [-3, 5], FOOTPATH).valid).toBe(true);
    const traffic = new TrafficSystem(5);
    traffic.sync(network);
    expect(traffic.graph.links.some((link) => link.tileKey === "-3,3")).toBe(false);
    const footpathNode = nodeNear(traffic.walk, tileCentre(-3), tileCentre(3));
    const reachable = reachableFrom(traffic.walk, footpathNode);
    const farPavement = nodeNear(traffic.walk, tileCentre(2), tileCentre(-8));
    expect(reachable.has(farPavement)).toBe(true);
    let walkersOnPath = 0;
    let carsOnPath = 0;
    for (let step = 0; step < 4000; step++) {
      traffic.step(0.1);
      for (const walker of traffic.pedestrians.pedestrians) if (Math.abs(walker.x - tileCentre(-3)) < 1.5 && walker.z > tileCentre(1) && walker.z < tileCentre(5)) walkersOnPath++;
      for (const vehicle of traffic.vehicles.vehicles) if (Math.abs(vehicle.x - tileCentre(-3)) < 2 && vehicle.z > tileCentre(1) && vehicle.z < tileCentre(5)) carsOnPath++;
    }
    expect(carsOnPath).toBe(0);
    expect(walkersOnPath).toBeGreaterThan(0);
  }, 60000);
});
