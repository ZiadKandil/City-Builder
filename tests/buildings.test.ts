import { GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED } from "../src/sim/calendar";
import { describe, expect, it } from "vitest";

import { proposeBuilding, reachesRoad, type BuildingProposal } from "../src/sim/buildings/buildingPlacement";
import { constructionMinutes, defaultSolidRectangle, footprintTiles, rotateClockwise, solidRectangle, type Building } from "../src/sim/buildings/buildingTypes";
import { capacitySummary, MINIMUM_STAFFED_SHARE } from "../src/sim/buildings/serviceCoverage";
import { connectedRoadTiles, planPath, proposeRoad, proposeUpgrade } from "../src/sim/roads/roadEditing";
import { rectanglesOverlap, roadFootprint } from "../src/sim/roads/roadFootprint";
import { NORTH, SOUTH, WEST } from "../src/sim/roads/roadTypes";
import { Simulation } from "../src/sim/simulation";
import { createNewWorld } from "../src/sim/worldState";
import { migrateSave } from "../src/save/migrations";
import { CURRENT_SAVE_VERSION } from "../src/save/saveSchema";
import { AVENUE, STREET, STREET_PARKING } from "./support/testCity";

function newSimulation(spec = STREET): Simulation {
  const world = createNewWorld(5, "Testville", "test", "2027-01-01T00:00:00.000Z");
  world.roads = [];
  const simulation = new Simulation(world);
  buildRoad(simulation, [-6, 0], [8, 0], spec);
  return simulation;
}

function buildRoad(simulation: Simulation, from: [number, number], to: [number, number], spec = STREET) {
  const proposal = proposeRoad(simulation.roads, planPath({ x: from[0], z: from[1] }, { x: to[0], z: to[1] }), spec);
  if (proposal.valid) simulation.applyRoadChanges(proposal.changes, proposal.title);
  return proposal;
}

function propose(simulation: Simulation, typeId: string, anchor: [number, number], options: { facing?: Building["facing"] | null; existing?: Building | null } = {}): BuildingProposal {
  return proposeBuilding(simulation, {
    typeId,
    anchor: { x: anchor[0], z: anchor[1] },
    facing: options.facing ?? null,
    existing: options.existing ?? null,
    newId: simulation.allocateBuildingId(),
    elapsedMinutes: simulation.world.elapsedGameMinutes,
    variant: 0,
  });
}

function place(simulation: Simulation, typeId: string, anchor: [number, number], facing: Building["facing"] | null = null): Building {
  const proposal = propose(simulation, typeId, anchor, { facing });
  expect(proposal.reason).toBeNull();
  simulation.applyBuildingChanges(new Map([[proposal.building.id, proposal.building]]), typeId);
  return proposal.building;
}

function finishConstruction(simulation: Simulation): void {
  simulation.world.elapsedGameMinutes += 24 * 60;
  simulation.refreshInfrastructureStatistics();
}

describe("placing buildings", () => {
  it("turns the entrance toward the road automatically", () => {
    const simulation = newSimulation();
    const south = propose(simulation, "apartment-building", [0, 1]);
    expect(south.valid).toBe(true);
    expect(south.building.facing).toBe(NORTH);
    expect(footprintTiles(south.building).every((tile) => tile.z >= 1)).toBe(true);
    const north = propose(simulation, "apartment-building", [0, -2]);
    expect(north.building.facing).toBe(SOUTH);
    expect(north.costUsd).toBe(85_000);
  });

  it("refuses roads, the highway and other buildings but allows places without a road", () => {
    const simulation = newSimulation();
    expect(propose(simulation, "apartment-building", [0, 0]).reason).toMatch(/road is in the way/);
    const remote = propose(simulation, "apartment-building", [0, 8]);
    expect(remote.valid).toBe(true);
    expect(remote.warning).toMatch(/No road/);
    expect(propose(simulation, "park", [0, -14]).reason).toMatch(/highway/);
    place(simulation, "apartment-building", [0, 1]);
    const overlapping = propose(simulation, "office-block", [1, 1]);
    expect(overlapping.valid).toBe(false);
    expect(overlapping.blockingBuildings).toHaveLength(1);
  });

  it("allows an entrance turned away from the road but warns about it", () => {
    const simulation = newSimulation();
    const turned = propose(simulation, "apartment-building", [0, 1], { facing: SOUTH });
    expect(turned.valid).toBe(true);
    expect(turned.warning).toMatch(/No road/);
    expect(propose(simulation, "apartment-building", [0, 1]).warning).toBeNull();
  });

  it("keeps a front yard clear of a wide avenue", () => {
    const simulation = newSimulation();
    buildRoad(simulation, [-6, 10], [8, 10], AVENUE);
    const facingAvenue = propose(simulation, "apartment-building", [0, 11]);
    expect(facingAvenue.valid).toBe(true);
    expect(facingAvenue.building.fit).toBeUndefined();
    const sideOn = propose(simulation, "apartment-building", [0, 11], { facing: WEST });
    expect(sideOn.valid).toBe(true);
    expect(sideOn.building.fit).toBeDefined();
    expect(sideOn.building.fit!.minZ).toBeGreaterThan(defaultSolidRectangle(sideOn.building).minZ);
  });
});

