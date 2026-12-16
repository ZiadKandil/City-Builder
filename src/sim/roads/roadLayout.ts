import type { Rectangle } from "./roadFootprint";
import {
  armDirections,
  CORNER_CENTRELINE_RADIUS_METRES,
  connectionCount,
  crossSectionOf,
  DIRECTION_STEP,
  DIRECTIONS,
  HALF_TILE,
  isCorner,
  isStraight,
  isVertical,
  KERB_RETURN_RADIUS_METRES,
  oppositeDirection,
  PARKING_BAYS_PER_SIDE_PER_TILE,
  type CrossSection,
  type Direction,
  type RoadTile,
} from "./roadTypes";

export interface RoadView {
  get(x: number, z: number): RoadTile | undefined;
  getAt?(x: number, z: number, level: number): RoadTile | undefined;
  widestCorridorHalf?(): number;
  buildingsBlocking?(rectangles: Rectangle[], tiles: Array<{ x: number; z: number }>): number[];
}

export type TileShape = "straight" | "dead-end" | "arc-corner" | "junction";

export interface ArmLayout {
  direction: Direction;
  section: CrossSection;
  start: number;
  end: number;
  parkingBuildOut: boolean;
}

export interface TileLayout {
  tile: RoadTile;
  shape: TileShape;
  section: CrossSection;
  arms: ArmLayout[];
  coreExtent: Record<Direction, number>;
}

const MINIMUM_INNER_KERB_RADIUS_METRES = 1.5;

export function cornerCentrelineRadius(section: CrossSection): number {
  return Math.max(CORNER_CENTRELINE_RADIUS_METRES, section.carriagewayHalf + MINIMUM_INNER_KERB_RADIUS_METRES);
}

export function neighbourOf(view: RoadView, tile: RoadTile, direction: Direction): RoadTile | undefined {
  const step = DIRECTION_STEP[direction];
  const x = tile.x + step.dx;
  const z = tile.z + step.dz;
  if (tile.level) {
    const sameLevel = view.getAt?.(x, z, tile.level);
    if (sameLevel) return sameLevel;
    const ground = view.get(x, z);
    return ground?.ramp && ground.ramp.level === tile.level && ground.ramp.step === 1 && ground.ramp.towards === oppositeDirection(direction) ? ground : undefined;
  }
  if (tile.ramp && tile.ramp.step === 1 && direction === tile.ramp.towards) return view.getAt?.(x, z, tile.ramp.level);
  return view.get(x, z);
}

export function shapeOf(tile: RoadTile): TileShape {
  const count = connectionCount(tile.connections);
  if (count <= 1) return "dead-end";
  if (isStraight(tile.connections)) return "straight";
  if (isCorner(tile.connections)) return "arc-corner";
  return "junction";
}

export function armSection(view: RoadView, tile: RoadTile, direction: Direction): CrossSection {
  if (shapeOf(tile) !== "junction") return crossSectionOf(tile);
  const neighbour = neighbourOf(view, tile, direction);
  if (!neighbour) return crossSectionOf(tile);
  return crossSectionOf({ ...neighbour, connections: tile.connections });
}

export function armTrim(view: RoadView, tile: RoadTile, direction: Direction): number {
  const shape = shapeOf(tile);
  if (shape === "straight" || shape === "dead-end") return 0;
  if (shape === "arc-corner") return cornerCentrelineRadius(crossSectionOf(tile));
  let trim = 0;
  for (const other of armDirections(tile.connections)) {
    if (isVertical(other) === isVertical(direction)) continue;
    const section = armSection(view, tile, other);
    trim = Math.max(trim, section.corridorHalf, section.carriagewayHalf + KERB_RETURN_RADIUS_METRES);
  }
  return trim;
}

const MAXIMUM_INTRUSION_WALK_TILES = 12;

interface CoreAlongRoad {
  tile: RoadTile;
  distance: number;
  trim: number;
}

function nextCoreAlong(view: RoadView, tile: RoadTile, direction: Direction): CoreAlongRoad | null {
  const back = oppositeDirection(direction);
  let current = tile;
  for (let steps = 1; steps <= MAXIMUM_INTRUSION_WALK_TILES; steps++) {
    if (!(current.connections & direction)) return null;
    const next = neighbourOf(view, current, direction);
    if (!next || !(next.connections & back)) return null;
    const trim = armTrim(view, next, back);
    if (trim > 0 || !isStraight(next.connections)) return { tile: next, distance: steps * HALF_TILE * 2, trim };
    current = next;
  }
  return null;
}

function armSpan(view: RoadView, tile: RoadTile, direction: Direction): { start: number; end: number } {
  let start = armTrim(view, tile, direction);
  let end = HALF_TILE;
  const ahead = nextCoreAlong(view, tile, direction);
  if (ahead) end = Math.min(end, ahead.distance - ahead.trim);
  if (isStraight(tile.connections)) {
    const behind = nextCoreAlong(view, tile, oppositeDirection(direction));
    if (behind) start = Math.max(start, behind.trim - behind.distance);
  }
  return { start, end };
}

function hasParkingBeyond(view: RoadView, tile: RoadTile, direction: Direction): boolean {
  const neighbour = neighbourOf(view, tile, direction);
  return !!neighbour && isStraight(neighbour.connections) && (neighbour.connections & oppositeDirection(direction)) !== 0;
}

export function parkingBaysOf(view: RoadView, tile: RoadTile): number {
  if (!tile.parking || tile.crossing || tile.busBay || tile.ramp || tile.level || !isStraight(tile.connections)) return 0;
  let bays = 0;
  for (const direction of armDirections(tile.connections)) if (hasParkingBeyond(view, tile, direction)) bays += PARKING_BAYS_PER_SIDE_PER_TILE;
  return bays;
}

export function layoutTile(view: RoadView, tile: RoadTile): TileLayout {
  const shape = shapeOf(tile);
  const section = crossSectionOf(tile);
  const arms: ArmLayout[] = [];
  for (const direction of armDirections(tile.connections)) {
    const section = armSection(view, tile, direction);
    arms.push({ direction, section, ...armSpan(view, tile, direction), parkingBuildOut: section.parkingWidth > 0 && !tile.busBay && !hasParkingBeyond(view, tile, direction) });
  }
  const coreExtent = { 1: 0, 2: 0, 4: 0, 8: 0 } as Record<Direction, number>;
  if (shape === "junction") {
    for (const direction of DIRECTIONS) {
      const arm = arms.find((candidate) => candidate.direction === direction);
      if (arm) {
        coreExtent[direction] = arm.start;
        continue;
      }
      let extent = 0;
      for (const other of arms) if (isVertical(other.direction) !== isVertical(direction)) extent = Math.max(extent, other.section.carriagewayHalf);
      coreExtent[direction] = extent;
    }
  }
  return { tile, shape, section, arms, coreExtent };
}

export function junctionSpacingProblem(view: RoadView, tile: RoadTile): RoadTile | null {
  if (isStraight(tile.connections)) {
    const [first, second] = armDirections(tile.connections);
    const ahead = nextCoreAlong(view, tile, first);
    const behind = nextCoreAlong(view, tile, second);
    if (ahead && behind && ahead.trim + behind.trim > ahead.distance + behind.distance + 0.01) return ahead.trim >= behind.trim ? ahead.tile : behind.tile;
    return null;
  }
  for (const direction of armDirections(tile.connections)) {
    const ahead = nextCoreAlong(view, tile, direction);
    if (ahead && armTrim(view, tile, direction) + ahead.trim > ahead.distance + 0.01) return ahead.tile;
  }
  return null;
}
