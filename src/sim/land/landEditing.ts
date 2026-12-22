import type { RoadView } from "../roads/roadLayout";
import type { RailView } from "../rail/railNetwork";
import type { RoadTile } from "../roads/roadTypes";
import { insideLandArea, landEditableAt, landKey, MAXIMUM_LAND_HEIGHT, SURFACE_LABELS, ZONE_LABELS, type LandTile, type LandView, type Surface, type ZoneKind } from "./landTypes";
import type { LandChanges } from "./landMap";
import type { Building } from "../buildings/buildingTypes";

export type LandBrush = { kind: "zone"; zone: ZoneKind | null } | { kind: "surface"; surface: Surface } | { kind: "lake" } | { kind: "sea" } | { kind: "river" } | { kind: "raise" } | { kind: "lower" } | { kind: "flatten" };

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

const COST_PER_TILE_USD: Record<LandBrush["kind"], number> = { zone: 0, surface: 40, lake: 350, sea: 300, river: 350, raise: 700, lower: 500, flatten: 500 };

export function brushTitle(brush: LandBrush): string {
  switch (brush.kind) {
    case "zone":
      return brush.zone ? ZONE_LABELS[brush.zone] : "Remove Zone";
    case "surface":
      return SURFACE_LABELS[brush.surface];
    case "lake":
      return "Lake";
    case "sea":
      return "Sea";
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
      delete next.sea;
      return next;
    }
    case "lake":
    case "river": {
      const next: LandTile = { ...current, water: true };
      delete next.sea;
      delete next.height;
      delete next.zone;
      return next;
    }
    case "sea": {
      const next: LandTile = { ...current, water: true, sea: true };
      delete next.height;
      delete next.zone;
      return next;
    }
    case "raise": {
      const next: LandTile = { ...current, height: Math.min(MAXIMUM_LAND_HEIGHT, (current.height ?? 0) + 1) };
      delete next.water;
      delete next.sea;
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
      delete next.sea;
      return next;
    }
  }
}

function sameLand(first: LandTile | undefined, second: LandTile | null): boolean {
  const a = first ?? { surface: undefined, water: undefined, height: undefined };
  const b = second ?? { surface: undefined, water: undefined, height: undefined };
  return a.surface === b.surface && !!a.water === !!b.water && !!(first?.sea) === !!(second?.sea) && (a.height ?? 0) === (b.height ?? 0) && (first?.zone ?? null) === (second?.zone ?? null);
}

const NEIGHBOURS: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

function addBeachesAroundSea(world: LandWorld, changes: LandChanges): void {
  const seaKeys = [...changes.entries()].filter(([, tile]) => tile?.sea).map(([, tile]) => tile!);
  for (const sea of seaKeys) {
    for (const [dx, dz] of NEIGHBOURS) {
      const x = sea.x + dx;
      const z = sea.z + dz;
      const key = landKey(x, z);
      if (changes.has(key) || !landEditableAt(x, z)) continue;
      const current = world.land.get(x, z);
      if (current?.water || current?.height || current?.surface === "beach" || current?.surface === "rock") continue;
      changes.set(key, { ...(current ?? {}), x, z, surface: "beach" });
    }
  }
}

