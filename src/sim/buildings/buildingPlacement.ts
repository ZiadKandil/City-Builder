import { landProblemFor, type LandView } from "../land/landTypes";
import { isHighwayRow } from "../highway/highwayLayout";
import { cityGatePillarRectangles } from "../roads/cityGateLayout";
import { rectanglesOverlap, roadFootprint, type Rectangle } from "../roads/roadFootprint";
import type { RoadView } from "../roads/roadLayout";
import { DIRECTION_STEP, DIRECTIONS, EAST, NORTH, reachInTiles, ROAD_KIND_RANK, SOUTH, tileKey, WEST, type Direction, type RoadTile } from "../roads/roadTypes";
import { METRES_PER_TILE } from "../units";
import type { BuildingView } from "./buildingSet";
import type { RailView } from "../rail/railNetwork";
import { defaultSolidRectangle, definitionOf, footprintTiles, frontTiles, lotRectangle, originForAnchor, solidRectangle, type Building } from "./buildingTypes";

export interface PlacementWorld {
  roads: RoadView;
  buildings: BuildingView;
  rails?: RailView;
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

const FRONT_REACH_METRES = 12;
const SMALLEST_FORECOURT_METRES = 0.5;
const FURTHEST_SHIFT_TILES = 2;

function frontStrip(building: Pick<Building, "typeId" | "facing" | "x" | "z">): Rectangle {
  const lot = lotRectangle(building);
  if (building.facing === NORTH) return { ...lot, minZ: lot.minZ - FRONT_REACH_METRES, maxZ: lot.minZ };
  if (building.facing === SOUTH) return { ...lot, minZ: lot.maxZ, maxZ: lot.maxZ + FRONT_REACH_METRES };
  if (building.facing === EAST) return { ...lot, minX: lot.maxX, maxX: lot.maxX + FRONT_REACH_METRES };
  return { ...lot, minX: lot.minX - FRONT_REACH_METRES, maxX: lot.minX };
}

const FRONT_TOLERANCE_METRES = 4.5;
const SMALLEST_FRONT_SHARE = 0.45;

function lateralSpan(rectangle: Rectangle, building: Pick<Building, "typeId" | "facing" | "x" | "z">): [number, number] {
  const lot = lotRectangle(building);
  const alongX = building.facing === NORTH || building.facing === SOUTH;
  return alongX ? [Math.max(rectangle.minX, lot.minX), Math.min(rectangle.maxX, lot.maxX)] : [Math.max(rectangle.minZ, lot.minZ), Math.min(rectangle.maxZ, lot.maxZ)];
}

function lateralOverlap(rectangle: Rectangle, building: Pick<Building, "typeId" | "facing" | "x" | "z">): number {
  const [start, end] = lateralSpan(rectangle, building);
  return Math.max(0, end - start);
}

function coveredLateralLength(rectangles: Rectangle[], building: Pick<Building, "typeId" | "facing" | "x" | "z">): number {
  const spans = rectangles.map((rectangle) => lateralSpan(rectangle, building)).filter(([start, end]) => end > start).sort((first, second) => first[0] - second[0]);
  let total = 0;
  let reached = -Infinity;
  for (const [start, end] of spans) {
    if (end <= reached) continue;
    total += end - Math.max(start, reached);
    reached = end;
  }
  return total;
}

function frontWidth(building: Pick<Building, "typeId" | "facing" | "x" | "z">): number {
  const lot = lotRectangle(building);
  return building.facing === NORTH || building.facing === SOUTH ? lot.maxX - lot.minX : lot.maxZ - lot.minZ;
}

function liesInFront(rectangle: Rectangle, building: Pick<Building, "typeId" | "facing" | "x" | "z">): boolean {
  const lot = lotRectangle(building);
  if (lateralOverlap(rectangle, building) <= 0) return false;
  if (building.facing === NORTH) return rectangle.maxZ <= lot.minZ + FRONT_TOLERANCE_METRES;
  if (building.facing === SOUTH) return rectangle.minZ >= lot.maxZ - FRONT_TOLERANCE_METRES;
  if (building.facing === EAST) return rectangle.minX >= lot.maxX - FRONT_TOLERANCE_METRES;
  return rectangle.maxX <= lot.minX + FRONT_TOLERANCE_METRES;
}

function roadRectanglesAtFront(roads: RoadView, building: Pick<Building, "typeId" | "facing" | "x" | "z">): Array<{ road: RoadTile; rectangle: Rectangle }> {
  const strip = frontStrip(building);
  const found = roadTilesNear(roads, strip).filter((road) => !road.ramp).flatMap((road) => roadFootprint(roads, road).filter((rectangle) => rectanglesOverlap(rectangle, strip) && liesInFront(rectangle, building)).map((rectangle) => ({ road, rectangle })));
  const covered = coveredLateralLength(found.map((entry) => entry.rectangle), building);
  return covered >= frontWidth(building) * SMALLEST_FRONT_SHARE ? found : [];
}

function widenedRoadAtFront(roads: RoadView, building: Pick<Building, "typeId" | "facing" | "x" | "z">): RoadTile | null {
  return roadRectanglesAtFront(roads, building)[0]?.road ?? null;
}

export function forecourtRectangle(roads: RoadView, building: Pick<Building, "typeId" | "facing" | "x" | "z">): Rectangle | null {
  if (frontTiles(building).some((tile) => !!accessRoadAt(roads, tile.x, tile.z))) return null;
  const lot = lotRectangle(building);
  let nearestEdge: number | null = null;
  for (const { rectangle } of roadRectanglesAtFront(roads, building)) {
    {
      const edge = building.facing === NORTH ? rectangle.maxZ : building.facing === SOUTH ? rectangle.minZ : building.facing === EAST ? rectangle.minX : rectangle.maxX;
      const closer = nearestEdge === null || (building.facing === NORTH || building.facing === WEST ? edge > nearestEdge : edge < nearestEdge);
      if (closer) nearestEdge = edge;
    }
  }
  if (nearestEdge === null) return null;
  const forecourt: Rectangle = building.facing === NORTH ? { ...lot, minZ: nearestEdge, maxZ: lot.minZ }
    : building.facing === SOUTH ? { ...lot, minZ: lot.maxZ, maxZ: nearestEdge }
    : building.facing === EAST ? { ...lot, minX: lot.maxX, maxX: nearestEdge }
    : { ...lot, minX: nearestEdge, maxX: lot.minX };
  const depth = building.facing === EAST || building.facing === WEST ? forecourt.maxX - forecourt.minX : forecourt.maxZ - forecourt.minZ;
  return depth >= SMALLEST_FORECOURT_METRES ? forecourt : null;
}

const roadReachCaches = new WeakMap<RoadView, { version: number; answers: Map<string, boolean> }>();

export function reachesRoad(roads: RoadView, building: Pick<Building, "typeId" | "facing" | "x" | "z">): boolean {
  const version = (roads as { version?: unknown }).version;
  if (typeof version !== "number") return computeReachesRoad(roads, building);
  let cache = roadReachCaches.get(roads);
  if (!cache || cache.version !== version) {
    cache = { version, answers: new Map() };
    roadReachCaches.set(roads, cache);
  }
  const key = `${building.typeId}|${building.facing}|${building.x}|${building.z}`;
  let answer = cache.answers.get(key);
  if (answer === undefined) {
    answer = computeReachesRoad(roads, building);
    cache.answers.set(key, answer);
  }
  return answer;
}

function computeReachesRoad(roads: RoadView, building: Pick<Building, "typeId" | "facing" | "x" | "z">): boolean {
  return frontTiles(building).some((tile) => !!accessRoadAt(roads, tile.x, tile.z)) || widenedRoadAtFront(roads, building) !== null;
}

export function roadAccessScore(world: PlacementWorld, candidate: Building): number {
  let score = 0;
  for (const tile of frontTiles(candidate)) {
    const road = accessRoadAt(world.roads, tile.x, tile.z);
    if (road) score += 1 + ROAD_KIND_RANK[road.kind];
  }
  if (score > 0) return score;
  const reached = widenedRoadAtFront(world.roads, candidate);
  return reached ? 1 + ROAD_KIND_RANK[reached.kind] : 0;
}

function accessRoadAt(roads: RoadView, x: number, z: number): RoadTile | undefined {
  const road = roads.get(x, z);
  return road && !road.ramp ? road : undefined;
}

function roadTilesNear(roads: RoadView, lot: Rectangle, includeBridges = false): RoadTile[] {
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
      const bridge = includeBridges ? roads.getAt?.(x, z, 1) : undefined;
      if (bridge) tiles.push(bridge);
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

const TOO_CLOSE_TO_ROAD = "Too close to the road. Turn it or leave more space.";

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
  const land = world.roads.landView?.() ?? null;
  const landProblem = tiles.map((tile) => landProblemFor(land, tile.x, tile.z)).find((problem) => problem !== null);
  if (landProblem) return refused({ reason: landProblem === "water" ? "Buildings can't stand in water. Build on dry land." : "Buildings can't stand on a mountain slope. Flatten the land first.", blockingBuildings: [], blockingRoads: [] });
  if (WATERFRONT_TYPES.includes(candidate.typeId) && !backsOntoWater(land, candidate, tiles)) return refused({ reason: "This needs water behind it. Place it on a shore with its back to a lake, river or the sea.", blockingBuildings: [], blockingRoads: [] });
  const roadsOnLot = tiles.flatMap((tile) => [world.roads.get(tile.x, tile.z), world.roads.getAt?.(tile.x, tile.z, 1)]).filter((tile): tile is RoadTile => !!tile);
  if (world.rails && tiles.some((tile) => world.rails!.get(tile.x, tile.z))) return refused({ reason: "A railway runs here. Build beside it instead.", blockingBuildings: [], blockingRoads: [] });
  if (roadsOnLot.length > 0) return refused({ reason: "A road is in the way. Move it next to the road instead.", blockingBuildings: [], blockingRoads: roadsOnLot });
  const overlapping = new Map<number, Building>();
  for (const tile of tiles) {
    const other = world.buildings.atTile(tile.x, tile.z);
    if (other && other.id !== ignoreId) overlapping.set(other.id, other);
  }
  if (overlapping.size > 0) return refused({ reason: "Another building is in the way.", blockingBuildings: [...overlapping.values()], blockingRoads: [] });
  const lot = lotRectangle(candidate);
  const nearbyRoads = roadTilesNear(world.roads, lot, true);
  const fitted = fitBesideRoads(world, candidate, nearbyRoads);
  if (fitted.tooClose.length > 0) return refused({ reason: TOO_CLOSE_TO_ROAD, blockingBuildings: [], blockingRoads: fitted.tooClose });
  const gateBlockers = nearbyRoads.filter((road) => road.cityGate && cityGatePillarRectangles(road).some((pillar) => rectanglesOverlap(pillar, lot)));
  if (gateBlockers.length > 0) return refused({ reason: "The City Gate stands here.", blockingBuildings: [], blockingRoads: gateBlockers });
  return { problem: null, fit: fitted.fit };
}

export const WATERFRONT_TYPES: readonly string[] = ["port", "yacht-marina"];
const WATERFRONT_SHARE = 0.5;

function backsOntoWater(land: LandView | null, candidate: Building, tiles: Array<{ x: number; z: number }>): boolean {
  if (!land) return false;
  const minX = Math.min(...tiles.map((tile) => tile.x));
  const maxX = Math.max(...tiles.map((tile) => tile.x));
  const minZ = Math.min(...tiles.map((tile) => tile.z));
  const maxZ = Math.max(...tiles.map((tile) => tile.z));
  const behind: Array<{ x: number; z: number }> = [];
  if (candidate.facing === NORTH) for (let x = minX; x <= maxX; x++) behind.push({ x, z: maxZ + 1 });
  else if (candidate.facing === SOUTH) for (let x = minX; x <= maxX; x++) behind.push({ x, z: minZ - 1 });
  else if (candidate.facing === EAST) for (let z = minZ; z <= maxZ; z++) behind.push({ x: minX - 1, z });
  else for (let z = minZ; z <= maxZ; z++) behind.push({ x: maxX + 1, z });
  const wet = behind.filter((tile) => land.isWater(tile.x, tile.z)).length;
  return wet >= Math.ceil(behind.length * WATERFRONT_SHARE);
}

function candidateFor(typeId: string, anchor: { x: number; z: number }, facing: Direction, template: Omit<Building, "x" | "z" | "facing">): Building {
  const origin = originForAnchor(typeId, facing, anchor);
  return { ...template, typeId, facing, x: origin.x, z: origin.z };
}

function placementScore(world: PlacementWorld, candidate: Building, ignoreId: number | null, shift: number): number {
  const valid = !placementProblem(world, candidate, ignoreId);
  return (valid ? 1000 : 0) + roadAccessScore(world, candidate) * 10 - shift * 4 + (candidate.facing === SOUTH ? 1 : 0);
}

function shiftedAway(anchor: { x: number; z: number }, facing: Direction, shift: number): { x: number; z: number } {
  const step = DIRECTION_STEP[facing];
  return { x: anchor.x - step.dx * shift, z: anchor.z - step.dz * shift };
}

function bestSpot(world: PlacementWorld, typeId: string, anchor: { x: number; z: number }, facings: readonly Direction[], template: Omit<Building, "x" | "z" | "facing">, ignoreId: number | null): Building {
  let best: { candidate: Building; score: number } | null = null;
  for (const facing of facings) {
    const unshifted = candidateFor(typeId, anchor, facing, template);
    const furthestShift = placementProblem(world, unshifted, ignoreId)?.reason === TOO_CLOSE_TO_ROAD ? FURTHEST_SHIFT_TILES : 0;
    for (let shift = 0; shift <= furthestShift; shift++) {
      const candidate = shift === 0 ? unshifted : candidateFor(typeId, shiftedAway(anchor, facing, shift), facing, template);
      const score = placementScore(world, candidate, ignoreId, shift);
      if (!best || score > best.score) best = { candidate, score };
    }
  }
  return best!.candidate;
}

export function bestFacing(world: PlacementWorld, typeId: string, anchor: { x: number; z: number }, template: Omit<Building, "x" | "z" | "facing">, ignoreId: number | null): Direction {
  return bestSpot(world, typeId, anchor, DIRECTIONS, template, ignoreId).facing;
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
  const building = bestSpot(world, request.typeId, request.anchor, request.facing === null ? DIRECTIONS : [request.facing], template, ignoreId);
  const assessment = assessPlacement(world, building, ignoreId);
  const problem = assessment.problem;
  if (assessment.fit) building.fit = assessment.fit;
  const forecourt = problem ? null : forecourtRectangle(world.roads, building);
  if (forecourt) building.forecourt = forecourt;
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
