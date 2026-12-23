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
}

const ZONE_BUILDINGS: Record<ZoneKind, GrowthChoice[]> = {
  homes: [
    { typeId: "house", weight: 4 },
    { typeId: "townhouses", weight: 3 },
    { typeId: "villa", weight: 1 },
    { typeId: "apartment-building", weight: 2.2 },
    { typeId: "apartment-tower", weight: 1.4 },
    { typeId: "residential-skyscraper", weight: 0.7 },
    { typeId: "gated-compound", weight: 0.15 },
  ],
  shops: [
    { typeId: "corner-shops", weight: 3 },
    { typeId: "cafe", weight: 2 },
    { typeId: "bakery", weight: 1.6 },
    { typeId: "restaurant", weight: 1.6 },
    { typeId: "bank", weight: 0.9 },
    { typeId: "supermarket", weight: 1.3 },
    { typeId: "office-block", weight: 1.5 },
    { typeId: "office-skyscraper", weight: 0.6 },
    { typeId: "tech-park", weight: 0.5 },
    { typeId: "shopping-mall", weight: 0.3 },
  ],
  industry: [
    { typeId: "workshop", weight: 3 },
    { typeId: "warehouse", weight: 2.5 },
    { typeId: "recycling-centre", weight: 1 },
    { typeId: "factory", weight: 1.6 },
    { typeId: "logistics-depot", weight: 1.3 },
    { typeId: "food-processing", weight: 0.9 },
    { typeId: "chemical-plant", weight: 0.5 },
    { typeId: "steel-mill", weight: 0.4 },
    { typeId: "car-plant", weight: 0.3 },
  ],
};

export function zoneBuildingTypes(zone: ZoneKind): string[] {
  return ZONE_BUILDINGS[zone].map((choice) => choice.typeId);
}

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

function typesByNeed(zone: ZoneKind, used: ReadonlyMap<string, number>, tile: { x: number; z: number }, seed: number): string[] {
  return ZONE_BUILDINGS[zone]
    .map((choice, index) => ({ typeId: choice.typeId, score: ((used.get(choice.typeId) ?? 0) + 1) / choice.weight + hashToUnit(seed + 919 + index, tile.x, tile.z) * 0.6 }))
    .sort((a, b) => a.score - b.score)
    .map((choice) => choice.typeId);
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

export function planZoneBuildings(world: ZoneFillWorld, zone: ZoneKind, tiles: ReadonlyArray<{ x: number; z: number }>, firstId: number, elapsedMinutes: number, seed: number): Building[] {
  const buildings = new PlannedBuildings(world.buildings);
  const planningWorld: ZoneFillWorld = { ...world, buildings };
  const ordered = [...tiles].sort((a, b) => a.z - b.z || a.x - b.x);
  const used = new Map<string, number>();
  let nextId = firstId;
  for (const tile of ordered) {
    if (buildings.list().length >= MOST_BUILDINGS_PER_ZONING) break;
    if (buildings.atTile(tile.x, tile.z) || world.zoneAt(tile.x, tile.z) !== zone) continue;
    const building = buildAt(planningWorld, zone, tile, typesByNeed(zone, used, tile, seed), nextId, elapsedMinutes, hashToUnit(seed + 917, tile.x, tile.z));
    if (!building) continue;
    buildings.add(building);
    used.set(building.typeId, (used.get(building.typeId) ?? 0) + 1);
    nextId++;
  }
  return buildings.list();
}

function buildAt(world: ZoneFillWorld, zone: ZoneKind, tile: { x: number; z: number }, typeIds: string[], id: number, elapsedMinutes: number, roll: number): Building | null {
  for (const typeId of typeIds) {
    const proposal = proposeBuilding(world, { typeId, anchor: tile, facing: null, existing: null, newId: id, elapsedMinutes, variant: Math.floor(roll * 997) });
    if (!proposal.valid) continue;
    const building: Building = { ...proposal.building, grown: true };
    if (!footprintTiles(building).every((covered) => world.zoneAt(covered.x, covered.z) === zone)) continue;
    if (!reachesRoad(world.roads, building)) continue;
    return building;
  }
  return null;
}
