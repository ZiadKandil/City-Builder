import { isHighwayConnection } from "../highway/highwayLayout";
import { hasTaper, layoutTile, neighbourOf, roadCentreOf, type RoadView } from "./roadLayout";
import {
  armDirections,
  crossSectionAsStraight,
  DIRECTION_STEP,
  DIRECTIONS,
  EAST,
  HALF_TILE,
  isFootpath,
  isVertical,
  NORTH,
  oppositeDirection,
  SOUTH,
  tileCentre,
  travelLaneCount,
  travelLaneOffset,
  WEST,
  type Direction,
  type RoadTile,
} from "./roadTypes";

export const BRANCH_LANE_HALF_WIDTH_METRES = 1.75;
export const BRANCH_LANE_JOIN_LATERAL_METRES = 1.75;
export const BRANCH_ROAD_CARRIAGEWAY_HALF_METRES = 3.5;
const CURVE_SEGMENTS = 16;
const HANDLE_SHARE = 0.4;

export interface PlanarPoint {
  x: number;
  z: number;
}

export interface BranchLane {
  tile: RoadTile;
  parent: RoadTile;
  travel: Direction;
  exit: boolean;
  sideSign: number;
  parentLaneIndex: number;
  parentLaneLateral: number;
  parentCarriagewayHalf: number;
  parentCentre: PlanarPoint;
  ownCentre: PlanarPoint;
  parentAlong: number;
}

function stepOf(direction: Direction): PlanarPoint {
  const step = DIRECTION_STEP[direction];
  return { x: step.dx, z: step.dz };
}

function rightOfDirection(direction: Direction): PlanarPoint {
  const step = stepOf(direction);
  return { x: -step.z, z: step.x };
}

function dot(first: PlanarPoint, second: PlanarPoint): number {
  return first.x * second.x + first.z * second.z;
}

function canCarryBranch(parent: RoadTile): boolean {
  return (
    !isFootpath(parent) &&
    !parent.level &&
    !parent.ramp &&
    !parent.underpass &&
    !parent.roundabout &&
    !parent.uTurn &&
    !parent.busBay &&
    !parent.crossing &&
    !parent.cityGate &&
    !isHighwayConnection(parent)
  );
}

export function parentTravelFor(parent: RoadTile, parentToBranch: Direction): { travel: Direction; sideSign: number } | null {
  const outward = stepOf(parentToBranch);
  if (parent.oneWayFrom !== undefined) {
    const travel = oppositeDirection(parent.oneWayFrom);
    if (isVertical(travel) === isVertical(parentToBranch)) return null;
    return { travel, sideSign: Math.sign(dot(rightOfDirection(travel), outward)) };
  }
  for (const travel of DIRECTIONS) {
    if (isVertical(travel) === isVertical(parentToBranch)) continue;
    if (dot(rightOfDirection(travel), outward) > 0) return { travel, sideSign: 1 };
  }
  return null;
}

export function branchParentProblem(view: RoadView, parent: RoadTile | undefined, parentToBranch: Direction): string | null {
  if (!parent) return "Start the slip lane right beside an existing street or avenue.";
  if (!canCarryBranch(parent)) return "A slip lane needs a plain stretch of road beside it, not a junction, bridge, crossing or bus stop.";
  if (parent.connections !== (isVertical(parentToBranch) ? EAST | WEST : NORTH | SOUTH)) return "A slip lane can only peel off a straight stretch of road, away from junctions.";
  if (hasTaper(view, parent)) return "The road changes width here. Start the slip lane where the road is uniform.";
  if (!parentTravelFor(parent, parentToBranch)) return "Traffic beside this side of the road flows the wrong way for a slip lane.";
  return null;
}

export function branchLaneOf(view: RoadView, tile: RoadTile): BranchLane | null {
  if (tile.slipSide === undefined || tile.level || tile.ramp) return null;
  const arms = armDirections(tile.connections);
  if (arms.length !== 1) return null;
  const far = arms[0];
  const side = tile.slipSide;
  if (isVertical(far) === isVertical(side)) return null;
  const parent = neighbourOf(view, tile, side);
  const parentToBranch = oppositeDirection(side);
  if (branchParentProblem(view, parent, parentToBranch) || !parent) return null;
  const flow = parentTravelFor(parent, parentToBranch)!;
  const exit = far === flow.travel;
  if (!exit && far !== oppositeDirection(flow.travel)) return null;
  const section = crossSectionAsStraight(parent, flow.travel);
  const laneCount = travelLaneCount(section);
  const parentLaneIndex = flow.sideSign > 0 ? laneCount - 1 : 0;
  const layout = layoutTile(view, parent);
  const forwardArm = layout.arms.find((arm) => arm.direction === flow.travel);
  const backArm = layout.arms.find((arm) => arm.direction === oppositeDirection(flow.travel));
  if (!forwardArm || !backArm) return null;
  return {
    tile,
    parent,
    travel: flow.travel,
    exit,
    sideSign: flow.sideSign,
    parentLaneIndex,
    parentLaneLateral: travelLaneOffset(section, parentLaneIndex),
    parentCarriagewayHalf: section.carriagewayHalf,
    parentCentre: roadCentreOf(view, parent),
    ownCentre: { x: tileCentre(tile.x), z: tileCentre(tile.z) },
    parentAlong: exit ? -backArm.end : forwardArm.end,
  };
}

