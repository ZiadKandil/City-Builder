import { railConflicts, railTilesNear, stripParkingAtLevelCrossings } from "../rail/railEditing";
import { footprintsOverlap, roadFootprint, tilesWithinConnectionSteps, type Rectangle } from "./roadFootprint";
import { cityGatePillarRectangles } from "./cityGateLayout";
import { canShiftJunction, canShiftRoad, junctionSpacingProblem, layoutTile, neighbourOf, parkingBaysOf, type RoadView } from "./roadLayout";
import { OverlayRoadView, type RoadChanges } from "./roadNetwork";
import { crossingRows, type UnderpassKind } from "./underpass";
import { branchParentProblem, parentTravelFor } from "./branchLanes";
import { landProblemFor } from "../land/landTypes";
import { kindOfLevel, levelOfKind, rampFootOutward, STRUCTURE_NAMES, STRUCTURE_RAMP_TILES, structureIdFor, structureLevelOf, structureMembers, type StructureKind } from "./structures";
import { findTool } from "../catalog";
import { connectionFromTile, connectionsTooClose, HIGHWAY_CONNECTION_SPACING_TILES, HIGHWAY_FIRST_ROW, HIGHWAY_LAST_ROW, highwayDirectionFromRow, isHighwayConnection, isHighwayRow, NORTH_CONNECTION_ROW, SOUTH_CONNECTION_ROW } from "../highway/highwayLayout";
import {
  armDirections,
  armFlowOf,
  crossSectionOf,
  DIRECTION_STEP,
  DIRECTIONS,
  isStraight,
  MIN_LANES_PER_DIRECTION,
  NORTH,
  SOUTH,
  EAST,
  WEST,
  oppositeDirection,
  reachInTiles,
  ROAD_KIND_RANK,
  ROAD_KIND_LABELS,
  tileKey,
  layerKey,
  parseRoadKey,
  roadKey,
  type Direction,
  type RoadKind,
  type RoadTile,
  sameProfile,
  isFootpath,
} from "./roadTypes";

export interface TileCoordinate {
  x: number;
  z: number;
  level?: number;
}

export type RoadUpgrade = "pavement" | "parking" | "widen";

export interface RoadProposal {
  changes: RoadChanges;
  costUsd: number;
  upkeepChangeUsd: number;
  tileCount: number;
  valid: boolean;
  reason: string | null;
  blockers: RoadTile[];
  blockingBuildingIds: number[];
  title: string;
  summary: string;
}

export interface RoadBuildSpec {
  kind: RoadKind;
  parking: boolean;
  costPerTileUsd: number;
  lanesPerDirection?: number;
  pavement?: boolean;
  underpass?: UnderpassKind;
  underpassCostPerTileUsd?: number;
}

const ROAD_TOOL_FOR_PROFILE: Record<RoadKind, string> = { footpath: "footpath", "small-street": "small-street", street: "street", avenue: "avenue" };

export function extensionSpec(tile: RoadTile): RoadBuildSpec {
  const baseToolId = tile.kind === "street" && tile.parking ? "street-parking" : ROAD_TOOL_FOR_PROFILE[tile.kind];
  const extraLanes = tile.lanesPerDirection - MIN_LANES_PER_DIRECTION[tile.kind];
  const extraParking = tile.parking && baseToolId !== "street-parking" ? UPGRADE_COST_PER_TILE_USD.parking : 0;
  const extraPavement = tile.pavement && !defaultPavementFor(tile.kind) ? UPGRADE_COST_PER_TILE_USD.pavement : 0;
  return {
    kind: tile.kind,
    parking: tile.parking,
    lanesPerDirection: tile.lanesPerDirection,
    pavement: tile.pavement,
    costPerTileUsd: catalogPrice(baseToolId).costUsd + extraLanes * UPGRADE_COST_PER_TILE_USD.widen + extraParking + extraPavement,
  };
}

export function continuesStraightFrom(view: RoadView, path: TileCoordinate[]): RoadTile | null {
  if (path.length < 2) return null;
  const start = view.get(path[0].x, path[0].z);
  if (!start) return null;
  const outgoing = directionBetween(path[0], path[1]);
  const axis = outgoing | oppositeDirection(outgoing);
  return (start.connections & ~axis) === 0 ? start : null;
}

export const UPGRADE_COST_PER_TILE_USD: Record<RoadUpgrade, number> = { pavement: 300, parking: 650, widen: 1000 };

const BASE_UPKEEP_USD: Record<RoadKind, number> = { footpath: 1, "small-street": 4, street: 6, avenue: 14 };

export function defaultPavementFor(kind: RoadKind): boolean {
  return kind !== "small-street";
}

export type TrafficControl = "traffic-light" | "crosswalk" | "roundabout" | "u-turn" | "bus-bay";

export const TRAFFIC_CONTROL_NAMES: Record<TrafficControl, string> = {
  "traffic-light": "Traffic Lights",
  crosswalk: "Crosswalk",
  roundabout: "Roundabout",
  "u-turn": "U-Turn",
  "bus-bay": "Bus Bay",
};

const TRAFFIC_CONTROL_SUMMARIES: Record<TrafficControl, string> = {
  "traffic-light": "Signals for cars",
  crosswalk: "Pedestrians get priority; cars stop for anyone waiting",
  roundabout: "Cars circle anticlockwise and give way to traffic already on the ring",
  "u-turn": "Cars turn back here after giving way, through a median gap on avenues",
  "bus-bay": "Buses pull in off the lane here so traffic keeps moving",
};

function trafficControlTool(control: TrafficControl): { costUsd: number; upkeepMonthlyUsd: number } {
  const tool = findTool(control);
  return { costUsd: tool?.costUsd ?? 0, upkeepMonthlyUsd: tool?.upkeepMonthlyUsd ?? 0 };
}

function catalogPrice(toolId: string): { costUsd: number; upkeepMonthlyUsd: number } {
  const tool = findTool(toolId);
  return { costUsd: tool?.costUsd ?? 0, upkeepMonthlyUsd: tool?.upkeepMonthlyUsd ?? 0 };
}

export function hasTrafficControl(tile: RoadTile, control: TrafficControl): boolean {
  if (control === "traffic-light") return !!tile.trafficLights;
  if (control === "crosswalk") return !!tile.crossing;
  if (control === "roundabout") return !!tile.roundabout;
  if (control === "u-turn") return !!tile.uTurn;
  return !!tile.busBay;
}

function withTrafficControl(tile: RoadTile, control: TrafficControl, present: boolean): RoadTile {
  if (control === "traffic-light") return { ...tile, trafficLights: present };
  if (control === "crosswalk") return { ...tile, crossing: present };
  if (control === "roundabout") return { ...tile, roundabout: present, trafficLights: present ? false : tile.trafficLights };
  if (control === "u-turn") return { ...tile, uTurn: present };
  return { ...tile, busBay: present };
}

export const TRAFFIC_CONTROLS: TrafficControl[] = ["traffic-light", "crosswalk", "roundabout", "u-turn"];

export function tileUpkeepUsd(tile: RoadTile): number {
  let controls =
    (tile.cityGate ? catalogPrice("city-gate").upkeepMonthlyUsd : 0) +
    (isHighwayConnection(tile) ? catalogPrice("slip-roads").upkeepMonthlyUsd : 0) +
    (tile.underpass ? catalogPrice(tile.underpass).upkeepMonthlyUsd : 0) +
    (tile.level ? catalogPrice(kindOfLevel(tile.level)).upkeepMonthlyUsd : 0);
  for (const control of TRAFFIC_CONTROLS) if (hasTrafficControl(tile, control)) controls += trafficControlTool(control).upkeepMonthlyUsd;
  return BASE_UPKEEP_USD[tile.kind] + (tile.pavement ? 1 : 0) + (tile.parking ? 3 : 0) + (tile.lanesPerDirection - MIN_LANES_PER_DIRECTION[tile.kind]) * 3 + controls;
}

function straightTileProblem(tile: RoadTile): string | null {
  if (tile.underpass) return "Not on a bridge or in a tunnel.";
  if (isHighwayConnection(tile)) return "Not on the slip roads to the highway.";
  return null;
}

const ROUNDABOUT_MINIMUM_SPACING_TILES = 3;

function roundaboutProblem(view: RoadView, tile: RoadTile | undefined): string | null {
  if (!tile || armDirections(tile.connections).length < 3) return "Roundabouts go on a junction. Tap where three or four roads meet.";
  if (tile.roundabout) return "This junction is already a roundabout.";
  if (tile.trafficLights) return "This junction has traffic lights. Remove them first from the road card.";
  for (let dz = -ROUNDABOUT_MINIMUM_SPACING_TILES + 1; dz < ROUNDABOUT_MINIMUM_SPACING_TILES; dz++) {
    for (let dx = -ROUNDABOUT_MINIMUM_SPACING_TILES + 1; dx < ROUNDABOUT_MINIMUM_SPACING_TILES; dx++) {
      if ((dx !== 0 || dz !== 0) && view.get(tile.x + dx, tile.z + dz)?.roundabout) return `Too close to another roundabout. Leave ${ROUNDABOUT_MINIMUM_SPACING_TILES} tiles between them so queues do not lock up.`;
    }
  }
  return null;
}

function uTurnProblem(view: RoadView, tile: RoadTile | undefined): string | null {
  if (!tile || !isStraight(tile.connections)) return "U-turns go on a straight piece of road, away from junctions and bends.";
  if (tile.uTurn) return "There is already a U-turn here.";
  if (tile.oneWayFrom !== undefined) return "One-way streets have no lane to turn back into.";
  if (tile.crossing || tile.cityGate || tile.busBay) return "Keep U-turns away from crosswalks and the City Gate.";
  const unevenNeighbour = armDirections(tile.connections).some((direction) => {
    const neighbour = neighbourOf(view, tile, direction);
    return !!neighbour && isStraight(neighbour.connections) && (neighbour.kind !== tile.kind || neighbour.lanesPerDirection !== tile.lanesPerDirection);
  });
  if (unevenNeighbour) return "Put the U-turn where the road keeps the same width on both sides.";
  return straightTileProblem(tile);
}

