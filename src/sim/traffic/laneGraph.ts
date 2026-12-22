import { LEVEL_CROSSING_HALF_WIDTH_METRES } from "../rail/railTypes";
import { armEdgeDistance, armTrim, cornerCentrelineRadius, layoutTile, roundaboutGeometryOf, neighbourOf, roadCentreOf, shapeOf, shiftSideSign, taperSectionToward, type RoadView, type TileLayout } from "../roads/roadLayout";
import {
  armDirections,
  armFlowOf,
  travelLaneCount,
  travelLaneOffset,
  type ArmFlow,
  crossSectionAsStraight,
  crossSectionOf,
  DIRECTION_STEP,
  isStraight,
  isVertical,
  oppositeDirection,
  ROAD_KIND_RANK,
  SPEED_LIMIT_METRES_PER_SECOND,
  tileCentre,
  tileKey,
  roadKey,
  type CrossSection,
  type Direction,
  type RoadTile,
  isFootpath,
} from "../roads/roadTypes";
import { tileElevationAt } from "../roads/structures";
import { branchLaneOf, branchLanePath, facesBranch, type BranchLane } from "../roads/branchLanes";
import { PARKING_BAY_LENGTH_METRES, PARKING_LANE_WIDTH_METRES, VEHICLE_DIMENSIONS } from "../units";
import { findHighwayConnections, rampSegments, type Carriageway, type RampRole } from "../highway/highwayLayout";
import { appendPoints, arcPoints, cubicBezierPoints, minimumDistanceBetween, offsetPoint, PolylinePath, rightOf, type PathPoint, type PathSample } from "./pathGeometry";

export type TurnKind = "straight" | "left" | "right" | "u-turn";
export type CrossingKind = "zebra" | "junction" | "signal" | "rail";
export type SignalGroup = "north-south" | "east-west";

export interface JunctionMovement {
  junctionKey: string;
  approach: Direction;
  exit: Direction;
  stopDistance: number;
  conflicts: number[];
  largeVehicleConflicts: number[];
  conflictClearedAlong: Map<number, number>;
  approachRank: number;
  signalGroup: SignalGroup;
  roundabout?: boolean;
  laneDrop?: boolean;
}

export interface CrossingOnLink {
  crossingId: number;
  enter: number;
  exit: number;
}

export interface HighwayLinkInfo {
  connectionKey: string;
  carriageway: Carriageway;
  role: RampRole;
  alongStart: number;
  alongEnd: number;
}

export interface LaneLink {
  id: number;
  tileKey: string;
  path: PolylinePath;
  speedLimit: number;
  next: number[];
  previous: number[];
  laneNeighbours: number[];
  laneIndex: number;
  laneCount: number;
  turn: TurnKind;
  junction: JunctionMovement | null;
  crossings: CrossingOnLink[];
  laneGroupKey: string;
  highway: HighwayLinkInfo | null;
  siblingSharedAlong?: Map<number, number>;
  grade?: { start: number; end: number };
}

export function linkElevationAt(link: LaneLink, along: number): number {
  const grade = link.grade;
  if (!grade) return 0;
  const share = link.path.length > 0 ? Math.max(0, Math.min(1, along / link.path.length)) : 0;
  return grade.start + (grade.end - grade.start) * share;
}

const THROUGH_ROAD_PRIORITY_BONUS = 0.5;

export interface JunctionInfo {
  key: string;
  x: number;
  z: number;
  signalised: boolean;
  links: number[];
  approaches: Direction[];
}

export interface CrossingZone {
  id: number;
  kind: CrossingKind;
  tileKey: string;
  junctionKey: string | null;
  armDirection: Direction;
  centre: PathPoint;
  along: PathPoint;
  across: PathPoint;
  halfLength: number;
  halfWidth: number;
  sideA: PathPoint;
  sideB: PathPoint;
  links: number[];
}

export interface ParkingBay {
  id: number;
  x: number;
  z: number;
  headingX: number;
  headingZ: number;
  linkId: number;
  alongLink: number;
  sideOffset: number;
  lotBuildingId?: number;
  hiddenInside?: boolean;
}

export interface BusBay {
  linkId: number;
  along: number;
  sideOffset: number;
  x: number;
  z: number;
}

export interface LaneGraph {
  links: LaneLink[];
  junctions: Map<string, JunctionInfo>;
  crossings: CrossingZone[];
  bays: ParkingBay[];
  busBays: BusBay[];
  totalLaneLength: number;
}

const CONNECTION_TOLERANCE_METRES = 0.6;
const LEVEL_MATCH_METRES = 1;
const LOOSE_CONNECTION_TOLERANCE_METRES = 4.2;
export const CROSSING_HALF_WIDTH_METRES = 1.5;
export const STOP_LINE_SETBACK_METRES = 2.2;
const CONFLICT_CLEARANCE_METRES = 2.6;
const LARGE_VEHICLE_CONFLICT_CLEARANCE_METRES = 4.5;
const ROUNDABOUT_CONFLICT_CLEARANCE_METRES = 3.8;
const ROUNDABOUT_LARGE_VEHICLE_CONFLICT_CLEARANCE_METRES = 5.5;
const PARALLEL_HEADING_DOT = 0.9;
const LARGEST_VEHICLE_HALF_WIDTH_METRES = VEHICLE_DIMENSIONS.truck.width / 2;
const LARGEST_VEHICLE_HALF_LENGTH_METRES = VEHICLE_DIMENSIONS.truck.length / 2;
const COMFORTABLE_LATERAL_ACCELERATION = 2.2;
const ARC_SEGMENTS = 10;
const TURN_SEGMENTS = 12;
const SIBLINGS_APART_METRES = 1.2;
const ROUNDABOUT_JOIN_ANGLE = 0.5;
const U_TURN_MINIMUM_REACH_METRES = 4;
const ROUNDABOUT_JOIN_SEGMENTS = 6;
const U_TURN_SPEED_LIMIT = 3;
const U_TURN_THROUGH_RANK = 1;
const CONTINUING_LANE_RANK = 2;
const TRANSITION_SEGMENTS = 8;
const DROPPED_LANE_RANK = 1;
const U_TURN_RANK = 0;

function laneOffset(section: CrossSection, laneIndex: number): number {
  return travelLaneOffset(section, laneIndex);
}

function kerbRelative(laneIndex: number, fromCount: number, toCount: number): number {
  const fromKerb = fromCount - 1 - laneIndex;
  return Math.max(0, toCount - 1 - Math.min(fromKerb, toCount - 1));
}

