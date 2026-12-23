import { describe, expect, it } from "vitest";
import { BrushStroke, proposeLandEdit, rectangleTiles, riverTiles, type LandBrush } from "../src/sim/land/landEditing";
import { planPath, proposeRoad, proposeStructure } from "../src/sim/roads/roadEditing";
import { proposeRail } from "../src/sim/rail/railEditing";
import { migrateSave } from "../src/save/migrations";
import { CURRENT_SAVE_VERSION } from "../src/save/saveSchema";
import { createNewWorld } from "../src/sim/worldState";
import { Simulation } from "../src/sim/simulation";
import { placeFinished, simulationWithRoads, UTILITIES_LAYOUT } from "./support/livedInCity";
import { RoadNetwork } from "../src/sim/roads/roadNetwork";
import { STREET } from "./support/testCity";
import { finalLandProposalFor } from "../src/tools/landTools";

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
    expect(paint(simulation, { kind: "lake" }, [4, 0], [6, 0]).reason).toContain("Roads or buildings");
    expect(paint(simulation, { kind: "raise" }, [4, 0], [6, 0]).valid).toBe(false);
    const aroundRoad = paint(simulation, { kind: "lake" }, [4, -2], [6, 2]);
    expect(aroundRoad.valid).toBe(true);
    expect(aroundRoad.summary).toContain("left as they are");
    expect(simulation.land.isWater(5, 0)).toBe(false);
    expect(simulation.land.isWater(5, 2)).toBe(true);
    simulation.undo();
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

function zone(simulation: Simulation, toolId: string, from: [number, number], to: [number, number]) {
  const proposal = finalLandProposalFor(simulation, toolId, { x: from[0], z: from[1] }, { x: to[0], z: to[1] })!;
  if (proposal.valid) simulation.applyLandProposal(proposal);
  return proposal;
}

describe("zoning builds right away", () => {
  function streets(): Simulation {
    const simulation = simulationWithRoads(new RoadNetwork());
    for (const [from, to] of [[[0, 0], [16, 0]], [[0, 8], [16, 8]], [[0, 0], [0, 8]], [[16, 0], [16, 20]], [[0, 20], [16, 20]]] as Array<[[number, number], [number, number]]>) {
      const built = road(simulation, from, to);
      expect(built.reason).toBeNull();
      simulation.applyRoadChanges(built.changes, "Street");
    }
    return simulation;
  }

  it("puts up homes, shops and industry beside roads the moment the zone is marked", () => {
    const simulation = streets();
    const homes = zone(simulation, "zone-homes", [1, 1], [15, 3]);
    expect(homes.valid).toBe(true);
    expect(homes.buildings!.length).toBeGreaterThan(3);
    expect(homes.summary).toMatch(/builds \d+ home buildings/);
    const shops = zone(simulation, "zone-shops", [1, 5], [7, 7]);
    const industry = zone(simulation, "zone-industry", [1, 21], [15, 23]);
    const all = [...simulation.buildings.all()];
    expect(all.length).toBe(homes.buildings!.length + shops.buildings!.length + industry.buildings!.length);
    expect(all.some((building) => ["house", "townhouses"].includes(building.typeId))).toBe(true);
    expect(all.some((building) => ["corner-shops"].includes(building.typeId))).toBe(true);
    expect(all.some((building) => ["workshop", "warehouse"].includes(building.typeId))).toBe(true);
    for (const building of all) expect(simulation.land.zoneAt(building.x, building.z)).toBeDefined();
  });

  it("fills a zone with a mix of that zone's buildings, not one type", () => {
    const simulation = streets();
    const homes = zone(simulation, "zone-homes", [1, 1], [15, 7]);
    const homeTypes = new Set(homes.buildings!.map((building) => building.typeId));
    expect(homeTypes.size).toBeGreaterThanOrEqual(4);
    const industry = zone(simulation, "zone-industry", [1, 9], [15, 19]);
    const industryTypes = new Set(industry.buildings!.map((building) => building.typeId));
    expect(industryTypes.size).toBeGreaterThanOrEqual(4);
    for (const building of homes.buildings!) expect(["house", "townhouses", "villa", "apartment-building", "apartment-tower", "residential-skyscraper", "gated-compound"]).toContain(building.typeId);
  });

  it("does not add buildings by itself as time passes", () => {
    const simulation = streets();
    for (const [typeId, anchor] of UTILITIES_LAYOUT) expect(placeFinished(simulation, typeId, anchor)).not.toBeNull();
    zone(simulation, "zone-homes", [1, 1], [15, 3]);
    const before = [...simulation.buildings.all()].length;
    for (let hour = 0; hour < 72; hour++) {
      simulation.world.elapsedGameMinutes += 60;
      simulation.refreshLife(1);
    }
    expect([...simulation.buildings.all()].length).toBe(before);
  });

  it("one undo removes the zone and its buildings together", () => {
    const simulation = streets();
    zone(simulation, "zone-homes", [1, 1], [15, 3]);
    simulation.undo();
    expect([...simulation.buildings.all()].length).toBe(0);
    expect(simulation.land.zoneAt(5, 1)).toBeUndefined();
  });

  it("marking already-zoned empty land beside a new road fills it", () => {
    const simulation = simulationWithRoads(new RoadNetwork());
    expect(zone(simulation, "zone-homes", [1, 1], [8, 2]).buildings!.length).toBe(0);
    const built = road(simulation, [0, 0], [10, 0]);
    simulation.applyRoadChanges(built.changes, "Street");
    const again = zone(simulation, "zone-homes", [1, 1], [8, 2]);
    expect(again.valid).toBe(true);
    expect(again.buildings!.length).toBeGreaterThan(0);
  });
});

