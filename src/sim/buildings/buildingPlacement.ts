import { isHighwayRow } from "../highway/highwayLayout";
import { cityGatePillarRectangles } from "../roads/cityGateLayout";
import { rectanglesOverlap, roadFootprint, type Rectangle } from "../roads/roadFootprint";
import type { RoadView } from "../roads/roadLayout";
import { DIRECTIONS, reachInTiles, ROAD_KIND_RANK, SOUTH, tileKey, type Direction, type RoadTile } from "../roads/roadTypes";
import { METRES_PER_TILE } from "../units";
import type { BuildingView } from "./buildingSet";
import { definitionOf, footprintTiles, frontTiles, lotRectangle, originForAnchor, solidRectangle, type Building } from "./buildingTypes";

export interface PlacementWorld {
  roads: RoadView;
  buildings: BuildingView;
}

export interface BuildingProposal {
  building: Building;
  previous: Building | null;
  valid: boolean;
  reason: string | null;
  warning: string | null;
  blockingBuildings: Building[];
  blockingRoads: RoadTile[];
  costUsd: number;
  upkeepMonthlyUsd: number;
}

interface PlacementProblem {
  reason: string;
  blockingBuildings: Building[];
  blockingRoads: RoadTile[];
}

export function roadAccessScore(world: PlacementWorld, candidate: Building): number {
  let score = 0;
  for (const tile of frontTiles(candidate)) {
    const road = world.roads.get(tile.x, tile.z);
    if (road) score += 1 + ROAD_KIND_RANK[road.kind];
  }
  return score;
}

function roadTilesNear(world: PlacementWorld, lot: Rectangle): RoadTile[] {
  const reach = reachInTiles(world.roads.widestCorridorHalf?.() ?? METRES_PER_TILE);
  const minX = Math.floor(lot.minX / METRES_PER_TILE) - reach;
  const maxX = Math.ceil(lot.maxX / METRES_PER_TILE) + reach;
  const minZ = Math.floor(lot.minZ / METRES_PER_TILE) - reach;
  const maxZ = Math.ceil(lot.maxZ / METRES_PER_TILE) + reach;
  const tiles: RoadTile[] = [];
  for (let z = minZ; z <= maxZ; z++) {
    for (let x = minX; x <= maxX; x++) {
      const tile = world.roads.get(x, z);
      if (tile) tiles.push(tile);
    }
  }
  return tiles;
}

export const NO_ROAD_WARNING = "No road at the entrance yet. Nobody can use it until a road reaches its front.";

export function placementProblem(world: PlacementWorld, candidate: Building, ignoreId: number | null): PlacementProblem | null {
  const tiles = footprintTiles(candidate);
  if (tiles.some((tile) => isHighwayRow(tile.z))) return { reason: "The highway runs here. Build beside a city road.", blockingBuildings: [], blockingRoads: [] };
  const roadsOnLot = tiles.map((tile) => world.roads.get(tile.x, tile.z)).filter((tile): tile is RoadTile => !!tile);
  if (roadsOnLot.length > 0) return { reason: "A road is in the way. Move it next to the road instead.", blockingBuildings: [], blockingRoads: roadsOnLot };
  const overlapping = new Map<number, Building>();
  for (const tile of tiles) {
    const other = world.buildings.atTile(tile.x, tile.z);
    if (other && other.id !== ignoreId) overlapping.set(other.id, other);
  }
  if (overlapping.size > 0) return { reason: "Another building is in the way.", blockingBuildings: [...overlapping.values()], blockingRoads: [] };
  const solid = solidRectangle(candidate);
  const lot = lotRectangle(candidate);
  const nearbyRoads = roadTilesNear(world, lot);
  const tooClose = nearbyRoads.filter((road) => roadFootprint(world.roads, road).some((rectangle) => rectanglesOverlap(rectangle, solid)));
  if (tooClose.length > 0) return { reason: "Too close to the road. Turn it or leave more space.", blockingBuildings: [], blockingRoads: tooClose };
  const gateBlockers = nearbyRoads.filter((road) => road.cityGate && cityGatePillarRectangles(road).some((pillar) => rectanglesOverlap(pillar, lot)));
  if (gateBlockers.length > 0) return { reason: "The City Gate stands here.", blockingBuildings: [], blockingRoads: gateBlockers };
  return null;
}