function closestCrossingApproach(first: PolylinePath, second: PolylinePath): number {
  const firstSample: PathSample = { x: 0, z: 0, headingX: 0, headingZ: 0 };
  const secondSample: PathSample = { x: 0, z: 0, headingX: 0, headingZ: 0 };
  let best = Infinity;
  for (let along = 0; along <= first.length; along += 0.75) {
    first.sample(along, firstSample);
    const closest = second.closestDistanceTo(firstSample);
    if (closest.distance >= best) continue;
    second.sample(closest.along, secondSample);
    const parallel = Math.abs(firstSample.headingX * secondSample.headingX + firstSample.headingZ * secondSample.headingZ) > PARALLEL_HEADING_DOT;
    if (!parallel) best = closest.distance;
  }
  return best;
}

function lastAlongNear(path: PolylinePath, other: PolylinePath, clearance: number): number {
  const sample: PathSample = { x: 0, z: 0, headingX: 0, headingZ: 0 };
  let last = path.length;
  for (let along = path.length; along >= 0; along -= 0.5) {
    path.sample(along, sample);
    last = along;
    if (other.closestDistanceTo(sample).distance < clearance) break;
  }
  return Math.min(path.length, last + 0.5);
}

export const ZEBRA_COURTESY_AFTER_VEHICLE_WAIT_SECONDS = 20;

export interface JunctionArmGeometry {
  trim: number;
  outer: number;
  crossingDistance: number;
  stopLineDistance: number;
  rank: number;
}

export function junctionArmGeometry(view: RoadView, tile: RoadTile, direction: Direction): JunctionArmGeometry {
  const trim = armTrim(view, tile, direction);
  const outer = Math.max(armEdgeDistance(view, tile, direction), trim);
  const crossingDistance = Math.min(outer, trim + CROSSING_HALF_WIDTH_METRES);
  return { trim, outer, crossingDistance, stopLineDistance: crossingDistance + STOP_LINE_SETBACK_METRES, rank: junctionArmRank(view, tile, direction) };
}

function armKindRank(view: RoadView, tile: RoadTile, direction: Direction): number {
  return ROAD_KIND_RANK[(neighbourOf(view, tile, direction) ?? tile).kind];
}

export function isSideRoadJunction(tile: RoadTile): boolean {
  return armDirections(tile.connections).length === 3 && !tile.trafficLights && !tile.roundabout;
}

export function sideRoadStem(tile: RoadTile): Direction | undefined {
  if (!isSideRoadJunction(tile)) return undefined;
  return armDirections(tile.connections).find((arm) => !(tile.connections & oppositeDirection(arm)));
}

export function isMedianSideRoad(view: RoadView, tile: RoadTile): boolean {
  const stem = sideRoadStem(tile);
  if (stem === undefined || tile.level || tile.underpass) return false;
  const stemNeighbour = neighbourOf(view, tile, stem);
  if (!stemNeighbour || crossSectionOf(stemNeighbour).medianHalf > 0) return false;
  return armDirections(tile.connections)
    .filter((arm) => arm !== stem)
    .every((arm) => {
      const neighbour = neighbourOf(view, tile, arm);
      return !!neighbour && crossSectionOf(neighbour).medianHalf > 0;
    });
}

function junctionArmRank(view: RoadView, tile: RoadTile, direction: Direction): number {
  if (!isSideRoadJunction(tile)) return armKindRank(view, tile, direction);
  const arms = armDirections(tile.connections);
  const stem = arms.find((arm) => !(tile.connections & oppositeDirection(arm)));
  if (stem === undefined || direction === stem) return armKindRank(view, tile, direction);
  const highest = Math.max(...arms.map((arm) => armKindRank(view, tile, arm)));
  return highest + THROUGH_ROAD_PRIORITY_BONUS;
}

export function walkLateral(section: CrossSection): number {
  return section.pavementWidth > 0 ? section.corridorHalf - 1.25 : section.carriagewayHalf - 0.1;
}

function stepVector(direction: Direction): PathPoint {
  const step = DIRECTION_STEP[direction];
  return { x: step.dx, z: step.dz };
}

function turnBetween(approach: Direction, exit: Direction): TurnKind {
  if (exit === approach) return "u-turn";
  if (exit === oppositeDirection(approach)) return "straight";
  const travel = stepVector(oppositeDirection(approach));
  const exitVector = stepVector(exit);
  const cross = travel.x * exitVector.z - travel.z * exitVector.x;
  return cross > 0 ? "right" : "left";
}

function curveSpeedLimit(path: PolylinePath, roadLimit: number): number {
  const turn = path.totalTurnRadians();
  if (turn < 0.2) return roadLimit;
  const radius = path.length / turn;
  return Math.min(roadLimit, Math.max(3, Math.sqrt(COMFORTABLE_LATERAL_ACCELERATION * radius)));
}

class LaneGraphBuilder {
  readonly links: LaneLink[] = [];
  readonly junctions = new Map<string, JunctionInfo>();
  readonly crossings: CrossingZone[] = [];
  readonly bays: ParkingBay[] = [];
  readonly busBays: BusBay[] = [];

  constructor(private readonly view: RoadView, private readonly tiles: RoadTile[], private readonly footpaths: RoadTile[] = []) {}

  build(): LaneGraph {
    for (const tile of this.tiles) this.buildTile(tile);
    this.buildRamps();
    this.connectLinks();
    this.attachCrossings();
    this.computeConflicts();
    this.measureSharedRoundaboutEntries();
    let totalLaneLength = 0;
    for (const link of this.links) totalLaneLength += link.path.length;
    return { links: this.links, junctions: this.junctions, crossings: this.crossings, bays: this.bays, busBays: this.busBays, totalLaneLength };
  }

  private addLink(tile: RoadTile, points: PathPoint[], roadLimit: number, laneIndex: number, laneCount: number, turn: TurnKind, laneGroupKey: string, junction: JunctionMovement | null): LaneLink | null {
    if (points.length < 2) return null;
    const path = new PolylinePath(points);
    if (path.length < 0.3) return null;
    const link: LaneLink = {
      id: this.links.length,
      tileKey: roadKey(tile),
      path,
      speedLimit: curveSpeedLimit(path, roadLimit),
      next: [],
      previous: [],
      laneNeighbours: [],
      laneIndex,
      laneCount,
      turn,
      junction,
      crossings: [],
      laneGroupKey,
      highway: null,
    };
    this.links.push(link);
    return link;
  }