describe("roads next to buildings", () => {
  it("squeezes a building beside a widened street instead of refusing it", () => {
    for (const spec of [STREET, STREET_PARKING, AVENUE]) {
      const simulation = newSimulation(spec);
      for (let widening = 0; widening < 2; widening++) {
        const widen = proposeUpgrade(simulation.roads, connectedRoadTiles(simulation.roads, simulation.roads.get(0, 0)!), "widen");
        expect(widen.valid).toBe(true);
        simulation.applyRoadChanges(widen.changes, "widen");
      }
      for (const typeId of ["apartment-building", "villa", "school"]) {
        for (const anchor of [[1, 2], [1, -2]] as Array<[number, number]>) {
          const proposal = propose(simulation, typeId, anchor);
          expect(proposal.valid, `${spec.kind} ${typeId} ${anchor}`).toBe(true);
          const fit = solidRectangle(proposal.building);
          const original = defaultSolidRectangle(proposal.building);
          expect(fit.maxX - fit.minX).toBeGreaterThan((original.maxX - original.minX) * 0.5);
          expect(fit.maxZ - fit.minZ).toBeGreaterThan((original.maxZ - original.minZ) * 0.5);
          const footprints = [...simulation.roads.all()].flatMap((road) => roadFootprint(simulation.roads, road));
          expect(footprints.some((rectangle) => rectanglesOverlap(rectangle, fit))).toBe(false);
        }
      }
    }
  });

  it("lets a building one row back use a road widened up to its front", () => {
    const simulation = newSimulation(STREET_PARKING);
    for (let widening = 0; widening < 4; widening++) {
      const widen = proposeUpgrade(simulation.roads, connectedRoadTiles(simulation.roads, simulation.roads.get(0, 0)!), "widen");
      simulation.applyRoadChanges(widen.changes, "widen");
    }
    const proposal = propose(simulation, "apartment-building", [1, 2], { facing: NORTH });
    expect(proposal.valid).toBe(true);
    expect(proposal.warning).toBeNull();
    expect(reachesRoad(simulation.roads, proposal.building)).toBe(true);
  });

  it("keeps shops facing a road however far it is widened, paving the gap", () => {
    const simulation = newSimulation(AVENUE);
    let paved = 0;
    for (let widening = 0; widening <= 6; widening++) {
      if (widening > 0) simulation.applyRoadChanges(proposeUpgrade(simulation.roads, connectedRoadTiles(simulation.roads, simulation.roads.get(0, 0)!), "widen").changes, "widen");
      for (const [anchor, facing] of [[[1, 1], NORTH], [[1, -1], SOUTH]] as Array<[[number, number], Building["facing"]]>) {
        const proposal = propose(simulation, "restaurant", anchor);
        expect(proposal.valid, `widening ${widening} at ${anchor}`).toBe(true);
        expect(proposal.building.facing, `widening ${widening} at ${anchor}`).toBe(facing);
        expect(proposal.warning).toBeNull();
        expect(reachesRoad(simulation.roads, proposal.building)).toBe(true);
        if (proposal.building.forecourt) paved++;
      }
    }
    expect(paved).toBeGreaterThan(0);
  });

  it("refuses roads through buildings and widening into them", () => {
    const simulation = newSimulation();
    const home = place(simulation, "apartment-building", [0, 1]);
    const through = proposeRoad(simulation.roads, planPath({ x: -4, z: 2 }, { x: 4, z: 2 }), STREET);
    expect(through.valid).toBe(false);
    expect(through.blockingBuildingIds).toContain(home.id);
    expect(through.reason).toMatch(/Remove or move/);
    const roadTile = simulation.roads.get(0, 0)!;
    const segment = connectedRoadTiles(simulation.roads, roadTile);
    let widened = proposeUpgrade(simulation.roads, segment, "widen");
    expect(widened.valid).toBe(true);
    simulation.applyRoadChanges(widened.changes, "widen");
    widened = proposeUpgrade(simulation.roads, segment, "widen");
    expect(widened.valid).toBe(true);
    expect(widened.title).toContain("north");
    simulation.applyRoadChanges(widened.changes, "widen");
    widened = proposeUpgrade(simulation.roads, segment, "widen");
    expect(widened.valid).toBe(true);
    expect(widened.title).toContain("north");
    simulation.applyRoadChanges(widened.changes, "widen");
    widened = proposeUpgrade(simulation.roads, segment, "widen");
    expect(widened.valid).toBe(false);
    expect(widened.blockingBuildingIds).toContain(home.id);
  });
});