function candidateFor(typeId: string, anchor: { x: number; z: number }, facing: Direction, template: Omit<Building, "x" | "z" | "facing">): Building {
  const origin = originForAnchor(typeId, facing, anchor);
  return { ...template, typeId, facing, x: origin.x, z: origin.z };
}

export function bestFacing(world: PlacementWorld, typeId: string, anchor: { x: number; z: number }, template: Omit<Building, "x" | "z" | "facing">, ignoreId: number | null): Direction {
  let best: { facing: Direction; score: number } = { facing: SOUTH, score: -Infinity };
  for (const facing of DIRECTIONS) {
    const candidate = candidateFor(typeId, anchor, facing, template);
    const access = roadAccessScore(world, candidate);
    const score = (placementProblem(world, candidate, ignoreId) ? 0 : 1000) + access * 10 + (facing === SOUTH ? 1 : 0);
    if (score > best.score) best = { facing, score };
  }
  return best.facing;
}

export interface ProposalRequest {
  typeId: string;
  anchor: { x: number; z: number };
  facing: Direction | null;
  existing: Building | null;
  newId: number;
  elapsedMinutes: number;
  variant: number;
}

export function proposeBuilding(world: PlacementWorld, request: ProposalRequest): BuildingProposal {
  const existing = request.existing;
  const template = existing
    ? { id: existing.id, typeId: existing.typeId, constructionStartMinutes: existing.constructionStartMinutes, variant: existing.variant, occupants: existing.occupants ?? 0 }
    : { id: request.newId, typeId: request.typeId, constructionStartMinutes: request.elapsedMinutes, variant: request.variant };
  const ignoreId = existing?.id ?? null;
  const facing = request.facing ?? bestFacing(world, request.typeId, request.anchor, template, ignoreId);
  const building = candidateFor(request.typeId, request.anchor, facing, template);
  const problem = placementProblem(world, building, ignoreId);
  const definition = definitionOf(request.typeId);
  return {
    building,
    previous: existing,
    valid: !problem,
    reason: problem?.reason ?? null,
    warning: !problem && roadAccessScore(world, building) === 0 ? NO_ROAD_WARNING : null,
    blockingBuildings: problem?.blockingBuildings ?? [],
    blockingRoads: problem?.blockingRoads ?? [],
    costUsd: existing ? 0 : definition.costUsd,
    upkeepMonthlyUsd: definition.upkeepMonthlyUsd,
  };
}

export function buildingsOverlappingRectangles(buildings: BuildingView, rectangles: Rectangle[]): Building[] {
  const found = new Map<number, Building>();
  for (const rectangle of rectangles) {
    const minX = Math.floor(rectangle.minX / METRES_PER_TILE);
    const maxX = Math.floor((rectangle.maxX - 0.01) / METRES_PER_TILE);
    const minZ = Math.floor(rectangle.minZ / METRES_PER_TILE);
    const maxZ = Math.floor((rectangle.maxZ - 0.01) / METRES_PER_TILE);
    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        const building = buildings.atTile(x, z);
        if (!building || found.has(building.id)) continue;
        if (rectanglesOverlap(rectangle, solidRectangle(building))) found.set(building.id, building);
      }
    }
  }
  return [...found.values()];
}

export function buildingKeySet(buildings: Iterable<Building>): Set<string> {
  const keys = new Set<string>();
  for (const building of buildings) for (const tile of footprintTiles(building)) keys.add(tileKey(tile.x, tile.z));
  return keys;
}