  private buildRamps(): void {
    for (const connection of findHighwayConnections(this.tiles)) {
      rampSegments(connection).forEach((segment, index) => {
        const path = new PolylinePath(segment.points);
        const key = `highway:${connection.key}:${segment.role}:${index}`;
        const curved = segment.role === "exit-curve" || segment.role === "entry-curve";
        this.links.push({
          id: this.links.length,
          tileKey: key,
          path,
          speedLimit: curved ? curveSpeedLimit(path, segment.speedLimit) : segment.speedLimit,
          next: [],
          previous: [],
          laneNeighbours: [],
          laneIndex: 0,
          laneCount: 1,
          turn: "straight",
          junction: null,
          crossings: [],
          laneGroupKey: segment.role === "exit-curve" ? `highway:${connection.key}:exit-curves` : key,
          highway: { connectionKey: connection.key, carriageway: connection.carriageway, role: segment.role, alongStart: segment.alongStart, alongEnd: segment.alongEnd },
        });
      });
    }
  }

  private flow(tile: RoadTile, direction: Direction): ArmFlow {
    return armFlowOf(tile, direction, neighbourOf(this.view, tile, direction));
  }

  private buildTile(tile: RoadTile): void {
    const firstLink = this.links.length;
    this.buildTileLinks(tile);
    if (!tile.level && !tile.ramp) return;
    for (let index = firstLink; index < this.links.length; index++) {
      const link = this.links[index];
      link.grade = { start: tileElevationAt(tile, link.path.start.x, link.path.start.z), end: tileElevationAt(tile, link.path.end.x, link.path.end.z) };
    }
  }

  private buildTileLinks(tile: RoadTile): void {
    const centre = roadCentreOf(this.view, tile);
    const branch = tile.slipSide !== undefined ? branchLaneOf(this.view, tile) : null;
    if (branch) {
      this.buildBranchLane(branch);
      return;
    }
    const layout = layoutTile(this.view, tile);
    if (layout.shape === "straight" && tile.uTurn && !layout.section.oneWay) this.buildUTurnGap(layout, centre);
    else if (layout.shape === "straight") this.buildStraight(layout, centre);
    else if (layout.shape === "arc-corner") this.buildCorner(layout, centre);
    else if (layout.shape === "dead-end") this.buildDeadEnd(layout, centre);
    else this.buildJunction(layout, centre);
  }

  private buildBranchLane(branch: BranchLane): void {
    const turn: TurnKind = branch.exit === branch.sideSign > 0 ? "right" : "left";
    this.addLink(branch.tile, branchLanePath(branch), SPEED_LIMIT_METRES_PER_SECOND[branch.parent.kind], 0, 1, turn, `${roadKey(branch.tile)}:branch`, null);
  }

  private upstreamSection(tile: RoadTile, travel: Direction): CrossSection {
    const own = crossSectionAsStraight(tile, travel);
    const upstream = neighbourOf(this.view, tile, oppositeDirection(travel));
    if (!upstream || !(upstream.connections & travel)) return own;
    const shape = shapeOf(upstream);
    if (shape === "junction") return own;
    if (taperSectionToward(this.view, upstream, travel)) return own;
    return crossSectionAsStraight(upstream, travel);
  }

  private buildStraight(layout: TileLayout, centre: PathPoint): void {
    const tile = layout.tile;
    const speed = SPEED_LIMIT_METRES_PER_SECOND[tile.kind];
    for (const travel of armDirections(tile.connections)) {
      if (this.flow(tile, travel) === "in" || this.flow(tile, oppositeDirection(travel)) === "out") continue;
      const forwardArm = layout.arms.find((arm) => arm.direction === travel)!;
      const backArm = layout.arms.find((arm) => arm.direction === oppositeDirection(travel))!;
      const forwardOpen = forwardArm.end - forwardArm.start > 0.01;
      const backOpen = backArm.end - backArm.start > 0.01;
      const from = backOpen ? -backArm.end : forwardArm.start;
      const to = forwardOpen ? forwardArm.end : -backArm.start;
      if (to - from < 0.3) continue;
      const along = stepVector(travel);
      const right = rightOf(along);
      const own = crossSectionAsStraight(tile, travel);
      const entryTaper = backArm.taper;
      const exitTaper = forwardArm.taper;
      if (entryTaper || exitTaper) {
        const groupKey = `${roadKey(tile)}:${travel}`;
        const sideSign = shiftSideSign(tile, travel);
        const entryShift = (backOpen ? backArm.edgeShift : forwardArm.startShift) * sideSign;
        const exitShift = (forwardOpen ? forwardArm.edgeShift : backArm.startShift) * sideSign;
        if (!backOpen || !forwardOpen) {
          this.addLaneTransition(tile, centre, travel, from, to, entryTaper ?? this.upstreamSection(tile, travel), exitTaper ?? own, speed, exitTaper ? `${groupKey}:taper-out` : groupKey, entryShift, exitShift);
          continue;
        }
        const incoming = this.addLaneTransition(tile, centre, travel, from, 0, entryTaper ?? this.upstreamSection(tile, travel), own, speed, `${groupKey}:${entryTaper ? "taper-in" : "in"}`, entryShift, 0);
        const outgoing = this.addLaneTransition(tile, centre, travel, 0, to, own, exitTaper ?? own, speed, exitTaper ? `${groupKey}:taper-out` : groupKey, 0, exitShift);
        this.joinWithinTile(incoming, outgoing);
        continue;
      }
      const upstream = this.upstreamSection(tile, travel);
      const ownCount = travelLaneCount(own);
      const upstreamCount = travelLaneCount(upstream);
      const groupKey = `${roadKey(tile)}:${travel}`;
      const created: LaneLink[] = [];
      const pairs: Array<{ entry: number; lane: number }> = [];
      if (upstreamCount >= ownCount) for (let entry = 0; entry < upstreamCount; entry++) pairs.push({ entry, lane: Math.max(0, ownCount - 1 - Math.min(upstreamCount - 1 - entry, ownCount - 1)) });
      else for (let lane = 0; lane < ownCount; lane++) pairs.push({ entry: kerbRelative(lane, ownCount, upstreamCount), lane });
      for (const { entry, lane } of pairs) {
        const start = offsetPoint(centre, along, from, right, laneOffset(upstream, entry));
        const end = offsetPoint(centre, along, to, right, laneOffset(own, lane));
        const points = entry === lane && upstream.medianHalf === own.medianHalf ? [start, end] : [start, offsetPoint(centre, along, from + Math.min(6, (to - from) * 0.4), right, laneOffset(upstream, entry)), end];
        const link = this.addLink(tile, points, speed, lane, ownCount, "straight", groupKey, null);
        if (link) created.push(link);
      }
      for (const link of created) {
        for (const other of created) if (other !== link && Math.abs(other.laneIndex - link.laneIndex) === 1) link.laneNeighbours.push(other.id);
      }
      if (tile.busBay) this.addBusBay(centre, travel, created, own);
      else if (own.parkingWidth > 0 && !tile.crossing) this.addParkingBays(layout, centre, travel, created, own);
    }
  }

