import { arcPoints, appendPoints, PolylinePath, type PathPoint } from "../traffic/pathGeometry";
import { DIRECTION_STEP, DIRECTIONS, HALF_TILE, oppositeDirection, tileCentre, tileKey, type Direction } from "../roads/roadTypes";
import type { Rectangle } from "../roads/roadFootprint";
import type { RailTile } from "./railTypes";

export const CAR_LENGTH_METRES = 15.5;
export const CAR_GAP_METRES = 0.8;
export const CARS_PER_TRAIN = 3;
export const TRAIN_LENGTH_METRES = CARS_PER_TRAIN * CAR_LENGTH_METRES + (CARS_PER_TRAIN - 1) * CAR_GAP_METRES;
const TRACK_END_MARGIN_METRES = 1.5;
const CORNER_SEGMENTS = 10;
const STATION_REACH_BEYOND_LOT_METRES = 9;
export const CROSSOVER_LENGTH_METRES = 26;
const CROSSOVER_CLEARANCE_METRES = 4;
const SHORTEST_RUN_METRES = TRAIN_LENGTH_METRES + CROSSOVER_LENGTH_METRES + 12;

export interface RailStation {
  buildingId: number;
  lot: Rectangle;
  entranceX: number;
  entranceZ: number;
}

export interface LevelCrossingSite {
  tileKey: string;
  x: number;
  z: number;
  roadHalfWidth: number;
}

export interface LineStation {
  buildingId: number;
  along: number;
  entranceX: number;
  entranceZ: number;
}

export interface LineCrossing {
  tileKey: string;
  along: number;
  roadHalfWidth: number;
}

export interface RailLineGeometry {
  id: number;
  closed: boolean;
  tileKeys: string[];
  centreline: PolylinePath;
  curves: Array<{ from: number; to: number }>;
  stations: LineStation[];
  crossings: LineCrossing[];
  running: boolean;
  problem: string | null;
}

function connectionList(tile: RailTile): Direction[] {
  return DIRECTIONS.filter((direction) => (tile.connections & direction) !== 0);
}

function neighbourKey(tile: RailTile, direction: Direction): string {
  const step = DIRECTION_STEP[direction];
  return tileKey(tile.x + step.dx, tile.z + step.dz);
}

function edgePoint(tile: RailTile, direction: Direction, inset = 0): PathPoint {
  const step = DIRECTION_STEP[direction];
  return { x: tileCentre(tile.x) + step.dx * (HALF_TILE - inset), z: tileCentre(tile.z) + step.dz * (HALF_TILE - inset) };
}

function pathLengthOf(points: PathPoint[]): number {
  let total = 0;
  for (let index = 1; index < points.length; index++) total += Math.hypot(points[index].x - points[index - 1].x, points[index].z - points[index - 1].z);
  return total;
}

interface TileStep {
  tile: RailTile;
  entry: Direction | null;
  exit: Direction | null;
}

function orderComponent(tiles: Map<string, RailTile>, start: RailTile, visited: Set<string>): { steps: TileStep[]; closed: boolean } {
  const steps: TileStep[] = [];
  let current: RailTile | undefined = start;
  let cameFrom: Direction | null = null;
  const startKey = tileKey(start.x, start.z);
  let closed = false;
  while (current) {
    const key = tileKey(current.x, current.z);
    if (visited.has(key)) {
      closed = key === startKey && steps.length > 2;
      break;
    }
    visited.add(key);
    const exits = connectionList(current).filter((direction) => direction !== cameFrom && tiles.has(neighbourKey(current!, direction)));
    const exit = exits[0] ?? null;
    steps.push({ tile: current, entry: cameFrom, exit });
    if (exit === null) break;
    const next = tiles.get(neighbourKey(current, exit));
    cameFrom = oppositeDirection(exit);
    current = next;
  }
  if (closed) steps[0] = { ...steps[0], entry: oppositeDirection(steps[steps.length - 1].exit!) };
  return { steps, closed };
}

