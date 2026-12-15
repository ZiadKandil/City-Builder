import { crossSectionAsStraight, NORTH, SOUTH, tileCentre, tileKey, type RoadTile } from "../roads/roadTypes";
import { LANE_WIDTH_METRES, METRES_PER_TILE } from "../units";
import { cubicBezierPoints, type PathPoint } from "../traffic/pathGeometry";

export const HIGHWAY_FIRST_ROW = -16;
export const HIGHWAY_LAST_ROW = -12;
export const HIGHWAY_NORTH_EDGE_Z = HIGHWAY_FIRST_ROW * METRES_PER_TILE;
export const HIGHWAY_SOUTH_EDGE_Z = (HIGHWAY_LAST_ROW + 1) * METRES_PER_TILE;
export const HIGHWAY_CENTRE_Z = (HIGHWAY_NORTH_EDGE_Z + HIGHWAY_SOUTH_EDGE_Z) / 2;
export const HIGHWAY_HALF_WIDTH = (HIGHWAY_SOUTH_EDGE_Z - HIGHWAY_NORTH_EDGE_Z) / 2;
export const HIGHWAY_LANES = 4;
export const HIGHWAY_BARRIER_HALF_WIDTH = 0.4;
export const HIGHWAY_INNER_EDGE_LATERAL = 2.5;
export const HIGHWAY_LANES_EDGE_LATERAL = HIGHWAY_INNER_EDGE_LATERAL + HIGHWAY_LANES * LANE_WIDTH_METRES;
export const HIGHWAY_SHOULDER_EDGE_LATERAL = HIGHWAY_LANES_EDGE_LATERAL + 3;
export const HIGHWAY_GUARDRAIL_LATERAL = HIGHWAY_SHOULDER_EDGE_LATERAL + 1.1;
export const HIGHWAY_SPEED_LIMIT = 100 / 3.6;
export const HIGHWAY_AUXILIARY_LANE = HIGHWAY_LANES;
export const HIGHWAY_CONNECTION_SPACING_TILES = 24;
export const SOUTH_CONNECTION_ROW = HIGHWAY_LAST_ROW + 1;
export const NORTH_CONNECTION_ROW = HIGHWAY_FIRST_ROW - 1;

export type Carriageway = 0 | 1;
export const CARRIAGEWAYS: readonly Carriageway[] = [0, 1];
export const CARRIAGEWAY_DIRECTION: Record<Carriageway, 1 | -1> = { 0: 1, 1: -1 };

export const RAMP_PROFILE = {
  divergeStart: -185,
  divergeEnd: -135,
  decelerationMiddle: -90,
  curveStart: -45,
  curveEnd: 45,
  accelerationEnd: 130,
  mergeEnd: 180,
} as const;

export const RAMP_SPEED_LIMITS = {
  diverge: 25,
  deceleration: 19,
  slow: 13,
  curve: 13,
  acceleration: 20,
  merge: 26,
} as const;

export type RampRole = "diverge" | "deceleration" | "slow" | "exit-curve" | "entry-curve" | "acceleration" | "merge";

export interface RampSegment {
  role: RampRole;
  points: PathPoint[];
  speedLimit: number;
  alongStart: number;
  alongEnd: number;
}

export interface HighwayConnection {
  key: string;
  tileX: number;
  tileZ: number;
  carriageway: Carriageway;
  centreAlong: number;
  outboundOffset: number;
  inboundOffsets: number[];
}

export function isHighwayRow(z: number): boolean {
  return z >= HIGHWAY_FIRST_ROW && z <= HIGHWAY_LAST_ROW;
}

export function highwayLaneLateral(lane: number): number {
  return HIGHWAY_INNER_EDGE_LATERAL + (lane + 0.5) * LANE_WIDTH_METRES;
}

export function highwayPoint(carriageway: Carriageway, along: number, lateral: number): PathPoint {
  const direction = CARRIAGEWAY_DIRECTION[carriageway];
  return { x: direction * along, z: HIGHWAY_CENTRE_Z + direction * lateral };
}

export function alongFromX(carriageway: Carriageway, x: number): number {
  return CARRIAGEWAY_DIRECTION[carriageway] * x;
}

export function carriagewayForConnectionRow(z: number): Carriageway | null {
  if (z === SOUTH_CONNECTION_ROW) return 0;
  if (z === NORTH_CONNECTION_ROW) return 1;
  return null;
}

export function highwayDirectionFromRow(z: number): number {
  if (z === SOUTH_CONNECTION_ROW) return NORTH;
  if (z === NORTH_CONNECTION_ROW) return SOUTH;
  return 0;
}

export function isHighwayConnection(tile: RoadTile): boolean {
  const direction = highwayDirectionFromRow(tile.z);
  return direction !== 0 && (tile.connections & direction) !== 0;
}

export function connectionFromTile(tile: RoadTile): HighwayConnection | null {
  if (!isHighwayConnection(tile)) return null;
  const carriageway = carriagewayForConnectionRow(tile.z)!;
  const section = crossSectionAsStraight(tile, NORTH);
  const offsetOf = (lane: number) => section.medianHalf + (lane + 0.5) * LANE_WIDTH_METRES;
  const inboundOffsets: number[] = [];
  for (let lane = 0; lane < section.lanesPerDirection; lane++) inboundOffsets.push(offsetOf(lane));
  return {
    key: tileKey(tile.x, tile.z),
    tileX: tile.x,
    tileZ: tile.z,
    carriageway,
    centreAlong: alongFromX(carriageway, tileCentre(tile.x)),
    outboundOffset: offsetOf(section.lanesPerDirection - 1),
    inboundOffsets,
  };
}

