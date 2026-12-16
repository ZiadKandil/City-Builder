import { isHighwayRow } from "../highway/highwayLayout";
import { cityGatePillarRectangles } from "../roads/cityGateLayout";
import { rectanglesOverlap, roadFootprint, type Rectangle } from "../roads/roadFootprint";
import type { RoadView } from "../roads/roadLayout";
import { DIRECTIONS, EAST, NORTH, reachInTiles, ROAD_KIND_RANK, SOUTH, tileKey, type Direction, type RoadTile } from "../roads/roadTypes";
import { METRES_PER_TILE } from "../units";
import type { BuildingView } from "./buildingSet";
import { defaultSolidRectangle, definitionOf, footprintTiles, frontTiles, lotRectangle, originForAnchor, solidRectangle, type Building } from "./buildingTypes";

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

const FRONT_REACH_METRES = 2;

function frontStrip(building: Pick<Building, "typeId" | "facing" | "x" | "z">): Rectangle {
  const lot = lotRectangle(building);
  if (building.facing === NORTH) return { ...lot, minZ: lot.minZ - FRONT_REACH_METRES, maxZ: lot.minZ };
  if (building.facing === SOUTH) return { ...lot, minZ: lot.maxZ, maxZ: lot.maxZ + FRONT_REACH_METRES };
  if (building.facing === EAST) return { ...lot, minX: lot.maxX, maxX: lot.maxX + FRONT_REACH_METRES };
  return { ...lot, minX: lot.minX - FRONT_REACH_METRES, maxX: lot.minX };
}

function widenedRoadAtFront(roads: RoadView, building: Pick<Building, "typeId" | "facing" | "x" | "z">): RoadTile | null {
  const strip = frontStrip(building);
  return roadTilesNear(roads, strip).find((road) => roadFootprint(roads, road).some((rectangle) => rectanglesOverlap(rectangle, strip))) ?? null;
}

export function reachesRoad(roads: RoadView, building: Pick<Building, "typeId" | "facing" | "x" | "z">): boolean {
  return frontTiles(building).some((tile) => !!roads.get(tile.x, tile.z)) || widenedRoadAtFront(roads, building) !== null;
}

export function roadAccessScore(world: PlacementWorld, candidate: Building): number {
  let score = 0;
  for (const tile of frontTiles(candidate)) {
    const road = world.roads.get(tile.x, tile.z);
    if (road) score += 1 + ROAD_KIND_RANK[road.kind];
  }
  if (score > 0) return score;
  const reached = widenedRoadAtFront(world.roads, candidate);
  return reached ? 1 + ROAD_KIND_RANK[reached.kind] : 0;
}

function roadTilesNear(roads: RoadView, lot: Rectangle): RoadTile[] {
  const reach = reachInTiles(roads.widestCorridorHalf?.() ?? METRES_PER_TILE);
  const minX = Math.floor(lot.minX / METRES_PER_TILE) - reach;
  const maxX = Math.ceil(lot.maxX / METRES_PER_TILE) + reach;
  const minZ = Math.floor(lot.minZ / METRES_PER_TILE) - reach;
  const maxZ = Math.ceil(lot.maxZ / METRES_PER_TILE) + reach;
  const tiles: RoadTile[] = [];
  for (let z = minZ; z <= maxZ; z++) {
    for (let x = minX; x <= maxX; x++) {
      const tile = roads.get(x, z);
      if (tile) tiles.push(tile);
    }
  }
  return tiles;
}

const FIT_CLEARANCE_METRES = 0.3;
const SMALLEST_FITTED_SHARE = 0.55;
const MOST_FITTING_STEPS = 16;

interface FitResult {
  fit: Rectangle | undefined;
  tooClose: RoadTile[];
}

function trimAwayFrom(solid: Rectangle, obstacle: Rectangle): Rectangle {
  const options: Rectangle[] = [
    { ...solid, minX: obstacle.maxX + FIT_CLEARANCE_METRES },
    { ...solid, maxX: obstacle.minX - FIT_CLEARANCE_METRES },
    { ...solid, minZ: obstacle.maxZ + FIT_CLEARANCE_METRES },
    { ...solid, maxZ: obstacle.minZ - FIT_CLEARANCE_METRES },
  ];
  const area = (rectangle: Rectangle) => Math.max(0, rectangle.maxX - rectangle.minX) * Math.max(0, rectangle.maxZ - rectangle.minZ);
  return options.reduce((best, option) => (area(option) > area(best) ? option : best));
}

