import { HIGHWAY_FIRST_ROW, HIGHWAY_LAST_ROW, HIGHWAY_NORTH_EDGE_Z, HIGHWAY_SOUTH_EDGE_Z } from "../highway/highwayLayout";
import { METRES_PER_TILE } from "../units";
import type { RoadTile } from "./roadTypes";

export type UnderpassKind = "tunnel" | "bridge";

export const BRIDGE_DECK_HEIGHT_METRES = 8;
export const BRIDGE_RAMP_TILES = 2;
export const TUNNEL_PORTAL_TILES = 1;
export const TUNNEL_FADE_METRES = 7;

export function crossingRows(kind: UnderpassKind): { first: number; last: number } {
  const approach = kind === "bridge" ? BRIDGE_RAMP_TILES : TUNNEL_PORTAL_TILES;
  return { first: HIGHWAY_FIRST_ROW - approach, last: HIGHWAY_LAST_ROW + approach };
}

export function isUnderground(tile: Pick<RoadTile, "underpass" | "z">): boolean {
  return tile.underpass === "tunnel" && tile.z >= HIGHWAY_FIRST_ROW && tile.z <= HIGHWAY_LAST_ROW;
}

export interface UnderpassIndex {
  bridgeColumns: Set<number>;
  tunnelColumns: Set<number>;
}

export function indexUnderpasses(tiles: Iterable<RoadTile>): UnderpassIndex {
  const bridgeColumns = new Set<number>();
  const tunnelColumns = new Set<number>();
  for (const tile of tiles) {
    if (tile.underpass === "bridge") bridgeColumns.add(tile.x);
    if (tile.underpass === "tunnel") tunnelColumns.add(tile.x);
  }
  return { bridgeColumns, tunnelColumns };
}

export function bridgeElevationAt(index: UnderpassIndex, x: number, z: number): number {
  if (index.bridgeColumns.size === 0 || !index.bridgeColumns.has(Math.floor(x / METRES_PER_TILE))) return 0;
  return bridgeProfileAt(z);
}

export function bridgeProfileAt(z: number): number {
  const rampLength = BRIDGE_RAMP_TILES * METRES_PER_TILE;
  const rampStart = HIGHWAY_NORTH_EDGE_Z - rampLength;
  const rampEnd = HIGHWAY_SOUTH_EDGE_Z + rampLength;
  if (z <= rampStart || z >= rampEnd) return 0;
  if (z < HIGHWAY_NORTH_EDGE_Z) return ((z - rampStart) / rampLength) * BRIDGE_DECK_HEIGHT_METRES;
  if (z > HIGHWAY_SOUTH_EDGE_Z) return ((rampEnd - z) / rampLength) * BRIDGE_DECK_HEIGHT_METRES;
  return BRIDGE_DECK_HEIGHT_METRES;
}

export function tunnelVisibilityAt(index: UnderpassIndex, x: number, z: number): number {
  if (index.tunnelColumns.size === 0 || !index.tunnelColumns.has(Math.floor(x / METRES_PER_TILE))) return 1;
  const intoTunnel = Math.min(z - HIGHWAY_NORTH_EDGE_Z, HIGHWAY_SOUTH_EDGE_Z - z) + TUNNEL_FADE_METRES;
  return Math.max(0, Math.min(1, 1 - intoTunnel / TUNNEL_FADE_METRES));
}