  private joinWithinTile(incoming: LaneLink[], outgoing: LaneLink[]): void {
    for (const link of incoming) {
      for (const target of outgoing) {
        if (Math.hypot(target.path.start.x - link.path.end.x, target.path.start.z - link.path.end.z) > CONNECTION_TOLERANCE_METRES) continue;
        link.next.push(target.id);
        target.previous.push(link.id);
      }
    }
  }

  private addLaneTransition(tile: RoadTile, centre: PathPoint, travel: Direction, from: number, to: number, entry: CrossSection, exit: CrossSection, speed: number, groupKey: string, startShift: number, endShift: number): LaneLink[] {
    if (to - from < 0.3) return [];
    const along = stepVector(travel);
    const right = rightOf(along);
    const entryCount = travelLaneCount(entry);
    const exitCount = travelLaneCount(exit);
    const pairs: Array<{ entry: number; lane: number }> = [];
    if (entryCount >= exitCount) for (let lane = 0; lane < entryCount; lane++) pairs.push({ entry: lane, lane: Math.max(0, exitCount - 1 - Math.min(entryCount - 1 - lane, exitCount - 1)) });
    else for (let lane = 0; lane < exitCount; lane++) pairs.push({ entry: kerbRelative(lane, exitCount, entryCount), lane });
    const created: LaneLink[] = [];
    const lanesDrop = entryCount > exitCount;
    const key = roadKey(tile);
    let junction = this.junctions.get(key);
    if (lanesDrop && !junction) {
      junction = { key, x: centre.x, z: centre.z, signalised: false, links: [], approaches: [] };
      this.junctions.set(key, junction);
    }
    for (const pair of pairs) {
      const start = offsetPoint(centre, along, from, right, laneOffset(entry, pair.entry) + startShift);
      const end = offsetPoint(centre, along, to, right, laneOffset(exit, pair.lane) + endShift);
      const continues = entryCount - 1 - pair.entry < exitCount;
      const movement: JunctionMovement | null = lanesDrop
        ? {
            junctionKey: key,
            approach: oppositeDirection(travel),
            exit: travel,
            stopDistance: 0,
            conflicts: [],
            largeVehicleConflicts: [],
            conflictClearedAlong: new Map(),
            approachRank: continues ? CONTINUING_LANE_RANK : DROPPED_LANE_RANK,
            signalGroup: isVertical(travel) ? "north-south" : "east-west",
            laneDrop: true,
          }
        : null;
      const handle = (to - from) * 0.45;
      const sidestep = Math.abs((laneOffset(entry, pair.entry) + startShift) - (laneOffset(exit, pair.lane) + endShift)) > 0.05;
      const points = sidestep ? cubicBezierPoints(start, offsetPoint(start, along, handle, along, 0), offsetPoint(end, along, -handle, along, 0), end, TRANSITION_SEGMENTS) : [start, end];
      const link = this.addLink(tile, points, speed, pair.lane, exitCount, "straight", lanesDrop ? `${groupKey}:${pair.entry}` : groupKey, movement);
      if (!link) continue;
      created.push(link);
      if (lanesDrop && junction) {
        junction.links.push(link.id);
        if (!junction.approaches.includes(oppositeDirection(travel))) junction.approaches.push(oppositeDirection(travel));
      }
    }
    for (const link of created) {
      for (const other of created) if (other !== link && Math.abs(other.laneIndex - link.laneIndex) === 1) link.laneNeighbours.push(other.id);
    }
    return created;
  }

  private addBusBay(centre: PathPoint, travel: Direction, created: LaneLink[], section: CrossSection): void {
    const kerbLane = travelLaneCount(section) - 1;
    const kerbLink = created.find((link) => link.laneIndex === kerbLane);
    if (!kerbLink) return;
    const bayLateral = section.carriagewayHalf - PARKING_LANE_WIDTH_METRES / 2;
    const position = offsetPoint(centre, stepVector(travel), 0, rightOf(stepVector(travel)), bayLateral);
    this.busBays.push({ linkId: kerbLink.id, along: kerbLink.path.closestDistanceTo(position).along, sideOffset: bayLateral - laneOffset(section, kerbLane), x: position.x, z: position.z });
  }

  private buildUTurnGap(layout: TileLayout, centre: PathPoint): void {
    const tile = layout.tile;
    const key = roadKey(tile);
    const junction: JunctionInfo = { key, x: centre.x, z: centre.z, signalised: false, links: [], approaches: layout.arms.map((arm) => arm.direction) };
    this.junctions.set(key, junction);
    const speed = SPEED_LIMIT_METRES_PER_SECOND[tile.kind];
    for (const travel of armDirections(tile.connections)) {
      const approach = oppositeDirection(travel);
      const forwardArm = layout.arms.find((arm) => arm.direction === travel)!;
      const backArm = layout.arms.find((arm) => arm.direction === approach)!;
      const from = -backArm.end;
      const to = forwardArm.end;
      const along = stepVector(travel);
      const right = rightOf(along);
      const own = crossSectionAsStraight(tile, travel);
      const count = travelLaneCount(own);
      const innerOffset = laneOffset(own, 0);
      const movement = (exit: Direction, stopDistance: number, rank: number): JunctionMovement => ({
        junctionKey: key,
        approach,
        exit,
        stopDistance,
        conflicts: [],
        largeVehicleConflicts: [],
        conflictClearedAlong: new Map(),
        approachRank: rank,
        signalGroup: isVertical(approach) ? "north-south" : "east-west",
      });
      for (let lane = 0; lane < count; lane++) {
        const points = [offsetPoint(centre, along, from, right, laneOffset(own, lane)), offsetPoint(centre, along, to, right, laneOffset(own, lane))];
        const link = this.addLink(tile, points, speed, lane, count, "straight", `${key}:${approach}:${lane}`, movement(travel, 0, U_TURN_THROUGH_RANK));
        if (link) junction.links.push(link.id);
      }
      const turnReach = Math.max(innerOffset, U_TURN_MINIMUM_REACH_METRES);
      const turnStart = -turnReach;
      const points: PathPoint[] = [offsetPoint(centre, along, from, right, innerOffset), offsetPoint(centre, along, turnStart, right, innerOffset)];
      for (let segment = 1; segment <= TURN_SEGMENTS; segment++) {
        const angle = (Math.PI * segment) / TURN_SEGMENTS;
        points.push(offsetPoint(centre, along, turnStart + turnReach * Math.sin(angle), right, innerOffset * Math.cos(angle)));
      }
      points.push(offsetPoint(centre, along, from, right, -innerOffset));
      const returnCount = travelLaneCount(crossSectionAsStraight(tile, approach));
      const link = this.addLink(tile, points, Math.min(speed, U_TURN_SPEED_LIMIT), 0, returnCount, "u-turn", `${key}:${approach}:0`, movement(approach, 0, U_TURN_RANK));
      if (link) junction.links.push(link.id);
    }
  }

