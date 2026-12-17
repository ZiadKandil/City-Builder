import { layoutTile, cornerCentrelineRadius, roadCentreOf, roundaboutGeometryOf, shiftSideSign, type RoadView, type TileLayout } from "../roads/roadLayout";
import { armDirections, crossSectionOf, ROUNDABOUT_OUTER_RADIUS_METRES, DIRECTION_STEP, DIRECTIONS, isFootpath, isVertical, oppositeDirection, tileCentre, tileKey, roadKey, type CrossSection, type Direction, type RoadTile } from "../roads/roadTypes";
import { arcPoints, type PathPoint } from "./pathGeometry";
import { tileElevationAt } from "../roads/structures";
import { walkLateral, type LaneGraph } from "./laneGraph";

export type WalkEdgeKind = "pavement" | "road-edge" | "crossing";

export interface WalkNode {
  id: number;
  x: number;
  z: number;
  elevation: number;
  edges: number[];
}

export interface WalkEdge {
  id: number;
  from: number;
  to: number;
  kind: WalkEdgeKind;
  crossingId: number | null;
  length: number;
}

export interface WalkGraph {
  nodes: WalkNode[];
  edges: WalkEdge[];
  totalLength: number;
}

const MERGE_GRID_METRES = 0.25;
const ELEVATION_MERGE_METRES = 1;
const HALF_TILE_METRES = 8;
const FOOTPATH_JOIN_REACH_METRES = 14;

function stepVector(direction: Direction): PathPoint {
  const step = DIRECTION_STEP[direction];
  return { x: step.dx, z: step.dz };
}

const RING_WALK_STEP_RADIANS = 0.25;

function at(centre: PathPoint, along: PathPoint, alongDistance: number, lateral: PathPoint, lateralDistance: number): PathPoint {
  return { x: centre.x + along.x * alongDistance + lateral.x * lateralDistance, z: centre.z + along.z * alongDistance + lateral.z * lateralDistance };
}

function sideKind(section: CrossSection): WalkEdgeKind {
  return section.pavementWidth > 0 ? "pavement" : "road-edge";
}

class WalkGraphBuilder {
  readonly nodes: WalkNode[] = [];
  readonly edges: WalkEdge[] = [];
  private readonly nodeIndex = new Map<string, number>();

  constructor(private readonly view: RoadView, private readonly lanes: LaneGraph) {}

  private currentTile: RoadTile | null = null;

  node(point: PathPoint): number {
    const elevation = this.currentTile ? tileElevationAt(this.currentTile, point.x, point.z) : 0;
    const key = `${Math.round(point.x / MERGE_GRID_METRES)},${Math.round(point.z / MERGE_GRID_METRES)},${Math.round(elevation / ELEVATION_MERGE_METRES)}`;
    const existing = this.nodeIndex.get(key);
    if (existing !== undefined) return existing;
    const id = this.nodes.length;
    this.nodes.push({ id, x: point.x, z: point.z, elevation, edges: [] });
    this.nodeIndex.set(key, id);
    return id;
  }

  edge(fromPoint: PathPoint, toPoint: PathPoint, kind: WalkEdgeKind, crossingId: number | null = null): void {
    const from = this.node(fromPoint);
    const to = this.node(toPoint);
    if (from === to) return;
    const a = this.nodes[from];
    const b = this.nodes[to];
    const id = this.edges.length;
    this.edges.push({ id, from, to, kind, crossingId, length: Math.hypot(a.x - b.x, a.z - b.z) });
    a.edges.push(id);
    b.edges.push(id);
  }

  polyline(points: PathPoint[], kind: WalkEdgeKind): void {
    for (let index = 1; index < points.length; index++) this.edge(points[index - 1], points[index], kind);
  }

  build(tiles: Iterable<RoadTile>): WalkGraph {
    const footpaths: RoadTile[] = [];
    for (const tile of tiles) {
      this.currentTile = tile;
      if (isFootpath(tile)) {
        footpaths.push(tile);
        continue;
      }
      const layout = layoutTile(this.view, tile);
      const centre = roadCentreOf(this.view, tile);
      if (layout.shape === "straight") this.straight(layout, centre);
      else if (layout.shape === "arc-corner") this.corner(layout, centre);
      else if (layout.shape === "dead-end") this.deadEnd(layout, centre);
      else this.junction(layout, centre);
    }
    this.currentTile = null;
    for (const tile of footpaths) this.footpath(tile);
    let totalLength = 0;
    for (const edge of this.edges) if (edge.kind !== "crossing") totalLength += edge.length;
    return { nodes: this.nodes, edges: this.edges, totalLength };
  }