function busBayProblem(tile: RoadTile | undefined): string | null {
  if (!tile || !isStraight(tile.connections)) return "Bus bays go on a straight piece of road, away from junctions and bends.";
  if (tile.busBay) return "There is already a bus bay here.";
  if (!tile.pavement) return "Bus bays need a pavement so passengers can wait.";
  if (tile.crossing || tile.cityGate || tile.uTurn) return "Keep bus bays away from crosswalks, U-turns and the City Gate.";
  return straightTileProblem(tile);
}

export function trafficControlProblem(view: RoadView, coordinate: TileCoordinate, control: TrafficControl): string | null {
  const tile = view.get(coordinate.x, coordinate.z);
  if (tile && isFootpath(tile)) return "Not on a footpath. Choose a road.";
  if (tile?.ramp) return `Not on the ramp of a ${STRUCTURE_NAMES[kindOfLevel(tile.ramp.level)].toLowerCase()}.`;
  if (control === "traffic-light") {
    if (!tile || armDirections(tile.connections).length < 3) return "Traffic lights go on a junction. Tap where three or four roads meet.";
    if (tile.trafficLights) return "This junction already has traffic lights.";
    if (tile.roundabout) return "This junction is a roundabout. Remove it first from the road card.";
    return null;
  }
  if (control === "roundabout") return roundaboutProblem(view, tile);
  if (control === "u-turn") return uTurnProblem(view, tile);
  if (control === "bus-bay") return busBayProblem(tile);
  if (!tile || !isStraight(tile.connections)) return "Crosswalks go on a straight piece of road, away from junctions and bends.";
  if (tile.crossing) return "There is already a crosswalk here.";
  if (tile.busBay || tile.uTurn) return "Keep crosswalks away from bus bays and U-turns.";
  return null;
}

export function proposeTrafficControl(view: RoadView, coordinate: TileCoordinate, control: TrafficControl): RoadProposal {
  const problem = trafficControlProblem(view, coordinate, control);
  const title = TRAFFIC_CONTROL_NAMES[control];
  const tile = view.get(coordinate.x, coordinate.z);
  const changes: RoadChanges = new Map();
  if (tile && !problem) changes.set(tileKey(tile.x, tile.z), withTrafficControl(tile, control, true));
  const summary = control === "traffic-light" && tile?.pavement ? "Signals for cars plus a walk phase for pedestrians" : TRAFFIC_CONTROL_SUMMARIES[control];
  const proposal = finishProposal(view, changes, problem ? 0 : trafficControlTool(control).costUsd, problem ? 0 : 1, title, summary, problem ?? "Tap a road.");
  if (problem) {
    proposal.valid = false;
    proposal.reason = problem;
  }
  return proposal;
}

export function proposeTrafficControlRemoval(view: RoadView, coordinate: TileCoordinate, control: TrafficControl): RoadProposal {
  const tile = view.get(coordinate.x, coordinate.z);
  const present = !!tile && hasTrafficControl(tile, control);
  const changes: RoadChanges = new Map();
  if (tile && present) changes.set(tileKey(tile.x, tile.z), withTrafficControl(tile, control, false));
  return finishProposal(view, changes, 0, present ? 1 : 0, `Remove ${TRAFFIC_CONTROL_NAMES[control]}`, "", "Nothing to remove here.");
}

export function slipRoadPath(coordinate: TileCoordinate): TileCoordinate[] | null {
  if (coordinate.z < HIGHWAY_FIRST_ROW - 1 || coordinate.z > HIGHWAY_LAST_ROW + 1) return null;
  const middleRow = (HIGHWAY_FIRST_ROW + HIGHWAY_LAST_ROW) / 2;
  if (coordinate.z >= middleRow) return [2, 1, 0, -1].map((step) => ({ x: coordinate.x, z: SOUTH_CONNECTION_ROW + step }));
  return [0, 1, 2, 3].map((step) => ({ x: coordinate.x, z: NORTH_CONNECTION_ROW - 2 + step }));
}

export function proposeSlipRoads(view: RoadView, coordinate: TileCoordinate): RoadProposal {
  const path = slipRoadPath(coordinate);
  const avenue = findTool("avenue");
  if (!path) return refusedProposal("Slip Roads", 0, "Tap the highway where you want slip roads.");
  return proposeRoad(view, path, { kind: "avenue", parking: false, costPerTileUsd: avenue?.costUsd ?? 0 });
}

export function proposeCityGate(view: RoadView, coordinate: TileCoordinate, currentGate: RoadTile | null): RoadProposal {
  const tile = view.get(coordinate.x, coordinate.z);
  const changes: RoadChanges = new Map();
  let problem: string | null = null;
  if (!tile || !isStraight(tile.connections)) problem = "The City Gate stands over a straight piece of road.";
  else if (tile.cityGate) problem = "The City Gate is already here.";
  if (tile && !problem) {
    changes.set(tileKey(tile.x, tile.z), { ...tile, cityGate: true });
    if (currentGate && (currentGate.x !== tile.x || currentGate.z !== tile.z)) changes.set(tileKey(currentGate.x, currentGate.z), { ...currentGate, cityGate: false });
  }
  const moving = !!currentGate && !problem;
  const proposal = finishProposal(view, changes, problem ? 0 : catalogPrice("city-gate").costUsd, 1, moving ? "Move City Gate" : "City Gate", "An arch over the road that welcomes everyone to your city", "Tap a road.");
  if (problem) {
    proposal.valid = false;
    proposal.reason = problem;
  }
  return proposal;
}

export function proposeCityGateRemoval(view: RoadView, coordinate: TileCoordinate): RoadProposal {
  const tile = view.get(coordinate.x, coordinate.z);
  const changes: RoadChanges = new Map();
  if (tile?.cityGate) changes.set(tileKey(tile.x, tile.z), { ...tile, cityGate: false });
  return finishProposal(view, changes, 0, tile?.cityGate ? 1 : 0, "Remove City Gate", "", "Nothing to remove here.");
}

export function planPath(start: TileCoordinate, end: TileCoordinate): TileCoordinate[] {
  const path: TileCoordinate[] = [];
  const deltaX = end.x - start.x;
  const deltaZ = end.z - start.z;
  const stepX = Math.sign(deltaX);
  const stepZ = Math.sign(deltaZ);
  let x = start.x;
  let z = start.z;
  path.push({ x, z });
  const horizontalFirst = Math.abs(deltaX) >= Math.abs(deltaZ);
  const walkX = () => {
    while (x !== end.x) {
      x += stepX;
      path.push({ x, z });
    }
  };
  const walkZ = () => {
    while (z !== end.z) {
      z += stepZ;
      path.push({ x, z });
    }
  };
  if (horizontalFirst) {
    walkX();
    walkZ();
  } else {
    walkZ();
    walkX();
  }
  return path;
}

function directionBetween(from: TileCoordinate, to: TileCoordinate): Direction {
  for (const direction of DIRECTIONS) {
    const step = DIRECTION_STEP[direction];
    if (from.x + step.dx === to.x && from.z + step.dz === to.z) return direction;
  }
  throw new Error("Path tiles are not adjacent.");
}

function workingTile(view: RoadView, changes: RoadChanges, x: number, z: number, level = 0): RoadTile | undefined {
  const key = level ? layerKey(x, z, level) : tileKey(x, z);
  if (changes.has(key)) return changes.get(key) ?? undefined;
  const existing = level ? view.getAt?.(x, z, level) : view.get(x, z);
  return existing ? { ...existing } : undefined;
}

function tilesEqual(first: RoadTile | null | undefined, second: RoadTile | null | undefined): boolean {
  if (!first || !second) return first === second || (!first && !second);
  return first.kind === second.kind && first.connections === second.connections && first.pavement === second.pavement && first.parking === second.parking && first.lanesPerDirection === second.lanesPerDirection && !!first.trafficLights === !!second.trafficLights && !!first.crossing === !!second.crossing && !!first.cityGate === !!second.cityGate && first.oneWayFrom === second.oneWayFrom && first.underpass === second.underpass && !!first.roundabout === !!second.roundabout && !!first.uTurn === !!second.uTurn && !!first.busBay === !!second.busBay && first.level === second.level && first.structureId === second.structureId && first.ramp?.towards === second.ramp?.towards && first.ramp?.step === second.ramp?.step && first.ramp?.level === second.ramp?.level && (first.shift ?? 0) === (second.shift ?? 0);
}

function pruneUnchanged(view: RoadView, changes: RoadChanges): void {
  for (const [key, next] of changes) {
    if (tilesEqual(previousTileFor(view, key), next)) changes.delete(key);
  }
}

function widestCorridorHalf(view: RoadView, changes: RoadChanges): number {
  let widest = 0;
  for (const [, tile] of changes) {
    if (!tile) continue;
    widest = Math.max(widest, crossSectionOf(tile).corridorHalf);
    for (const direction of DIRECTIONS) {
      const step = DIRECTION_STEP[direction];
      const neighbour = view.get(tile.x + step.dx, tile.z + step.dz);
      if (neighbour) widest = Math.max(widest, crossSectionOf(neighbour).corridorHalf);
    }
  }
  return Math.max(widest, view.widestCorridorHalf?.() ?? 0);
}

const BUILDING_IN_THE_WAY = "A building is in the way. Remove or move it first.";

function buildingsInTheWay(view: RoadView, proposed: RoadView, changes: RoadChanges): number[] {
  if (!view.buildingsBlocking) return [];
  const rectangles: Rectangle[] = [];
  const tiles: TileCoordinate[] = [];
  const measured = new Set<string>();
  for (const [, tile] of changes) {
    if (!tile || tile.level === -1) continue;
    tiles.push({ x: tile.x, z: tile.z });
    if (tile.level) {
      rectangles.push(...roadFootprint(proposed, tile));
      continue;
    }
    for (const offset of [{ dx: 0, dz: 0 }, ...Object.values(DIRECTION_STEP)]) {
      const neighbour = proposed.get(tile.x + offset.dx, tile.z + offset.dz);
      if (!neighbour || measured.has(tileKey(neighbour.x, neighbour.z))) continue;
      measured.add(tileKey(neighbour.x, neighbour.z));
      rectangles.push(...roadFootprint(proposed, neighbour));
      if (neighbour.cityGate) rectangles.push(...cityGatePillarRectangles(neighbour));
    }
  }
  return view.buildingsBlocking(rectangles, tiles);
}

