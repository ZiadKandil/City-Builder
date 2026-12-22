import type { RoadView } from "../roads/roadLayout";
import type { RailView } from "../rail/railNetwork";
import type { RoadTile } from "../roads/roadTypes";
import { landEditableAt, landKey, MAXIMUM_LAND_HEIGHT, SURFACE_LABELS, ZONE_LABELS, type LandTile, type LandView, type Surface, type ZoneKind } from "./landTypes";
import type { LandChanges } from "./landMap";
import type { Building } from "../buildings/buildingTypes";

export type LandBrush = { kind: "zone"; zone: ZoneKind | null } | { kind: "surface"; surface: Surface } | { kind: "lake" } | { kind: "river" } | { kind: "raise" } | { kind: "lower" } | { kind: "flatten" };

export interface LandWorld {
  land: LandView;
  roads: RoadView;
  rails: RailView;
  buildingAt(x: number, z: number): number | undefined;
}

export interface LandProposal {
  changes: LandChanges;
  title: string;
  summary: string;
  costUsd: number;
  valid: boolean;
  reason: string | null;
  blockingRoads: RoadTile[];
  blockingBuildingIds: number[];
  tileCount: number;
  buildings?: Building[];
}

export interface LandCoordinate {
  x: number;
  z: number;
}

export const MAXIMUM_BRUSH_SIDE_TILES = 48;
const RIVER_WIDTH_TILES = 2;

const COST_PER_TILE_USD: Record<LandBrush["kind"], number> = { zone: 0, surface: 40, lake: 350, river: 350, raise: 700, lower: 500, flatten: 500 };

export function brushTitle(brush: LandBrush): string {
  switch (brush.kind) {
    case "zone":
      return brush.zone ? ZONE_LABELS[brush.zone] : "Remove Zone";
    case "surface":
      return SURFACE_LABELS[brush.surface];
    case "lake":
      return "Lake";
    case "river":
      return "River";
    case "raise":
      return "Raise Land";
    case "lower":
      return "Lower Land";
    case "flatten":
      return "Flatten";
  }
}

export function rectangleTiles(start: LandCoordinate, end: LandCoordinate): LandCoordinate[] {
  const minX = Math.max(Math.min(start.x, end.x), Math.max(start.x, end.x) - MAXIMUM_BRUSH_SIDE_TILES + 1);
  const maxX = Math.max(start.x, end.x);
  const minZ = Math.max(Math.min(start.z, end.z), Math.max(start.z, end.z) - MAXIMUM_BRUSH_SIDE_TILES + 1);
  const maxZ = Math.max(start.z, end.z);
  const tiles: LandCoordinate[] = [];
  for (let z = minZ; z <= maxZ; z++) for (let x = minX; x <= maxX; x++) tiles.push({ x, z });
  return tiles;
}

export function riverTiles(path: LandCoordinate[]): LandCoordinate[] {
  const seen = new Set<string>();
  const tiles: LandCoordinate[] = [];
  const add = (x: number, z: number) => {
    const key = landKey(x, z);
    if (seen.has(key)) return;
    seen.add(key);
    tiles.push({ x, z });
  };
  path.forEach((point, index) => {
    const neighbour = path[index + 1] ?? path[index - 1] ?? point;
    const alongX = neighbour.x !== point.x;
    for (let offset = 0; offset < RIVER_WIDTH_TILES; offset++) add(point.x + (alongX ? 0 : offset), point.z + (alongX ? offset : 0));
  });
  return tiles;
}

function obstaclesAt(world: LandWorld, x: number, z: number, allowBridges: boolean, allowTunnels: boolean): { roads: RoadTile[]; buildingId: number | undefined; rail: boolean } {
  const roads: RoadTile[] = [];
  const ground = world.roads.get(x, z);
  if (ground) roads.push(ground);
  const bridge = world.roads.getAt?.(x, z, 1);
  if (bridge && !allowBridges) roads.push(bridge);
  const tunnel = world.roads.getAt?.(x, z, -1);
  if (tunnel && !allowTunnels) roads.push(tunnel);
  return { roads, buildingId: world.buildingAt(x, z), rail: !!world.rails.get(x, z) };
}

