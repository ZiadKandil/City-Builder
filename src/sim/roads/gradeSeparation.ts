import { isHighwayConnection } from "../highway/highwayLayout";
import { METRES_PER_TILE } from "../units";
import type { RoadView } from "./roadLayout";
import { EAST, HALF_TILE, NORTH, ROAD_KIND_RANK, SOUTH, tileCentre, WEST, type Direction, type RoadTile } from "./roadTypes";

export type GradeSeparationKind = "flyover" | "underpass";
export type GradeSeparationAxis = "north-south" | "east-west";

export interface GradeSeparation {
  kind: GradeSeparationKind;
  axis: GradeSeparationAxis;
  junctionX: number;
  junctionZ: number;
}

export const GRADE_RAMP_TILES = 2;
export const FLYOVER_DECK_HEIGHT_METRES = 6.5;
export const UNDERPASS_DEPTH_METRES = 6.5;
export const UNDERPASS_HIDDEN_BELOW_METRES = 4;

export const GRADE_SEPARATION_NAMES: Record<GradeSeparationKind, string> = { flyover: "Flyover", underpass: "Underpass" };

export function axisMask(axis: GradeSeparationAxis): number {
  return axis === "north-south" ? NORTH | SOUTH : EAST | WEST;
}

export function crossAxis(axis: GradeSeparationAxis): GradeSeparationAxis {
  return axis === "north-south" ? "east-west" : "north-south";
}

export function axisDirections(axis: GradeSeparationAxis): [Direction, Direction] {
  return axis === "north-south" ? [NORTH, SOUTH] : [WEST, EAST];
}

export function isAlongAxis(axis: GradeSeparationAxis, headingX: number, headingZ: number): boolean {
  return axis === "north-south" ? Math.abs(headingZ) > Math.abs(headingX) : Math.abs(headingX) > Math.abs(headingZ);
}

export function separationTiles(junctionX: number, junctionZ: number, axis: GradeSeparationAxis): Array<{ x: number; z: number; offset: number }> {
  const tiles: Array<{ x: number; z: number; offset: number }> = [];
  for (let offset = -GRADE_RAMP_TILES; offset <= GRADE_RAMP_TILES; offset++) {
    tiles.push(axis === "north-south" ? { x: junctionX, z: junctionZ + offset, offset } : { x: junctionX + offset, z: junctionZ, offset });
  }
  return tiles;
}

export function isSeparationJunction(tile: RoadTile): boolean {
  return !!tile.separation && tile.separation.junctionX === tile.x && tile.separation.junctionZ === tile.z;
}

export function isSeparationRamp(tile: RoadTile): boolean {
  return !!tile.separation && !isSeparationJunction(tile);
}

export function separationPeakMetres(kind: GradeSeparationKind): number {
  return kind === "flyover" ? FLYOVER_DECK_HEIGHT_METRES : -UNDERPASS_DEPTH_METRES;
}

export function separationHeightAt(separation: GradeSeparation, x: number, z: number): number {
  const centre = separation.axis === "north-south" ? tileCentre(separation.junctionZ) : tileCentre(separation.junctionX);
  const distance = Math.abs((separation.axis === "north-south" ? z : x) - centre);
  const rampLength = GRADE_RAMP_TILES * METRES_PER_TILE;
  const share = distance <= HALF_TILE ? 1 : Math.max(0, 1 - (distance - HALF_TILE) / rampLength);
  return separationPeakMetres(separation.kind) * share;
}

export function underpassVisibility(elevation: number): number {
  if (elevation >= 0) return 1;
  return Math.max(0, Math.min(1, 1 + elevation / UNDERPASS_HIDDEN_BELOW_METRES));
}

export function preferredAxis(view: RoadView, tile: RoadTile): GradeSeparationAxis {
  const weight = (axis: GradeSeparationAxis) => {
    const [first, second] = axisDirections(axis);
    let best = 0;
    for (const direction of [first, second]) {
      const neighbour = axis === "north-south" ? view.get(tile.x, tile.z + (direction === NORTH ? -1 : 1)) : view.get(tile.x + (direction === WEST ? -1 : 1), tile.z);
      if (neighbour) best = Math.max(best, ROAD_KIND_RANK[neighbour.kind] * 10 + neighbour.lanesPerDirection);
    }
    return best;
  };
  return weight("north-south") > weight("east-west") ? "north-south" : "east-west";
}