  private roundaboutPoints(centre: PathPoint, approach: Direction, exit: Direction, coreEntry: PathPoint, coreExit: PathPoint, inOffsetSide: PathPoint, exitSide: PathPoint, radius: number): PathPoint[] {
    const entryArm = stepVector(approach);
    const exitArm = stepVector(exit);
    const ringPoint = (arm: PathPoint, side: PathPoint) => ({
      x: centre.x + radius * (Math.cos(ROUNDABOUT_JOIN_ANGLE) * arm.x + Math.sin(ROUNDABOUT_JOIN_ANGLE) * side.x),
      z: centre.z + radius * (Math.cos(ROUNDABOUT_JOIN_ANGLE) * arm.z + Math.sin(ROUNDABOUT_JOIN_ANGLE) * side.z),
    });
    const join = ringPoint(entryArm, inOffsetSide);
    const leave = ringPoint(exitArm, exitSide);
    const joinAngle = Math.atan2(join.z - centre.z, join.x - centre.x);
    const leaveAngle = Math.atan2(leave.z - centre.z, leave.x - centre.x);
    let sweep = joinAngle - leaveAngle;
    while (sweep <= 0.05) sweep += Math.PI * 2;
    const tangent = (angle: number) => ({ x: Math.sin(angle), z: -Math.cos(angle) });
    const joinTangent = tangent(joinAngle);
    const leaveTangent = tangent(leaveAngle);
    const travelIn = { x: -entryArm.x, z: -entryArm.z };
    const handle = (a: PathPoint, b: PathPoint) => Math.hypot(b.x - a.x, b.z - a.z) * 0.45;
    const entryHandle = handle(coreEntry, join);
    const exitHandle = handle(leave, coreExit);
    const points: PathPoint[] = [];
    appendPoints(points, cubicBezierPoints(coreEntry, offsetPoint(coreEntry, travelIn, entryHandle, travelIn, 0), offsetPoint(join, joinTangent, -entryHandle, joinTangent, 0), join, ROUNDABOUT_JOIN_SEGMENTS));
    const ringSegments = Math.max(3, Math.ceil(sweep / (Math.PI / 12)));
    for (let segment = 1; segment <= ringSegments; segment++) {
      const angle = joinAngle - (sweep * segment) / ringSegments;
      points.push({ x: centre.x + radius * Math.cos(angle), z: centre.z + radius * Math.sin(angle) });
    }
    appendPoints(points, cubicBezierPoints(leave, offsetPoint(leave, leaveTangent, exitHandle, leaveTangent, 0), offsetPoint(coreExit, exitArm, -exitHandle, exitArm, 0), coreExit, ROUNDABOUT_JOIN_SEGMENTS));
    return points;
  }

  private addParkingBays(layout: TileLayout, centre: PathPoint, travel: Direction, created: LaneLink[], section: CrossSection): void {
    this.addParkingBaysOnSide(layout, centre, travel, created, section, 1);
    if (section.oneWay) this.addParkingBaysOnSide(layout, centre, travel, created, section, -1);
  }

  private addParkingBaysOnSide(layout: TileLayout, centre: PathPoint, travel: Direction, created: LaneLink[], section: CrossSection, side: 1 | -1): void {
    const kerbLane = side === 1 ? travelLaneCount(section) - 1 : 0;
    const kerbLink = created.find((link) => link.laneIndex === kerbLane);
    if (!kerbLink) return;
    const along = stepVector(travel);
    const right = rightOf(along);
    const bayLateral = side * (section.carriagewayHalf - PARKING_LANE_WIDTH_METRES / 2);
    if (facesBranch(this.view, layout.tile, { x: right.x * side, z: right.z * side })) return;
    for (const arm of layout.arms) {
      if (arm.parkingBuildOut || arm.end - arm.start < PARKING_BAY_LENGTH_METRES - 0.1) continue;
      const sign = arm.direction === travel ? 1 : -1;
      const bayAlong = sign * PARKING_BAY_LENGTH_METRES / 2;
      const position = offsetPoint(centre, along, bayAlong, right, bayLateral);
      const projection = kerbLink.path.closestDistanceTo(position);
      this.bays.push({
        id: this.bays.length,
        x: position.x,
        z: position.z,
        headingX: along.x,
        headingZ: along.z,
        linkId: kerbLink.id,
        alongLink: projection.along,
        sideOffset: bayLateral - laneOffset(section, kerbLane),
      });
    }
  }

