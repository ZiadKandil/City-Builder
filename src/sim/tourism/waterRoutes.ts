import type { LandView } from "../land/landTypes";
import { METRES_PER_TILE } from "../units";

export interface WaterTile {
  x: number;
  z: number;
}

export interface WaterReach {
  start: WaterTile;
  steps: Map<string, { steps: number; parent: string | null; tile: WaterTile }>;
  farthest: WaterTile;
}

export interface RoutePoint {
  x: number;
  z: number;
}

export interface RoutePose {
  x: number;
  z: number;
  headingX: number;
  headingZ: number;
}

const NEIGHBOURS: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const NEAREST_WATER_SEARCH_TILES = 3;

function key(x: number, z: number): string {
  return `${x},${z}`;
}

export function nearestWaterTile(land: LandView, x: number, z: number): WaterTile | null {
  let best: WaterTile | null = null;
  let bestDistance = Infinity;
  for (let dz = -NEAREST_WATER_SEARCH_TILES; dz <= NEAREST_WATER_SEARCH_TILES; dz++) {
    for (let dx = -NEAREST_WATER_SEARCH_TILES; dx <= NEAREST_WATER_SEARCH_TILES; dx++) {
      if (!land.isWater(x + dx, z + dz)) continue;
      const distance = dx * dx + dz * dz;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = { x: x + dx, z: z + dz };
      }
    }
  }
  return best;
}

export function waterReach(land: LandView, start: WaterTile, maximumTiles: number): WaterReach {
  const steps: WaterReach["steps"] = new Map([[key(start.x, start.z), { steps: 0, parent: null, tile: start }]]);
  const queue: WaterTile[] = [start];
  let farthest = start;
  let farthestSteps = 0;
  for (let index = 0; index < queue.length && steps.size < maximumTiles; index++) {
    const tile = queue[index];
    const here = steps.get(key(tile.x, tile.z))!;
    for (const [dx, dz] of NEIGHBOURS) {
      const x = tile.x + dx;
      const z = tile.z + dz;
      const neighbourKey = key(x, z);
      if (steps.has(neighbourKey) || !land.isWater(x, z)) continue;
      if (dx !== 0 && dz !== 0 && (!land.isWater(tile.x + dx, tile.z) || !land.isWater(tile.x, tile.z + dz))) continue;
      const next = { steps: here.steps + 1, parent: key(tile.x, tile.z), tile: { x, z } };
      steps.set(neighbourKey, next);
      queue.push(next.tile);
      if (next.steps > farthestSteps) {
        farthestSteps = next.steps;
        farthest = next.tile;
      }
    }
  }
  return { start, steps, farthest };
}

export function routeFromStart(reach: WaterReach, target: WaterTile): RoutePoint[] {
  const tiles: WaterTile[] = [];
  let current = reach.steps.get(key(target.x, target.z));
  while (current) {
    tiles.push(current.tile);
    current = current.parent ? reach.steps.get(current.parent) : undefined;
  }
  tiles.reverse();
  return simplify(tiles.map((tile) => ({ x: (tile.x + 0.5) * METRES_PER_TILE, z: (tile.z + 0.5) * METRES_PER_TILE })));
}

function simplify(points: RoutePoint[]): RoutePoint[] {
  if (points.length <= 2) return points;
  const kept = [points[0]];
  for (let index = 1; index < points.length - 1; index++) {
    const before = kept[kept.length - 1];
    const after = points[index + 1];
    const here = points[index];
    const cross = (here.x - before.x) * (after.z - before.z) - (here.z - before.z) * (after.x - before.x);
    if (Math.abs(cross) > 1e-6) kept.push(here);
  }
  kept.push(points[points.length - 1]);
  return kept;
}

export function routeLength(points: readonly RoutePoint[]): number {
  let total = 0;
  for (let index = 1; index < points.length; index++) total += Math.hypot(points[index].x - points[index - 1].x, points[index].z - points[index - 1].z);
  return total;
}

const TURN_BLEND_METRES = 18;

export function poseAlong(points: readonly RoutePoint[], distance: number): RoutePose {
  if (points.length === 1) return { x: points[0].x, z: points[0].z, headingX: 1, headingZ: 0 };
  let remaining = Math.max(0, distance);
  for (let index = 1; index < points.length; index++) {
    const from = points[index - 1];
    const to = points[index];
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    if (remaining <= length || index === points.length - 1) {
      const along = Math.min(remaining, length);
      const share = length > 0 ? along / length : 0;
      let headingX = length > 0 ? (to.x - from.x) / length : 1;
      let headingZ = length > 0 ? (to.z - from.z) / length : 0;
      const next = points[index + 1];
      if (next && length - along < TURN_BLEND_METRES) {
        const nextLength = Math.hypot(next.x - to.x, next.z - to.z) || 1;
        const blend = 0.5 * (1 - (length - along) / TURN_BLEND_METRES);
        headingX = headingX * (1 - blend) + ((next.x - to.x) / nextLength) * blend;
        headingZ = headingZ * (1 - blend) + ((next.z - to.z) / nextLength) * blend;
      }
      const previous = points[index - 2];
      if (previous && along < TURN_BLEND_METRES) {
        const previousLength = Math.hypot(from.x - previous.x, from.z - previous.z) || 1;
        const blend = 0.5 * (1 - along / TURN_BLEND_METRES);
        headingX = headingX * (1 - blend) + ((from.x - previous.x) / previousLength) * blend;
        headingZ = headingZ * (1 - blend) + ((from.z - previous.z) / previousLength) * blend;
      }
      const size = Math.hypot(headingX, headingZ) || 1;
      return { x: from.x + (to.x - from.x) * share, z: from.z + (to.z - from.z) * share, headingX: headingX / size, headingZ: headingZ / size };
    }
    remaining -= length;
  }
  const last = points[points.length - 1];
  return { x: last.x, z: last.z, headingX: 1, headingZ: 0 };
}
