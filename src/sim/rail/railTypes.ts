import { EAST, isStraight, NORTH, SOUTH, WEST, tileKey, type Direction } from "../roads/roadTypes";

export interface RailTile {
  x: number;
  z: number;
  connections: number;
}

export const TRACK_OFFSET_METRES = 2.1;
export const TRACK_GAUGE_METRES = 1.435;
export const BALLAST_HALF_WIDTH_METRES = 3.9;
export const LEVEL_CROSSING_HALF_WIDTH_METRES = 5.6;
export const PLATFORM_INNER_EDGE_METRES = 3.75;
export const PLATFORM_HEIGHT_METRES = 0.9;
export const RAIL_COST_PER_TILE_USD = 3000;
export const RAIL_UPKEEP_PER_TILE_USD = 18;
export const MOST_RAIL_CONNECTIONS = 2;

export function railKey(tile: Pick<RailTile, "x" | "z">): string {
  return tileKey(tile.x, tile.z);
}

export function railAxisOf(connections: number): Direction | null {
  if (connections === (NORTH | SOUTH) || connections === NORTH || connections === SOUTH) return NORTH;
  if (connections === (EAST | WEST) || connections === EAST || connections === WEST) return EAST;
  return null;
}

export function isStraightRail(tile: RailTile): boolean {
  return isStraight(tile.connections) || tile.connections === NORTH || tile.connections === SOUTH || tile.connections === EAST || tile.connections === WEST;
}
