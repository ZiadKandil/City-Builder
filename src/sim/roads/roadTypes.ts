import { LANE_WIDTH_METRES, METRES_PER_TILE, PARKING_LANE_WIDTH_METRES, PAVEMENT_WIDTH_METRES } from "../units";

export type RoadKind = "footpath" | "small-street" | "street" | "avenue";

export interface RoadTile {
  x: number;
  z: number;
  kind: RoadKind;
  connections: number;
  pavement: boolean;
  parking: boolean;
  lanesPerDirection: number;
  trafficLights?: boolean;
  crossing?: boolean;
  cityGate?: boolean;
  oneWayFrom?: Direction;
  underpass?: "tunnel" | "bridge";
  roundabout?: boolean;
  uTurn?: boolean;
  busBay?: boolean;
  level?: StructureLevel;
  ramp?: RampInfo;
  structureId?: number;
  shift?: number;
  slipSide?: Direction;
}

export type StructureLevel = 1 | -1;

export interface RampInfo {
  towards: Direction;
  level: StructureLevel;
  step: number;
}

export function roadKey(tile: Pick<RoadTile, "x" | "z" | "level">): string {
  return tile.level ? `${tile.x},${tile.z},${tile.level}` : `${tile.x},${tile.z}`;
}

export function layerKey(x: number, z: number, level: number): string {
  return level ? `${x},${z},${level}` : `${x},${z}`;
}

export function parseRoadKey(key: string): { x: number; z: number; level: number } {
  const [x, z, level] = key.split(",").map(Number);
  return { x, z, level: level || 0 };
}

export type Direction = 1 | 2 | 4 | 8;
export const NORTH: Direction = 1;
export const EAST: Direction = 2;
export const SOUTH: Direction = 4;
export const WEST: Direction = 8;
export const DIRECTIONS: Direction[] = [NORTH, EAST, SOUTH, WEST];

export const DIRECTION_STEP: Record<Direction, { dx: number; dz: number }> = {
  1: { dx: 0, dz: -1 },
  2: { dx: 1, dz: 0 },
  4: { dx: 0, dz: 1 },
  8: { dx: -1, dz: 0 },
};

export const ROAD_KIND_LABELS: Record<RoadKind, string> = {
  footpath: "Footpath",
  "small-street": "Small Street",
  street: "Street",
  avenue: "Avenue",
};

export const ROAD_KIND_RANK: Record<RoadKind, number> = { footpath: -1, "small-street": 0, street: 1, avenue: 2 };
export const SPEED_LIMIT_METRES_PER_SECOND: Record<RoadKind, number> = { footpath: 5 / 3.6, "small-street": 30 / 3.6, street: 40 / 3.6, avenue: 60 / 3.6 };
export const MIN_LANES_PER_DIRECTION: Record<RoadKind, number> = { footpath: 0, "small-street": 1, street: 1, avenue: 2 };
export const MEDIAN_WIDTH_METRES = 2;
export const FOOTPATH_HALF_WIDTH_METRES = 2;

export function isFootpath(tile: Pick<RoadTile, "kind">): boolean {
  return tile.kind === "footpath";
}
export const KERB_RETURN_RADIUS_METRES = 3;
export const ROUNDABOUT_RING_RADIUS_METRES = 4.5;
export const ROUNDABOUT_ISLAND_RADIUS_METRES = 2.5;
export const ROUNDABOUT_OUTER_RADIUS_METRES = 6.4;
export const U_TURN_GAP_HALF_METRES = 2.6;
export const CORNER_CENTRELINE_RADIUS_METRES = METRES_PER_TILE / 2;
export const HALF_TILE = METRES_PER_TILE / 2;
export const PARKING_BAYS_PER_SIDE_PER_TILE = 2;

export function reachInTiles(corridorHalf: number): number {
  return 1 + Math.ceil(Math.max(0, corridorHalf + KERB_RETURN_RADIUS_METRES - HALF_TILE) / METRES_PER_TILE);
}

export function oppositeDirection(direction: Direction): Direction {
  return (direction === NORTH ? SOUTH : direction === SOUTH ? NORTH : direction === EAST ? WEST : EAST) as Direction;
}

export function isVertical(direction: Direction): boolean {
  return direction === NORTH || direction === SOUTH;
}