function centrelineOf(steps: TileStep[], closed: boolean): { points: PathPoint[]; curves: Array<{ from: number; to: number }> } {
  const points: PathPoint[] = [];
  const curves: Array<{ from: number; to: number }> = [];
  for (const { tile, entry, exit } of steps) {
    const centre = { x: tileCentre(tile.x), z: tileCentre(tile.z) };
    const start = entry !== null ? edgePoint(tile, entry) : exit !== null ? edgePoint(tile, oppositeDirection(exit), TRACK_END_MARGIN_METRES) : centre;
    const end = exit !== null ? edgePoint(tile, exit) : entry !== null ? edgePoint(tile, oppositeDirection(entry), TRACK_END_MARGIN_METRES) : centre;
    const isCorner = entry !== null && exit !== null && entry !== oppositeDirection(exit);
    const before = pathLengthOf(points);
    if (isCorner) {
      const entryStep = DIRECTION_STEP[entry];
      const exitStep = DIRECTION_STEP[exit];
      const pivot = { x: centre.x + (entryStep.dx + exitStep.dx) * HALF_TILE, z: centre.z + (entryStep.dz + exitStep.dz) * HALF_TILE };
      appendPoints(points, arcPoints(pivot, start, end, CORNER_SEGMENTS));
      curves.push({ from: before, to: pathLengthOf(points) });
    } else {
      appendPoints(points, [start, end]);
    }
  }
  if (closed && points.length > 0) points.push({ ...points[0] });
  return { points, curves };
}

function stationAlong(centreline: PolylinePath, station: RailStation): number | null {
  const lot = station.lot;
  const centre = { x: (lot.minX + lot.maxX) / 2, z: (lot.minZ + lot.maxZ) / 2 };
  const closest = centreline.closestDistanceTo(centre);
  const sample = centreline.sample(closest.along);
  const runsAlongX = Math.abs(sample.headingX) > Math.abs(sample.headingZ);
  const lengthAlongTrack = runsAlongX ? lot.maxX - lot.minX : lot.maxZ - lot.minZ;
  const depthAcrossTrack = runsAlongX ? lot.maxZ - lot.minZ : lot.maxX - lot.minX;
  if (lengthAlongTrack < depthAcrossTrack) return null;
  const across = runsAlongX ? Math.abs(centre.z - sample.z) : Math.abs(centre.x - sample.x);
  if (across > depthAcrossTrack / 2 + STATION_REACH_BEYOND_LOT_METRES) return null;
  const alongOffset = runsAlongX ? Math.abs(centre.x - sample.x) : Math.abs(centre.z - sample.z);
  if (alongOffset > 1) return null;
  return closest.along;
}

export function railLinesOf(rails: Iterable<RailTile>, stations: RailStation[], crossings: LevelCrossingSite[]): RailLineGeometry[] {
  const tiles = new Map<string, RailTile>();
  for (const tile of rails) if (tile.connections !== 0) tiles.set(tileKey(tile.x, tile.z), tile);
  const visited = new Set<string>();
  const ordered = [...tiles.values()].sort((first, second) => first.z - second.z || first.x - second.x);
  const starts = [...ordered.filter((tile) => connectionList(tile).filter((direction) => tiles.has(neighbourKey(tile, direction))).length <= 1), ...ordered];
  const lines: RailLineGeometry[] = [];
  const claimedStations = new Set<number>();
  for (const start of starts) {
    if (visited.has(tileKey(start.x, start.z))) continue;
    const { steps, closed } = orderComponent(tiles, start, visited);
    if (steps.length < 2) continue;
    const { points, curves } = centrelineOf(steps, closed);
    const centreline = new PolylinePath(points);
    const tileKeys = steps.map((step) => tileKey(step.tile.x, step.tile.z));
    const lineStations: LineStation[] = [];
    for (const station of stations) {
      if (claimedStations.has(station.buildingId)) continue;
      const along = stationAlong(centreline, station);
      if (along === null) continue;
      if (lineStations.some((existing) => Math.abs(existing.along - along) < TRAIN_LENGTH_METRES)) continue;
      claimedStations.add(station.buildingId);
      lineStations.push({ buildingId: station.buildingId, along, entranceX: station.entranceX, entranceZ: station.entranceZ });
    }
    lineStations.sort((first, second) => first.along - second.along);
    const tileSet = new Set(tileKeys);
    const lineCrossings = crossings.filter((crossing) => tileSet.has(crossing.tileKey)).map((crossing) => ({ tileKey: crossing.tileKey, roadHalfWidth: crossing.roadHalfWidth, along: centreline.closestDistanceTo({ x: crossing.x, z: crossing.z }).along }));
    let problem: string | null = null;
    if (lineStations.length < 2) problem = lineStations.length === 0 ? "No train station beside this line yet. Build two to start trains." : "Only one station on this line. Build another to start trains.";
    else if (!closed && lineStations[lineStations.length - 1].along - lineStations[0].along < SHORTEST_RUN_METRES) problem = "The stations are too close together. Spread them further apart.";
    lines.push({ id: lines.length, closed, tileKeys, centreline, curves, stations: lineStations, crossings: lineCrossings, running: problem === null, problem });
  }
  return lines;
}

export function crossoverClearanceMetres(): number {
  return CROSSOVER_CLEARANCE_METRES;
}