describe("construction, moving and undo", () => {
  it("counts homes and jobs only once construction is finished", () => {
    const simulation = newSimulation();
    const home = place(simulation, "apartment-building", [0, 1]);
    expect(simulation.world.statistics.housingCapacity).toBe(0);
    expect(simulation.world.statistics.monthlyUpkeepUsd).toBeGreaterThan(400);
    const finished: number[] = [];
    simulation.onEvent((event) => {
      if (event.type === "building-complete") finished.push(event.building.id);
    });
    simulation.setSpeed(4);
    const stepsToFinish = Math.ceil(constructionMinutes(home.typeId) / (0.1 * GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED * 4)) + 5;
    for (let step = 0; step < stepsToFinish; step++) simulation.step(0.1);
    expect(finished).toEqual([home.id]);
    expect(simulation.world.statistics.housingCapacity).toBe(120);
  });

  it("moves and rotates for free, keeping progress, and undo puts it back", () => {
    const simulation = newSimulation();
    const home = place(simulation, "apartment-building", [0, 1]);
    simulation.world.elapsedGameMinutes += 60;
    const moved = propose(simulation, home.typeId, [4, -2], { existing: home });
    expect(moved.valid).toBe(true);
    expect(moved.costUsd).toBe(0);
    expect(moved.building.constructionStartMinutes).toBe(home.constructionStartMinutes);
    simulation.applyBuildingChanges(new Map([[home.id, moved.building]]), "Move");
    expect(simulation.buildings.atTile(0, 1)).toBeUndefined();
    expect(simulation.buildings.get(home.id)!.facing).toBe(SOUTH);
    simulation.undo();
    expect(simulation.buildings.get(home.id)!.x).toBe(home.x);
    expect(simulation.buildings.atTile(0, 1)?.id).toBe(home.id);
    expect(rotateClockwise(NORTH)).not.toBe(NORTH);
  });

  it("removes and restores a building with undo", () => {
    const simulation = newSimulation();
    const home = place(simulation, "apartment-building", [0, 1]);
    simulation.applyBuildingChanges(new Map([[home.id, null]]), "Remove");
    expect(simulation.buildings.size).toBe(0);
    expect(simulation.world.buildings).toHaveLength(0);
    simulation.undo();
    expect(simulation.buildings.size).toBe(1);
  });
});

describe("service capacity", () => {
  it("measures how many residents a service can handle, wherever it is", () => {
    const simulation = newSimulation();
    buildRoad(simulation, [20, -6], [40, -6]);
    const police = place(simulation, "police-station", [30, -5]);
    finishConstruction(simulation);
    const summary = capacitySummary(police, simulation.buildings.all(), simulation.world.elapsedGameMinutes, 1000)!;
    expect(summary.kind).toBe("police");
    expect(summary.handlesResidents).toBe(Math.round(summary.fullyStaffedResidents * MINIMUM_STAFFED_SHARE));
    expect(summary.capacityPercent).toBe(Math.round((summary.handlesResidents / 1000) * 100));
    expect(simulation.world.statistics.services.police.capacity).toBe(summary.handlesResidents);
    expect(simulation.world.statistics.jobsTotal).toBe(50);
  });
});

describe("building saves", () => {
  it("adds an empty building list to older saves", () => {
    const upgraded = migrateSave({ version: 5, world: { roads: [] } }) as unknown as { version: number; world: { buildings: unknown[] } };
    expect(upgraded.version).toBe(CURRENT_SAVE_VERSION);
    expect(upgraded.world.buildings).toEqual([]);
  });
});