export function validateChanges(view: RoadView, changes: RoadChanges): { valid: boolean; reason: string | null; blockers: RoadTile[]; blockingBuildingIds: number[] } {
  const rails = view.railView?.() ?? null;
  if (rails) stripParkingAtLevelCrossings(rails, changes);
  const proposed = new OverlayRoadView(view, changes);
  const blockers = new Map<string, RoadTile>();
  let reason: string | null = null;
  const land = view.landView?.() ?? null;
  for (const [, tile] of changes) {
    if (!tile) continue;
    const landProblem = tile.level === -1 ? null : landProblemFor(land, tile.x, tile.z);
    if (landProblem === "water" && tile.level !== 1) {
      reason ??= "Roads cross water only on a bridge. Pick the Bridge tool and drag across the water.";
      blockers.set(roadKey(tile), tile);
    }
    if (landProblem === "mountain") {
      reason ??= "Roads can't climb this mountain. Pick the Tunnel tool and drag through it, or flatten the land first.";
      blockers.set(roadKey(tile), tile);
    }
    const spacingBlocker = junctionSpacingProblem(proposed, tile);
    if (spacingBlocker) {
      reason ??= "Junctions are too close together for a road this wide.";
      blockers.set(tileKey(spacingBlocker.x, spacingBlocker.z), spacingBlocker);
    }
    const ownFootprint = roadFootprint(proposed, tile);
    const reach = reachInTiles(widestCorridorHalf(proposed, changes));
    const nearby = tilesWithinConnectionSteps(proposed, tile, 1 + reach);
    const searchRadius = 2 * reach + 1;
    for (let dz = -searchRadius; dz <= searchRadius; dz++) {
      for (let dx = -searchRadius; dx <= searchRadius; dx++) {
        if (dx === 0 && dz === 0) continue;
        const other = tile.level ? proposed.getAt(tile.x + dx, tile.z + dz, tile.level) : proposed.get(tile.x + dx, tile.z + dz);
        if (!other || nearby.has(roadKey(other))) continue;
        if (footprintsOverlap(ownFootprint, roadFootprint(proposed, other))) {
          reason ??= "Too close to another road. Leave more space or remove it first.";
          blockers.set(roadKey(other), other);
        }
      }
    }
  }
  if (rails) {
    const changedGround = [...changes.values()].filter((tile): tile is RoadTile => tile !== null && !tile.level);
    const railProblems = railConflicts(proposed, rails, railTilesNear(rails, changedGround));
    reason ??= railProblems.reason;
    for (const blocker of railProblems.blockers) blockers.set(roadKey(blocker), blocker);
  }
  const blockingBuildingIds = buildingsInTheWay(view, proposed, changes);
  if (blockingBuildingIds.length > 0) reason ??= BUILDING_IN_THE_WAY;
  return { valid: reason === null, reason, blockers: [...blockers.values()], blockingBuildingIds };
}

function upkeepChange(view: RoadView, changes: RoadChanges): number {
  let total = 0;
  for (const [key, next] of changes) {
    const previous = previousTileFor(view, key);
    total += (next ? tileUpkeepUsd(next) : 0) - (previous ? tileUpkeepUsd(previous) : 0);
  }
  return total;
}

function dropStaleTrafficControls(changes: RoadChanges): void {
  for (const [key, tile] of changes) {
    if (!tile) continue;
    const staleCrossing = tile.crossing && !isStraight(tile.connections);
    const staleLights = tile.trafficLights && armDirections(tile.connections).length < 3;
    const staleGate = tile.cityGate && !isStraight(tile.connections);
    const staleRoundabout = tile.roundabout && armDirections(tile.connections).length < 3;
    const staleUTurn = tile.uTurn && (!isStraight(tile.connections) || tile.oneWayFrom !== undefined);
    const staleBusBay = tile.busBay && (!isStraight(tile.connections) || !tile.pavement);
    const staleRampParking = tile.parking && (!!tile.ramp || !!tile.level);
    if (staleCrossing || staleLights || staleGate || staleRoundabout || staleUTurn || staleBusBay || staleRampParking) {
      changes.set(key, {
        ...tile,
        crossing: staleCrossing ? false : tile.crossing,
        trafficLights: staleLights ? false : tile.trafficLights,
        cityGate: staleGate ? false : tile.cityGate,
        roundabout: staleRoundabout ? false : tile.roundabout,
        uTurn: staleUTurn ? false : tile.uTurn,
        busBay: staleBusBay ? false : tile.busBay,
        parking: staleRampParking ? false : tile.parking,
      });
    }
  }
}

function previousTileFor(view: RoadView, key: string): RoadTile | undefined {
  const { x, z, level } = parseRoadKey(key);
  return level ? view.getAt?.(x, z, level) : view.get(x, z);
}

function onlyFootConnectionChanged(before: RoadTile, after: RoadTile): boolean {
  const outward = rampFootOutward(before);
  if (outward === null) return false;
  return tilesEqual({ ...before, connections: before.connections | outward }, { ...after, connections: after.connections | outward });
}

function onlyProfileChanged(before: RoadTile, next: RoadTile): boolean {
  return tilesEqual(before, { ...next, lanesPerDirection: before.lanesPerDirection, pavement: before.pavement });
}

function guardStructures(view: RoadView, changes: RoadChanges): { reason: string; blockers: RoadTile[] } | null {
  const removedStructures = new Map<number, RoadTile>();
  const joinedPartWay: RoadTile[] = [];
  for (const [key, next] of [...changes]) {
    const before = previousTileFor(view, key);
    if (!before || before.structureId === undefined) continue;
    if (!next) {
      removedStructures.set(before.structureId, before);
      continue;
    }
    if (!tilesEqual(before, next) && !onlyFootConnectionChanged(before, next) && !onlyProfileChanged(before, next)) joinedPartWay.push(before);
  }
  for (const [, member] of removedStructures) {
    for (const tile of structureMembers(view, member)) {
      changes.set(roadKey(tile), null);
      for (const direction of armDirections(tile.connections)) {
        const neighbour = neighbourOf(view, tile, direction);
        if (!neighbour || neighbour.structureId === tile.structureId) continue;
        const key = roadKey(neighbour);
        const working = changes.has(key) ? changes.get(key) : { ...neighbour };
        if (!working) continue;
        working.connections &= ~oppositeDirection(direction);
        changes.set(key, working);
      }
    }
  }
  if (joinedPartWay.length > 0) return { reason: "Roads cannot join a bridge or tunnel part-way. Connect at its ends.", blockers: joinedPartWay };
  return null;
}

export function proposeStructureRemoval(view: RoadView, tile: RoadTile): RoadProposal {
  const changes: RoadChanges = new Map();
  if (tile.structureId !== undefined) changes.set(roadKey(tile), null);
  const level = structureLevelOf(tile) ?? 1;
  const proposal = finishProposal(view, changes, 0, changes.size, `Remove ${STRUCTURE_NAMES[kindOfLevel(level)]}`, "The roads it crossed stay as they are.", "Nothing to remove here.");
  proposal.blockers = [];
  return proposal;
}

function rampProblem(existing: RoadTile | undefined, view: RoadView, coordinate: TileCoordinate, axisMask: number, clearsCrosswalks = false): string | null {
  if (isHighwayRow(coordinate.z)) return "Ramps cannot sit on the highway.";
  if (view.getAt?.(coordinate.x, coordinate.z, 1) || view.getAt?.(coordinate.x, coordinate.z, -1)) return "A ramp cannot start under another bridge or over another tunnel.";
  if (!existing) return null;
  if (existing.structureId !== undefined) return "Another bridge or tunnel is in the way of the ramps.";
  if (!isStraight(existing.connections) || (existing.connections & ~axisMask) !== 0) return "Ramps need empty ground or a straight road in line with the bridge. Leave two straight tiles at each end.";
  if ((existing.crossing && !clearsCrosswalks) || existing.busBay || existing.uTurn || existing.cityGate || existing.underpass || isHighwayConnection(existing)) return "Clear crosswalks, bus bays, U-turns and gates off the ramp tiles first.";
  return null;
}

export function pathFollowsRoad(view: RoadView, path: TileCoordinate[]): boolean {
  return path.length > 0 && path.every((coordinate) => {
    const tile = view.get(coordinate.x, coordinate.z);
    return !!tile && tile.structureId === undefined && !tile.ramp && !isFootpath(tile);
  });
}

function liftedAxis(view: RoadView, path: TileCoordinate[]): Direction | null {
  if (path.length > 1) return directionBetween(path[0], path[1]);
  const tile = view.get(path[0].x, path[0].z)!;
  const axes: Direction[] = [EAST, SOUTH].filter((direction) => (tile.connections & (direction | oppositeDirection(direction))) !== 0) as Direction[];
  if (axes.length === 0) return null;
  const rankAlong = (direction: Direction) => Math.max(...[direction, oppositeDirection(direction)].map((step) => {
    const neighbour = neighbourOf(view, tile, step);
    return neighbour && (tile.connections & step) !== 0 ? ROAD_KIND_RANK[neighbour.kind] * 10 + neighbour.lanesPerDirection : -1;
  }));
  return axes.reduce((best, direction) => (rankAlong(direction) > rankAlong(best) ? direction : best), axes[0]);
}

function rampRoomBeyond(view: RoadView, from: TileCoordinate, outward: Direction, axisMask: number): TileCoordinate[] {
  const room: TileCoordinate[] = [];
  let current = from;
  while (room.length < STRUCTURE_RAMP_TILES) {
    const tile = view.get(current.x, current.z);
    if (!tile || (tile.connections & outward) === 0) break;
    const next = { x: current.x + DIRECTION_STEP[outward].dx, z: current.z + DIRECTION_STEP[outward].dz };
    const nextTile = view.get(next.x, next.z);
    if (!nextTile || nextTile.structureId !== undefined || nextTile.ramp || isFootpath(nextTile)) break;
    if (rampProblem(nextTile, view, next, axisMask, true)) break;
    room.push(next);
    current = next;
  }
  return room;
}