  private straight(layout: TileLayout, centre: PathPoint): void {
    const tile = layout.tile;
    const axis: Direction = tile.connections & 1 ? 1 : 2;
    const forward = layout.arms.find((arm) => arm.direction === axis)!;
    const back = layout.arms.find((arm) => arm.direction === oppositeDirection(axis))!;
    const forwardOpen = forward.end - forward.start > 0.01;
    const backOpen = back.end - back.start > 0.01;
    const from = backOpen ? -back.end : forward.start;
    const to = forwardOpen ? forward.end : -back.start;
    if (to - from < 0.3) return;
    const section = crossSectionOf(tile);
    const lateral = walkLateral(section);
    const along = stepVector(axis);
    const across = { x: -along.z, z: along.x };
    const kind = sideKind(section);
    const crossing = tile.crossing ? this.lanes.crossings.find((candidate) => candidate.kind === "zebra" && candidate.tileKey === tileKey(tile.x, tile.z)) : undefined;
    const levelCrossing = this.levelCrossingOn(tile);
    if (levelCrossing && from < -levelCrossing.halfWidth && to > levelCrossing.halfWidth) {
      const band = levelCrossing.halfWidth;
      for (const side of [1, -1]) {
        this.edge(at(centre, along, from, across, side * lateral), at(centre, along, -band, across, side * lateral), kind);
        this.edge(at(centre, along, -band, across, side * lateral), at(centre, along, band, across, side * lateral), "crossing", levelCrossing.id);
        this.edge(at(centre, along, band, across, side * lateral), at(centre, along, to, across, side * lateral), kind);
      }
      return;
    }
    if (back.taper || forward.taper) {
      const backLateral = back.taper ? walkLateral(back.taper) : lateral;
      const forwardLateral = forward.taper ? walkLateral(forward.taper) : lateral;
      const sideSign = shiftSideSign(tile, axis);
      const backShift = (backOpen ? back.edgeShift : forward.startShift) * sideSign;
      const forwardShift = (forwardOpen ? forward.edgeShift : back.startShift) * sideSign;
      for (const side of [1, -1]) {
        if (!backOpen || !forwardOpen) {
          this.edge(at(centre, along, from, across, side * backLateral + backShift), at(centre, along, to, across, side * forwardLateral + forwardShift), kind);
          continue;
        }
        this.edge(at(centre, along, from, across, side * backLateral + backShift), at(centre, along, 0, across, side * lateral), kind);
        this.edge(at(centre, along, 0, across, side * lateral), at(centre, along, to, across, side * forwardLateral + forwardShift), kind);
      }
      return;
    }
    for (const side of [1, -1]) {
      if (crossing && from < 0 && to > 0) {
        this.edge(at(centre, along, from, across, side * lateral), at(centre, along, 0, across, side * lateral), kind);
        this.edge(at(centre, along, 0, across, side * lateral), at(centre, along, to, across, side * lateral), kind);
      } else {
        this.edge(at(centre, along, from, across, side * lateral), at(centre, along, to, across, side * lateral), kind);
      }
    }
    if (crossing && from < 0 && to > 0) this.edge(at(centre, along, 0, across, lateral), at(centre, along, 0, across, -lateral), "crossing", crossing.id);
  }

  private levelCrossingOn(tile: RoadTile) {
    if (tile.level) return undefined;
    const key = tileKey(tile.x, tile.z);
    return this.lanes.crossings.find((candidate) => candidate.kind === "rail" && candidate.tileKey === key);
  }

  private footpath(tile: RoadTile): void {
    const centre = { x: tileCentre(tile.x), z: tileCentre(tile.z) };
    const levelCrossing = this.levelCrossingOn(tile);
    for (const direction of DIRECTIONS) {
      const step = DIRECTION_STEP[direction];
      const border = { x: centre.x + step.dx * HALF_TILE_METRES, z: centre.z + step.dz * HALF_TILE_METRES };
      if (tile.connections & direction) {
        if (levelCrossing) {
          const bandEdge = { x: centre.x + step.dx * levelCrossing.halfWidth, z: centre.z + step.dz * levelCrossing.halfWidth };
          this.edge(centre, bandEdge, "crossing", levelCrossing.id);
          this.edge(bandEdge, border, "pavement");
        } else this.edge(centre, border, "pavement");
        continue;
      }
      const neighbour = this.view.get(tile.x + step.dx, tile.z + step.dz);
      if (!neighbour || isFootpath(neighbour) || neighbour.ramp) continue;
      const joined = this.attachToNearestWalkway(border, FOOTPATH_JOIN_REACH_METRES);
      if (joined === null) continue;
      this.edge(centre, border, "pavement");
      const borderNode = this.node(border);
      this.link(borderNode, joined, "pavement");
    }
  }