  private buildCorner(layout: TileLayout, centre: PathPoint): void {
    const tile = layout.tile;
    const [first, second] = layout.arms;
    const section = layout.section;
    const radius = cornerCentrelineRadius(section);
    const speed = SPEED_LIMIT_METRES_PER_SECOND[tile.kind];
    for (const [entryArm, exitArm] of [[first.direction, second.direction], [second.direction, first.direction]] as const) {
      if (this.flow(tile, entryArm) === "out" || this.flow(tile, exitArm) === "in") continue;
      const entryVector = stepVector(entryArm);
      const exitVector = stepVector(exitArm);
      const pivot = { x: centre.x + (entryVector.x + exitVector.x) * radius, z: centre.z + (entryVector.z + exitVector.z) * radius };
      const travelIn = { x: -entryVector.x, z: -entryVector.z };
      const groupKey = `${roadKey(tile)}:${entryArm}`;
      const created: LaneLink[] = [];
      for (let lane = 0; lane < travelLaneCount(section); lane++) {
        const offset = laneOffset(section, lane);
        const start = offsetPoint(centre, entryVector, radius, rightOf(travelIn), offset);
        const end = offsetPoint(centre, exitVector, radius, rightOf(exitVector), offset);
        const link = this.addLink(tile, arcPoints(pivot, start, end, ARC_SEGMENTS), speed, lane, travelLaneCount(section), turnBetween(entryArm, exitArm), groupKey, null);
        if (link) created.push(link);
      }
      for (const link of created) {
        for (const other of created) if (other !== link && Math.abs(other.laneIndex - link.laneIndex) === 1) link.laneNeighbours.push(other.id);
      }
    }
  }

  private buildDeadEnd(layout: TileLayout, centre: PathPoint): void {
    const tile = layout.tile;
    const arm = layout.arms[0];
    if (!arm || this.flow(tile, arm.direction) !== "both") return;
    const section = arm.section;
    const outward = stepVector(arm.direction);
    const inward = { x: -outward.x, z: -outward.z };
    const speed = SPEED_LIMIT_METRES_PER_SECOND[tile.kind];
    const outerEnd = arm.end;
    for (let lane = 0; lane < section.lanesPerDirection; lane++) {
      const offset = laneOffset(section, lane);
      const turnRadius = offset;
      const loopStart = Math.min(outerEnd - 0.5, Math.hypot(turnRadius + LARGEST_VEHICLE_HALF_WIDTH_METRES, LARGEST_VEHICLE_HALF_LENGTH_METRES) + 0.3);
      const loopCentre = offsetPoint(centre, outward, loopStart, outward, 0);
      const points: PathPoint[] = [offsetPoint(centre, outward, outerEnd, rightOf(inward), offset), offsetPoint(centre, outward, loopStart, rightOf(inward), offset)];
      const deepest = offsetPoint(loopCentre, inward, turnRadius, inward, 0);
      appendPoints(points, arcPoints(loopCentre, points[1], deepest, ARC_SEGMENTS / 2));
      appendPoints(points, arcPoints(loopCentre, deepest, offsetPoint(centre, outward, loopStart, rightOf(outward), offset), ARC_SEGMENTS / 2));
      appendPoints(points, [offsetPoint(centre, outward, outerEnd, rightOf(outward), offset)]);
      this.addLink(tile, points, Math.min(speed, 4), lane, section.lanesPerDirection, "u-turn", `${roadKey(tile)}:dead-end:${lane}`, null);
    }
  }

  private buildJunction(layout: TileLayout, centre: PathPoint): void {
    const tile = layout.tile;
    const key = roadKey(tile);
    const junction: JunctionInfo = { key, x: centre.x, z: centre.z, signalised: !!tile.trafficLights, links: [], approaches: layout.arms.map((arm) => arm.direction) };
    this.junctions.set(key, junction);
    const armInfo = new Map<Direction, { section: CrossSection; trim: number; outer: number; crossingDistance: number; rank: number }>();
    for (const arm of layout.arms) {
      const geometry = junctionArmGeometry(this.view, tile, arm.direction);
      armInfo.set(arm.direction, {
        section: arm.section,
        trim: geometry.trim,
        outer: geometry.outer,
        crossingDistance: geometry.crossingDistance,
        rank: junction.signalised || tile.roundabout ? 0 : geometry.rank,
      });
    }
    const ring = tile.roundabout ? roundaboutGeometryOf(this.view, tile) : null;
    const roadLimit = SPEED_LIMIT_METRES_PER_SECOND[tile.kind];
    const rightInRightOut = isMedianSideRoad(this.view, tile);
    for (const arm of layout.arms) {
      const approach = arm.direction;
      const incoming = armInfo.get(approach)!;
      const travel = { x: -stepVector(approach).x, z: -stepVector(approach).z };
      const inCount = travelLaneCount(incoming.section);
      const canEnter = this.flow(tile, approach) !== "out";
      for (const exitArm of layout.arms) {
        const exit = exitArm.direction;
        if (exit === approach || !canEnter || this.flow(tile, exit) === "in") continue;
        const outgoing = armInfo.get(exit)!;
        const outCount = travelLaneCount(outgoing.section);
        const turn = turnBetween(approach, exit);
        if (rightInRightOut && turn === "left") continue;
        const exitVector = stepVector(exit);
        const straightAhead = layout.arms.some((other) => other.direction === oppositeDirection(approach)) && this.flow(tile, oppositeDirection(approach)) !== "in";
        for (let lane = 0; lane < inCount; lane++) {
          const isInner = lane === 0;
          const isKerb = lane === inCount - 1;
          const innerHalf = lane < inCount / 2;
          const mayTurnLeft = isInner || (!straightAhead && innerHalf);
          const mayTurnRight = isKerb || (!straightAhead && !innerHalf);
          if (inCount > 1 && turn === "left" && !mayTurnLeft) continue;
          if (inCount > 1 && turn === "right" && !mayTurnRight) continue;
          const leftOutLane = Math.min(lane, outCount - 1);
          const rightOutLane = outCount - 1 - Math.min(inCount - 1 - lane, outCount - 1);
          const outLane = tile.roundabout && ring ? (ring.ringLanes === 1 ? outCount - 1 : turn === "right" ? outCount - 1 : turn === "left" ? 0 : kerbRelative(lane, inCount, outCount)) : turn === "left" ? leftOutLane : turn === "right" ? rightOutLane : kerbRelative(lane, inCount, outCount);
          const ringLane = ring ? Math.max(0, Math.min(ring.ringLanes - 1, ring.ringLanes - inCount + lane)) : 0;
          const inOffset = laneOffset(incoming.section, lane);
          const outOffset = laneOffset(outgoing.section, outLane);
          const start = offsetPoint(centre, stepVector(approach), incoming.outer, rightOf(travel), inOffset);
          const coreEntry = offsetPoint(centre, stepVector(approach), incoming.trim, rightOf(travel), inOffset);
          const coreExit = offsetPoint(centre, exitVector, outgoing.trim, rightOf(exitVector), outOffset);
          const end = offsetPoint(centre, exitVector, outgoing.outer, rightOf(exitVector), outOffset);
          const points: PathPoint[] = [start];
          if (tile.roundabout && ring) appendPoints(points, this.roundaboutPoints(centre, approach, exit, coreEntry, coreExit, rightOf(travel), rightOf(exitVector), ring.ringRadii[ringLane]));
          else if (turn === "straight") appendPoints(points, [coreEntry, coreExit]);
          else {
            const span = Math.hypot(coreExit.x - coreEntry.x, coreExit.z - coreEntry.z);
            const handle = span * 0.5;
            appendPoints(points, cubicBezierPoints(coreEntry, offsetPoint(coreEntry, travel, handle, travel, 0), offsetPoint(coreExit, exitVector, -handle, exitVector, 0), coreExit, TURN_SEGMENTS));
          }
          appendPoints(points, [end]);
          const stopLine = incoming.crossingDistance + CROSSING_HALF_WIDTH_METRES + STOP_LINE_SETBACK_METRES - 1.5;
          const movement: JunctionMovement = {
            junctionKey: key,
            approach,
            exit,
            stopDistance: incoming.outer - stopLine,
            conflicts: [],
            largeVehicleConflicts: [],
            conflictClearedAlong: new Map(),
            approachRank: incoming.rank,
            signalGroup: isVertical(approach) ? "north-south" : "east-west",
            roundabout: !!tile.roundabout,
          };
          const link = this.addLink(tile, points, roadLimit, outLane, outCount, turn, `${key}:${approach}:${lane}`, movement);
          if (link) junction.links.push(link.id);
        }
      }
      const across = rightOf(travel);
      const crossingCentre = offsetPoint(centre, stepVector(approach), incoming.crossingDistance, across, 0);
      const lateral = walkLateral(incoming.section);
      this.crossings.push({
        id: this.crossings.length,
        kind: junction.signalised ? "signal" : "junction",
        tileKey: key,
        junctionKey: key,
        armDirection: approach,
        centre: crossingCentre,
        along: stepVector(approach),
        across,
        halfLength: incoming.section.carriagewayHalf,
        halfWidth: CROSSING_HALF_WIDTH_METRES,
        sideA: offsetPoint(crossingCentre, across, lateral, across, 0),
        sideB: offsetPoint(crossingCentre, across, -lateral, across, 0),
        links: [],
      });
    }
  }

