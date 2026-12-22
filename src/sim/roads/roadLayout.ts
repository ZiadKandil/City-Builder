import type { Rectangle } from "./roadFootprint";
import { isHighwayConnection } from "../highway/highwayLayout";
import type { RailView } from "../rail/railNetwork";
import type { LandView } from "../land/landTypes";
import {
  armDirections,
  CORNER_CENTRELINE_RADIUS_METRES,
  connectionCount,
  crossSectionAsStraight,
  crossSectionOf,
  DIRECTION_STEP,
  DIRECTIONS,
  HALF_TILE,
  isCorner,
  isStraight,
  isVertical,
  KERB_RETURN_RADIUS_METRES,
  EAST,
  NORTH,
  SOUTH,
  WEST,
  tileCentre,
  oppositeDirection,
  PARKING_BAYS_PER_SIDE_PER_TILE,
  ROUNDABOUT_ISLAND_RADIUS_METRES,
  ROUNDABOUT_OUTER_RADIUS_METRES,
  ROUNDABOUT_RING_RADIUS_METRES,
  travelLaneCount,
  type CrossSection,
  type Direction,
  type RoadTile,
} from "./roadTypes";

export interface RoadView {
  get(x: number, z: number): RoadTile | undefined;
  getAt?(x: number, z: number, level: number): RoadTile | undefined;
  widestCorridorHalf?(): number;
  buildingsBlocking?(rectangles: Rectangle[], tiles: Array<{ x: number; z: number }>): number[];
  railView?(): RailView | null;
  landView?(): LandView | null;
}

export type TileShape = "straight" | "dead-end" | "arc-corner" | "junction";