function withRampsAdded(view: RoadView, selection: TileCoordinate[], along: Direction): TileCoordinate[] {
  const axisMask = along | oppositeDirection(along);
  const before = rampRoomBeyond(view, selection[0], oppositeDirection(along), axisMask).reverse();
  const after = rampRoomBeyond(view, selection[selection.length - 1], along, axisMask);
  return [...before, ...selection, ...after];
}

export function proposeStructureOverRoad(view: RoadView, selection: TileCoordinate[], kind: StructureKind, costPerSpanTileUsd: number): RoadProposal {
  const level = levelOfKind(kind);
  const label = STRUCTURE_NAMES[kind];
  const selectedTile = view.get(selection[0].x, selection[0].z)!;
  const title = `${ROAD_KIND_LABELS[selectedTile.kind]} ${label}`;
  const shortest = STRUCTURE_RAMP_TILES * 2 + 1;
  if (selection.some((coordinate) => isHighwayRow(coordinate.z))) return refusedProposal(title, selection.length, `To cross the highway, drag the ${label.toLowerCase()} straight across it, north to south.`);
  const along = liftedAxis(view, selection);
  if (along === null) return refusedProposal(title, selection.length, `Drag along the road you want to turn into a ${label.toLowerCase()}.`);
  const straight = selection.slice(1).every((coordinate, index) => directionBetween(selection[index], coordinate) === along);
  if (!straight) return refusedProposal(title, selection.length, `Select a straight run of road. A ${label.toLowerCase()} cannot turn.`);
  const path = withRampsAdded(view, selection, along);
  const first = view.get(path[0].x, path[0].z)!;
  if (path.length < shortest) return refusedProposal(title, selection.length, `There is no room for the ramps. A ${label.toLowerCase()} needs ${STRUCTURE_RAMP_TILES} plain road tiles at each end, away from junctions.`, [selectedTile]);
  const axisMask = along | oppositeDirection(along);
  const tiles = path.map((coordinate) => view.get(coordinate.x, coordinate.z)!);
  const offAxis = tiles.find((tile, index) => {
    const needed = (index > 0 ? oppositeDirection(along) : 0) | (index < path.length - 1 ? along : 0);
    return (tile.connections & needed) !== needed;
  });
  if (offAxis) return refusedProposal(title, path.length, "Select tiles along one road, following its direction.", [offAxis]);
  const plainTiles = tiles.filter((tile) => tile.connections === axisMask || (tile.connections & ~axisMask) === 0);
  const profileTiles = plainTiles.length > 0 ? plainTiles : tiles;
  const widest = profileTiles.reduce((best, tile) => (ROAD_KIND_RANK[tile.kind] > ROAD_KIND_RANK[best.kind] || (tile.kind === best.kind && tile.lanesPerDirection > best.lanesPerDirection) ? tile : best), profileTiles[0]);
  const spanStart = STRUCTURE_RAMP_TILES;
  const spanEnd = path.length - 1 - STRUCTURE_RAMP_TILES;
  const structureId = structureIdFor(path[spanStart].x, path[spanStart].z, level);
  const pavement = kind === "bridge" ? profileTiles.some((tile) => tile.pavement) : false;
  const profile = { kind: widest.kind, lanesPerDirection: widest.lanesPerDirection, pavement, parking: false, structureId, oneWayFrom: first.oneWayFrom };
  const changes: RoadChanges = new Map();
  const blockers: RoadTile[] = [];
  let problem: string | null = null;
  path.forEach((coordinate, index) => {
    const existing = tiles[index];
    const ends = (index === 0 ? existing.connections & oppositeDirection(along) : oppositeDirection(along)) | (index === path.length - 1 ? existing.connections & along : along);
    if (index >= spanStart && index <= spanEnd) {
      const occupied = view.getAt?.(coordinate.x, coordinate.z, level);
      if (occupied) {
        problem ??= `Another ${label.toLowerCase()} is already here.`;
        blockers.push(occupied);
      }
      changes.set(layerKey(coordinate.x, coordinate.z, level), { x: coordinate.x, z: coordinate.z, level, connections: axisMask, ...profile });
      const remaining = existing.connections & ~axisMask;
      if (remaining === 0) {
        changes.set(tileKey(coordinate.x, coordinate.z), null);
        return;
      }
      const crossNeighbour = armDirections(remaining).map((direction) => view.get(coordinate.x + DIRECTION_STEP[direction].dx, coordinate.z + DIRECTION_STEP[direction].dz)).find((neighbour) => !!neighbour);
      const crossProfile = crossNeighbour ?? existing;
      changes.set(tileKey(coordinate.x, coordinate.z), { x: coordinate.x, z: coordinate.z, connections: remaining, kind: crossProfile.kind, lanesPerDirection: crossProfile.lanesPerDirection, pavement: crossProfile.pavement, parking: !!crossNeighbour && crossNeighbour.parking });
      return;
    }
    const nearStart = index < spanStart;
    const step = nearStart ? spanStart - index : index - spanEnd;
    const towards = nearStart ? along : oppositeDirection(along);
    const reason = rampProblem(existing, view, coordinate, axisMask, true);
    if (reason) {
      problem ??= reason.replace("Leave two straight tiles at each end.", `A ${label.toLowerCase()} needs ${STRUCTURE_RAMP_TILES} plain road tiles at each end, away from junctions.`);
      blockers.push(existing);
    }
    changes.set(tileKey(coordinate.x, coordinate.z), { x: coordinate.x, z: coordinate.z, connections: ends, ...profile, ramp: { towards, level, step } });
  });
  if (problem) return refusedProposal(title, path.length, problem, blockers);
  const spanTiles = spanEnd - spanStart + 1;
  const rampTiles = STRUCTURE_RAMP_TILES * 2;
  const summary = kind === "bridge" ? `${spanTiles} tile${spanTiles === 1 ? "" : "s"} lifted over the cross streets, same lanes and pavements, ramps of ${STRUCTURE_RAMP_TILES} tiles at each end` : `${spanTiles} tile${spanTiles === 1 ? "" : "s"} sunk below the cross streets, same lanes, ramps of ${STRUCTURE_RAMP_TILES} tiles at each end`;
  return finishProposal(view, changes, spanTiles * costPerSpanTileUsd + rampTiles * Math.round(costPerSpanTileUsd / 2), path.length, title, summary, "Drag along the road tiles to turn into a bridge.", true);
}

