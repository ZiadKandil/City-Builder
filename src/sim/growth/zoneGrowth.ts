import { proposeBuilding, reachesRoad, type PlacementWorld } from "../buildings/buildingPlacement";
import { definitionOf, footprintTiles, type Building } from "../buildings/buildingTypes";
import type { BuildingView } from "../buildings/buildingSet";
import { hashToUnit } from "../random";
import type { CityStatistics } from "../worldState";
import type { ZoneKind } from "../land/landTypes";

export interface ZoneDemand {
  homes: number;
  shops: number;
  industry: number;
}

export interface ZoneFillWorld extends PlacementWorld {
  zoneAt: (x: number, z: number) => ZoneKind | undefined;
}

interface GrowthChoice {
  typeId: string;
  weight: number;
  minimumPopulation: number;
}

const ZONE_BUILDINGS: Record<ZoneKind, GrowthChoice[]> = {
  homes: [
    { typeId: "house", weight: 5, minimumPopulation: 0 },
    { typeId: "townhouses", weight: 3, minimumPopulation: 0 },
    { typeId: "apartment-building", weight: 2, minimumPopulation: 300 },
    { typeId: "apartment-tower", weight: 1, minimumPopulation: 2500 },
    { typeId: "residential-skyscraper", weight: 0.4, minimumPopulation: 9000 },
  ],
  shops: [
    { typeId: "corner-shops", weight: 5, minimumPopulation: 0 },
    { typeId: "supermarket", weight: 1.5, minimumPopulation: 400 },
    { typeId: "office-block", weight: 1.5, minimumPopulation: 1200 },
    { typeId: "bank", weight: 0.4, minimumPopulation: 2500 },
    { typeId: "office-skyscraper", weight: 0.3, minimumPopulation: 12000 },
  ],
  industry: [
    { typeId: "workshop", weight: 4, minimumPopulation: 0 },
    { typeId: "warehouse", weight: 3, minimumPopulation: 0 },
    { typeId: "factory", weight: 1.5, minimumPopulation: 600 },
    { typeId: "logistics-depot", weight: 1, minimumPopulation: 1500 },
    { typeId: "food-processing", weight: 0.6, minimumPopulation: 3000 },
  ],
};

const NEWCOMERS_BASE = 80;
const NEWCOMER_SHARE_OF_POPULATION = 0.04;
const SHOP_JOBS_PER_RESIDENT = 0.12;
const SHOP_TYPES = new Set(["corner-shops", "supermarket", "office-block", "bank", "office-skyscraper", "shopping-mall", "cafe", "restaurant", "bakery"]);
const MOST_BUILDINGS_PER_ZONING = 400;

export function zoneDemand(statistics: CityStatistics, buildings: Iterable<Building>, underConstruction: Iterable<Building>): ZoneDemand {
  let shopJobs = 0;
  let pendingHomes = 0;
  let pendingJobs = 0;
  for (const building of buildings) {
    const definition = definitionOf(building.typeId);
    if (SHOP_TYPES.has(building.typeId)) shopJobs += definition.jobs ?? 0;
  }
  for (const building of underConstruction) {
    const definition = definitionOf(building.typeId);
    pendingHomes += definition.residents ?? 0;
    pendingJobs += definition.jobs ?? 0;
  }
  const vacantHomes = Math.max(0, statistics.housingCapacity - statistics.population) + pendingHomes;
  const openJobs = Math.max(0, statistics.jobsTotal - statistics.jobsFilled) + pendingJobs;
  const unemployed = Math.max(0, statistics.workforce - statistics.jobsFilled);
  const homes = NEWCOMERS_BASE + statistics.population * NEWCOMER_SHARE_OF_POPULATION + openJobs * 1.6 - vacantHomes;
  const shops = statistics.population * SHOP_JOBS_PER_RESIDENT - shopJobs - pendingJobs * 0.3 + unemployed * 0.3 - openJobs * 0.1;
  const industry = unemployed * 0.7 - pendingJobs * 0.7 - openJobs * 0.4 + (statistics.population > 0 ? 20 : 0);
  return { homes: clampDemand(homes / 200), shops: clampDemand(shops / 120), industry: clampDemand(industry / 150) };
}

function clampDemand(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

function pickType(zone: ZoneKind, population: number, roll: number): string[] {
  const options = ZONE_BUILDINGS[zone].filter((choice) => population >= choice.minimumPopulation);
  const total = options.reduce((sum, choice) => sum + choice.weight, 0);
  let remaining = roll * total;
  let first = options[0];
  for (const choice of options) {
    remaining -= choice.weight;
    if (remaining <= 0) {
      first = choice;
      break;
    }
  }
  const smaller = options.filter((choice) => choice !== first).sort((a, b) => footprintArea(a.typeId) - footprintArea(b.typeId));
  return [first.typeId, ...smaller.map((choice) => choice.typeId)];
}

function footprintArea(typeId: string): number {
  const footprint = definitionOf(typeId).footprintTiles ?? { width: 1, depth: 1 };
  return footprint.width * footprint.depth;
}

class PlannedBuildings implements BuildingView {
  private readonly planned = new Map<number, Building>();
  private readonly plannedTiles = new Map<string, Building>();

  constructor(private readonly existing: BuildingView) {}

  add(building: Building): void {
    this.planned.set(building.id, building);
    for (const tile of footprintTiles(building)) this.plannedTiles.set(`${tile.x},${tile.z}`, building);
  }

  get(id: number): Building | undefined {
    return this.planned.get(id) ?? this.existing.get(id);
  }

  atTile(x: number, z: number): Building | undefined {
    return this.plannedTiles.get(`${x},${z}`) ?? this.existing.atTile(x, z);
  }

  *all(): Iterable<Building> {
    yield* this.existing.all();
    yield* this.planned.values();
  }

  list(): Building[] {
    return [...this.planned.values()];
  }
}

export function planZoneBuildings(world: ZoneFillWorld, zone: ZoneKind, tiles: ReadonlyArray<{ x: number; z: number }>, population: number, firstId: number, elapsedMinutes: number, seed: number): Building[] {
  const buildings = new PlannedBuildings(world.buildings);
  const planningWorld: ZoneFillWorld = { ...world, buildings };
  const ordered = [...tiles].sort((a, b) => a.z - b.z || a.x - b.x);
  let nextId = firstId;
  for (const tile of ordered) {
    if (buildings.list().length >= MOST_BUILDINGS_PER_ZONING) break;
    if (buildings.atTile(tile.x, tile.z) || world.zoneAt(tile.x, tile.z) !== zone) continue;
    const roll = hashToUnit(seed + 917, tile.x, tile.z);
    const building = buildAt(planningWorld, zone, tile, population, roll, nextId, elapsedMinutes);
    if (!building) continue;
    buildings.add(building);
    nextId++;
  }
  return buildings.list();
}

function buildAt(world: ZoneFillWorld, zone: ZoneKind, tile: { x: number; z: number }, population: number, roll: number, id: number, elapsedMinutes: number): Building | null {
  for (const typeId of pickType(zone, population, roll)) {
    const proposal = proposeBuilding(world, { typeId, anchor: tile, facing: null, existing: null, newId: id, elapsedMinutes, variant: Math.floor(roll * 997) });
    if (!proposal.valid) continue;
    const building: Building = { ...proposal.building, grown: true };
    if (!footprintTiles(building).every((covered) => world.zoneAt(covered.x, covered.z) === zone)) continue;
    if (!reachesRoad(world.roads, building)) continue;
    return building;
  }
  return null;
}