export function findHighwayConnections(tiles: Iterable<RoadTile>): HighwayConnection[] {
  const connections: HighwayConnection[] = [];
  for (const tile of tiles) {
    const connection = connectionFromTile(tile);
    if (connection) connections.push(connection);
  }
  return connections.sort((first, second) => first.carriageway - second.carriageway || first.centreAlong - second.centreAlong);
}

function framePoints(carriageway: Carriageway, points: Array<[number, number]>): PathPoint[] {
  return points.map(([along, lateral]) => highwayPoint(carriageway, along, lateral));
}

function bezierInFrame(carriageway: Carriageway, p0: [number, number], p1: [number, number], p2: [number, number], p3: [number, number], segments: number): PathPoint[] {
  const [a, b, c, d] = framePoints(carriageway, [p0, p1, p2, p3]);
  return cubicBezierPoints(a, b, c, d, segments);
}

function taper(carriageway: Carriageway, fromAlong: number, toAlong: number, fromLateral: number, toLateral: number): PathPoint[] {
  const middle = (fromAlong + toAlong) / 2;
  return bezierInFrame(carriageway, [fromAlong, fromLateral], [middle, fromLateral], [middle, toLateral], [toAlong, toLateral], 10);
}

export function rampSegments(connection: HighwayConnection): RampSegment[] {
  const carriageway = connection.carriageway;
  const centre = connection.centreAlong;
  const outer = highwayLaneLateral(HIGHWAY_LANES - 1);
  const auxiliary = highwayLaneLateral(HIGHWAY_AUXILIARY_LANE);
  const edge = HIGHWAY_HALF_WIDTH;
  const at = (offset: number) => centre + offset;
  const segments: RampSegment[] = [
    { role: "diverge", points: taper(carriageway, at(RAMP_PROFILE.divergeStart), at(RAMP_PROFILE.divergeEnd), outer, auxiliary), speedLimit: RAMP_SPEED_LIMITS.diverge, alongStart: at(RAMP_PROFILE.divergeStart), alongEnd: at(RAMP_PROFILE.divergeEnd) },
    { role: "deceleration", points: framePoints(carriageway, [[at(RAMP_PROFILE.divergeEnd), auxiliary], [at(RAMP_PROFILE.decelerationMiddle), auxiliary]]), speedLimit: RAMP_SPEED_LIMITS.deceleration, alongStart: at(RAMP_PROFILE.divergeEnd), alongEnd: at(RAMP_PROFILE.decelerationMiddle) },
    { role: "slow", points: framePoints(carriageway, [[at(RAMP_PROFILE.decelerationMiddle), auxiliary], [at(RAMP_PROFILE.curveStart), auxiliary]]), speedLimit: RAMP_SPEED_LIMITS.slow, alongStart: at(RAMP_PROFILE.decelerationMiddle), alongEnd: at(RAMP_PROFILE.curveStart) },
    {
      role: "exit-curve",
      points: bezierInFrame(carriageway, [at(RAMP_PROFILE.curveStart), auxiliary], [at(RAMP_PROFILE.curveStart + 26), auxiliary], [at(-connection.outboundOffset), edge - 13], [at(-connection.outboundOffset), edge], 14),
      speedLimit: RAMP_SPEED_LIMITS.curve,
      alongStart: at(RAMP_PROFILE.curveStart),
      alongEnd: at(-connection.outboundOffset),
    },
  ];
  for (const offset of connection.inboundOffsets) {
    segments.push({
      role: "entry-curve",
      points: bezierInFrame(carriageway, [at(offset), edge], [at(offset), edge - 13], [at(RAMP_PROFILE.curveEnd - 26), auxiliary], [at(RAMP_PROFILE.curveEnd), auxiliary], 14),
      speedLimit: RAMP_SPEED_LIMITS.curve,
      alongStart: at(offset),
      alongEnd: at(RAMP_PROFILE.curveEnd),
    });
  }
  segments.push(
    { role: "acceleration", points: framePoints(carriageway, [[at(RAMP_PROFILE.curveEnd), auxiliary], [at(RAMP_PROFILE.accelerationEnd), auxiliary]]), speedLimit: RAMP_SPEED_LIMITS.acceleration, alongStart: at(RAMP_PROFILE.curveEnd), alongEnd: at(RAMP_PROFILE.accelerationEnd) },
    { role: "merge", points: taper(carriageway, at(RAMP_PROFILE.accelerationEnd), at(RAMP_PROFILE.mergeEnd), auxiliary, outer), speedLimit: RAMP_SPEED_LIMITS.merge, alongStart: at(RAMP_PROFILE.accelerationEnd), alongEnd: at(RAMP_PROFILE.mergeEnd) },
  );
  return segments;
}

export function connectionsTooClose(first: HighwayConnection, second: HighwayConnection): boolean {
  return first.carriageway === second.carriageway && Math.abs(first.tileX - second.tileX) < HIGHWAY_CONNECTION_SPACING_TILES;
}
