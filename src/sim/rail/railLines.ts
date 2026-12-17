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
  componentId: number;
  tileConnections: ReadonlyMap<string, RailTile>;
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

export interface RailTrackPiece {
  centreline: PolylinePath;
  closed: boolean;
  stations: LineStation[];
  crossings: LineCrossing[];
  bufferAtStart: boolean;
  bufferAtEnd: boolean;
  junctionTileKey: string | null;
}

export interface RailNetworkLayout {
  lines: RailLineGeometry[];
  tracks: RailTrackPiece[];
}

const MOST_ROUTES_PER_NETWORK = 60;

function linkedDirections(tiles: Map<string, RailTile>, tile: RailTile): Direction[] {
  return connectionList(tile).filter((direction) => {
    const neighbour = tiles.get(neighbourKey(tile, direction));
    return !!neighbour && (neighbour.connections & oppositeDirection(direction)) !== 0;
  });
}

function componentsOf(tiles: Map<string, RailTile>): RailTile[][] {
  const seen = new Set<string>();
  const components: RailTile[][] = [];
  const ordered = [...tiles.values()].sort((first, second) => first.z - second.z || first.x - second.x);
  for (const start of ordered) {
    if (seen.has(tileKey(start.x, start.z))) continue;
    const component: RailTile[] = [];
    const queue = [start];
    seen.add(tileKey(start.x, start.z));
    while (queue.length > 0) {
      const tile = queue.pop()!;
      component.push(tile);
      for (const direction of linkedDirections(tiles, tile)) {
        const key = neighbourKey(tile, direction);
        if (seen.has(key)) continue;
        seen.add(key);
        queue.push(tiles.get(key)!);
      }
    }
    components.push(component.sort((first, second) => first.z - second.z || first.x - second.x));
  }
  return components;
}

function routesThrough(tiles: Map<string, RailTile>, component: RailTile[]): TileStep[][] {
  const terminals = component.filter((tile) => linkedDirections(tiles, tile).length <= 1);
  const terminalIndex = new Map(terminals.map((tile, index) => [tileKey(tile.x, tile.z), index]));
  const routes: TileStep[][] = [];
  const onPath = new Set<string>();
  const steps: TileStep[] = [];
  const walk = (tile: RailTile, entry: Direction | null, startIndex: number): void => {
    if (routes.length >= MOST_ROUTES_PER_NETWORK) return;
    const key = tileKey(tile.x, tile.z);
    onPath.add(key);
    const exits = linkedDirections(tiles, tile).filter((direction) => direction !== entry && !onPath.has(neighbourKey(tile, direction)));
    const endIndex = terminalIndex.get(key);
    if (entry !== null && endIndex !== undefined && endIndex > startIndex) routes.push([...steps, { tile, entry, exit: null }]);
    for (const exit of exits) {
      steps.push({ tile, entry, exit });
      walk(tiles.get(neighbourKey(tile, exit))!, oppositeDirection(exit), startIndex);
      steps.pop();
    }
    onPath.delete(key);
  };
  terminals.forEach((terminal, index) => walk(terminal, null, index));
  return routes;
}

function stationsAlong(centreline: PolylinePath, stations: RailStation[]): LineStation[] {
  const found: LineStation[] = [];
  for (const station of stations) {
    const along = stationAlong(centreline, station);
    if (along === null) continue;
    if (found.some((existing) => Math.abs(existing.along - along) < TRAIN_LENGTH_METRES)) continue;
    found.push({ buildingId: station.buildingId, along, entranceX: station.entranceX, entranceZ: station.entranceZ });
  }
  return found.sort((first, second) => first.along - second.along);
}

function crossingsAlong(centreline: PolylinePath, tileKeys: string[], crossings: LevelCrossingSite[]): LineCrossing[] {
  const tileSet = new Set(tileKeys);
  return crossings.filter((crossing) => tileSet.has(crossing.tileKey)).map((crossing) => ({ tileKey: crossing.tileKey, roadHalfWidth: crossing.roadHalfWidth, along: centreline.closestDistanceTo({ x: crossing.x, z: crossing.z }).along }));
}

function problemOf(stations: LineStation[], closed: boolean): string | null {
  if (stations.length < 2) return stations.length === 0 ? "No train station beside this line yet. Build two to start trains." : "Only one station on this line. Build another to start trains.";
  if (!closed && stations[stations.length - 1].along - stations[0].along < SHORTEST_RUN_METRES) return "The stations are too close together. Spread them further apart.";
  return null;
}

function stepsAlongChain(tiles: Map<string, RailTile>, first: RailTile, entry: Direction | null, isNode: (tile: RailTile) => boolean): TileStep[] {
  const steps: TileStep[] = [];
  let current: RailTile | undefined = first;
  let cameFrom = entry;
  while (current && !isNode(current)) {
    const exit: Direction | null = linkedDirections(tiles, current).find((direction) => direction !== cameFrom) ?? null;
    steps.push({ tile: current, entry: cameFrom, exit });
    if (exit === null) break;
    const next = tiles.get(neighbourKey(current, exit));
    if (next && isNode(next)) break;
    cameFrom = oppositeDirection(exit);
    current = next;
  }
  return steps;
}

