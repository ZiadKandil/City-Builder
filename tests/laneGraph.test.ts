import { describe, expect, it } from "vitest";
import { RoadNetwork } from "../src/sim/roads/roadNetwork";
import { planPath, proposeUpgrade } from "../src/sim/roads/roadEditing";
import { build, testCity } from "./support/testCity";
import { buildLaneGraph } from "../src/sim/traffic/laneGraph";

describe("lane graph", () => {
  it("connects every lane of a city so that no lane is a dead end", () => {
    const network = testCity();
    const graph = buildLaneGraph(network, network.all());
    expect(graph.links.length).toBeGreaterThan(200);
    const stranded = graph.links.filter((link) => link.next.length === 0 || link.previous.length === 0);
    expect(stranded.map((link) => `${link.tileKey} ${link.turn}`)).toEqual([]);
  });

  it("connects links end to start within a few centimetres", () => {
    const network = testCity();
    const graph = buildLaneGraph(network, network.all());
    for (const link of graph.links) {
      for (const nextId of link.next) {
        const next = graph.links[nextId];
        expect(Math.hypot(next.path.start.x - link.path.end.x, next.path.start.z - link.path.end.z)).toBeLessThan(0.6);
      }
    }
  });

  it("gives junctions turning movements with conflicts and crossings", () => {
    const network = testCity();
    const graph = buildLaneGraph(network, network.all());
    const junction = graph.junctions.get("2,0")!;
    expect(junction).toBeDefined();
    const turns = new Set(junction.links.map((id) => graph.links[id].turn));
    expect([...turns].sort()).toEqual(["left", "right", "straight"]);
    expect(junction.links.every((id) => graph.links[id].junction!.conflicts.length > 0)).toBe(true);
    expect(graph.crossings.filter((crossing) => crossing.junctionKey === "2,0")).toHaveLength(4);
  });

  it("places parking bays on parking streets", () => {
    const network = testCity();
    const graph = buildLaneGraph(network, network.all());
    expect(graph.bays.length).toBeGreaterThan(20);
  });

  it("tapers lanes where a widened stretch meets a narrower one", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [10, 0]);
    network.apply(proposeUpgrade(network, planPath({ x: 3, z: 0 }, { x: 6, z: 0 }), "widen").changes);
    const graph = buildLaneGraph(network, network.all());
    const stranded = graph.links.filter((link) => link.next.length === 0 || link.previous.length === 0);
    expect(stranded).toEqual([]);
  });
});