export function tileKey(x: number, z: number): string {
  return `${x},${z}`;
}

export function tileCentre(tileCoordinate: number): number {
  return tileCoordinate * METRES_PER_TILE + HALF_TILE;
}

export function connectionCount(mask: number): number {
  let count = 0;
  for (const direction of DIRECTIONS) if (mask & direction) count++;
  return count;
}

export function isStraight(mask: number): boolean {
  return mask === (NORTH | SOUTH) || mask === (EAST | WEST);
}

export function isCorner(mask: number): boolean {
  return connectionCount(mask) === 2 && !isStraight(mask);
}

export function armDirections(mask: number): Direction[] {
  return DIRECTIONS.filter((direction) => (mask & direction) !== 0);
}

export interface CrossSection {
  medianHalf: number;
  lanesPerDirection: number;
  parkingWidth: number;
  pavementWidth: number;
  carriagewayHalf: number;
  corridorHalf: number;
  oneWay: boolean;
}

export function crossSectionOf(tile: Pick<RoadTile, "kind" | "lanesPerDirection" | "pavement" | "parking" | "connections" | "oneWayFrom" | "busBay">): CrossSection {
  if (tile.kind === "footpath") return { medianHalf: 0, lanesPerDirection: 0, parkingWidth: 0, pavementWidth: FOOTPATH_HALF_WIDTH_METRES, carriagewayHalf: 0, corridorHalf: FOOTPATH_HALF_WIDTH_METRES, oneWay: false };
  const medianHalf = tile.kind === "avenue" ? MEDIAN_WIDTH_METRES / 2 : 0;
  const parkingAllowedHere = (tile.parking || !!tile.busBay) && isStraight(tile.connections);
  const parkingWidth = parkingAllowedHere ? PARKING_LANE_WIDTH_METRES : 0;
  const buildOutWidth = tile.parking && !parkingAllowedHere ? PARKING_LANE_WIDTH_METRES : 0;
  const pavementWidth = tile.pavement ? PAVEMENT_WIDTH_METRES + buildOutWidth : 0;
  const carriagewayHalf = medianHalf + tile.lanesPerDirection * LANE_WIDTH_METRES + parkingWidth + (tile.pavement ? 0 : buildOutWidth);
  return {
    medianHalf,
    lanesPerDirection: tile.lanesPerDirection,
    parkingWidth,
    pavementWidth,
    carriagewayHalf,
    corridorHalf: carriagewayHalf + pavementWidth,
    oneWay: tile.oneWayFrom !== undefined && medianHalf === 0,
  };
}

export function crossSectionAsStraight(tile: RoadTile, direction: Direction): CrossSection {
  const axisMask = isVertical(direction) ? NORTH | SOUTH : EAST | WEST;
  return crossSectionOf({ ...tile, connections: axisMask });
}

export function describeLanes(tile: RoadTile): string {
  const total = tile.lanesPerDirection * 2;
  return `${total} lane${total === 1 ? "" : "s"}${tile.oneWayFrom !== undefined ? " one-way" : ""}`;
}

export function travelLaneCount(section: CrossSection): number {
  return section.oneWay ? section.lanesPerDirection * 2 : section.lanesPerDirection;
}

export function travelLaneOffset(section: CrossSection, laneIndex: number): number {
  if (section.oneWay) return (laneIndex + 0.5 - section.lanesPerDirection) * LANE_WIDTH_METRES;
  return section.medianHalf + (laneIndex + 0.5) * LANE_WIDTH_METRES;
}

export type ArmFlow = "both" | "in" | "out";

export function armFlowOf(tile: RoadTile, direction: Direction, neighbour: RoadTile | undefined): ArmFlow {
  if (tile.oneWayFrom !== undefined && connectionCount(tile.connections) === 2) return direction === tile.oneWayFrom ? "in" : "out";
  if (!neighbour || neighbour.oneWayFrom === undefined || connectionCount(neighbour.connections) !== 2) return "both";
  return neighbour.oneWayFrom === oppositeDirection(direction) ? "out" : "in";
}

export function sameProfile(first: RoadTile, second: RoadTile): boolean {
  return first.kind === second.kind && first.pavement === second.pavement && first.parking === second.parking && first.lanesPerDirection === second.lanesPerDirection;
}
