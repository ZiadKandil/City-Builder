import { armEdgeDistance, cachedPerTile, layoutTile, neighbourOf, roadCentreOf, roundaboutGeometryOf, type RoadView } from "./roadLayout";
import { armDirections, DIRECTION_STEP, HALF_TILE, roadKey, isVertical, reachInTiles, type RoadTile } from "./roadTypes";

const ROUNDABOUT_FOOTPRINT_SLICES = 6;

export interface Rectangle {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const OVERLAP_TOLERANCE_METRES = 0.05;

const footprintCaches = new WeakMap<RoadView, { version: number; entries: Map<RoadTile, Rectangle[]> }>();

export function roadFootprint(view: RoadView, tile: RoadTile): Rectangle[] {
  return cachedPerTile(footprintCaches, view, tile, () => computeRoadFootprint(view, tile));
}

function computeRoadFootprint(view: RoadView, tile: RoadTile): Rectangle[] {
  const layout = layoutTile(view, tile);
  const shiftedCentre = roadCentreOf(view, tile);
  const centreX = shiftedCentre.x;
  const centreZ = shiftedCentre.z;
  const rectangles: Rectangle[] = [];
  let coreHalf = layout.section.corridorHalf;
  const behindCentre = layout.shape === "dead-end" ? layout.section.pavementWidth : 0;
  for (const arm of layout.arms) {
    coreHalf = Math.max(coreHalf, arm.section.corridorHalf);
    const ownHalf = arm.section.corridorHalf;
    const edgeHalf = arm.taper?.corridorHalf ?? ownHalf;
    const low = Math.min(-ownHalf, arm.startShift - ownHalf, arm.edgeShift - edgeHalf);
    const high = Math.max(ownHalf, arm.startShift + ownHalf, arm.edgeShift + edgeHalf);
    const step = DIRECTION_STEP[arm.direction];
    const nearX = centreX - step.dx * behindCentre;
    const nearZ = centreZ - step.dz * behindCentre;
    const edge = armEdgeDistance(view, tile, arm.direction);
    const farX = centreX + step.dx * edge;
    const farZ = centreZ + step.dz * edge;
    if (isVertical(arm.direction)) rectangles.push({ minX: centreX + low, maxX: centreX + high, minZ: Math.min(nearZ, farZ), maxZ: Math.max(nearZ, farZ) });
    else rectangles.push({ minX: Math.min(nearX, farX), maxX: Math.max(nearX, farX), minZ: centreZ + low, maxZ: centreZ + high });
  }
  if (layout.shape === "junction" || layout.shape === "arc-corner" || layout.arms.length === 0) {
    rectangles.push({ minX: centreX - coreHalf, maxX: centreX + coreHalf, minZ: centreZ - coreHalf, maxZ: centreZ + coreHalf });
  }
  if (layout.shape === "junction" && tile.roundabout) {
    const ring = roundaboutGeometryOf(view, tile);
    const radius = ring.outerRadius + Math.max(0, ...layout.arms.map((arm) => arm.section.pavementWidth));
    for (let slice = 0; slice < ROUNDABOUT_FOOTPRINT_SLICES; slice++) {
      const angle = ((slice + 0.5) / ROUNDABOUT_FOOTPRINT_SLICES) * (Math.PI / 2);
      const halfX = radius * Math.cos(angle);
      const halfZ = radius * Math.sin(angle);
      rectangles.push({ minX: centreX - halfX, maxX: centreX + halfX, minZ: centreZ - halfZ, maxZ: centreZ + halfZ });
    }
  }
  return rectangles;
}

export function rectanglesOverlap(first: Rectangle, second: Rectangle, tolerance = OVERLAP_TOLERANCE_METRES): boolean {
  return first.minX < second.maxX - tolerance && second.minX < first.maxX - tolerance && first.minZ < second.maxZ - tolerance && second.minZ < first.maxZ - tolerance;
}

export function footprintsOverlap(first: Rectangle[], second: Rectangle[]): boolean {
  for (const a of first) for (const b of second) if (rectanglesOverlap(a, b)) return true;
  return false;
}

export function tilesWithinConnectionSteps(view: RoadView, tile: RoadTile, maxSteps: number): Set<string> {
  const reached = new Set<string>([roadKey(tile)]);
  let frontier: RoadTile[] = [tile];
  for (let step = 0; step < maxSteps; step++) {
    const next: RoadTile[] = [];
    for (const current of frontier) {
      for (const direction of armDirections(current.connections)) {
        const neighbour = neighbourOf(view, current, direction);
        if (!neighbour) continue;
        const key = roadKey(neighbour);
        if (reached.has(key)) continue;
        reached.add(key);
        next.push(neighbour);
      }
    }
    frontier = next;
  }
  return reached;
}

export function pointInsideRoad(view: RoadView, x: number, z: number, margin: number): boolean {
  const tileX = Math.floor(x / (HALF_TILE * 2));
  const tileZ = Math.floor(z / (HALF_TILE * 2));
  const reach = reachInTiles(view.widestCorridorHalf?.() ?? HALF_TILE * 2);
  for (let dz = -reach; dz <= reach; dz++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const tile = view.get(tileX + dx, tileZ + dz);
      if (!tile) continue;
      for (const rectangle of roadFootprint(view, tile)) {
        if (x >= rectangle.minX - margin && x <= rectangle.maxX + margin && z >= rectangle.minZ - margin && z <= rectangle.maxZ + margin) return true;
      }
    }
  }
  return false;
}
