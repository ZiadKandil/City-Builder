import { METRES_PER_TILE } from "../units";
import { neighbourOf, type RoadView } from "./roadLayout";
import { armDirections, DIRECTION_STEP, HALF_TILE, roadKey, tileCentre, type Direction, type RoadTile, type StructureLevel } from "./roadTypes";

export type StructureKind = "bridge" | "tunnel";

export const STRUCTURE_RAMP_TILES = 2;
export const BRIDGE_LEVEL_HEIGHT_METRES = 6.5;
export const TUNNEL_LEVEL_DEPTH_METRES = 7;
export const TUNNEL_HIDDEN_BELOW_METRES = 4;

export const STRUCTURE_NAMES: Record<StructureKind, string> = { bridge: "Bridge", tunnel: "Tunnel" };

export function levelOfKind(kind: StructureKind): StructureLevel {
  return kind === "bridge" ? 1 : -1;
}

export function kindOfLevel(level: StructureLevel): StructureKind {
  return level > 0 ? "bridge" : "tunnel";
}

export function levelPeakMetres(level: number): number {
  if (level > 0) return BRIDGE_LEVEL_HEIGHT_METRES;
  if (level < 0) return -TUNNEL_LEVEL_DEPTH_METRES;
  return 0;
}

export function isStructureTile(tile: RoadTile): boolean {
  return tile.structureId !== undefined;
}

export function structureLevelOf(tile: RoadTile): StructureLevel | null {
  return tile.level ?? tile.ramp?.level ?? null;
}

export function tileElevationAt(tile: RoadTile, x: number, z: number): number {
  if (tile.level) return levelPeakMetres(tile.level);
  const ramp = tile.ramp;
  if (!ramp) return 0;
  const step = DIRECTION_STEP[ramp.towards];
  const towardsSpan = (x - tileCentre(tile.x)) * step.dx + (z - tileCentre(tile.z)) * step.dz;
  const fromSpanEdge = (ramp.step - 1) * METRES_PER_TILE + (HALF_TILE - towardsSpan);
  const share = Math.max(0, Math.min(1, 1 - fromSpanEdge / (STRUCTURE_RAMP_TILES * METRES_PER_TILE)));
  return levelPeakMetres(ramp.level) * share;
}

export function underpassVisibility(elevation: number): number {
  if (elevation >= 0) return 1;
  return Math.max(0, Math.min(1, 1 + elevation / TUNNEL_HIDDEN_BELOW_METRES));
}

export function structureMembers(view: RoadView, start: RoadTile): RoadTile[] {
  const id = start.structureId;
  if (id === undefined) return [];
  const found = new Map<string, RoadTile>([[roadKey(start), start]]);
  const frontier = [start];
  while (frontier.length > 0) {
    const current = frontier.pop()!;
    for (const direction of armDirections(current.connections)) {
      const neighbour = neighbourOf(view, current, direction);
      if (!neighbour || neighbour.structureId !== id || found.has(roadKey(neighbour))) continue;
      found.set(roadKey(neighbour), neighbour);
      frontier.push(neighbour);
    }
  }
  return [...found.values()];
}

export function structureIdFor(x: number, z: number, level: StructureLevel): number {
  return ((x + 50000) * 100000 + (z + 50000)) * 2 + (level > 0 ? 1 : 0);
}

export function rampFootOutward(tile: RoadTile): Direction | null {
  if (!tile.ramp || tile.ramp.step !== STRUCTURE_RAMP_TILES) return null;
  const towards = tile.ramp.towards;
  return (towards === 1 ? 4 : towards === 4 ? 1 : towards === 2 ? 8 : 2) as Direction;
}

export function topmostTileAt(view: RoadView, x: number, z: number): RoadTile | undefined {
  return view.getAt?.(x, z, 1) ?? view.get(x, z) ?? view.getAt?.(x, z, -1);
}