export function proposeStructure(view: RoadView, requestedPath: TileCoordinate[], spec: RoadBuildSpec, kind: StructureKind, costPerSpanTileUsd: number): RoadProposal {
  const level = levelOfKind(kind);
  const label = STRUCTURE_NAMES[kind];
  const title = `${spec.parking ? "Street" : ROAD_KIND_LABELS[spec.kind]} ${label}`;
  const path = requestedPath;
  const anchoredAt = (coordinate: TileCoordinate | undefined) => {
    if (!coordinate) return false;
    const tile = view.get(coordinate.x, coordinate.z);
    return !!tile && tile.structureId === undefined;
  };
  const startAnchor = anchoredAt(path[0]) ? 1 : 0;
  const endAnchor = path.length > 1 && anchoredAt(path[path.length - 1]) ? 1 : 0;
  const inner = path.slice(startAnchor, path.length - endAnchor);
  const shortest = STRUCTURE_RAMP_TILES * 2 + 1;
  if (path.some((coordinate) => isHighwayRow(coordinate.z))) return refusedProposal(title, path.length, `To cross the highway, drag the ${label.toLowerCase()} straight across it, north to south.`);
  if (inner.length < shortest) return refusedProposal(title, path.length, `A ${label.toLowerCase()} needs at least ${shortest} tiles: ${STRUCTURE_RAMP_TILES} for each ramp and 1 to cross.`);
  const directions = inner.slice(1).map((coordinate, index) => directionBetween(inner[index], coordinate));
  const rampAxisStart = directions[0];
  const rampAxisEnd = directions[directions.length - 1];
  const straightRamps = directions.slice(0, STRUCTURE_RAMP_TILES).every((direction) => direction === rampAxisStart) && directions.slice(-STRUCTURE_RAMP_TILES).every((direction) => direction === rampAxisEnd);
  const startJoin = startAnchor ? directionBetween(path[0], inner[0]) : rampAxisStart;
  const endJoin = endAnchor ? directionBetween(inner[inner.length - 1], path[path.length - 1]) : rampAxisEnd;
  if (!straightRamps || startJoin !== rampAxisStart || endJoin !== rampAxisEnd) return refusedProposal(title, path.length, `Keep the ${label.toLowerCase()} straight for ${STRUCTURE_RAMP_TILES} tiles at each end so the ramps fit.`);
  const changes: RoadChanges = new Map();
  const blockers: RoadTile[] = [];
  const spanStart = STRUCTURE_RAMP_TILES;
  const spanEnd = inner.length - 1 - STRUCTURE_RAMP_TILES;
  const firstSpan = inner[spanStart];
  const structureId = structureIdFor(firstSpan.x, firstSpan.z, level);
  const wantedLanes = Math.max(MIN_LANES_PER_DIRECTION[spec.kind], spec.lanesPerDirection ?? 0);
  const pavement = kind === "bridge" ? spec.pavement ?? defaultPavementFor(spec.kind) : false;
  const profile = { kind: spec.kind, lanesPerDirection: wantedLanes, pavement, parking: false, structureId };
  let problem: string | null = null;
  for (let index = 0; index < inner.length; index++) {
    const coordinate = inner[index];
    const incoming = index > 0 ? directionBetween(coordinate, inner[index - 1]) : startAnchor ? directionBetween(coordinate, path[0]) : null;
    const outgoing = index < inner.length - 1 ? directionBetween(coordinate, inner[index + 1]) : endAnchor ? directionBetween(coordinate, path[path.length - 1]) : null;
    const connections = (incoming ?? 0) | (outgoing ?? 0);
    if (index >= spanStart && index <= spanEnd) {
      const occupied = view.getAt?.(coordinate.x, coordinate.z, level);
      const ground = view.get(coordinate.x, coordinate.z);
      if (occupied) {
        problem ??= `Another ${label.toLowerCase()} is already here.`;
        blockers.push(occupied);
      }
      if (ground?.ramp) {
        problem ??= "Too close to the ramp of another bridge or tunnel.";
        blockers.push(ground);
      }
      changes.set(layerKey(coordinate.x, coordinate.z, level), { x: coordinate.x, z: coordinate.z, level, connections, ...profile });
      continue;
    }
    const nearStart = index < spanStart;
    const step = nearStart ? spanStart - index : index - spanEnd;
    const towards = nearStart ? directionBetween(coordinate, inner[index + 1]) : directionBetween(coordinate, inner[index - 1]);
    const existing = view.get(coordinate.x, coordinate.z);
    const axisMask = towards | oppositeDirection(towards);
    const reason = rampProblem(existing, view, coordinate, axisMask);
    if (reason) {
      problem ??= reason;
      if (existing) blockers.push(existing);
    }
    changes.set(tileKey(coordinate.x, coordinate.z), { x: coordinate.x, z: coordinate.z, connections, ...profile, ramp: { towards, level, step } });
  }
  for (const [anchorIndex, innerIndex] of [[0, 0], [path.length - 1, inner.length - 1]] as const) {
    const anchored = anchorIndex === 0 ? startAnchor : endAnchor;
    if (!anchored) continue;
    const anchorCoordinate = path[anchorIndex];
    const anchor = { ...view.get(anchorCoordinate.x, anchorCoordinate.z)! };
    anchor.connections |= directionBetween(anchorCoordinate, inner[innerIndex]);
    changes.set(tileKey(anchor.x, anchor.z), anchor);
  }
  for (const [rampIndex, spanIndex] of [[spanStart - 1, spanStart], [spanEnd + 1, spanEnd]] as const) {
    const ramp = inner[rampIndex];
    const span = inner[spanIndex];
    const spanGroundKey = tileKey(span.x, span.z);
    const groundUnder = changes.has(spanGroundKey) ? changes.get(spanGroundKey) : view.get(span.x, span.z);
    if (!groundUnder) continue;
    const backToRamp = directionBetween(span, ramp);
    if (!(groundUnder.connections & backToRamp)) continue;
    const trimmed = { ...groundUnder, connections: groundUnder.connections & ~backToRamp };
    const crossNeighbour = armDirections(trimmed.connections).map((direction) => view.get(span.x + DIRECTION_STEP[direction].dx, span.z + DIRECTION_STEP[direction].dz)).find((neighbour) => neighbour && neighbour.structureId === undefined);
    if (crossNeighbour && isStraight(trimmed.connections)) Object.assign(trimmed, { kind: crossNeighbour.kind, lanesPerDirection: crossNeighbour.lanesPerDirection, pavement: crossNeighbour.pavement, parking: crossNeighbour.parking });
    changes.set(spanGroundKey, trimmed.connections === 0 ? null : trimmed);
  }
  for (const coordinate of [inner[0], inner[1], inner[inner.length - 2], inner[inner.length - 1]]) {
    const existing = view.get(coordinate.x, coordinate.z);
    if (!existing) continue;
    for (const direction of armDirections(existing.connections)) {
      const step = DIRECTION_STEP[direction];
      const neighbour = view.get(coordinate.x + step.dx, coordinate.z + step.dz);
      const key = tileKey(coordinate.x + step.dx, coordinate.z + step.dz);
      if (!neighbour || changes.has(key)) continue;
      const rampTile = changes.get(tileKey(coordinate.x, coordinate.z));
      if (rampTile && rampTile.connections & direction) continue;
      changes.set(key, { ...neighbour, connections: neighbour.connections & ~oppositeDirection(direction) });
    }
  }
  if (problem) return refusedProposal(title, path.length, problem, blockers);
  const spanTiles = spanEnd - spanStart + 1;
  const rampTiles = STRUCTURE_RAMP_TILES * 2;
  const summary = kind === "bridge" ? `${spanTiles} tile${spanTiles === 1 ? "" : "s"} in the air over whatever is below, ramps of ${STRUCTURE_RAMP_TILES} tiles at each end` : `${spanTiles} tile${spanTiles === 1 ? "" : "s"} underground below roads and buildings, ramps of ${STRUCTURE_RAMP_TILES} tiles at each end`;
  return finishProposal(view, changes, spanTiles * costPerSpanTileUsd + rampTiles * spec.costPerTileUsd, inner.length, title, summary, "Drag where the bridge should go.", true);
}

function finishProposal(view: RoadView, changes: RoadChanges, costUsd: number, tileCount: number, title: string, summary: string, emptyReason: string, buildsStructure = false): RoadProposal {
  const structureProblem = buildsStructure ? null : guardStructures(view, changes);
  dropStaleTrafficControls(changes);
  dropBrokenOneWays(view, changes);
  pruneUnchanged(view, changes);
  const validation = changes.size === 0 ? { valid: false, reason: emptyReason, blockers: [], blockingBuildingIds: [] } : validateChanges(view, changes);
  const joinedPartWay = [...changes.values()].filter((tile): tile is RoadTile => !!tile && !!tile.underpass && (tile.connections & ~(NORTH | SOUTH)) !== 0);
  if (joinedPartWay.length > 0 && validation.valid) Object.assign(validation, { valid: false, reason: "Roads cannot join a bridge or tunnel part-way. Connect beyond its ends.", blockers: joinedPartWay });
  if (structureProblem) Object.assign(validation, { valid: false, reason: structureProblem.reason, blockers: structureProblem.blockers });
  return { changes, costUsd, upkeepChangeUsd: upkeepChange(view, changes), tileCount, title, summary, ...validation };
}

function refusedProposal(title: string, tileCount: number, reason: string, blockers: RoadTile[] = []): RoadProposal {
  return { changes: new Map(), costUsd: 0, upkeepChangeUsd: 0, tileCount, title, summary: `${tileCount} tile${tileCount === 1 ? "" : "s"}`, valid: false, reason, blockers, blockingBuildingIds: [] };
}

function nearbyConnectionBlockers(view: RoadView, changes: RoadChanges, connectionTile: RoadTile): RoadTile[] {
  const own = connectionFromTile(connectionTile);
  if (!own) return [];
  const overlay = new OverlayRoadView(view, changes);
  const blockers: RoadTile[] = [];
  for (let dx = -HIGHWAY_CONNECTION_SPACING_TILES + 1; dx < HIGHWAY_CONNECTION_SPACING_TILES; dx++) {
    if (dx === 0) continue;
    const other = overlay.get(connectionTile.x + dx, connectionTile.z);
    const otherConnection = other ? connectionFromTile(other) : null;
    if (other && otherConnection && connectionsTooClose(own, otherConnection)) blockers.push(other);
  }
  return blockers;
}