describe("sea and brush painting", () => {
  it("paints sea with a beach along its shore", () => {
    const simulation = simulationWithRoads(new RoadNetwork());
    const sea = paint(simulation, { kind: "sea" }, [0, 40], [20, 60]);
    expect(sea.valid).toBe(true);
    expect(simulation.land.isWater(10, 50)).toBe(true);
    expect(simulation.land.get(10, 50)?.sea).toBe(true);
    expect(simulation.land.surfaceAt(10, 39)).toBe("beach");
    expect(simulation.land.surfaceAt(21, 50)).toBe("beach");
    expect(simulation.land.surfaceAt(10, 30)).toBe("grass");
    expect(sea.summary).toContain("beach tiles");
  });

  it("can shape land far from the city centre", () => {
    const simulation = simulationWithRoads(new RoadNetwork());
    expect(paint(simulation, { kind: "lake" }, [300, 300], [310, 310]).valid).toBe(true);
    expect(paint(simulation, { kind: "sea" }, [-500, 200], [-480, 220]).valid).toBe(true);
    const tooFar = paint(simulation, { kind: "lake" }, [600, 600], [610, 610]);
    expect(tooFar.valid).toBe(false);
    expect(tooFar.reason).toContain("edge of the map");
  });

  it("a brush stroke paints a round trail the width of the brush", () => {
    const stroke = new BrushStroke(5);
    stroke.extendTo({ x: 0, z: 0 });
    stroke.extendTo({ x: 10, z: 0 });
    const has = (x: number, z: number) => stroke.tiles.some((tile) => tile.x === x && tile.z === z);
    expect(has(5, 0)).toBe(true);
    expect(has(5, 2)).toBe(true);
    expect(has(5, -2)).toBe(true);
    expect(has(5, 3)).toBe(false);
    expect(has(-2, 2)).toBe(false);
    const small = new BrushStroke(1);
    small.extendTo({ x: 0, z: 0 });
    small.extendTo({ x: 3, z: 0 });
    expect(small.tiles.length).toBe(4);
  });
});