function fitBesideRoads(world: PlacementWorld, candidate: Building, nearbyRoads: RoadTile[]): FitResult {
  const original = defaultSolidRectangle(candidate);
  const obstacles = nearbyRoads.flatMap((road) => roadFootprint(world.roads, road).map((rectangle) => ({ road, rectangle })));
  const touching = obstacles.filter((obstacle) => rectanglesOverlap(obstacle.rectangle, original));
  if (touching.length === 0) return { fit: undefined, tooClose: [] };
  let solid = original;
  for (let step = 0; step < MOST_FITTING_STEPS; step++) {
    const obstacle = obstacles.find((entry) => rectanglesOverlap(entry.rectangle, solid));
    if (!obstacle) break;
    solid = trimAwayFrom(solid, obstacle.rectangle);
  }
  const width = solid.maxX - solid.minX;
  const depth = solid.maxZ - solid.minZ;
  const stillTouching = obstacles.some((entry) => rectanglesOverlap(entry.rectangle, solid));
  const tooSmall = width < (original.maxX - original.minX) * SMALLEST_FITTED_SHARE || depth < (original.maxZ - original.minZ) * SMALLEST_FITTED_SHARE;
  if (stillTouching || tooSmall) return { fit: undefined, tooClose: [...new Set(touching.map((entry) => entry.road))] };
  return { fit: solid, tooClose: [] };
}

export const NO_ROAD_WARNING = "No road at the entrance yet. Nobody can use it until a road reaches its front.";

export function placementProblem(world: PlacementWorld, candidate: Building, ignoreId: number | null): PlacementProblem | null {
  return assessPlacement(world, candidate, ignoreId).problem;
}

interface PlacementAssessment {
  problem: PlacementProblem | null;
  fit: Rectangle | undefined;
}

function refused(problem: PlacementProblem): PlacementAssessment {
  return { problem, fit: undefined };
}

function assessPlacement(world: PlacementWorld, candidate: Building, ignoreId: number | null): PlacementAssessment {
  const tiles = footprintTiles(candidate);
  if (tiles.some((tile) => isHighwayRow(tile.z))) return refused({ reason: "The highway runs here. Build beside a city road.", blockingBuildings: [], blockingRoads: [] });
  const roadsOnLot = tiles.map((tile) => world.roads.get(tile.x, tile.z)).filter((tile): tile is RoadTile => !!tile);
  if (roadsOnLot.length > 0) return refused({ reason: "A road is in the way. Move it next to the road instead.", blockingBuildings: [], blockingRoads: roadsOnLot });
  const overlapping = new Map<number, Building>();
  for (const tile of tiles) {
    const other = world.buildings.atTile(tile.x, tile.z);
    if (other && other.id !== ignoreId) overlapping.set(other.id, other);
  }
  if (overlapping.size > 0) return refused({ reason: "Another building is in the way.", blockingBuildings: [...overlapping.values()], blockingRoads: [] });
  const lot = lotRectangle(candidate);
  const nearbyRoads = roadTilesNear(world.roads, lot);
  const fitted = fitBesideRoads(world, candidate, nearbyRoads);
  if (fitted.tooClose.length > 0) return refused({ reason: "Too close to the road. Turn it or leave more space.", blockingBuildings: [], blockingRoads: fitted.tooClose });
  const gateBlockers = nearbyRoads.filter((road) => road.cityGate && cityGatePillarRectangles(road).some((pillar) => rectanglesOverlap(pillar, lot)));
  if (gateBlockers.length > 0) return refused({ reason: "The City Gate stands here.", blockingBuildings: [], blockingRoads: gateBlockers });
  return { problem: null, fit: fitted.fit };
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
  const assessment = assessPlacement(world, building, ignoreId);
  const problem = assessment.problem;
  if (assessment.fit) building.fit = assessment.fit;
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