export function proposeRoad(view: RoadView, requestedPath: TileCoordinate[], spec: RoadBuildSpec): RoadProposal {
  const changes: RoadChanges = new Map();
  const baseTitle = spec.parking ? "Street + Parking" : ROAD_KIND_LABELS[spec.kind];
  let title = baseTitle;
  let paidTiles = 0;
  let path = requestedPath;
  let highwayLink: { coordinate: TileCoordinate; direction: Direction } | null = null;
  let crossing: { first: number; last: number } | null = null;
  if (spec.underpass) {
    const label = spec.underpass === "bridge" ? "Bridge" : "Tunnel";
    title = `${baseTitle} ${label}`;
    crossing = crossingRows(spec.underpass);
    if (path.some((coordinate) => coordinate.x !== path[0].x)) return refusedProposal(title, path.length, `Drag the ${label.toLowerCase()} straight across the highway, north to south.`);
    const rows = path.map((coordinate) => coordinate.z);
    if (Math.min(...rows) > crossing.first || Math.max(...rows) < crossing.last) return refusedProposal(title, path.length, `Drag all the way across the highway to build a ${label.toLowerCase()}.`);
    const crossingRow = crossing;
    const occupied = path.filter((coordinate) => coordinate.z >= crossingRow.first && coordinate.z <= crossingRow.last).map((coordinate) => view.get(coordinate.x, coordinate.z)).filter((tile): tile is RoadTile => !!tile);
    if (occupied.length > 0) return refusedProposal(title, path.length, `There is already a road where the ${label.toLowerCase()} would go.`, occupied);
  }
  const bandIndex = spec.underpass ? -1 : path.findIndex((coordinate) => isHighwayRow(coordinate.z));
  if (bandIndex === 0) return refusedProposal(title, path.length, "The highway runs here. Start your road outside it and drag up to the highway to connect.");
  if (bandIndex > 0) {
    const last = path[bandIndex - 1];
    const direction = highwayDirectionFromRow(last.z) as Direction | 0;
    if (direction === 0 || directionBetween(last, path[bandIndex]) !== direction) return refusedProposal(title, path.length, "Roads can only meet the highway straight on.");
    path = path.slice(0, bandIndex);
    highwayLink = { coordinate: last, direction };
  }
  const buildsFootpath = spec.kind === "footpath";
  if (buildsFootpath && highwayLink) return refusedProposal(title, path.length, "Footpaths cannot join the highway.");
  const mixedTiles = path.map((coordinate) => view.get(coordinate.x, coordinate.z)).filter((tile): tile is RoadTile => !!tile && isFootpath(tile) !== buildsFootpath);
  if (mixedTiles.length > 0) return refusedProposal(title, path.length, buildsFootpath ? "Footpaths cannot run over roads. Stop beside the road: walkers step onto its pavement." : "A footpath is in the way. Remove it first or go around it.", mixedTiles);
  path.forEach((coordinate, index) => {
    const previous = path[index - 1];
    const next = path[index + 1];
    const existing = workingTile(view, changes, coordinate.x, coordinate.z);
    const incoming = previous ? directionBetween(coordinate, previous) : null;
    const outgoing = next ? directionBetween(coordinate, next) : null;
    const pathMask = (incoming ?? 0) | (outgoing ?? 0);
    const wantedLanes = Math.max(MIN_LANES_PER_DIRECTION[spec.kind], spec.lanesPerDirection ?? 0);
    const wantedPavement = spec.pavement ?? defaultPavementFor(spec.kind);
    const tile: RoadTile = existing ?? {
      x: coordinate.x,
      z: coordinate.z,
      kind: spec.kind,
      connections: 0,
      pavement: wantedPavement,
      parking: spec.parking,
      lanesPerDirection: wantedLanes,
    };
    let paid = !existing;
    if (existing) {
      const alongSameAxis = isStraight(existing.connections | pathMask) || existing.connections === 0;
      const differs = existing.kind !== spec.kind || existing.parking !== spec.parking || existing.lanesPerDirection < wantedLanes || (wantedPavement && !existing.pavement);
      if (alongSameAxis && differs) {
        tile.kind = spec.kind;
        tile.parking = spec.parking;
        tile.pavement = tile.pavement || wantedPavement;
        tile.lanesPerDirection = Math.max(wantedLanes, tile.lanesPerDirection);
        paid = true;
      } else if (!alongSameAxis && ROAD_KIND_RANK[spec.kind] > ROAD_KIND_RANK[existing.kind]) {
        tile.kind = spec.kind;
        tile.lanesPerDirection = Math.max(MIN_LANES_PER_DIRECTION[spec.kind], tile.lanesPerDirection);
        tile.pavement = tile.pavement || defaultPavementFor(spec.kind);
        paid = true;
      }
    }
    tile.connections |= pathMask;
    if (paid) paidTiles++;
    changes.set(tileKey(coordinate.x, coordinate.z), tile);
    for (const direction of [incoming, outgoing]) {
      if (!direction) continue;
      const step = DIRECTION_STEP[direction];
      const neighbour = workingTile(view, changes, coordinate.x + step.dx, coordinate.z + step.dz);
      if (neighbour && !(neighbour.connections & oppositeDirection(direction))) {
        neighbour.connections |= oppositeDirection(direction);
        changes.set(tileKey(neighbour.x, neighbour.z), neighbour);
      }
    }
  });
  const continuations: Array<{ coordinate: TileCoordinate; direction: Direction }> = [];
  if (path.length >= 2) {
    continuations.push({ coordinate: path[0], direction: directionBetween(path[1], path[0]) });
    continuations.push({ coordinate: path[path.length - 1], direction: directionBetween(path[path.length - 2], path[path.length - 1]) });
  }
  for (const { coordinate, direction } of continuations) {
    const step = DIRECTION_STEP[direction];
    const neighbour = workingTile(view, changes, coordinate.x + step.dx, coordinate.z + step.dz);
    const endTile = changes.get(tileKey(coordinate.x, coordinate.z));
    if (!neighbour || !endTile || view.get(coordinate.x, coordinate.z) || isFootpath(neighbour) !== buildsFootpath) continue;
    endTile.connections |= direction;
    neighbour.connections |= oppositeDirection(direction);
    changes.set(tileKey(neighbour.x, neighbour.z), neighbour);
  }
  let slipRoadCost = 0;
  if (highwayLink) {
    const key = tileKey(highwayLink.coordinate.x, highwayLink.coordinate.z);
    const linkTile = changes.get(key);
    if (!linkTile || (linkTile.connections & ~highwayLink.direction) === 0) return refusedProposal(title, path.length, "Drag a longer road to connect it to the highway.");
    const alreadyLinked = !!view.get(linkTile.x, linkTile.z) && isHighwayConnection(view.get(linkTile.x, linkTile.z)!);
    linkTile.connections |= highwayLink.direction;
    if (!alreadyLinked) {
      slipRoadCost = catalogPrice("slip-roads").costUsd;
      title = `${baseTitle} + Slip Roads`;
      const blockers = nearbyConnectionBlockers(view, changes, linkTile);
      if (blockers.length > 0) return refusedProposal(title, path.length, `Too close to another highway connection. Leave ${HIGHWAY_CONNECTION_SPACING_TILES} tiles between slip roads.`, blockers);
    }
  }
  if (path.length === 1 && !highwayLink) {
    const only = changes.get(tileKey(path[0].x, path[0].z));
    const isNewIsolated = only && only.connections === 0 && !view.get(path[0].x, path[0].z);
    if (isNewIsolated) {
      return { changes: new Map(), costUsd: 0, upkeepChangeUsd: 0, tileCount: 1, title, summary: "1 tile", valid: false, reason: "Drag along the ground to draw a road.", blockers: [], blockingBuildingIds: [] };
    }
  }
  let crossingTiles = 0;
  if (crossing && spec.underpass) {
    for (const tile of changes.values()) {
      if (!tile || tile.z < crossing.first || tile.z > crossing.last || tile.x !== path[0].x) continue;
      tile.underpass = spec.underpass;
      crossingTiles++;
    }
  }
  const costUsd = paidTiles * spec.costPerTileUsd + slipRoadCost + crossingTiles * (spec.underpassCostPerTileUsd ?? 0);
  return finishProposal(view, changes, costUsd, path.length, title, `${path.length} tile${path.length === 1 ? "" : "s"}`, "This road is already here.");
}

export const BRANCH_LANE_TITLE = "Slip Lane";

export function planBranchLanePath(view: RoadView, start: TileCoordinate, end: TileCoordinate): TileCoordinate[] {
  const besideEastWestRoad = [NORTH, SOUTH].some((direction) => view.get(start.x + DIRECTION_STEP[direction].dx, start.z + DIRECTION_STEP[direction].dz)?.connections === (EAST | WEST));
  const besideNorthSouthRoad = [EAST, WEST].some((direction) => view.get(start.x + DIRECTION_STEP[direction].dx, start.z + DIRECTION_STEP[direction].dz)?.connections === (NORTH | SOUTH));
  if (besideEastWestRoad === besideNorthSouthRoad) return planPath(start, end);
  const corner = besideEastWestRoad ? { x: end.x, z: start.z } : { x: start.x, z: end.z };
  if (corner.x === start.x && corner.z === start.z) return planPath(start, end);
  return [...planPath(start, corner), ...planPath(corner, end).slice(1)];
}

export function proposeBranchLane(view: RoadView, path: TileCoordinate[], costPerTileUsd: number): RoadProposal {
  const title = BRANCH_LANE_TITLE;
  const refuse = (reason: string, blockers: RoadTile[] = []) => refusedProposal(title, path.length, reason, blockers);
  if (path.length < 2) return refuse("Start beside a straight road, drag a little along it, then away to where the slip lane should join another road.");
  const start = path[0];
  if (view.get(start.x, start.z)) return refuse("Start the slip lane on empty ground right beside a road.");
  const far = directionBetween(start, path[1]);
  let side: Direction | null = null;
  let problem: string | null = null;
  for (const candidate of DIRECTIONS) {
    if ((candidate === NORTH || candidate === SOUTH) === (far === NORTH || far === SOUTH)) continue;
    const step = DIRECTION_STEP[candidate];
    const parent = view.get(start.x + step.dx, start.z + step.dz);
    if (!parent) continue;
    const issue = branchParentProblem(view, parent, oppositeDirection(candidate));
    if (!issue) {
      side = candidate;
      break;
    }
    problem ??= issue;
  }
  if (side === null) return refuse(problem ?? "Start the slip lane right beside a straight street or avenue, then drag along it.");
  const last = path[path.length - 1];
  const lastTile = view.get(last.x, last.z);
  if (!lastTile || isFootpath(lastTile)) return refuse("Keep dragging until the slip lane meets another road, so its traffic has somewhere to go.");
  const crossed = path.slice(1, -1).map((coordinate) => view.get(coordinate.x, coordinate.z)).filter((tile): tile is RoadTile => !!tile);
  if (crossed.length > 0) return refuse("A slip lane cannot cross other roads. Stop it at the first road it meets.", crossed);
  const sideStep = DIRECTION_STEP[side];
  const parent = view.get(start.x + sideStep.dx, start.z + sideStep.dz)!;
  const flow = parentTravelFor(parent, oppositeDirection(side))!;
  const exit = far === flow.travel;
  const base = proposeRoad(view, path, { kind: "small-street", parking: false, pavement: false, lanesPerDirection: 1, costPerTileUsd });
  if (!base.valid) return { ...base, title };
  const changes = base.changes;
  const behind = oppositeDirection(far);
  const branchTile = changes.get(tileKey(start.x, start.z));
  if (!branchTile) return refuse("Start the slip lane on empty ground right beside a road.");
  if (branchTile.connections & behind) {
    branchTile.connections &= ~behind;
    const behindStep = DIRECTION_STEP[behind];
    changes.delete(tileKey(start.x + behindStep.dx, start.z + behindStep.dz));
  }
  branchTile.slipSide = side;
  path.slice(0, -1).forEach((coordinate, index) => {
    const tile = changes.get(tileKey(coordinate.x, coordinate.z));
    if (!tile) return;
    tile.oneWayFrom = exit ? (index === 0 ? behind : directionBetween(coordinate, path[index - 1])) : directionBetween(coordinate, path[index + 1]);
  });
  const summary = `${exit ? "Exit" : "Entry"} · ${path.length - 1} tile${path.length === 2 ? "" : "s"}`;
  return finishProposal(view, changes, base.costUsd, path.length - 1, title, summary, "This slip lane is already here.");
}

function directionToward(from: TileCoordinate, to: TileCoordinate): Direction | null {
  return DIRECTIONS.find((direction) => DIRECTION_STEP[direction].dx === to.x - from.x && DIRECTION_STEP[direction].dz === to.z - from.z) ?? null;
}

