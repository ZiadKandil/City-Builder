import { describe, expect, it } from "vitest";
import { proposeLandEdit, rectangleTiles, riverTiles, type LandBrush } from "../src/sim/land/landEditing";
import { planPath, proposeRoad, proposeStructure } from "../src/sim/roads/roadEditing";
import { proposeRail } from "../src/sim/rail/railEditing";
import { migrateSave } from "../src/save/migrations";
import { CURRENT_SAVE_VERSION } from "../src/save/saveSchema";
import { createNewWorld } from "../src/sim/worldState";
import { Simulation } from "../src/sim/simulation";
import { placeFinished, simulationWithRoads, UTILITIES_LAYOUT } from "./support/livedInCity";
import { RoadNetwork } from "../src/sim/roads/roadNetwork";
import { STREET } from "./support/testCity";

function landWorld(simulation: Simulation) {
  return { land: simulation.land, roads: simulation.roads, rails: simulation.rails, buildingAt: (x: number, z: number) => simulation.buildings.atTile(x, z)?.id };
}

function paint(simulation: Simulation, brush: LandBrush, from: [number, number], to: [number, number]) {
  const tiles = brush.kind === "river" ? riverTiles(planPath({ x: from[0], z: from[1] }, { x: to[0], z: to[1] })) : rectangleTiles({ x: from[0], z: from[1] }, { x: to[0], z: to[1] });
  const proposal = proposeLandEdit(landWorld(simulation), brush, tiles);
  if (proposal.valid) simulation.applyLandProposal(proposal);
  return proposal;
}

function road(simulation: Simulation, from: [number, number], to: [number, number]) {
  return proposeRoad(simulation.roads, planPath({ x: from[0], z: from[1] }, { x: to[0], z: to[1] }), STREET);
}

describe("land: water, mountains and ground types", () => {
  it("keeps roads, railways and buildings off water and mountains, but lets bridges and tunnels cross", () => {
    const simulation = simulationWithRoads(new RoadNetwork());
    expect(paint(simulation, { kind: "lake" }, [0, 4], [6, 6]).valid).toBe(true);
    expect(simulation.land.isWater(3, 5)).toBe(true);
    expect(road(simulation, [3, 0], [3, 10]).reason).toContain("bridge");
    expect(proposeStructure(simulation.roads, planPath({ x: 3, z: 0 }, { x: 3, z: 10 }), STREET, "bridge", 38000).valid).toBe(true);
    expect(proposeRail({ roads: simulation.roads, rails: simulation.rails, buildingAt: () => undefined }, planPath({ x: 0, z: 5 }, { x: 8, z: 5 })).reason).toContain("water");
    expect(placeFinished(simulation, "apartment-building", [2, 4])).toBeNull();

    expect(paint(simulation, { kind: "raise" }, [20, 0], [24, 4]).valid).toBe(true);
    expect(paint(simulation, { kind: "raise" }, [21, 1], [23, 3]).valid).toBe(true);
    expect(simulation.land.heightAt(22, 2)).toBe(2);
    expect(road(simulation, [22, -6], [22, 10]).reason).toContain("Tunnel");
    expect(proposeStructure(simulation.roads, planPath({ x: 22, z: -6 }, { x: 22, z: 10 }), STREET, "tunnel", 52000).valid).toBe(true);
  });

  it("refuses water or hills over roads and buildings, paints ground anywhere, and undoes", () => {
    const simulation = simulationWithRoads(new RoadNetwork());
    const built = road(simulation, [0, 0], [10, 0]);
    simulation.applyRoadChanges(built.changes, "Street");
    expect(paint(simulation, { kind: "lake" }, [4, -2], [6, 2]).reason).toContain("road");
    expect(paint(simulation, { kind: "raise" }, [4, -2], [6, 2]).valid).toBe(false);
    expect(paint(simulation, { kind: "surface", surface: "desert" }, [0, -3], [10, 3]).valid).toBe(true);
    expect(simulation.land.surfaceAt(5, 0)).toBe("desert");
    expect(simulation.land.surfaceAt(30, 30)).toBe("grass");
    expect(paint(simulation, { kind: "river" }, [0, 10], [20, 10]).valid).toBe(true);
    expect(simulation.land.isWater(15, 11)).toBe(true);
    simulation.undo();
    expect(simulation.land.isWater(15, 11)).toBe(false);
    expect(paint(simulation, { kind: "lake" }, [0, -16], [3, -14]).valid).toBe(false);
  });

  it("starts new cities in the chosen land type and upgrades older saves to grassland", () => {
    const simulation = new Simulation(createNewWorld(5, "Dunes", "city-dunes", "2026-12-15T00:00:00.000Z", "desert"));
    expect(simulation.land.surfaceAt(40, 40)).toBe("desert");
    const old = { version: 12, slotId: "auto", savedAtIso: "2026-01-01T00:00:00.000Z", summary: { cityName: "Old", population: 0, dateLabel: "" }, world: { ...createNewWorld(1, "Old", "city-old", "2026-01-01T00:00:00.000Z"), land: undefined, biome: undefined } };
    const upgraded = migrateSave(old);
    expect(upgraded.version).toBe(CURRENT_SAVE_VERSION);
    expect(upgraded.world.land).toEqual([]);
    expect(upgraded.world.biome).toBe("grassland");
  });
});

describe("zoning and growth", () => {
  it("grows homes, shops and industry on zoned land beside roads, and nothing on unzoned land", () => {
    const simulation = simulationWithRoads(new RoadNetwork());
    for (const [from, to] of [[[0, 0], [16, 0]], [[0, 8], [16, 8]], [[0, 0], [0, 8]], [[16, 0], [16, 20]], [[0, 20], [16, 20]]] as Array<[[number, number], [number, number]]>) {
      const built = road(simulation, from, to);
      expect(built.reason).toBeNull();
      simulation.applyRoadChanges(built.changes, "Street");
    }
    for (const [typeId, anchor] of UTILITIES_LAYOUT) expect(placeFinished(simulation, typeId, anchor)).not.toBeNull();
    expect(paint(simulation, { kind: "zone", zone: "homes" }, [1, 1], [15, 3]).valid).toBe(true);
    expect(paint(simulation, { kind: "zone", zone: "homes" }, [9, 5], [15, 7]).valid).toBe(true);
    expect(paint(simulation, { kind: "zone", zone: "shops" }, [1, 5], [7, 7]).valid).toBe(true);
    expect(paint(simulation, { kind: "zone", zone: "industry" }, [1, 21], [15, 23]).valid).toBe(true);
    expect(simulation.land.zoneAt(0, 0)).toBeUndefined();
    for (let hour = 0; hour < 240; hour++) {
      simulation.world.elapsedGameMinutes += 60;
      simulation.refreshLife(1);
    }
    const grown = [...simulation.buildings.all()].filter((building) => building.grown);
    const typeIds = new Set(grown.map((building) => building.typeId));
    expect(grown.length).toBeGreaterThan(5);
    expect([...typeIds].some((typeId) => ["house", "townhouses", "apartment-building"].includes(typeId))).toBe(true);
    expect([...typeIds].some((typeId) => ["workshop", "warehouse", "factory"].includes(typeId))).toBe(true);
    for (const building of grown) expect(simulation.land.zoneAt(building.x, building.z)).toBeDefined();
    expect(simulation.zoneDemand.homes).toBeLessThanOrEqual(1);
  });
});