function branchedTracks(tiles: Map<string, RailTile>, component: RailTile[], stations: RailStation[], crossings: LevelCrossingSite[]): RailTrackPiece[] {
  const isJunction = (tile: RailTile) => linkedDirections(tiles, tile).length > 2;
  const tracks: RailTrackPiece[] = [];
  const covered = new Set<string>();
  const addChain = (steps: TileStep[]) => {
    if (steps.length === 0) return;
    for (const step of steps) covered.add(tileKey(step.tile.x, step.tile.z));
    const centreline = new PolylinePath(centrelineOf(steps, false).points);
    const keys = steps.map((step) => tileKey(step.tile.x, step.tile.z));
    tracks.push({ centreline, closed: false, stations: stationsAlong(centreline, stations), crossings: crossingsAlong(centreline, keys, crossings), bufferAtStart: steps[0].entry === null, bufferAtEnd: steps[steps.length - 1].exit === null, junctionTileKey: null });
  };
  for (const junction of component.filter(isJunction)) {
    const arms = linkedDirections(tiles, junction);
    for (let first = 0; first < arms.length; first++) {
      for (let second = first + 1; second < arms.length; second++) {
        const centreline = new PolylinePath(centrelineOf([{ tile: junction, entry: arms[first], exit: arms[second] }], false).points);
        tracks.push({ centreline, closed: false, stations: [], crossings: [], bufferAtStart: false, bufferAtEnd: false, junctionTileKey: tileKey(junction.x, junction.z) });
      }
    }
    for (const arm of arms) {
      const next = tiles.get(neighbourKey(junction, arm))!;
      if (covered.has(tileKey(next.x, next.z)) || isJunction(next)) continue;
      addChain(stepsAlongChain(tiles, next, oppositeDirection(arm), isJunction));
    }
  }
  for (const tile of component) {
    if (covered.has(tileKey(tile.x, tile.z)) || isJunction(tile) || linkedDirections(tiles, tile).length > 1) continue;
    addChain(stepsAlongChain(tiles, tile, null, isJunction));
  }
  return tracks;
}

export function railLayoutOf(rails: Iterable<RailTile>, stations: RailStation[], crossings: LevelCrossingSite[]): RailNetworkLayout {
  const tiles = new Map<string, RailTile>();
  for (const tile of rails) if (tile.connections !== 0) tiles.set(tileKey(tile.x, tile.z), tile);
  const lines: RailLineGeometry[] = [];
  const tracks: RailTrackPiece[] = [];
  const claimedStations = new Set<number>();
  const components = componentsOf(tiles);
  components.forEach((component, componentId) => {
    const branched = component.some((tile) => linkedDirections(tiles, tile).length > 2);
    const freeStations = () => stations.filter((station) => !claimedStations.has(station.buildingId));
    if (!branched) {
      const start = component.find((tile) => linkedDirections(tiles, tile).length <= 1) ?? component[0];
      const { steps, closed } = orderComponent(tiles, start, new Set());
      if (steps.length < 2) return;
      const { points, curves } = centrelineOf(steps, closed);
      const centreline = new PolylinePath(points);
      const tileKeys = steps.map((step) => tileKey(step.tile.x, step.tile.z));
      const lineStations = stationsAlong(centreline, freeStations());
      for (const station of lineStations) claimedStations.add(station.buildingId);
      const lineCrossings = crossingsAlong(centreline, tileKeys, crossings);
      const problem = problemOf(lineStations, closed);
      lines.push({ id: lines.length, componentId, closed, tileKeys, centreline, curves, stations: lineStations, crossings: lineCrossings, running: problem === null, problem, tileConnections: tiles });
      tracks.push({ centreline, closed, stations: lineStations, crossings: lineCrossings, bufferAtStart: !closed, bufferAtEnd: !closed, junctionTileKey: null });
      return;
    }
    const available = freeStations();
    const candidates: RailLineGeometry[] = [];
    for (const route of routesThrough(tiles, component)) {
      const { points, curves } = centrelineOf(route, false);
      const centreline = new PolylinePath(points);
      const tileKeys = route.map((step) => tileKey(step.tile.x, step.tile.z));
      const lineStations = stationsAlong(centreline, available);
      const problem = problemOf(lineStations, false);
      candidates.push({ id: -1, componentId, closed: false, tileKeys, centreline, curves, stations: lineStations, crossings: crossingsAlong(centreline, tileKeys, crossings), running: problem === null, problem, tileConnections: tiles });
    }
    const servedBy = new Map<string, RailLineGeometry>();
    for (const candidate of candidates.filter((line) => line.running)) {
      const stops = candidate.stations.map((station) => station.buildingId).sort((first, second) => first - second).join(",");
      const existing = servedBy.get(stops);
      if (!existing || candidate.centreline.length < existing.centreline.length) servedBy.set(stops, candidate);
    }
    const chosen = servedBy.size > 0 ? [...servedBy.values()] : candidates.slice(0, 1);
    for (const line of chosen) {
      line.id = lines.length;
      lines.push(line);
      for (const station of line.stations) claimedStations.add(station.buildingId);
    }
    tracks.push(...branchedTracks(tiles, component, available, crossings));
  });
  return { lines, tracks };
}

export function railLinesOf(rails: Iterable<RailTile>, stations: RailStation[], crossings: LevelCrossingSite[]): RailLineGeometry[] {
  return railLayoutOf(rails, stations, crossings).lines;
}

export function crossoverClearanceMetres(): number {
  return CROSSOVER_CLEARANCE_METRES;
}