function onStructureLevels(view: RoadView, tiles: TileCoordinate[]): TileCoordinate[] {
  return tiles.map((coordinate, index) => {
    if (coordinate.level !== undefined) return coordinate;
    const directions = [tiles[index - 1], tiles[index + 1]].filter((other): other is TileCoordinate => other !== undefined).map((other) => directionToward(coordinate, other)).filter((direction): direction is Direction => direction !== null);
    if (directions.length === 0) return coordinate;
    const ground = view.get(coordinate.x, coordinate.z);
    if (ground && directions.every((direction) => ground.connections & direction)) return coordinate;
    for (const level of [1, -1]) {
      const raised = view.getAt?.(coordinate.x, coordinate.z, level);
      if (raised && directions.every((direction) => raised.connections & direction)) return { ...coordinate, level };
    }
    return coordinate;
  });
}

export function proposeUpgrade(view: RoadView, requestedTiles: TileCoordinate[], upgrade: RoadUpgrade): RoadProposal {
  const tiles = onStructureLevels(view, requestedTiles);
  const changes: RoadChanges = new Map();
  let upgradedTiles = 0;
  for (const coordinate of tiles) {
    const existing = workingTile(view, changes, coordinate.x, coordinate.z, coordinate.level);
    if (!existing || isFootpath(existing)) continue;
    if (upgrade === "pavement" && !existing.pavement && structureLevelOf(existing) !== -1) {
      existing.pavement = true;
      upgradedTiles++;
    } else if (upgrade === "parking" && !existing.parking && existing.structureId === undefined) {
      existing.parking = true;
      upgradedTiles++;
    } else if (upgrade === "widen") {
      existing.lanesPerDirection++;
      upgradedTiles++;
    }
    changes.set(roadKey(existing), existing);
  }
  const titles: Record<RoadUpgrade, string> = { pavement: "Add Pavement", parking: "Add Parking Lanes", widen: "Widen Road" };
  const emptyReasons: Record<RoadUpgrade, string> = {
    pavement: "These roads already have pavements.",
    parking: "These roads already have parking lanes.",
    widen: "Drag along a road to widen it.",
  };
  const baysAdded = upgrade === "parking" ? parkingBaysChange(view, changes) : 0;
  const summaries: Record<RoadUpgrade, string> = {
    pavement: `${upgradedTiles} tile${upgradedTiles === 1 ? "" : "s"} of pavement`,
    parking: `${baysAdded} parking bays`,
    widen: `+1 lane each way on ${upgradedTiles} tile${upgradedTiles === 1 ? "" : "s"}`,
  };
  const proposal = finishProposal(view, changes, upgradedTiles * UPGRADE_COST_PER_TILE_USD[upgrade], upgradedTiles, titles[upgrade], summaries[upgrade], tiles.some((coordinate) => view.get(coordinate.x, coordinate.z)) ? emptyReasons[upgrade] : "Drag along an existing road.");
  if (!proposal.valid && upgrade === "widen") {
    const shifted = widenTowardFreeSide(view, tiles, proposal);
    if (shifted) return shifted;
  }
  if (!proposal.valid && proposal.blockers.length > 0 && proposal.blockingBuildingIds.length === 0) {
    proposal.reason = upgrade === "widen" ? "Not enough room to widen here. Remove or move what's in the way first." : `Not enough room here. Remove or move what's in the way first.`;
  }
  return proposal;
}

const LARGEST_ROAD_SHIFT_METRES = 8;

function shiftSideName(tile: RoadTile, sign: number): string {
  if (tile.connections & (NORTH | SOUTH)) return sign > 0 ? "east" : "west";
  return sign > 0 ? "south" : "north";
}

const LARGEST_SHIFT_STEP_PER_TILE_METRES = 2.5;
const LARGEST_JUNCTIONS_CROSSED_WHILE_EASING = 1;

const SWALLOWED_TILE_OPEN_LENGTH_METRES = 12;

function mostlyInsideJunction(view: RoadView, changes: RoadChanges, tile: RoadTile): boolean {
  const layout = layoutTile(new OverlayRoadView(view, changes), tile);
  const openLength = layout.arms.reduce((total, arm) => total + Math.max(0, arm.end - arm.start), 0);
  return openLength < SWALLOWED_TILE_OPEN_LENGTH_METRES;
}

function easeShiftBeyondStretch(view: RoadView, changes: RoadChanges, stretch: TileCoordinate[]): void {
  const inStretch = new Set(stretch.map((coordinate) => tileKey(coordinate.x, coordinate.z)));
  for (const coordinate of stretch) {
    const tile = changes.get(tileKey(coordinate.x, coordinate.z));
    if (!tile || !canShiftRoad(tile) || !tile.shift) continue;
    const shift = tile.shift;
    const easingTiles = Math.ceil(Math.abs(shift) / LARGEST_SHIFT_STEP_PER_TILE_METRES) - 1;
    for (const direction of armDirections(tile.connections)) {
      const neighbour = neighbourOf(view, tile, direction);
      if (!neighbour || inStretch.has(tileKey(neighbour.x, neighbour.z))) continue;
      let current: RoadTile = tile;
      let junctionsCrossed = 0;
      let placed = 0;
      while (placed < easingTiles) {
        const next = neighbourOf(view, current, direction);
        if (!next || !(next.connections & oppositeDirection(direction)) || inStretch.has(tileKey(next.x, next.z))) break;
        current = next;
        if (canShiftJunction(next)) {
          if (++junctionsCrossed > LARGEST_JUNCTIONS_CROSSED_WHILE_EASING || !(next.connections & direction)) break;
          continue;
        }
        if (!canShiftRoad(next) || !(next.connections & direction)) break;
        if (junctionsCrossed > 0 && placed === 0 && mostlyInsideJunction(view, changes, next)) {
          const swallowed = workingTile(view, changes, next.x, next.z)!;
          if (Math.abs(swallowed.shift ?? 0) < Math.abs(shift) - 0.01) {
            swallowed.shift = shift;
            changes.set(tileKey(swallowed.x, swallowed.z), swallowed);
          }
          continue;
        }
        placed++;
        const easedShift = (shift * (easingTiles + 1 - placed)) / (easingTiles + 1);
        const working = workingTile(view, changes, next.x, next.z)!;
        if (Math.abs(working.shift ?? 0) >= Math.abs(easedShift) - 0.01) continue;
        working.shift = easedShift;
        changes.set(tileKey(working.x, working.z), working);
      }
    }
  }
}

function widenTowardFreeSide(view: RoadView, tiles: TileCoordinate[], centred: RoadProposal): RoadProposal | null {
  const candidates: RoadProposal[] = [];
  for (const sign of [1, -1]) {
    const changes: RoadChanges = new Map();
    let upgradedTiles = 0;
    let shiftedTiles = 0;
    let sideName = "";
    for (const coordinate of tiles) {
      const existing = workingTile(view, changes, coordinate.x, coordinate.z);
      if (!existing || isFootpath(existing)) continue;
      const before = crossSectionOf(existing);
      existing.lanesPerDirection++;
      upgradedTiles++;
      if (canShiftRoad(existing)) {
        const growth = crossSectionOf(existing).corridorHalf - before.corridorHalf;
        const shift = (existing.shift ?? 0) + sign * growth;
        if (Math.abs(shift) <= LARGEST_ROAD_SHIFT_METRES) {
          existing.shift = Math.abs(shift) < 0.01 ? undefined : shift;
          if (existing.shift === undefined) delete existing.shift;
          shiftedTiles++;
          sideName = shiftSideName(existing, sign);
        }
      }
      changes.set(tileKey(existing.x, existing.z), existing);
    }
    if (shiftedTiles === 0) continue;
    const eased = new Map(changes);
    easeShiftBeyondStretch(view, eased, tiles);
    const easedProposal = finishProposal(view, eased, upgradedTiles * UPGRADE_COST_PER_TILE_USD.widen, upgradedTiles, `Widen Road toward the ${sideName}`, `+1 lane each way on ${upgradedTiles} tile${upgradedTiles === 1 ? "" : "s"}, shifted ${sideName}`, centred.reason ?? "");
    if (easedProposal.valid) {
      candidates.push(easedProposal);
      continue;
    }
    const proposal = finishProposal(view, changes, upgradedTiles * UPGRADE_COST_PER_TILE_USD.widen, upgradedTiles, `Widen Road toward the ${sideName}`, `+1 lane each way on ${upgradedTiles} tile${upgradedTiles === 1 ? "" : "s"}, shifted ${sideName}`, centred.reason ?? "");
    if (proposal.valid) candidates.push(proposal);
  }
  return candidates[0] ?? null;
}

export function proposeDemolish(view: RoadView, requestedTiles: TileCoordinate[]): RoadProposal {
  const changes: RoadChanges = new Map();
  let removed = 0;
  const tiles = [...requestedTiles];
  for (const coordinate of requestedTiles) {
    const tile = view.get(coordinate.x, coordinate.z);
    if (!tile?.underpass) continue;
    const rows = crossingRows(tile.underpass);
    for (let z = rows.first; z <= rows.last; z++) if (view.get(tile.x, z)?.underpass === tile.underpass) tiles.push({ x: tile.x, z });
  }
  for (const coordinate of tiles) {
    const existing = workingTile(view, changes, coordinate.x, coordinate.z);
    if (!existing) continue;
    changes.set(tileKey(coordinate.x, coordinate.z), null);
    removed++;
  }
  for (const [key, value] of [...changes]) {
    if (value !== null) continue;
    const [x, z] = key.split(",").map(Number);
    for (const direction of DIRECTIONS) {
      const step = DIRECTION_STEP[direction];
      const neighbour = workingTile(view, changes, x + step.dx, z + step.dz);
      if (!neighbour) continue;
      if (neighbour.ramp && neighbour.ramp.step === 1 && neighbour.ramp.towards === oppositeDirection(direction)) continue;
      neighbour.connections &= ~oppositeDirection(direction);
      changes.set(tileKey(neighbour.x, neighbour.z), neighbour);
    }
  }
  const proposal = finishProposal(view, changes, 0, removed, "Remove Road", `${removed} tile${removed === 1 ? "" : "s"}`, "Drag along a road to remove it.");
  proposal.valid = removed > 0;
  proposal.reason = removed > 0 ? null : proposal.reason;
  proposal.blockers = [];
  proposal.blockingBuildingIds = [];
  return proposal;
}