  private connectLinks(): void {
    const starts = new Map<string, LaneLink[]>();
    const cell = (value: number) => Math.floor(value / LOOSE_CONNECTION_TOLERANCE_METRES);
    for (const link of this.links) {
      const start = link.path.start;
      const bucketKey = `${cell(start.x)},${cell(start.z)}`;
      const bucket = starts.get(bucketKey);
      if (bucket) bucket.push(link);
      else starts.set(bucketKey, [link]);
    }
    for (const link of this.links) {
      const end = link.path.end;
      const heading = link.path.endHeading();
      const candidates: Array<{ link: LaneLink; distance: number }> = [];
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          for (const other of starts.get(`${cell(end.x) + dx},${cell(end.z) + dz}`) ?? []) {
            if (other.tileKey === link.tileKey) continue;
            if (Math.abs(linkElevationAt(link, link.path.length) - linkElevationAt(other, 0)) > LEVEL_MATCH_METRES) continue;
            const otherHeading = other.path.startHeading();
            if (otherHeading.x * heading.x + otherHeading.z * heading.z < 0.85) continue;
            const distance = Math.hypot(other.path.start.x - end.x, other.path.start.z - end.z);
            if (distance <= LOOSE_CONNECTION_TOLERANCE_METRES) candidates.push({ link: other, distance });
          }
        }
      }
      if (candidates.length === 0) continue;
      const closest = Math.min(...candidates.map((candidate) => candidate.distance));
      const chosen = closest <= CONNECTION_TOLERANCE_METRES ? candidates.filter((candidate) => candidate.distance <= CONNECTION_TOLERANCE_METRES) : candidates.filter((candidate) => candidate.distance <= closest + 0.01);
      for (const { link: target } of chosen) {
        link.next.push(target.id);
        target.previous.push(link.id);
      }
    }
  }

  private attachLevelCrossings(): void {
    const rails = this.view.railView?.();
    if (!rails) return;
    for (const tile of [...this.tiles, ...this.footpaths]) {
      if (tile.level || !isStraight(tile.connections) || !rails.get(tile.x, tile.z)) continue;
      const axis: Direction = tile.connections & 1 ? 1 : 2;
      const section = crossSectionOf(tile);
      const centre = roadCentreOf(this.view, tile);
      const along = stepVector(axis);
      const across = rightOf(along);
      const lateral = walkLateral(section);
      this.crossings.push({
        id: this.crossings.length,
        kind: "rail",
        tileKey: roadKey(tile),
        junctionKey: null,
        armDirection: axis,
        centre,
        along,
        across,
        halfLength: section.corridorHalf,
        halfWidth: LEVEL_CROSSING_HALF_WIDTH_METRES,
        sideA: offsetPoint(centre, across, lateral, across, 0),
        sideB: offsetPoint(centre, across, -lateral, across, 0),
        links: [],
      });
    }
  }

  private attachCrossings(): void {
    for (const tile of this.tiles) {
      if (!tile.crossing || !isStraight(tile.connections)) continue;
      const axis: Direction = tile.connections & 1 ? 1 : 2;
      const section = crossSectionOf(tile);
      const centre = { x: tileCentre(tile.x), z: tileCentre(tile.z) };
      const along = stepVector(axis);
      const across = rightOf(along);
      const lateral = walkLateral(section);
      this.crossings.push({
        id: this.crossings.length,
        kind: "zebra",
        tileKey: roadKey(tile),
        junctionKey: null,
        armDirection: axis,
        centre,
        along,
        across,
        halfLength: section.carriagewayHalf,
        halfWidth: CROSSING_HALF_WIDTH_METRES,
        sideA: offsetPoint(centre, across, lateral, across, 0),
        sideB: offsetPoint(centre, across, -lateral, across, 0),
        links: [],
      });
    }
    this.attachLevelCrossings();
    const linksByTile = new Map<string, LaneLink[]>();
    for (const link of this.links) {
      const bucket = linksByTile.get(link.tileKey);
      if (bucket) bucket.push(link);
      else linksByTile.set(link.tileKey, [link]);
    }
    const sample = { x: 0, z: 0, headingX: 0, headingZ: 0 };
    for (const crossing of this.crossings) {
      const [x, z] = crossing.tileKey.split(",").map(Number);
      const candidates = new Set<LaneLink>(linksByTile.get(crossing.tileKey) ?? []);
      for (const direction of [1, 2, 4, 8] as Direction[]) {
        const step = DIRECTION_STEP[direction];
        for (const link of linksByTile.get(tileKey(x + step.dx, z + step.dz)) ?? []) candidates.add(link);
      }
      for (const link of candidates) {
        let enter = Infinity;
        let exit = -Infinity;
        for (let along = 0; along <= link.path.length + 0.001; along += 0.5) {
          link.path.sample(along, sample);
          const offsetX = sample.x - crossing.centre.x;
          const offsetZ = sample.z - crossing.centre.z;
          const alongDistance = Math.abs(offsetX * crossing.along.x + offsetZ * crossing.along.z);
          const acrossDistance = Math.abs(offsetX * crossing.across.x + offsetZ * crossing.across.z);
          if (alongDistance <= crossing.halfWidth + 1.2 && acrossDistance <= crossing.halfLength + 0.5) {
            enter = Math.min(enter, along);
            exit = Math.max(exit, along);
          }
        }
        if (enter <= exit) {
          link.crossings.push({ crossingId: crossing.id, enter, exit });
          crossing.links.push(link.id);
        }
      }
    }
    for (const link of this.links) link.crossings.sort((first, second) => first.enter - second.enter);
  }

  private measureSharedRoundaboutEntries(): void {
    const groups = new Map<string, LaneLink[]>();
    for (const link of this.links) {
      if (!link.junction?.roundabout) continue;
      const group = groups.get(link.laneGroupKey);
      if (group) group.push(link);
      else groups.set(link.laneGroupKey, [link]);
    }
    const first: PathSample = { x: 0, z: 0, headingX: 0, headingZ: 0 };
    const second: PathSample = { x: 0, z: 0, headingX: 0, headingZ: 0 };
    for (const group of groups.values()) {
      for (const link of group) {
        link.siblingSharedAlong = new Map();
        for (const sibling of group) {
          if (sibling === link) continue;
          let shared = 0;
          const limit = Math.min(link.path.length, sibling.path.length);
          for (let along = 0; along <= limit; along += 0.5) {
            link.path.sample(along, first);
            sibling.path.sample(along, second);
            if (Math.hypot(first.x - second.x, first.z - second.z) > SIBLINGS_APART_METRES) break;
            shared = along;
          }
          link.siblingSharedAlong.set(sibling.id, shared);
        }
      }
    }
  }

  private computeConflicts(): void {
    for (const junction of this.junctions.values()) {
      const links = junction.links.map((id) => this.links[id]);
      const signature = junctionConflictSignature(links);
      let local = rememberedJunctionConflicts.get(signature);
      if (!local) {
        local = junctionConflictsOf(links);
        if (rememberedJunctionConflicts.size >= MOST_REMEMBERED_JUNCTIONS) rememberedJunctionConflicts.clear();
        rememberedJunctionConflicts.set(signature, local);
      }
      local.forEach((entry, index) => {
        const own = links[index].junction!;
        for (const other of entry.conflicts) own.conflicts.push(links[other].id);
        for (const other of entry.largeVehicleConflicts) own.largeVehicleConflicts.push(links[other].id);
        for (const [other, along] of entry.clearedAlong) own.conflictClearedAlong.set(links[other].id, along);
      });
    }
  }
}

