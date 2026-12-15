import { footprintsOverlap, roadFootprint, tilesWithinConnectionSteps } from "./roadFootprint";
import { junctionSpacingProblem, parkingBaysOf, type RoadView } from "./roadLayout";
import { OverlayRoadView, type RoadChanges } from "./roadNetwork";
import { findTool } from "../catalog";
import {
  armDirections,
  crossSectionOf,
  DIRECTION_STEP,
  DIRECTIONS,
  isStraight,
  MIN_LANES_PER_DIRECTION,
  oppositeDirection,
  reachInTiles,
  ROAD_KIND_RANK,
  ROAD_KIND_LABELS,
  tileKey,
  type Direction,
  type RoadKind,
  type RoadTile,
} from "./roadTypes";

export interface TileCoordinate {
  x: number;
  z: number;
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
  title: string;
  summary: string;
}

export interface RoadBuildSpec {
  kind: RoadKind;
  parking: boolean;
  costPerTileUsd: number;
}

export const UPGRADE_COST_PER_TILE_USD: Record<RoadUpgrade, number> = { pavement: 300, parking: 650, widen: 1000 };

const BASE_UPKEEP_USD: Record<RoadKind, number> = { "small-street": 4, street: 6, avenue: 14 };

export function defaultPavementFor(kind: RoadKind): boolean {
  return kind !== "small-street";
}

export type TrafficControl = "traffic-light" | "crosswalk";

function trafficControlTool(control: TrafficControl): { costUsd: number; upkeepMonthlyUsd: number } {
  const tool = findTool(control);
  return { costUsd: tool?.costUsd ?? 0, upkeepMonthlyUsd: tool?.upkeepMonthlyUsd ?? 0 };
}

export function tileUpkeepUsd(tile: RoadTile): number {
  const controls = (tile.trafficLights ? trafficControlTool("traffic-light").upkeepMonthlyUsd : 0) + (tile.crossing ? trafficControlTool("crosswalk").upkeepMonthlyUsd : 0);
  return BASE_UPKEEP_USD[tile.kind] + (tile.pavement ? 1 : 0) + (tile.parking ? 3 : 0) + (tile.lanesPerDirection - MIN_LANES_PER_DIRECTION[tile.kind]) * 3 + controls;
}

export function trafficControlProblem(view: RoadView, coordinate: TileCoordinate, control: TrafficControl): string | null {
  const tile = view.get(coordinate.x, coordinate.z);
  if (control === "traffic-light") {
    if (!tile || armDirections(tile.connections).length < 3) return "Traffic lights go on a junction. Tap where three or four roads meet.";
    if (tile.trafficLights) return "This junction already has traffic lights.";
    return null;
  }
  if (!tile || !isStraight(tile.connections)) return "Crosswalks go on a straight piece of road, away from junctions and bends.";
  if (tile.crossing) return "There is already a crosswalk here.";
  return null;
}

export function proposeTrafficControl(view: RoadView, coordinate: TileCoordinate, control: TrafficControl): RoadProposal {
  const problem = trafficControlProblem(view, coordinate, control);
  const title = control === "traffic-light" ? "Traffic Lights" : "Crosswalk";
  const tile = view.get(coordinate.x, coordinate.z);
  const changes: RoadChanges = new Map();
  if (tile && !problem) changes.set(tileKey(tile.x, tile.z), control === "traffic-light" ? { ...tile, trafficLights: true } : { ...tile, crossing: true });
  const summary = control === "traffic-light" ? (tile?.pavement ? "Signals for cars plus a walk phase for pedestrians" : "Signals for cars") : "Pedestrians get priority; cars stop for anyone waiting";
  const proposal = finishProposal(view, changes, problem ? 0 : trafficControlTool(control).costUsd, problem ? 0 : 1, title, summary, problem ?? "Tap a road.");
  if (problem) {
    proposal.valid = false;
    proposal.reason = problem;
  }
  return proposal;
}

