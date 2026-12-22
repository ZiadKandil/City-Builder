import { proposeBuilding, reachesRoad, type PlacementWorld } from "../buildings/buildingPlacement";
import { definitionOf, footprintTiles, type Building } from "../buildings/buildingTypes";
import { hashToUnit } from "../random";
import type { CityStatistics } from "../worldState";
import type { LandTile, ZoneKind } from "../land/landTypes";

export interface ZoneDemand {
  homes: number;
  shops: number;
  industry: number;
}

export interface GrowthWorld extends PlacementWorld {
  zoneTiles: () => Iterable<LandTile>;
  zoneAt: (x: number, z: number) => ZoneKind | undefined;
  buildingAt: (x: number, z: number) => Building | undefined;
  allocateId: () => number;
  place: (building: Building) => void;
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
const MAXIMUM_GROWTH_PER_HOUR = 3;
const MAXIMUM_GROWTH_PER_CALL = 12;
const CANDIDATES_PER_BUILDING = 30;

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

export function growZones(world: GrowthWorld, demand: ZoneDemand, population: number, hours: number, elapsedMinutes: number, seed: number): Building[] {
  const budget = Math.min(MAXIMUM_GROWTH_PER_CALL, Math.max(0, hours) * MAXIMUM_GROWTH_PER_HOUR);
  if (budget <= 0) return [];
  const emptyByZone: Record<ZoneKind, Array<{ x: number; z: number }>> = { homes: [], shops: [], industry: [] };
  for (const tile of world.zoneTiles()) {
    if (!tile.zone || world.buildingAt(tile.x, tile.z)) continue;
    emptyByZone[tile.zone].push({ x: tile.x, z: tile.z });
  }
  const grown: Building[] = [];
  const zones = (["homes", "shops", "industry"] as ZoneKind[]).filter((zone) => demand[zone] > 0.05 && emptyByZone[zone].length > 0).sort((a, b) => demand[b] - demand[a]);
  let attempt = 0;
  for (const zone of zones) {
    const share = Math.max(1, Math.round(budget * demand[zone] / Math.max(0.01, zones.reduce((sum, other) => sum + Math.max(0, demand[other]), 0))));
    let builtHere = 0;
    const tiles = emptyByZone[zone];
    for (let tries = 0; tries < share * CANDIDATES_PER_BUILDING && builtHere < share && grown.length < budget && tiles.length > 0; tries++) {
      attempt++;
      const index = Math.floor(hashToUnit(seed + 913, Math.floor(elapsedMinutes), attempt) * tiles.length);
      const tile = tiles[index];
      if (world.buildingAt(tile.x, tile.z)) {
        tiles.splice(index, 1);
        continue;
      }
      const building = tryGrowAt(world, zone, tile, population, hashToUnit(seed + 917, tile.x, tile.z + attempt), elapsedMinutes);
      if (!building) continue;
      world.place(building);
      grown.push(building);
      builtHere++;
    }
  }
  return grown;
}

function tryGrowAt(world: GrowthWorld, zone: ZoneKind, tile: { x: number; z: number }, population: number, roll: number, elapsedMinutes: number): Building | null {
  for (const typeId of pickType(zone, population, roll)) {
    const proposal = proposeBuilding(world, { typeId, anchor: tile, facing: null, existing: null, newId: world.allocateId(), elapsedMinutes, variant: Math.floor(roll * 997) });
    if (!proposal.valid) continue;
    const building: Building = { ...proposal.building, grown: true };
    if (!footprintTiles(building).every((covered) => world.zoneAt(covered.x, covered.z) === zone)) continue;
    if (!reachesRoad(world.roads, building)) continue;
    return building;
  }
  return null;
}