function rampProblem(tile: RoadTile | undefined, axis: GradeSeparationAxis, reference: RoadTile | undefined): string | null {
  if (!tile || tile.connections !== axisMask(axis)) return "The road needs two straight tiles on each side of the junction for the ramps.";
  if (tile.separation) return "A ramp of another flyover or underpass is already here.";
  if (tile.crossing || tile.busBay || tile.uTurn || tile.cityGate || tile.underpass || isHighwayConnection(tile)) return "Clear crosswalks, bus bays, U-turns and gates off the ramp tiles first.";
  if (reference && (reference.kind !== tile.kind || reference.lanesPerDirection !== tile.lanesPerDirection || reference.oneWayFrom !== tile.oneWayFrom)) return "The road must keep the same size along both ramps.";
  return null;
}

export function separationProblem(view: RoadView, tile: RoadTile | undefined, axis: GradeSeparationAxis): string | null {
  if (!tile || tile.connections !== (NORTH | EAST | SOUTH | WEST)) return "Flyovers and underpasses go on a crossroads where four roads meet.";
  if (tile.separation) return "This crossroads already has one. Change it from the road card.";
  if (tile.cityGate || tile.underpass || isHighwayConnection(tile)) return "Not on the highway connections.";
  const tiles = separationTiles(tile.x, tile.z, axis).filter((entry) => entry.offset !== 0);
  const reference = view.get(tiles[0].x, tiles[0].z);
  for (const entry of tiles) {
    const problem = rampProblem(view.get(entry.x, entry.z), axis, reference);
    if (problem) return problem;
  }
  return null;
}

export function withoutSeparation(tile: RoadTile): RoadTile {
  const { separation: _removed, ...rest } = tile;
  return rest;
}

export function separationOf(view: RoadView, tile: RoadTile): RoadTile[] {
  const separation = tile.separation;
  if (!separation) return [];
  return separationTiles(separation.junctionX, separation.junctionZ, separation.axis)
    .map((entry) => view.get(entry.x, entry.z))
    .filter((candidate): candidate is RoadTile => !!candidate && !!candidate.separation && candidate.separation.junctionX === separation.junctionX && candidate.separation.junctionZ === separation.junctionZ);
}

export function separationIntact(view: RoadView, separation: GradeSeparation): boolean {
  const junction = view.get(separation.junctionX, separation.junctionZ);
  if (!junction || junction.connections !== (NORTH | EAST | SOUTH | WEST)) return false;
  const ramps = separationTiles(separation.junctionX, separation.junctionZ, separation.axis).filter((entry) => entry.offset !== 0);
  const reference = view.get(ramps[0].x, ramps[0].z);
  for (const entry of ramps) {
    const ramp = view.get(entry.x, entry.z);
    if (!ramp?.separation || ramp.separation.junctionX !== separation.junctionX || ramp.separation.junctionZ !== separation.junctionZ) return false;
    if (rampProblem({ ...ramp, separation: undefined }, separation.axis, reference) !== null) return false;
  }
  return true;
}

export function sameSeparation(first: GradeSeparation | undefined, second: GradeSeparation | undefined): boolean {
  if (!first || !second) return first === second;
  return first.kind === second.kind && first.axis === second.axis && first.junctionX === second.junctionX && first.junctionZ === second.junctionZ;
}

export function axisNeighbour(view: RoadView, tile: RoadTile, axis: GradeSeparationAxis): RoadTile | undefined {
  return axis === "north-south" ? view.get(tile.x, tile.z - 1) ?? view.get(tile.x, tile.z + 1) : view.get(tile.x - 1, tile.z) ?? view.get(tile.x + 1, tile.z);
}

export function roadAlongAxis(view: RoadView, tile: RoadTile, axis: GradeSeparationAxis): RoadTile {
  const neighbour = axisNeighbour(view, tile, axis) ?? tile;
  return {
    ...neighbour,
    x: tile.x,
    z: tile.z,
    connections: axisMask(axis),
    parking: false,
    busBay: false,
    crossing: false,
    trafficLights: false,
    uTurn: false,
    roundabout: false,
    cityGate: false,
    separation: tile.separation,
  };
}

export function groundLevelTiles(view: RoadView, tiles: Iterable<RoadTile>): RoadTile[] {
  const result: RoadTile[] = [];
  for (const tile of tiles) {
    if (!tile.separation) result.push(tile);
    else if (isSeparationJunction(tile)) result.push(roadAlongAxis(view, tile, crossAxis(tile.separation.axis)));
  }
  return result;
}