function nextTile(world: LandWorld, x: number, z: number, brush: LandBrush): LandTile | null {
  const current: LandTile = { x, z, ...(world.land.get(x, z) ?? {}) };
  switch (brush.kind) {
    case "zone": {
      if (current.water || current.height || world.roads.get(x, z) || world.rails.get(x, z)) return { ...current };
      const next: LandTile = { ...current };
      if (brush.zone) next.zone = brush.zone;
      else delete next.zone;
      return next;
    }
    case "surface": {
      const next: LandTile = { ...current, surface: brush.surface };
      delete next.water;
      return next;
    }
    case "lake":
    case "river": {
      const next: LandTile = { ...current, water: true };
      delete next.height;
      delete next.zone;
      return next;
    }
    case "raise": {
      const next: LandTile = { ...current, height: Math.min(MAXIMUM_LAND_HEIGHT, (current.height ?? 0) + 1) };
      delete next.water;
      delete next.zone;
      return next;
    }
    case "lower": {
      const next: LandTile = { ...current };
      if ((current.height ?? 0) > 1) next.height = (current.height ?? 0) - 1;
      else delete next.height;
      return next;
    }
    case "flatten": {
      const next: LandTile = { ...current };
      delete next.height;
      delete next.water;
      return next;
    }
  }
}

function sameLand(first: LandTile | undefined, second: LandTile | null): boolean {
  const a = first ?? { surface: undefined, water: undefined, height: undefined };
  const b = second ?? { surface: undefined, water: undefined, height: undefined };
  return a.surface === b.surface && !!a.water === !!b.water && (a.height ?? 0) === (b.height ?? 0) && (first?.zone ?? null) === (second?.zone ?? null);
}

export function proposeLandEdit(world: LandWorld, brush: LandBrush, requested: LandCoordinate[]): LandProposal {
  const title = brushTitle(brush);
  const coordinates = requested.filter((coordinate) => landEditableAt(coordinate.x, coordinate.z));
  const changes: LandChanges = new Map();
  const blockingRoads = new Map<string, RoadTile>();
  const blockingBuildingIds = new Set<number>();
  let railBlocked = false;
  const makesWater = brush.kind === "lake" || brush.kind === "river";
  const raises = brush.kind === "raise";
  for (const { x, z } of coordinates) {
    const next = nextTile(world, x, z, brush);
    if (sameLand(world.land.get(x, z), next)) continue;
    if (makesWater || raises) {
      const obstacles = obstaclesAt(world, x, z, makesWater, true);
      for (const road of obstacles.roads) blockingRoads.set(`${road.x},${road.z},${road.level ?? 0}`, road);
      if (obstacles.buildingId !== undefined) blockingBuildingIds.add(obstacles.buildingId);
      if (obstacles.rail) railBlocked = true;
    }
    changes.set(landKey(x, z), next);
  }
  const tileCount = changes.size;
  const summary = `${tileCount} tile${tileCount === 1 ? "" : "s"}`;
  const base = { changes, title, summary, costUsd: tileCount * COST_PER_TILE_USD[brush.kind], blockingRoads: [...blockingRoads.values()], blockingBuildingIds: [...blockingBuildingIds], tileCount };
  if (requested.length > 0 && coordinates.length === 0) return { ...base, valid: false, reason: "The highway runs here, and the land beyond the map edge can't be changed." };
  if (tileCount === 0) return { ...base, valid: false, reason: brush.kind === "zone" ? (brush.zone ? "This land is already zoned like that, or it's road, water or mountain." : "There's no zone here to remove.") : "The land here already looks like that." };
  if (blockingRoads.size > 0) return { ...base, valid: false, reason: makesWater ? "A road is in the way. Water can only flow under bridges or over tunnels." : "A road is in the way. Hills can only rise over tunnels." };
  if (blockingBuildingIds.size > 0) return { ...base, valid: false, reason: "A building is in the way. Move or remove it first." };
  if (railBlocked) return { ...base, valid: false, reason: "A railway is in the way. Remove that piece of track first." };
  return { ...base, valid: true, reason: null };
}
