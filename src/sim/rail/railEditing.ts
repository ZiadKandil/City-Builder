import { landProblemFor, type LandView } from "../land/landTypes";
import { isHighwayConnection, isHighwayRow } from "../highway/highwayLayout";
import { footprintsOverlap, roadFootprint, type Rectangle } from "../roads/roadFootprint";
import type { RoadView } from "../roads/roadLayout";
import type { RoadChanges } from "../roads/roadNetwork";
import { DIRECTION_STEP, DIRECTIONS, HALF_TILE, isStraight, NORTH, EAST, SOUTH, oppositeDirection, roadKey, tileCentre, tileKey, type Direction, type RoadTile } from "../roads/roadTypes";
import { OverlayRailView, type RailChanges, type RailView } from "./railNetwork";
import { MOST_RAIL_CONNECTIONS, RAIL_COST_PER_TILE_USD, RAIL_UPKEEP_PER_TILE_USD, railAxisOf, railKey, type RailTile } from "./railTypes";

export interface TileCoordinate {
  x: number;
  z: number;
}

export interface RailWorld {
  roads: RoadView;
  rails: RailView;
  buildingAt(x: number, z: number): number | undefined;
  land?: LandView | null;
}

export interface RailProposal {
  changes: RailChanges;
  roadChanges: RoadChanges;
  costUsd: number;
  upkeepChangeUsd: number;
  tileCount: number;
  title: string;
  summary: string;
  valid: boolean;
  reason: string | null;
  blockingRoads: RoadTile[];
  blockingBuildingIds: number[];
  crossings: number;
}

const NEARBY_ROAD_REACH_TILES = 2;
const RAIL_CORRIDOR_HALF_METRES = 6.5;

export const CROSSING_SHAPE_PROBLEM = "A railway can cross a road only on a straight piece, at a right angle.";
export const CROSSING_CONTROLS_PROBLEM = "Remove the traffic lights, crosswalk, U-turn or roundabout on that road piece first.";
export const RAIL_TOO_CLOSE_PROBLEM = "Too close to a road. Leave a tile between the railway and wide roads or junctions.";
const BRANCH_PROBLEM = "A railway can split into two branches here, but not three. Railways can't cross each other.";
const HIGHWAY_PROBLEM = "The highway runs here. Railways stay inside the city.";
const BUILDING_PROBLEM = "A building is in the way. Remove or move it first.";

function railRectangle(rail: RailTile): Rectangle {
  const centreX = tileCentre(rail.x);
  const centreZ = tileCentre(rail.z);
  const axis = railAxisOf(rail.connections);
  const halfX = axis === EAST ? HALF_TILE : axis === NORTH ? RAIL_CORRIDOR_HALF_METRES : HALF_TILE;
  const halfZ = axis === NORTH ? HALF_TILE : axis === EAST ? RAIL_CORRIDOR_HALF_METRES : HALF_TILE;
  return { minX: centreX - halfX, maxX: centreX + halfX, minZ: centreZ - halfZ, maxZ: centreZ + halfZ };
}

export function roadAxisOf(road: RoadTile): Direction {
  return road.connections & (NORTH | SOUTH) ? NORTH : EAST;
}

export function levelCrossingProblem(road: RoadTile, rail: RailTile): string | null {
  const railAxis = railAxisOf(rail.connections);
  if (road.ramp || !isStraight(road.connections) || railAxis === null || railAxis === roadAxisOf(road)) return CROSSING_SHAPE_PROBLEM;
  if (road.trafficLights || road.crossing || road.roundabout || road.uTurn || road.busBay || road.cityGate || isHighwayConnection(road)) return CROSSING_CONTROLS_PROBLEM;
  return null;
}

function crossesOnSameLine(road: RoadTile, rails: RailView, railX: number, railZ: number): boolean {
  const crossingRail = rails.get(road.x, road.z);
  if (!crossingRail || levelCrossingProblem(road, crossingRail) !== null) return false;
  return railAxisOf(crossingRail.connections) === NORTH ? road.x === railX : road.z === railZ;
}