export interface ArmLayout {
  direction: Direction;
  section: CrossSection;
  start: number;
  end: number;
  parkingBuildOut: boolean;
  taper: CrossSection | null;
  edgeShift: number;
  startShift: number;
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

export interface RoundaboutGeometry {
  islandRadius: number;
  outerRadius: number;
  ringLanes: number;
  ringRadii: number[];
}

const ROUNDABOUT_RING_LANE_WIDTH_METRES = 3.5;
const ROUNDABOUT_ISLAND_CLEARANCE_METRES = 0.5;
const MAXIMUM_ROUNDABOUT_RING_LANES = 3;
const SMALL_ROUNDABOUT_WIDEST_CARRIAGEWAY_HALF_METRES = 6;

export function roundaboutGeometryOf(view: RoadView, tile: RoadTile): RoundaboutGeometry {
  let widestCarriagewayHalf = 0;
  let mostLanes = 1;
  for (const direction of armDirections(tile.connections)) {
    const section = armSection(view, tile, direction);
    widestCarriagewayHalf = Math.max(widestCarriagewayHalf, section.carriagewayHalf);
    mostLanes = Math.max(mostLanes, section.oneWay ? travelLaneCount(section) : section.lanesPerDirection);
  }
  const ringLanes = Math.min(MAXIMUM_ROUNDABOUT_RING_LANES, mostLanes);
  if (ringLanes === 1 && widestCarriagewayHalf <= SMALL_ROUNDABOUT_WIDEST_CARRIAGEWAY_HALF_METRES) {
    return { islandRadius: ROUNDABOUT_ISLAND_RADIUS_METRES, outerRadius: ROUNDABOUT_OUTER_RADIUS_METRES, ringLanes, ringRadii: [ROUNDABOUT_RING_RADIUS_METRES] };
  }
  const islandRadius = Math.max(ROUNDABOUT_ISLAND_RADIUS_METRES + 1, widestCarriagewayHalf - 2);
  const ringStart = islandRadius + ROUNDABOUT_ISLAND_CLEARANCE_METRES;
  const ringRadii = Array.from({ length: ringLanes }, (_, lane) => ringStart + ROUNDABOUT_RING_LANE_WIDTH_METRES * (lane + 0.5));
  return { islandRadius, outerRadius: ringStart + ROUNDABOUT_RING_LANE_WIDTH_METRES * ringLanes + 0.4, ringLanes, ringRadii };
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
  if (tile.roundabout) {
    const ring = roundaboutGeometryOf(view, tile);
    if (ring.outerRadius > ROUNDABOUT_OUTER_RADIUS_METRES) trim = Math.max(trim, ring.outerRadius + 1);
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
    if (trim > 0 || !isStraight(next.connections)) return { tile: next, distance: steps * HALF_TILE * 2 + offsetAlong(view, next, direction) - offsetAlong(view, tile, direction), trim };
    current = next;
  }
  return null;
}

function armSpan(view: RoadView, tile: RoadTile, direction: Direction): { start: number; end: number } {
  let start = armTrim(view, tile, direction);
  let end = armEdgeDistance(view, tile, direction);
  const ahead = nextCoreAlong(view, tile, direction);
  if (ahead) end = Math.min(end, ahead.distance - ahead.trim);
  if (isStraight(tile.connections)) {
    const behind = nextCoreAlong(view, tile, oppositeDirection(direction));
    if (behind) start = Math.max(start, behind.trim - behind.distance);
  }
  return { start, end };
}

const TAPER_WIDTH_DIFFERENCE_METRES = 0.05;

const SHIFT_DIFFERENCE_METRES = 0.01;

function canTaper(tile: RoadTile): boolean {
  return !tile.level && !tile.ramp && !tile.uTurn && !tile.busBay && !tile.crossing && !tile.cityGate && tile.oneWayFrom === undefined && tile.kind !== "footpath";
}

export function canShiftRoad(tile: RoadTile): boolean {
  return isStraight(tile.connections) && canTaper(tile) && !tile.underpass && !isHighwayConnection(tile);
}

export function roadShiftOf(tile: RoadTile): number {
  return canShiftRoad(tile) ? tile.shift ?? 0 : 0;
}

export function shiftNormalOf(tile: RoadTile): { x: number; z: number } {
  return tile.connections & (NORTH | SOUTH) ? { x: 1, z: 0 } : { x: 0, z: 1 };
}

export function canShiftJunction(tile: RoadTile): boolean {
  return shapeOf(tile) === "junction" && !tile.level && !tile.ramp && !tile.underpass && !tile.cityGate && tile.kind !== "footpath" && !isHighwayConnection(tile);
}

function strongestShiftAmong(view: RoadView, tile: RoadTile, directions: Direction[]): number {
  let strongest = 0;
  for (const direction of directions) {
    if (!(tile.connections & direction)) continue;
    const neighbour = neighbourOf(view, tile, direction);
    if (!neighbour || !(neighbour.connections & oppositeDirection(direction)) || !canShiftRoad(neighbour)) continue;
    const shift = roadShiftOf(neighbour);
    if (Math.abs(shift) > Math.abs(strongest)) strongest = shift;
  }
  return strongest;
}

export function centreOffsetOf(view: RoadView, tile: RoadTile): { x: number; z: number } {
  if (canShiftJunction(tile)) return { x: strongestShiftAmong(view, tile, [NORTH, SOUTH]), z: strongestShiftAmong(view, tile, [EAST, WEST]) };
  const shift = roadShiftOf(tile);
  const normal = shiftNormalOf(tile);
  return { x: normal.x * shift, z: normal.z * shift };
}

export function roadCentreOf(view: RoadView, tile: RoadTile): { x: number; z: number } {
  const offset = centreOffsetOf(view, tile);
  return { x: tileCentre(tile.x) + offset.x, z: tileCentre(tile.z) + offset.z };
}

function offsetAlong(view: RoadView, tile: RoadTile, direction: Direction): number {
  const step = DIRECTION_STEP[direction];
  const offset = centreOffsetOf(view, tile);
  return step.dx * offset.x + step.dz * offset.z;
}

export function armEdgeDistance(view: RoadView, tile: RoadTile, direction: Direction): number {
  return HALF_TILE - offsetAlong(view, tile, direction);
}

export function shiftSideSign(tile: RoadTile, direction: Direction): number {
  const step = DIRECTION_STEP[direction];
  const normal = shiftNormalOf(tile);
  return normal.x * -step.dz + normal.z * step.dx;
}

export function edgeShiftToward(view: RoadView, tile: RoadTile, direction: Direction): number {
  if (!canShiftRoad(tile) || !(tile.connections & direction)) return 0;
  const own = roadShiftOf(tile);
  const neighbour = neighbourOf(view, tile, direction);
  const connected = !!neighbour && (neighbour.connections & oppositeDirection(direction)) !== 0;
  if (connected && canShiftJunction(neighbour!)) {
    const junctionOffset = centreOffsetOf(view, neighbour!);
    const normal = shiftNormalOf(tile);
    return normal.x * junctionOffset.x + normal.z * junctionOffset.z - own;
  }
  const ahead = nextCoreAlong(view, tile, direction);
  if (ahead && ahead.distance - ahead.trim < HALF_TILE - 0.01) {
    const coreOffset = canShiftJunction(ahead.tile) ? centreOffsetOf(view, ahead.tile) : { x: 0, z: 0 };
    const normal = shiftNormalOf(tile);
    return normal.x * coreOffset.x + normal.z * coreOffset.z - own;
  }
  const sharesBorder = connected && canShiftRoad(neighbour!) && isVertical(direction) === !!(neighbour!.connections & (NORTH | SOUTH));
  const border = sharesBorder ? (own + roadShiftOf(neighbour!)) / 2 : 0;
  return border - own;
}

export function taperSectionToward(view: RoadView, tile: RoadTile, direction: Direction): CrossSection | null {
  if (!isStraight(tile.connections) || !(tile.connections & direction) || !canTaper(tile)) return null;
  if (view.railView?.()?.get(tile.x, tile.z)) return null;
  const neighbour = neighbourOf(view, tile, direction);
  if (!neighbour || !canTaper(neighbour) || !(neighbour.connections & oppositeDirection(direction))) return null;
  if (!isStraight(neighbour.connections) && connectionCount(neighbour.connections) !== 1) return null;
  const own = crossSectionOf(tile);
  const wider = crossSectionAsStraight(neighbour, direction);
  return wider.carriagewayHalf > own.carriagewayHalf + TAPER_WIDTH_DIFFERENCE_METRES ? wider : null;
}

export function hasTaper(view: RoadView, tile: RoadTile): boolean {
  return armDirections(tile.connections).some((direction) => taperSectionToward(view, tile, direction) !== null || Math.abs(edgeShiftToward(view, tile, direction)) > SHIFT_DIFFERENCE_METRES);
}

function hasParkingBeyond(view: RoadView, tile: RoadTile, direction: Direction): boolean {
  const neighbour = neighbourOf(view, tile, direction);
  return !!neighbour && isStraight(neighbour.connections) && (neighbour.connections & oppositeDirection(direction)) !== 0;
}

export function parkingBaysOf(view: RoadView, tile: RoadTile): number {
  if (!tile.parking || tile.crossing || tile.busBay || tile.ramp || tile.level || !isStraight(tile.connections)) return 0;
  if (hasTaper(view, tile)) return 0;
  let bays = 0;
  for (const direction of armDirections(tile.connections)) if (hasParkingBeyond(view, tile, direction)) bays += PARKING_BAYS_PER_SIDE_PER_TILE;
  return bays;
}

interface VersionedCache<Value> {
  version: number;
  entries: Map<RoadTile, Value>;
}

function versionOf(view: RoadView): number | null {
  const version = (view as { version?: unknown }).version;
  return typeof version === "number" ? version : null;
}

export function cachedPerTile<Value>(caches: WeakMap<RoadView, VersionedCache<Value>>, view: RoadView, tile: RoadTile, compute: () => Value): Value {
  const version = versionOf(view);
  if (version === null) return compute();
  let cache = caches.get(view);
  if (!cache || cache.version !== version) {
    cache = { version, entries: new Map() };
    caches.set(view, cache);
  }
  const cached = cache.entries.get(tile);
  if (cached !== undefined) return cached;
  const value = compute();
  cache.entries.set(tile, value);
  return value;
}

const layoutCaches = new WeakMap<RoadView, VersionedCache<TileLayout>>();

export function layoutTile(view: RoadView, tile: RoadTile): TileLayout {
  return cachedPerTile(layoutCaches, view, tile, () => computeTileLayout(view, tile));
}

function computeTileLayout(view: RoadView, tile: RoadTile): TileLayout {
  const shape = shapeOf(tile);
  const section = crossSectionOf(tile);
  const arms: ArmLayout[] = [];
  for (const direction of armDirections(tile.connections)) {
    const section = armSection(view, tile, direction);
    const edgeShift = edgeShiftToward(view, tile, direction);
    const taper = taperSectionToward(view, tile, direction) ?? (Math.abs(edgeShift) > SHIFT_DIFFERENCE_METRES ? section : null);
    arms.push({ direction, section, ...armSpan(view, tile, direction), parkingBuildOut: !taper && section.parkingWidth > 0 && !tile.busBay && !hasParkingBeyond(view, tile, direction), taper, edgeShift, startShift: 0 });
  }
  if (shape === "straight") {
    for (const arm of arms) {
      const opposite = arms.find((candidate) => candidate.direction === oppositeDirection(arm.direction));
      if (!opposite || opposite.end - opposite.start > 0.01) continue;
      const core = nextCoreAlong(view, tile, opposite.direction);
      const normal = shiftNormalOf(tile);
      const coreOffset = core ? centreOffsetOf(view, core.tile) : { x: 0, z: 0 };
      const startShift = normal.x * coreOffset.x + normal.z * coreOffset.z - roadShiftOf(tile);
      if (Math.abs(startShift) <= SHIFT_DIFFERENCE_METRES) continue;
      arm.startShift = startShift;
      arm.taper ??= arm.section;
      arm.parkingBuildOut = false;
    }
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