interface LocalJunctionConflicts {
  conflicts: number[];
  largeVehicleConflicts: number[];
  clearedAlong: Array<[number, number]>;
}

const MOST_REMEMBERED_JUNCTIONS = 20000;
const rememberedJunctionConflicts = new Map<string, LocalJunctionConflicts[]>();

function junctionConflictSignature(links: LaneLink[]): string {
  return links.map((link) => `${link.junction!.roundabout ? "R" : ""}${link.turn}:${link.path.points.map((point) => `${point.x.toFixed(3)},${point.z.toFixed(3)}`).join(" ")}`).join("|");
}

function junctionConflictsOf(links: LaneLink[]): LocalJunctionConflicts[] {
  const local: LocalJunctionConflicts[] = links.map(() => ({ conflicts: [], largeVehicleConflicts: [], clearedAlong: [] }));
  for (let first = 0; first < links.length; first++) {
    for (let second = first + 1; second < links.length; second++) {
      const a = links[first];
      const b = links[second];
      const sameStart = Math.hypot(a.path.start.x - b.path.start.x, a.path.start.z - b.path.start.z) < 0.3;
      if (sameStart) continue;
      const sameEnd = Math.hypot(a.path.end.x - b.path.end.x, a.path.end.z - b.path.end.z) < 0.3;
      const closest = sameEnd ? 0 : minimumDistanceBetween(a.path, b.path, 0.75).distance;
      const conflictClearance = a.junction!.roundabout ? ROUNDABOUT_CONFLICT_CLEARANCE_METRES : CONFLICT_CLEARANCE_METRES;
      const largeClearance = a.junction!.roundabout ? ROUNDABOUT_LARGE_VEHICLE_CONFLICT_CLEARANCE_METRES : LARGE_VEHICLE_CONFLICT_CLEARANCE_METRES;
      if (closest < conflictClearance) {
        local[first].conflicts.push(second);
        local[second].conflicts.push(first);
      } else if (closest < largeClearance && (a.turn !== "straight" || b.turn !== "straight" || a.junction!.roundabout || closestCrossingApproach(a.path, b.path) < largeClearance)) {
        local[first].largeVehicleConflicts.push(second);
        local[second].largeVehicleConflicts.push(first);
      } else {
        continue;
      }
      const clearance = closest < conflictClearance ? conflictClearance : largeClearance;
      local[first].clearedAlong.push([second, sameEnd ? a.path.length : lastAlongNear(a.path, b.path, clearance)]);
      local[second].clearedAlong.push([first, sameEnd ? b.path.length : lastAlongNear(b.path, a.path, clearance)]);
    }
  }
  return local;
}

export function buildLaneGraph(view: RoadView, tiles: Iterable<RoadTile>): LaneGraph {
  const all = [...tiles];
  return new LaneGraphBuilder(view, all.filter((tile) => !isFootpath(tile)), all.filter((tile) => isFootpath(tile))).build();
}