export function railConflicts(roads: RoadView, rails: RailView, coordinates: Iterable<TileCoordinate>): { reason: string | null; blockers: RoadTile[] } {
  let reason: string | null = null;
  let nearbyReason: string | null = null;
  const blockers = new Map<string, RoadTile>();
  for (const { x, z } of coordinates) {
    const rail = rails.get(x, z);
    if (!rail) continue;
    const road = roads.get(x, z);
    if (road && !road.level) {
      const problem = levelCrossingProblem(road, rail);
      if (problem) {
        reason ??= problem;
        blockers.set(roadKey(road), road);
      }
    }
    const railFootprint = [railRectangle(rail)];
    for (let dz = -NEARBY_ROAD_REACH_TILES; dz <= NEARBY_ROAD_REACH_TILES; dz++) {
      for (let dx = -NEARBY_ROAD_REACH_TILES; dx <= NEARBY_ROAD_REACH_TILES; dx++) {
        if (dx === 0 && dz === 0) continue;
        const neighbour = roads.get(x + dx, z + dz);
        if (!neighbour || neighbour.level || crossesOnSameLine(neighbour, rails, x, z)) continue;
        if (footprintsOverlap(roadFootprint(roads, neighbour), railFootprint)) {
          nearbyReason ??= RAIL_TOO_CLOSE_PROBLEM;
          blockers.set(roadKey(neighbour), neighbour);
        }
      }
    }
  }
  return { reason: reason ?? nearbyReason, blockers: [...blockers.values()] };
}

export function railTilesNear(rails: RailView, coordinates: Iterable<TileCoordinate>): TileCoordinate[] {
  const found = new Map<string, TileCoordinate>();
  for (const { x, z } of coordinates) {
    for (let dz = -NEARBY_ROAD_REACH_TILES; dz <= NEARBY_ROAD_REACH_TILES; dz++) {
      for (let dx = -NEARBY_ROAD_REACH_TILES; dx <= NEARBY_ROAD_REACH_TILES; dx++) {
        if (rails.get(x + dx, z + dz)) found.set(tileKey(x + dx, z + dz), { x: x + dx, z: z + dz });
      }
    }
  }
  return [...found.values()];
}

export function stripParkingAtLevelCrossings(rails: RailView, changes: RoadChanges): void {
  for (const [key, tile] of changes) {
    if (!tile || tile.level || !tile.parking || !rails.get(tile.x, tile.z)) continue;
    changes.set(key, { ...tile, parking: false });
  }
}

function directionBetween(from: TileCoordinate, to: TileCoordinate): Direction | null {
  for (const direction of DIRECTIONS) {
    const step = DIRECTION_STEP[direction];
    if (from.x + step.dx === to.x && from.z + step.dz === to.z) return direction;
  }
  return null;
}

function emptyProposal(title: string, reason: string): RailProposal {
  return { changes: new Map(), roadChanges: new Map(), costUsd: 0, upkeepChangeUsd: 0, tileCount: 0, title, summary: "0 tiles", valid: false, reason, blockingRoads: [], blockingBuildingIds: [], crossings: 0 };
}