export interface OrderedStretch {
  tiles: RoadTile[];
  entryArms: Direction[];
  lastExit: Direction;
}

export function orderedStretch(view: RoadView, tile: RoadTile): OrderedStretch | null {
  const members = connectedRoadTiles(view, tile)
    .map((coordinate) => view.get(coordinate.x, coordinate.z)!)
    .filter((member) => !!member && (member.slipSide === undefined || member === tile));
  const inside = new Set(members.map((member) => tileKey(member.x, member.z)));
  const pointsInside = (member: RoadTile, direction: Direction) => {
    const step = DIRECTION_STEP[direction];
    return inside.has(tileKey(member.x + step.dx, member.z + step.dz));
  };
  const first = members.find((member) => armDirections(member.connections).filter((direction) => pointsInside(member, direction)).length <= 1);
  if (!first || armDirections(first.connections).length !== 2) return null;
  const outward = armDirections(first.connections).find((direction) => !pointsInside(first, direction))!;
  const tiles: RoadTile[] = [];
  const entryArms: Direction[] = [];
  let current: RoadTile | undefined = first;
  let entry = outward;
  while (current && tiles.length <= members.length) {
    tiles.push(current);
    entryArms.push(entry);
    const exit: Direction = armDirections(current.connections).find((direction) => direction !== entry)!;
    const step = DIRECTION_STEP[exit];
    const next = view.get(current.x + step.dx, current.z + step.dz);
    if (!next || !inside.has(tileKey(next.x, next.z)) || tiles.includes(next)) return { tiles, entryArms, lastExit: exit };
    current = next;
    entry = oppositeDirection(exit);
  }
  return null;
}

export function oneWayProblem(view: RoadView, stretch: OrderedStretch): string | null {
  const firstTile = stretch.tiles[0];
  if (firstTile.kind === "avenue") return "Avenues keep their central median. Make a street or small street one-way instead.";
  if (stretch.tiles.some((tile) => tile.cityGate || isHighwayConnection(tile) || armDirections(tile.connections).length !== 2)) return "One-way works on a plain stretch of road between two junctions.";
  const lastTile = stretch.tiles[stretch.tiles.length - 1];
  for (const [endTile, outward] of [[firstTile, stretch.entryArms[0]], [lastTile, stretch.lastExit]] as const) {
    const step = DIRECTION_STEP[outward];
    const beyond = view.get(endTile.x + step.dx, endTile.z + step.dz);
    if (!beyond || (armDirections(beyond.connections).length < 3 && beyond.slipSide === undefined)) return "A one-way street has to join a junction at both ends.";
  }
  return null;
}

function junctionStrandsTraffic(view: RoadView, junction: RoadTile): boolean {
  const arms = armDirections(junction.connections);
  if (arms.length < 3) return false;
  const flows = arms.map((direction) => {
    const step = DIRECTION_STEP[direction];
    return armFlowOf(junction, direction, view.get(junction.x + step.dx, junction.z + step.dz));
  });
  return !flows.some((flow) => flow !== "out") || !flows.some((flow) => flow !== "in");
}

function oneWayDirectionsConsistent(stretch: OrderedStretch): boolean {
  const forward = stretch.tiles.every((tile, index) => tile.oneWayFrom === stretch.entryArms[index]);
  const backward = stretch.tiles.every((tile, index) => tile.oneWayFrom === (index === stretch.tiles.length - 1 ? stretch.lastExit : armDirections(tile.connections).find((direction) => direction !== stretch.entryArms[index])));
  return forward || backward;
}

function dropBrokenOneWays(view: RoadView, changes: RoadChanges): void {
  const overlay = new OverlayRoadView(view, changes);
  const candidates = new Map<string, RoadTile>();
  for (const [key, tile] of changes) {
    const [x, z] = key.split(",").map(Number);
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const near = overlay.get(x + dx, z + dz);
      if (near && near.oneWayFrom !== undefined) candidates.set(tileKey(near.x, near.z), near);
    }
    if (tile && tile.oneWayFrom !== undefined) candidates.set(key, tile);
  }
  const checked = new Set<string>();
  for (const candidate of candidates.values()) {
    if (checked.has(tileKey(candidate.x, candidate.z)) || candidate.slipSide !== undefined) continue;
    const stretch = armDirections(candidate.connections).length === 2 ? orderedStretch(overlay, candidate) : null;
    const members = stretch ? stretch.tiles : [candidate];
    for (const member of members) checked.add(tileKey(member.x, member.z));
    const healthy = stretch !== null && oneWayProblem(overlay, stretch) === null && oneWayDirectionsConsistent(stretch);
    if (healthy) continue;
    for (const member of members) {
      if (member.oneWayFrom === undefined) continue;
      const cleared = { ...member };
      delete cleared.oneWayFrom;
      changes.set(tileKey(member.x, member.z), cleared);
    }
  }
}

export type OneWayState = "two-way" | "forward" | "backward";

export function oneWayStateOf(view: RoadView, tile: RoadTile): OneWayState {
  if (tile.oneWayFrom === undefined) return "two-way";
  const stretch = orderedStretch(view, tile);
  if (!stretch) return "two-way";
  const index = stretch.tiles.findIndex((member) => member.x === tile.x && member.z === tile.z);
  return tile.oneWayFrom === stretch.entryArms[index] ? "forward" : "backward";
}

export function proposeOneWayAt(view: RoadView, coordinate: TileCoordinate): RoadProposal {
  const tile = view.get(coordinate.x, coordinate.z);
  return tile ? proposeOneWay(view, tile) : refusedProposal("One-Way", 1, "Tap a street between two junctions.");
}

export function proposeOneWay(view: RoadView, tile: RoadTile): RoadProposal {
  const title = "One-Way";
  const stretch = armDirections(tile.connections).length === 2 ? orderedStretch(view, tile) : null;
  if (!stretch) return refusedProposal(title, 1, "One-way works on a plain stretch of road between two junctions.");
  const problem = oneWayProblem(view, stretch);
  if (problem) return refusedProposal(title, stretch.tiles.length, problem);
  const current = oneWayStateOf(view, tile);
  const nextState: OneWayState = current === "two-way" ? "forward" : current === "forward" ? "backward" : "two-way";
  const changes: RoadChanges = new Map();
  stretch.tiles.forEach((member, index) => {
    const updated: RoadTile = { ...member };
    const exit = index === stretch.tiles.length - 1 ? stretch.lastExit : armDirections(member.connections).find((direction) => direction !== stretch.entryArms[index])!;
    if (nextState === "two-way") delete updated.oneWayFrom;
    else updated.oneWayFrom = nextState === "forward" ? stretch.entryArms[index] : exit;
    changes.set(tileKey(member.x, member.z), updated);
  });
  const overlay = new OverlayRoadView(view, changes);
  const lastTile = stretch.tiles[stretch.tiles.length - 1];
  for (const [endTile, outward] of [[stretch.tiles[0], stretch.entryArms[0]], [lastTile, stretch.lastExit]] as const) {
    const step = DIRECTION_STEP[outward];
    const junction = overlay.get(endTile.x + step.dx, endTile.z + step.dz);
    if (junction && junctionStrandsTraffic(overlay, junction)) return refusedProposal(title, stretch.tiles.length, "That would leave a junction with no way in or no way out.", [junction]);
  }
  const price = catalogPrice("one-way").costUsd;
  const summaries: Record<OneWayState, string> = { "two-way": "back to two-way", forward: "one-way", backward: "one-way, reversed" };
  return finishProposal(view, changes, nextState === "two-way" ? 0 : price * 2, stretch.tiles.length, title, summaries[nextState], "Nothing to change here.");
}

function continuesProfile(first: RoadTile, second: RoadTile): boolean {
  if (first.structureId === undefined && second.structureId === undefined) return sameProfile(first, second);
  return first.kind === second.kind && first.lanesPerDirection === second.lanesPerDirection;
}

export function connectedRoadTiles(view: RoadView, tile: RoadTile): TileCoordinate[] {
  const isPassThrough = (candidate: RoadTile) => armDirections(candidate.connections).length <= 2;
  const coordinateOf = (candidate: RoadTile): TileCoordinate => (candidate.level ? { x: candidate.x, z: candidate.z, level: candidate.level } : { x: candidate.x, z: candidate.z });
  const result: TileCoordinate[] = [coordinateOf(tile)];
  if (!isPassThrough(tile)) return result;
  const visited = new Set<string>([roadKey(tile)]);
  const pending: RoadTile[] = [tile];
  while (pending.length > 0) {
    const current = pending.pop()!;
    for (const direction of armDirections(current.connections)) {
      const next = neighbourOf(view, current, direction);
      if (!next || visited.has(roadKey(next))) continue;
      if (!isPassThrough(next) || !continuesProfile(next, tile)) continue;
      visited.add(roadKey(next));
      result.push(coordinateOf(next));
      pending.push(next);
    }
  }
  return result;
}

export function computeRoadTotals(view: RoadView, tiles: Iterable<RoadTile>): { upkeepUsd: number; parkingBays: number; tileCount: number } {
  let upkeepUsd = 0;
  let parkingBays = 0;
  let tileCount = 0;
  for (const tile of tiles) {
    tileCount++;
    upkeepUsd += tileUpkeepUsd(tile);
    parkingBays += parkingBaysOf(view, tile);
  }
  return { upkeepUsd, parkingBays, tileCount };
}

export function parkingBaysChange(view: RoadView, changes: RoadChanges): number {
  const after = new OverlayRoadView(view, changes);
  const affected = new Set<string>();
  for (const key of changes.keys()) {
    const [x, z] = key.split(",").map(Number);
    affected.add(key);
    for (const direction of DIRECTIONS) affected.add(tileKey(x + DIRECTION_STEP[direction].dx, z + DIRECTION_STEP[direction].dz));
  }
  let change = 0;
  for (const key of affected) {
    const [x, z] = key.split(",").map(Number);
    const before = view.get(x, z);
    const next = after.get(x, z);
    change += (next ? parkingBaysOf(after, next) : 0) - (before ? parkingBaysOf(view, before) : 0);
  }
  return change;
}