export function branchSidesOf(view: RoadView, parent: RoadTile): Direction[] {
  const sides: Direction[] = [];
  for (const direction of DIRECTIONS) {
    if (parent.connections & direction) continue;
    const neighbour = neighbourOf(view, parent, direction);
    if (neighbour?.slipSide === oppositeDirection(direction) && branchLaneOf(view, neighbour)) sides.push(direction);
  }
  return sides;
}

export function facesBranch(view: RoadView, parent: RoadTile, lateral: PlanarPoint): boolean {
  return branchSidesOf(view, parent).some((side) => dot(stepOf(side), lateral) > 0.5);
}

function parentPoint(branch: BranchLane, lateral: number): PlanarPoint {
  const along = stepOf(branch.travel);
  const right = rightOfDirection(branch.travel);
  return { x: branch.parentCentre.x + along.x * branch.parentAlong + right.x * lateral, z: branch.parentCentre.z + along.z * branch.parentAlong + right.z * lateral };
}

function ownPoint(branch: BranchLane, lateral: number): PlanarPoint {
  const along = stepOf(branch.travel);
  const right = rightOfDirection(branch.travel);
  const reach = branch.exit ? HALF_TILE : -HALF_TILE;
  return { x: branch.ownCentre.x + along.x * reach + right.x * lateral, z: branch.ownCentre.z + along.z * reach + right.z * lateral };
}

function smoothCurve(start: PlanarPoint, end: PlanarPoint, travel: Direction, segments = CURVE_SEGMENTS): PlanarPoint[] {
  const along = stepOf(travel);
  const reach = Math.abs(dot({ x: end.x - start.x, z: end.z - start.z }, along)) * HANDLE_SHARE;
  const first = { x: start.x + along.x * reach, z: start.z + along.z * reach };
  const second = { x: end.x - along.x * reach, z: end.z - along.z * reach };
  const points: PlanarPoint[] = [];
  for (let index = 0; index <= segments; index++) {
    const t = index / segments;
    const u = 1 - t;
    points.push({
      x: u * u * u * start.x + 3 * u * u * t * first.x + 3 * u * t * t * second.x + t * t * t * end.x,
      z: u * u * u * start.z + 3 * u * u * t * first.z + 3 * u * t * t * second.z + t * t * t * end.z,
    });
  }
  return points;
}

export function branchCurve(branch: BranchLane, parentLateral: number, ownLateral: number, segments = CURVE_SEGMENTS): PlanarPoint[] {
  const atParent = parentPoint(branch, parentLateral);
  const atOwn = ownPoint(branch, ownLateral);
  return branch.exit ? smoothCurve(atParent, atOwn, branch.travel, segments) : smoothCurve(atOwn, atParent, branch.travel, segments);
}

export function branchLanePath(branch: BranchLane): PlanarPoint[] {
  return branchCurve(branch, branch.parentLaneLateral, -branch.sideSign * BRANCH_LANE_JOIN_LATERAL_METRES);
}

export function branchEdges(branch: BranchLane): { near: PlanarPoint[]; far: PlanarPoint[] } {
  const near = branchCurve(branch, branch.parentLaneLateral - branch.sideSign * BRANCH_LANE_HALF_WIDTH_METRES, -branch.sideSign * BRANCH_ROAD_CARRIAGEWAY_HALF_METRES);
  const far = branchCurve(branch, branch.parentLaneLateral + branch.sideSign * BRANCH_LANE_HALF_WIDTH_METRES, branch.sideSign * BRANCH_ROAD_CARRIAGEWAY_HALF_METRES);
  return { near, far };
}

export function lateralFromParent(branch: BranchLane, point: PlanarPoint): number {
  const right = rightOfDirection(branch.travel);
  return (point.x - branch.parentCentre.x) * right.x * branch.sideSign + (point.z - branch.parentCentre.z) * right.z * branch.sideSign;
}