export function proposeRail(world: RailWorld, path: TileCoordinate[]): RailProposal {
  const title = "Railway";
  if (path.length < 2) return emptyProposal(title, "Drag along the ground to lay track.");
  const landProblem = path.map((coordinate) => landProblemFor(world.land ?? world.roads.landView?.(), coordinate.x, coordinate.z)).find((problem) => problem !== null);
  if (landProblem) return emptyProposal(title, landProblem === "water" ? "Railways can't cross water. Lay the track around the lake or river." : "Railways can't climb mountains. Lay the track around it or flatten the land.");
  const changes: RailChanges = new Map();
  const tileAt = (coordinate: TileCoordinate): RailTile => changes.get(tileKey(coordinate.x, coordinate.z)) ?? world.rails.get(coordinate.x, coordinate.z) ?? { x: coordinate.x, z: coordinate.z, connections: 0 };
  for (let index = 0; index < path.length; index++) {
    const current = path[index];
    let connections = tileAt(current).connections;
    const previous = path[index - 1];
    const next = path[index + 1];
    if (previous) connections |= directionBetween(current, previous) ?? 0;
    if (next) connections |= directionBetween(current, next) ?? 0;
    changes.set(tileKey(current.x, current.z), { x: current.x, z: current.z, connections });
  }
  let reason: string | null = null;
  const blockingBuildingIds = new Set<number>();
  let newTiles = 0;
  for (const tile of changes.values()) {
    if (!tile) continue;
    if (!world.rails.get(tile.x, tile.z)) newTiles++;
    if (isHighwayRow(tile.z)) reason ??= HIGHWAY_PROBLEM;
    let connectionCount = 0;
    for (const direction of DIRECTIONS) if (tile.connections & direction) connectionCount++;
    if (connectionCount > MOST_RAIL_CONNECTIONS) reason ??= BRANCH_PROBLEM;
    const building = world.buildingAt(tile.x, tile.z);
    if (building !== undefined) {
      reason ??= BUILDING_PROBLEM;
      blockingBuildingIds.add(building);
    }
  }
  const proposedRails = new OverlayRailView(world.rails, changes);
  const roadChanges: RoadChanges = new Map();
  let crossings = 0;
  for (const tile of changes.values()) {
    const road = tile ? world.roads.get(tile.x, tile.z) : undefined;
    if (!road || road.level) continue;
    crossings++;
    if (road.parking) roadChanges.set(roadKey(road), { ...road, parking: false });
  }
  const crossingRoads: RoadView = {
    get: (x, z) => (roadChanges.get(tileKey(x, z)) ?? undefined) || world.roads.get(x, z),
    getAt: world.roads.getAt?.bind(world.roads),
    widestCorridorHalf: world.roads.widestCorridorHalf?.bind(world.roads),
  };
  const conflicts = railConflicts(crossingRoads, proposedRails, [...changes.values()].filter((tile): tile is RailTile => tile !== null));
  reason ??= conflicts.reason;
  const tileCount = path.length;
  return {
    changes,
    roadChanges,
    costUsd: newTiles * RAIL_COST_PER_TILE_USD,
    upkeepChangeUsd: newTiles * RAIL_UPKEEP_PER_TILE_USD,
    tileCount,
    title,
    summary: `${tileCount} tile${tileCount === 1 ? "" : "s"}${crossings > 0 ? ` · ${crossings} level crossing${crossings === 1 ? "" : "s"}` : ""}`,
    valid: reason === null,
    reason,
    blockingRoads: conflicts.blockers,
    blockingBuildingIds: [...blockingBuildingIds],
    crossings,
  };
}

export function proposeRailRemoval(rails: RailView, tiles: TileCoordinate[]): RailProposal {
  const changes: RailChanges = new Map();
  const removed = tiles.filter((coordinate) => rails.get(coordinate.x, coordinate.z));
  if (removed.length === 0) return emptyProposal("Remove railway", "No railway here.");
  for (const coordinate of removed) changes.set(tileKey(coordinate.x, coordinate.z), null);
  for (const coordinate of removed) {
    for (const direction of DIRECTIONS) {
      const step = DIRECTION_STEP[direction];
      const neighbourKey = tileKey(coordinate.x + step.dx, coordinate.z + step.dz);
      if (changes.has(neighbourKey) && changes.get(neighbourKey) === null) continue;
      const neighbour = changes.get(neighbourKey) ?? rails.get(coordinate.x + step.dx, coordinate.z + step.dz);
      if (!neighbour) continue;
      changes.set(neighbourKey, { ...neighbour, connections: neighbour.connections & ~oppositeDirection(direction) });
    }
  }
  return {
    changes,
    roadChanges: new Map(),
    costUsd: 0,
    upkeepChangeUsd: -removed.length * RAIL_UPKEEP_PER_TILE_USD,
    tileCount: removed.length,
    title: "Remove railway",
    summary: `${removed.length} tile${removed.length === 1 ? "" : "s"}`,
    valid: true,
    reason: null,
    blockingRoads: [],
    blockingBuildingIds: [],
    crossings: 0,
  };
}

export function connectedRailTiles(rails: RailView, start: TileCoordinate): TileCoordinate[] {
  const seen = new Set<string>();
  const result: TileCoordinate[] = [];
  const queue: TileCoordinate[] = [start];
  while (queue.length > 0) {
    const current = queue.pop()!;
    const key = tileKey(current.x, current.z);
    const tile = rails.get(current.x, current.z);
    if (seen.has(key) || !tile) continue;
    seen.add(key);
    result.push(current);
    for (const direction of DIRECTIONS) {
      if (!(tile.connections & direction)) continue;
      const step = DIRECTION_STEP[direction];
      queue.push({ x: current.x + step.dx, z: current.z + step.dz });
    }
  }
  return result;
}

export function railUpkeepUsd(rails: Iterable<RailTile>): number {
  let tiles = 0;
  for (const tile of rails) if (tile) tiles++;
  return tiles * RAIL_UPKEEP_PER_TILE_USD;
}

export { railKey };