export function proposeTrafficControlRemoval(view: RoadView, coordinate: TileCoordinate, control: TrafficControl): RoadProposal {
  const tile = view.get(coordinate.x, coordinate.z);
  const present = control === "traffic-light" ? !!tile?.trafficLights : !!tile?.crossing;
  const changes: RoadChanges = new Map();
  if (tile && present) changes.set(tileKey(tile.x, tile.z), control === "traffic-light" ? { ...tile, trafficLights: false } : { ...tile, crossing: false });
  const title = control === "traffic-light" ? "Remove Traffic Lights" : "Remove Crosswalk";
  return finishProposal(view, changes, 0, present ? 1 : 0, title, "", "Nothing to remove here.");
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

function workingTile(view: RoadView, changes: RoadChanges, x: number, z: number): RoadTile | undefined {
  const key = tileKey(x, z);
  if (changes.has(key)) return changes.get(key) ?? undefined;
  const existing = view.get(x, z);
  return existing ? { ...existing } : undefined;
}

function tilesEqual(first: RoadTile | null | undefined, second: RoadTile | null | undefined): boolean {
  if (!first || !second) return first === second || (!first && !second);
  return first.kind === second.kind && first.connections === second.connections && first.pavement === second.pavement && first.parking === second.parking && first.lanesPerDirection === second.lanesPerDirection && !!first.trafficLights === !!second.trafficLights && !!first.crossing === !!second.crossing;
}

function pruneUnchanged(view: RoadView, changes: RoadChanges): void {
  for (const [key, next] of changes) {
    const [x, z] = key.split(",").map(Number);
    if (tilesEqual(view.get(x, z), next)) changes.delete(key);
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

export function validateChanges(view: RoadView, changes: RoadChanges): { valid: boolean; reason: string | null; blockers: RoadTile[] } {
  const proposed = new OverlayRoadView(view, changes);
  const blockers = new Map<string, RoadTile>();
  let reason: string | null = null;
  for (const [, tile] of changes) {
    if (!tile) continue;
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
        const other = proposed.get(tile.x + dx, tile.z + dz);
        if (!other || nearby.has(tileKey(other.x, other.z))) continue;
        if (footprintsOverlap(ownFootprint, roadFootprint(proposed, other))) {
          reason ??= "Too close to another road. Leave more space or remove it first.";
          blockers.set(tileKey(other.x, other.z), other);
        }
      }
    }
  }
  return { valid: reason === null, reason, blockers: [...blockers.values()] };
}

function upkeepChange(view: RoadView, changes: RoadChanges): number {
  let total = 0;
  for (const [key, next] of changes) {
    const [x, z] = key.split(",").map(Number);
    const previous = view.get(x, z);
    total += (next ? tileUpkeepUsd(next) : 0) - (previous ? tileUpkeepUsd(previous) : 0);
  }
  return total;
}

function dropStaleTrafficControls(changes: RoadChanges): void {
  for (const [key, tile] of changes) {
    if (!tile) continue;
    const staleCrossing = tile.crossing && !isStraight(tile.connections);
    const staleLights = tile.trafficLights && armDirections(tile.connections).length < 3;
    if (staleCrossing || staleLights) changes.set(key, { ...tile, crossing: staleCrossing ? false : tile.crossing, trafficLights: staleLights ? false : tile.trafficLights });
  }
}

function finishProposal(view: RoadView, changes: RoadChanges, costUsd: number, tileCount: number, title: string, summary: string, emptyReason: string): RoadProposal {
  dropStaleTrafficControls(changes);
  pruneUnchanged(view, changes);
  const validation = changes.size === 0 ? { valid: false, reason: emptyReason, blockers: [] } : validateChanges(view, changes);
  return { changes, costUsd, upkeepChangeUsd: upkeepChange(view, changes), tileCount, title, summary, ...validation };
}

export function proposeRoad(view: RoadView, path: TileCoordinate[], spec: RoadBuildSpec): RoadProposal {
  const changes: RoadChanges = new Map();
  const title = spec.parking ? "Street + Parking" : ROAD_KIND_LABELS[spec.kind];
  let paidTiles = 0;
  path.forEach((coordinate, index) => {
    const previous = path[index - 1];
    const next = path[index + 1];
    const existing = workingTile(view, changes, coordinate.x, coordinate.z);
    const incoming = previous ? directionBetween(coordinate, previous) : null;
    const outgoing = next ? directionBetween(coordinate, next) : null;
    const pathMask = (incoming ?? 0) | (outgoing ?? 0);
    const tile: RoadTile = existing ?? {
      x: coordinate.x,
      z: coordinate.z,
      kind: spec.kind,
      connections: 0,
      pavement: defaultPavementFor(spec.kind),
      parking: spec.parking,
      lanesPerDirection: MIN_LANES_PER_DIRECTION[spec.kind],
    };
    let paid = !existing;
    if (existing) {
      const alongSameAxis = isStraight(existing.connections | pathMask) || existing.connections === 0;
      const differs = existing.kind !== spec.kind || existing.parking !== spec.parking;
      if (alongSameAxis && differs) {
        tile.kind = spec.kind;
        tile.parking = spec.parking;
        tile.pavement = tile.pavement || defaultPavementFor(spec.kind);
        tile.lanesPerDirection = Math.max(MIN_LANES_PER_DIRECTION[spec.kind], tile.lanesPerDirection);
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
    if (!neighbour || !endTile || view.get(coordinate.x, coordinate.z)) continue;
    endTile.connections |= direction;
    neighbour.connections |= oppositeDirection(direction);
    changes.set(tileKey(neighbour.x, neighbour.z), neighbour);
  }
  if (path.length === 1) {
    const only = changes.get(tileKey(path[0].x, path[0].z));
    const isNewIsolated = only && only.connections === 0 && !view.get(path[0].x, path[0].z);
    if (isNewIsolated) {
      return { changes: new Map(), costUsd: 0, upkeepChangeUsd: 0, tileCount: 1, title, summary: "1 tile", valid: false, reason: "Drag along the ground to draw a road.", blockers: [] };
    }
  }
  const costUsd = paidTiles * spec.costPerTileUsd;
  return finishProposal(view, changes, costUsd, path.length, title, `${path.length} tile${path.length === 1 ? "" : "s"}`, "This road is already here.");
}

export function proposeUpgrade(view: RoadView, tiles: TileCoordinate[], upgrade: RoadUpgrade): RoadProposal {
  const changes: RoadChanges = new Map();
  let upgradedTiles = 0;
  for (const coordinate of tiles) {
    const existing = workingTile(view, changes, coordinate.x, coordinate.z);
    if (!existing) continue;
    if (upgrade === "pavement" && !existing.pavement) {
      existing.pavement = true;
      upgradedTiles++;
    } else if (upgrade === "parking" && !existing.parking) {
      existing.parking = true;
      upgradedTiles++;
    } else if (upgrade === "widen") {
      existing.lanesPerDirection++;
      upgradedTiles++;
    }
    changes.set(tileKey(existing.x, existing.z), existing);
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
  if (!proposal.valid && proposal.blockers.length > 0) {
    proposal.reason = upgrade === "widen" ? "Not enough room to widen here. Remove or move what's in the way first." : `Not enough room here. Remove or move what's in the way first.`;
  }
  return proposal;
}

export function proposeDemolish(view: RoadView, tiles: TileCoordinate[]): RoadProposal {
  const changes: RoadChanges = new Map();
  let removed = 0;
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
      neighbour.connections &= ~oppositeDirection(direction);
      changes.set(tileKey(neighbour.x, neighbour.z), neighbour);
    }
  }
  const proposal = finishProposal(view, changes, 0, removed, "Remove Road", `${removed} tile${removed === 1 ? "" : "s"}`, "Drag along a road to remove it.");
  proposal.valid = removed > 0;
  proposal.reason = removed > 0 ? null : proposal.reason;
  proposal.blockers = [];
  return proposal;
}

export function connectedRoadTiles(view: RoadView, tile: RoadTile): TileCoordinate[] {
  const isPassThrough = (candidate: RoadTile) => armDirections(candidate.connections).length <= 2;
  const result: TileCoordinate[] = [{ x: tile.x, z: tile.z }];
  if (!isPassThrough(tile)) return result;
  const visited = new Set<string>([tileKey(tile.x, tile.z)]);
  const pending: RoadTile[] = [tile];
  while (pending.length > 0) {
    const current = pending.pop()!;
    for (const direction of armDirections(current.connections)) {
      const step = DIRECTION_STEP[direction];
      const next = view.get(current.x + step.dx, current.z + step.dz);
      if (!next || visited.has(tileKey(next.x, next.z))) continue;
      if (!isPassThrough(next) || next.kind !== tile.kind) continue;
      visited.add(tileKey(next.x, next.z));
      result.push({ x: next.x, z: next.z });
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