  private link(from: number, to: number, kind: WalkEdgeKind): void {
    if (from === to) return;
    const a = this.nodes[from];
    const b = this.nodes[to];
    const id = this.edges.length;
    this.edges.push({ id, from, to, kind, crossingId: null, length: Math.hypot(a.x - b.x, a.z - b.z) });
    a.edges.push(id);
    b.edges.push(id);
  }

  private attachToNearestWalkway(point: PathPoint, reach: number): number | null {
    let best: { edge: WalkEdge; fraction: number; distance: number } | null = null;
    for (const edge of this.edges) {
      if (edge.kind === "crossing") continue;
      const a = this.nodes[edge.from];
      const b = this.nodes[edge.to];
      if (Math.abs(a.elevation) > 0.5 || Math.abs(b.elevation) > 0.5) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lengthSquared = dx * dx + dz * dz;
      if (lengthSquared < 0.0001) continue;
      const fraction = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.z - a.z) * dz) / lengthSquared));
      const distance = Math.hypot(a.x + dx * fraction - point.x, a.z + dz * fraction - point.z);
      if (distance <= reach && (!best || distance < best.distance)) best = { edge, fraction, distance };
    }
    if (!best) return null;
    const { edge, fraction } = best;
    if (fraction < 0.02) return edge.from;
    if (fraction > 0.98) return edge.to;
    const a = this.nodes[edge.from];
    const b = this.nodes[edge.to];
    const splitId = this.nodes.length;
    this.nodes.push({ id: splitId, x: a.x + (b.x - a.x) * fraction, z: a.z + (b.z - a.z) * fraction, elevation: 0, edges: [] });
    const originalTo = edge.to;
    const toNode = this.nodes[originalTo];
    toNode.edges = toNode.edges.filter((id) => id !== edge.id);
    edge.to = splitId;
    edge.length = Math.hypot(a.x - this.nodes[splitId].x, a.z - this.nodes[splitId].z);
    this.nodes[splitId].edges.push(edge.id);
    this.link(splitId, originalTo, edge.kind);
    return splitId;
  }

  private corner(layout: TileLayout, centre: PathPoint): void {
    const [first, second] = layout.arms;
    const section = layout.section;
    const radius = cornerCentrelineRadius(section);
    const lateral = walkLateral(section);
    const kind = sideKind(section);
    const a = stepVector(first.direction);
    const b = stepVector(second.direction);
    this.polyline([at(centre, a, radius, b, -lateral), at(centre, a, -lateral, b, -lateral), at(centre, b, radius, a, -lateral)], kind);
    const pivot = at(centre, a, radius, b, radius);
    const innerStart = at(centre, a, radius, b, lateral);
    const innerEnd = at(centre, b, radius, a, lateral);
    if (radius - lateral > 0.4) this.polyline(arcPoints(pivot, innerStart, innerEnd, 6), kind);
    else this.polyline([innerStart, at(centre, a, lateral, b, lateral), innerEnd], kind);
  }

  private deadEnd(layout: TileLayout, centre: PathPoint): void {
    const arm = layout.arms[0];
    if (!arm || arm.end - arm.start < 0.3) return;
    const section = arm.section;
    const lateral = walkLateral(section);
    const kind = sideKind(section);
    const along = stepVector(arm.direction);
    const across = { x: -along.z, z: along.x };
    for (const side of [1, -1]) this.edge(at(centre, along, arm.end, across, side * lateral), at(centre, along, 0, across, side * lateral), kind);
    if (section.pavementWidth > 0) {
      this.polyline([at(centre, along, 0, across, lateral), at(centre, along, -1.25, across, lateral), at(centre, along, -1.25, across, -lateral), at(centre, along, 0, across, -lateral)], kind);
    } else {
      this.edge(at(centre, along, 0, across, lateral), at(centre, along, 0, across, -lateral), kind);
    }
  }

  private junction(layout: TileLayout, centre: PathPoint): void {
    const key = roadKey(layout.tile);
    const present = new Set(layout.arms.map((arm) => arm.direction));
    const lateralOf = new Map<Direction, number>();
    const kindOf = new Map<Direction, WalkEdgeKind>();
    const outerOf = new Map<Direction, number>();
    const crossingDistanceOf = new Map<Direction, number>();
    for (const crossing of this.lanes.crossings) {
      if (crossing.junctionKey !== key) continue;
      const offset = (crossing.centre.x - centre.x) * crossing.along.x + (crossing.centre.z - centre.z) * crossing.along.z;
      crossingDistanceOf.set(crossing.armDirection, offset);
    }
    for (const arm of layout.arms) {
      lateralOf.set(arm.direction, walkLateral(arm.section));
      kindOf.set(arm.direction, sideKind(arm.section));
      outerOf.set(arm.direction, Math.max(arm.start, 8));
    }
    const crossingNode = (arm: Direction, side: Direction) => at(centre, stepVector(arm), crossingDistanceOf.get(arm) ?? outerOf.get(arm)!, stepVector(side), lateralOf.get(arm)!);
    const ring = layout.tile.roundabout ? roundaboutGeometryOf(this.view, layout.tile) : null;
    const ringWalkRadius = ring && ring.outerRadius > ROUNDABOUT_OUTER_RADIUS_METRES ? ring.outerRadius + Math.max(...layout.arms.map((arm) => arm.section.pavementWidth)) / 2 : null;
    const aroundRing = (from: PathPoint, to: PathPoint, kind: WalkEdgeKind) => {
      if (ringWalkRadius === null) {
        this.edge(from, to, kind);
        return;
      }
      const startAngle = Math.atan2(from.z - centre.z, from.x - centre.x);
      let sweep = Math.atan2(to.z - centre.z, to.x - centre.x) - startAngle;
      while (sweep > Math.PI) sweep -= Math.PI * 2;
      while (sweep < -Math.PI) sweep += Math.PI * 2;
      const steps = Math.max(2, Math.ceil(Math.abs(sweep) / RING_WALK_STEP_RADIANS));
      const points: PathPoint[] = [from];
      for (let step = 1; step < steps; step++) {
        const angle = startAngle + (sweep * step) / steps;
        points.push({ x: centre.x + Math.cos(angle) * ringWalkRadius, z: centre.z + Math.sin(angle) * ringWalkRadius });
      }
      points.push(to);
      this.polyline(points, kind);
    };
    const cornerPoint = (direction: Direction, side: Direction) => {
      if (ringWalkRadius === null) return at(centre, stepVector(direction), lateralOf.get(side)!, stepVector(side), lateralOf.get(direction)!);
      return at(centre, stepVector(direction), ringWalkRadius * Math.SQRT1_2, stepVector(side), ringWalkRadius * Math.SQRT1_2);
    };
    for (const arm of layout.arms) {
      const direction = arm.direction;
      const sides = armDirections(15).filter((candidate) => isVertical(candidate) !== isVertical(direction));
      const kind = kindOf.get(direction)!;
      for (const side of sides) {
        this.edge(at(centre, stepVector(direction), outerOf.get(direction)!, stepVector(side), lateralOf.get(direction)!), crossingNode(direction, side), kind);
        if (present.has(side)) {
          const cornerKind: WalkEdgeKind = kind === "pavement" && kindOf.get(side) === "pavement" ? "pavement" : "road-edge";
          aroundRing(crossingNode(direction, side), cornerPoint(direction, side), cornerKind);
        } else if (present.has(oppositeDirection(direction))) {
          if (ringWalkRadius === null) this.edge(crossingNode(direction, side), crossingNode(oppositeDirection(direction), side), kind);
          else aroundRing(crossingNode(direction, side), at(centre, stepVector(side), ringWalkRadius, stepVector(direction), 0), kind);
        }
      }
      const crossing = this.lanes.crossings.find((candidate) => candidate.junctionKey === key && candidate.armDirection === direction);
      if (crossing) this.edge(crossingNode(direction, sides[0]), crossingNode(direction, sides[1]), "crossing", crossing.id);
    }
  }
}

export function buildWalkGraph(view: RoadView, tiles: Iterable<RoadTile>, lanes: LaneGraph): WalkGraph {
  return new WalkGraphBuilder(view, lanes).build(tiles);
}
