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
  type CrossSection,
  type Direction,
  type RoadTile,
} from "./roadTypes";

export interface RoadView {
  get(x: number, z: number): RoadTile | undefined;
}

export type TileShape = "straight" | "dead-end" | "arc-corner" | "junction";

export interface ArmLayout {
  direction: Direction;
  section: CrossSection;
  start: number;
  end: number;
}

export interface TileLayout {
  tile: RoadTile;
  shape: TileShape;
  section: CrossSection;
  arms: ArmLayout[];
  coreExtent: Record<Direction, number>;
}

const ARC_MAX_CORRIDOR_HALF = CORNER_CENTRELINE_RADIUS_METRES - 1;

export function neighbourOf(view: RoadView, tile: RoadTile, direction: Direction): RoadTile | undefined {
  const step = DIRECTION_STEP[direction];
  return view.get(tile.x + step.dx, tile.z + step.dz);
}

export function shapeOf(tile: RoadTile): TileShape {
  const count = connectionCount(tile.connections);
  if (count <= 1) return "dead-end";
  if (isStraight(tile.connections)) return "straight";
  if (isCorner(tile.connections) && crossSectionOf(tile).corridorHalf <= ARC_MAX_CORRIDOR_HALF) return "arc-corner";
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
  if (shape === "arc-corner") return HALF_TILE;
  let trim = 0;
  for (const other of armDirections(tile.connections)) {
    if (isVertical(other) === isVertical(direction)) continue;
    const section = armSection(view, tile, other);
    trim = Math.max(trim, section.corridorHalf, section.carriagewayHalf + KERB_RETURN_RADIUS_METRES);
  }
  return trim;
}

export function overhangInto(view: RoadView, tile: RoadTile, direction: Direction): number {
  const neighbour = neighbourOf(view, tile, direction);
  if (!neighbour) return 0;
  const back = oppositeDirection(direction);
  if (!(neighbour.connections & back)) return 0;
  return Math.max(0, armTrim(view, neighbour, back) - HALF_TILE);
}

export function layoutTile(view: RoadView, tile: RoadTile): TileLayout {
  const shape = shapeOf(tile);
  const section = crossSectionOf(tile);
  const arms: ArmLayout[] = [];
  for (const direction of armDirections(tile.connections)) {
    arms.push({
      direction,
      section: armSection(view, tile, direction),
      start: armTrim(view, tile, direction),
      end: HALF_TILE - overhangInto(view, tile, direction),
    });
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
  for (const direction of armDirections(tile.connections)) {
    const neighbour = neighbourOf(view, tile, direction);
    if (!neighbour || !(neighbour.connections & oppositeDirection(direction))) continue;
    const total = armTrim(view, tile, direction) + armTrim(view, neighbour, oppositeDirection(direction));
    if (total > HALF_TILE * 2 + 0.01) return neighbour;
  }
  return null;
}