export function proposeLandEdit(world: LandWorld, brush: LandBrush, requested: LandCoordinate[]): LandProposal {
  const title = brushTitle(brush);
  const coordinates = requested.filter((coordinate) => landEditableAt(coordinate.x, coordinate.z));
  const changes: LandChanges = new Map();
  const blockingRoads = new Map<string, RoadTile>();
  const blockingBuildingIds = new Set<number>();
  let skippedTiles = 0;
  const makesWater = brush.kind === "lake" || brush.kind === "river" || brush.kind === "sea";
  const raises = brush.kind === "raise";
  for (const { x, z } of coordinates) {
    const next = nextTile(world, x, z, brush);
    if (sameLand(world.land.get(x, z), next)) continue;
    if (makesWater || raises) {
      const obstacles = obstaclesAt(world, x, z, makesWater, true);
      for (const road of obstacles.roads) blockingRoads.set(`${road.x},${road.z},${road.level ?? 0}`, road);
      if (obstacles.buildingId !== undefined) blockingBuildingIds.add(obstacles.buildingId);
      if (obstacles.roads.length > 0 || obstacles.buildingId !== undefined || obstacles.rail) {
        skippedTiles++;
        continue;
      }
    }
    changes.set(landKey(x, z), next);
  }
  const shapedTiles = changes.size;
  if (brush.kind === "sea") addBeachesAroundSea(world, changes);
  const tileCount = changes.size;
  const skippedNote = skippedTiles > 0 ? ` · ${skippedTiles} tile${skippedTiles === 1 ? "" : "s"} left as they are (roads or buildings)` : "";
  const beachNote = tileCount > shapedTiles ? ` · ${tileCount - shapedTiles} beach tiles along the shore` : "";
  const summary = `${shapedTiles} tile${shapedTiles === 1 ? "" : "s"}${beachNote}${skippedNote}`;
  const base = { changes, title, summary, costUsd: shapedTiles * COST_PER_TILE_USD[brush.kind] + (tileCount - shapedTiles) * COST_PER_TILE_USD.surface, blockingRoads: [...blockingRoads.values()], blockingBuildingIds: [...blockingBuildingIds], tileCount };
  if (requested.length > 0 && coordinates.length === 0) return { ...base, valid: false, reason: requested.some((coordinate) => insideLandArea(coordinate.x, coordinate.z)) ? "The highway runs here. Land under it can't be changed." : "This is past the edge of the map. Land can be shaped up to 8 km from the city centre." };
  if (tileCount === 0 && skippedTiles > 0) return { ...base, valid: false, reason: makesWater ? "Roads or buildings cover all of this. Water can only flow under bridges." : "Roads or buildings cover all of this. Hills can only rise over tunnels." };
  if (tileCount === 0) return { ...base, valid: false, reason: brush.kind === "zone" ? (brush.zone ? "This land is already zoned like that, or it's road, water or mountain." : "There's no zone here to remove.") : "The land here already looks like that." };
  return { ...base, valid: true, reason: null };
}

export const BRUSH_SIZES = [1, 3, 5, 9, 15] as const;
export const MOST_STROKE_TILES = 8000;

export function brushStamp(centre: LandCoordinate, size: number): LandCoordinate[] {
  const radius = (size - 1) / 2;
  const reach = Math.ceil(radius);
  const tiles: LandCoordinate[] = [];
  for (let dz = -reach; dz <= reach; dz++) {
    for (let dx = -reach; dx <= reach; dx++) {
      if (dx * dx + dz * dz <= (radius + 0.35) * (radius + 0.35)) tiles.push({ x: centre.x + dx, z: centre.z + dz });
    }
  }
  return tiles;
}

export function lineBetween(from: LandCoordinate, to: LandCoordinate): LandCoordinate[] {
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.z - from.z));
  const points: LandCoordinate[] = [];
  for (let step = 0; step <= steps; step++) {
    const share = steps === 0 ? 0 : step / steps;
    points.push({ x: Math.round(from.x + (to.x - from.x) * share), z: Math.round(from.z + (to.z - from.z) * share) });
  }
  return points;
}

export class BrushStroke {
  private readonly seen = new Set<string>();
  readonly tiles: LandCoordinate[] = [];
  private last: LandCoordinate | null = null;

  constructor(private readonly size: number) {}

  extendTo(point: LandCoordinate): boolean {
    const path = this.last ? lineBetween(this.last, point) : [point];
    this.last = point;
    let added = false;
    for (const centre of path) {
      for (const tile of brushStamp(centre, this.size)) {
        if (this.tiles.length >= MOST_STROKE_TILES) return added;
        const key = landKey(tile.x, tile.z);
        if (this.seen.has(key)) continue;
        this.seen.add(key);
        this.tiles.push(tile);
        added = true;
      }
    }
    return added;
  }
}
