import { Simulation } from "../../src/sim/simulation";
import { createNewWorld } from "../../src/sim/worldState";
import { proposeBuilding } from "../../src/sim/buildings/buildingPlacement";
import { definitionOf } from "../../src/sim/buildings/buildingTypes";
import { gridCity } from "./testCity";
import type { RoadNetwork } from "../../src/sim/roads/roadNetwork";

export const LONG_AGO_MINUTES = -100000;

export function simulationWithRoads(network: RoadNetwork, seed = 42): Simulation {
  const world = createNewWorld(seed, "Testville", "city-test", "2026-12-15T00:00:00.000Z");
  world.roads = network.serialise();
  return new Simulation(world);
}

export function placeFinished(simulation: Simulation, typeId: string, anchor: [number, number]): number | null {
  const proposal = proposeBuilding(simulation, {
    typeId,
    anchor: { x: anchor[0], z: anchor[1] },
    facing: null,
    existing: null,
    newId: simulation.allocateBuildingId(),
    elapsedMinutes: LONG_AGO_MINUTES,
    variant: 1,
  });
  if (!proposal.valid) return null;
  simulation.applyBuildingChanges(new Map([[proposal.building.id, proposal.building]]), definitionOf(typeId).name);
  return proposal.building.id;
}

export const UTILITIES_LAYOUT: Array<[string, [number, number]]> = [
  ["pumping-station", [0, -2]],
  ["solar-farm", [6, -2]],
];

export function addUtilities(simulation: Simulation): number {
  return UTILITIES_LAYOUT.filter(([typeId, anchor]) => placeFinished(simulation, typeId, anchor) !== null).length;
}

export const LIVED_IN_LAYOUT: Array<[string, [number, number]]> = [
  ["apartment-building", [2, 1]],
  ["apartment-building", [5, 1]],
  ["apartment-tower", [2, 6]],
  ["office-block", [10, 1]],
  ["supermarket", [13, 1]],
  ["police-station", [10, 6]],
  ["fire-station", [13, 6]],
  ["school", [19, 2]],
  ["hospital", [22, 2]],
  ["cafe", [1, 4]],
  ["cinema", [25, 0]],
  ["factory", [6, 4]],
  ["apartment-building", [2, 14]],
  ["apartment-building", [5, 14]],
];

export function livedInCity(seed = 42): { simulation: Simulation; placed: number } {
  const simulation = simulationWithRoads(gridCity(3, 8), seed);
  let placed = addUtilities(simulation);
  for (const [typeId, anchor] of LIVED_IN_LAYOUT) if (placeFinished(simulation, typeId, anchor) !== null) placed++;
  return { simulation, placed };
}
