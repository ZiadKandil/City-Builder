import { BufferGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, PlaneGeometry, type Scene } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  alongFromX,
  CARRIAGEWAYS,
  HIGHWAY_BARRIER_HALF_WIDTH,
  HIGHWAY_CENTRE_Z,
  HIGHWAY_GUARDRAIL_LATERAL,
  HIGHWAY_INNER_EDGE_LATERAL,
  HIGHWAY_LANES,
  HIGHWAY_LANES_EDGE_LATERAL,
  HIGHWAY_SHOULDER_EDGE_LATERAL,
  highwayPoint,
  connectionSignature,
  rampProfile,
  rampSegments,
  type Carriageway,
  type HighwayConnection,
} from "../../sim/highway/highwayLayout";
import { LANE_WIDTH_METRES } from "../../sim/units";
import { MeshAccumulator, type PlanarPoint } from "../roads/meshAccumulator";
import { buildGantryGeometry, buildHighwayLampGeometry, buildSignBackGeometry, GANTRY_SIGN_BOTTOM_METRES, GANTRY_SIGN_HEIGHT_METRES, HIGHWAY_COLOURS, signTexture } from "./highwayModels";

const CHUNK_LENGTH_METRES = 192;
const CHUNK_MARGIN = 1;
const CHUNK_KEEP_DISTANCE = 4;
const LAMP_SPACING_METRES = 48;
const GENERIC_GANTRY_SPACING_METRES = 1152;
const ADVANCE_SIGN_DISTANCE_METRES = 320;
const LANE_DASH_LENGTH = 6;
const LANE_DASH_PERIOD = 18;
const AUXILIARY_DASH_LENGTH = 3;
const AUXILIARY_DASH_PERIOD = 6;
const MARKING_WIDTH = 0.15;
const EDGE_LINE_WIDTH = 0.22;
const RAMP_HALF_WIDTH = 1.9;
const HEIGHTS = { verge: 0.03, asphalt: 0.04, ramp: 0.043, marking: 0.058 };
const GUARDRAIL_GAP_PADDING = 6;
const THROUGH_DESTINATIONS: Record<Carriageway, string> = { 0: "East Coast", 1: "West Valley" };

interface GantryPlan {
  carriageway: Carriageway;
  along: number;
  lines: Array<{ text: string; size: number }>;
  arrow: "up" | "exit";
  signCentreLateral: number;
  signWidth: number;
}

interface Chunk {
  group: Group;
  signature: string;
}

function placeInFrame(geometry: BufferGeometry, carriageway: Carriageway, along: number, lateral: number, height = 0): BufferGeometry {
  const placed = geometry.clone();
  if (carriageway === 1) placed.rotateY(Math.PI);
  const point = highwayPoint(carriageway, along, lateral);
  placed.translate(point.x, height, point.z);
  return placed;
}

function intervals(from: number, to: number, period: number, length: number): Array<[number, number]> {
  const result: Array<[number, number]> = [];
  let cycle = Math.floor(from / period) * period;
  while (cycle < to) {
    const start = Math.max(from, cycle);
    const end = Math.min(to, cycle + length);
    if (end - start > 0.2) result.push([start, end]);
    cycle += period;
  }
  return result;
}

function subtractRanges(from: number, to: number, holes: Array<[number, number]>): Array<[number, number]> {
  let pieces: Array<[number, number]> = [[from, to]];
  for (const [holeStart, holeEnd] of holes) {
    const next: Array<[number, number]> = [];
    for (const [start, end] of pieces) {
      if (holeEnd <= start || holeStart >= end) {
        next.push([start, end]);
        continue;
      }
      if (holeStart > start) next.push([start, holeStart]);
      if (holeEnd < end) next.push([holeEnd, end]);
    }
    pieces = next;
  }
  return pieces.filter(([start, end]) => end - start > 0.2);
}

function rampEdges(points: PlanarPoint[]): { left: PlanarPoint[]; right: PlanarPoint[] } {
  const left: PlanarPoint[] = [];
  const right: PlanarPoint[] = [];
  for (let index = 0; index < points.length; index++) {
    const previous = points[Math.max(0, index - 1)];
    const next = points[Math.min(points.length - 1, index + 1)];
    const length = Math.hypot(next.x - previous.x, next.z - previous.z) || 1;
    const normalX = -(next.z - previous.z) / length;
    const normalZ = (next.x - previous.x) / length;
    left.push({ x: points[index].x - normalX * RAMP_HALF_WIDTH, z: points[index].z - normalZ * RAMP_HALF_WIDTH });
    right.push({ x: points[index].x + normalX * RAMP_HALF_WIDTH, z: points[index].z + normalZ * RAMP_HALF_WIDTH });
  }
  return { left, right };
}

export class HighwayRenderer {
  private readonly root = new Group();
  private readonly material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.05 });
  private readonly chunks = new Map<number, Chunk>();
  private readonly lampGeometry = buildHighwayLampGeometry();
  private readonly gantryGeometry = buildGantryGeometry(HIGHWAY_GUARDRAIL_LATERAL + 1 - 0.9);
  private connections: HighwayConnection[] = [];
  private connectionsSignature = "";
  private cityName = "";

  constructor(scene: Scene) {
    scene.add(this.root);
  }

  setConnections(connections: HighwayConnection[]): void {
    const signature = connections.map(connectionSignature).join("|");
    if (signature === this.connectionsSignature) return;
    this.connections = connections;
    this.connectionsSignature = signature;
  }

  setCityName(name: string): void {
    this.cityName = name;
  }

  update(visibleMinX: number, visibleMaxX: number, visibleMinZ: number, visibleMaxZ: number): void {
    const corridorVisible = visibleMaxZ > HIGHWAY_CENTRE_Z - 60 && visibleMinZ < HIGHWAY_CENTRE_Z + 60;
    const first = Math.floor(visibleMinX / CHUNK_LENGTH_METRES) - CHUNK_MARGIN;
    const last = Math.floor(visibleMaxX / CHUNK_LENGTH_METRES) + CHUNK_MARGIN;
    for (const [index, chunk] of this.chunks) {
      const far = index < first - CHUNK_KEEP_DISTANCE || index > last + CHUNK_KEEP_DISTANCE;
      if (far) {
        this.disposeChunk(chunk);
        this.chunks.delete(index);
      } else {
        chunk.group.visible = corridorVisible && index >= first && index <= last;
      }
    }
    if (!corridorVisible) return;
    for (let index = first; index <= last; index++) {
      const signature = this.signatureFor(index);
      const existing = this.chunks.get(index);
      if (existing && existing.signature === signature) continue;
      if (existing) this.disposeChunk(existing);
      const group = this.buildChunk(index);
      this.root.add(group);
      this.chunks.set(index, { group, signature });
    }
  }

  private relevantConnections(index: number): HighwayConnection[] {
    const x0 = index * CHUNK_LENGTH_METRES - ADVANCE_SIGN_DISTANCE_METRES - 300;
    const x1 = (index + 1) * CHUNK_LENGTH_METRES + ADVANCE_SIGN_DISTANCE_METRES + 300;
    return this.connections.filter((connection) => {
      const x = connection.tileX * 16 + 8;
      return x >= x0 && x <= x1;
    });
  }

  private signatureFor(index: number): string {
    const relevant = this.relevantConnections(index);
    return `${relevant.map(connectionSignature).join("|")}#${relevant.length > 0 ? this.cityName : ""}`;
  }

  private disposeChunk(chunk: Chunk): void {
    this.root.remove(chunk.group);
    chunk.group.traverse((object) => {
      if (object instanceof Mesh) {
        object.geometry.dispose();
        if (object.material !== this.material) {
          const material = object.material as MeshStandardMaterial;
          material.map?.dispose();
          material.dispose();
        }
      }
    });
  }

  private buildChunk(index: number): Group {
    const x0 = index * CHUNK_LENGTH_METRES;
    const x1 = x0 + CHUNK_LENGTH_METRES;
    const surface = new MeshAccumulator();
    const extras: BufferGeometry[] = [];
    const group = new Group();
    const connections = this.relevantConnections(index);
    surface.slab([{ x: x0, z: HIGHWAY_CENTRE_Z - HIGHWAY_BARRIER_HALF_WIDTH }, { x: x1, z: HIGHWAY_CENTRE_Z - HIGHWAY_BARRIER_HALF_WIDTH }, { x: x1, z: HIGHWAY_CENTRE_Z + HIGHWAY_BARRIER_HALF_WIDTH }, { x: x0, z: HIGHWAY_CENTRE_Z + HIGHWAY_BARRIER_HALF_WIDTH }], 0, 0.85, HIGHWAY_COLOURS.barrier, HIGHWAY_COLOURS.barrierShade);
    for (const carriageway of CARRIAGEWAYS) this.writeCarriageway(surface, extras, group, carriageway, x0, x1, connections.filter((connection) => connection.carriageway === carriageway));
    for (let x = Math.ceil(x0 / LAMP_SPACING_METRES) * LAMP_SPACING_METRES; x < x1; x += LAMP_SPACING_METRES) {
      const placed = this.lampGeometry.clone();
      placed.translate(x, 0.85, HIGHWAY_CENTRE_Z);
      extras.push(placed);
    }
    const merged = mergeGeometries([surface.toGeometry(), ...extras], false);
    for (const extra of extras) extra.dispose();
    if (merged) {
      merged.computeBoundingSphere();
      const mesh = new Mesh(merged, this.material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }

  private writeCarriageway(surface: MeshAccumulator, extras: BufferGeometry[], group: Group, carriageway: Carriageway, x0: number, x1: number, connections: HighwayConnection[]): void {
    const alongA = alongFromX(carriageway, x0);
    const alongB = alongFromX(carriageway, x1);
    const from = Math.min(alongA, alongB);
    const to = Math.max(alongA, alongB);
    const strip = (start: number, end: number, lateralFrom: number, lateralTo: number, height: number, colour: number) => {
      surface.flatPolygon([highwayPoint(carriageway, start, lateralFrom), highwayPoint(carriageway, end, lateralFrom), highwayPoint(carriageway, end, lateralTo), highwayPoint(carriageway, start, lateralTo)], height, colour);
    };
    strip(from, to, HIGHWAY_BARRIER_HALF_WIDTH, HIGHWAY_LANES_EDGE_LATERAL, HEIGHTS.asphalt, HIGHWAY_COLOURS.asphalt);
    strip(from, to, HIGHWAY_LANES_EDGE_LATERAL, HIGHWAY_SHOULDER_EDGE_LATERAL, HEIGHTS.asphalt, HIGHWAY_COLOURS.shoulder);
    strip(from, to, HIGHWAY_SHOULDER_EDGE_LATERAL, HIGHWAY_GUARDRAIL_LATERAL + 0.6, HEIGHTS.verge, HIGHWAY_COLOURS.verge);
    strip(from, to, HIGHWAY_INNER_EDGE_LATERAL - EDGE_LINE_WIDTH, HIGHWAY_INNER_EDGE_LATERAL, HEIGHTS.marking, HIGHWAY_COLOURS.marking);
    for (let lane = 1; lane < HIGHWAY_LANES; lane++) {
      const lateral = HIGHWAY_INNER_EDGE_LATERAL + lane * LANE_WIDTH_METRES;
      for (const [start, end] of intervals(from, to, LANE_DASH_PERIOD, LANE_DASH_LENGTH)) strip(start, end, lateral - MARKING_WIDTH / 2, lateral + MARKING_WIDTH / 2, HEIGHTS.marking, HIGHWAY_COLOURS.marking);
    }
    const auxiliaryZones: Array<[number, number]> = [];
    const guardrailGaps: Array<[number, number]> = [];
    for (const connection of connections) {
      const profile = rampProfile(connection);
      auxiliaryZones.push([connection.centreAlong + profile.divergeStart, connection.centreAlong + profile.curveStart], [connection.centreAlong + profile.curveEnd, connection.centreAlong + profile.mergeEnd]);
      guardrailGaps.push([connection.centreAlong + profile.curveStart - GUARDRAIL_GAP_PADDING, connection.centreAlong + profile.curveEnd + GUARDRAIL_GAP_PADDING]);
    }
    const edgeLateral = HIGHWAY_LANES_EDGE_LATERAL;
    for (const [start, end] of subtractRanges(from, to, auxiliaryZones)) strip(start, end, edgeLateral - EDGE_LINE_WIDTH, edgeLateral, HEIGHTS.marking, HIGHWAY_COLOURS.marking);
    for (const [zoneStart, zoneEnd] of auxiliaryZones) {
      const start = Math.max(from, zoneStart + 25);
      const end = Math.min(to, zoneEnd - 25);
      for (const [dashStart, dashEnd] of intervals(start, end, AUXILIARY_DASH_PERIOD, AUXILIARY_DASH_LENGTH)) strip(dashStart, dashEnd, edgeLateral - 0.3, edgeLateral, HEIGHTS.marking, HIGHWAY_COLOURS.marking);
    }
    for (const [start, end] of subtractRanges(from, to, guardrailGaps)) this.writeGuardrail(surface, carriageway, start, end);
    for (const connection of connections) this.writeRamps(surface, connection, from, to);
    for (const plan of this.gantryPlans(carriageway, connections)) {
      if (plan.along < from || plan.along >= to) continue;
      this.writeGantry(extras, group, plan);
    }
  }

  private writeGuardrail(surface: MeshAccumulator, carriageway: Carriageway, start: number, end: number): void {
    const lateral = HIGHWAY_GUARDRAIL_LATERAL;
    const rail = [highwayPoint(carriageway, start, lateral - 0.08), highwayPoint(carriageway, end, lateral - 0.08), highwayPoint(carriageway, end, lateral + 0.08), highwayPoint(carriageway, start, lateral + 0.08)];
    surface.slab(rail, 0.48, 0.8, HIGHWAY_COLOURS.guardrail, HIGHWAY_COLOURS.guardrail);
    for (let along = Math.ceil(start / 4) * 4; along <= end; along += 4) {
      const post = [highwayPoint(carriageway, along - 0.08, lateral + 0.08), highwayPoint(carriageway, along + 0.08, lateral + 0.08), highwayPoint(carriageway, along + 0.08, lateral + 0.26), highwayPoint(carriageway, along - 0.08, lateral + 0.26)];
      surface.slab(post, 0, 0.75, HIGHWAY_COLOURS.post, HIGHWAY_COLOURS.post);
    }
  }

  private writeRamps(surface: MeshAccumulator, connection: HighwayConnection, from: number, to: number): void {
    const segments = rampSegments(connection);
    const inChunk = (alongStart: number, alongEnd: number) => {
      const middle = (alongStart + alongEnd) / 2;
      return middle >= from && middle < to;
    };
    for (const segment of segments) {
      if (segment.role === "exit-curve" || segment.role === "entry-curve") continue;
      if (!inChunk(segment.alongStart, segment.alongEnd)) continue;
      const { left, right } = rampEdges(segment.points);
      this.writeRampSurface(surface, left, right);
      this.writeEdgeLine(surface, right, segment.points);
    }
    for (const role of ["exit-curve", "entry-curve"] as const) {
      const fan = segments.filter((segment) => segment.role === role);
      if (fan.length === 0) continue;
      const alongStart = Math.min(...fan.map((segment) => Math.min(segment.alongStart, segment.alongEnd)));
      const alongEnd = Math.max(...fan.map((segment) => Math.max(segment.alongStart, segment.alongEnd)));
      if (!inChunk(alongStart, alongEnd)) continue;
      this.writeRampFan(surface, fan.map((segment) => segment.points), role === "exit-curve");
    }
  }

  private writeRampSurface(surface: MeshAccumulator, left: PlanarPoint[], right: PlanarPoint[]): void {
    for (let index = 0; index < left.length - 1; index++) surface.flatPolygon([left[index], left[index + 1], right[index + 1], right[index]], HEIGHTS.ramp, HIGHWAY_COLOURS.asphalt);
  }

  private writeEdgeLine(surface: MeshAccumulator, edge: PlanarPoint[], centre: PlanarPoint[]): void {
    for (let index = 0; index < edge.length - 1; index++) {
      const inwards = (point: PlanarPoint, middle: PlanarPoint) => {
        const length = Math.hypot(middle.x - point.x, middle.z - point.z) || 1;
        return { x: point.x + ((middle.x - point.x) / length) * EDGE_LINE_WIDTH, z: point.z + ((middle.z - point.z) / length) * EDGE_LINE_WIDTH };
      };
      surface.flatPolygon([edge[index], edge[index + 1], inwards(edge[index + 1], centre[index + 1]), inwards(edge[index], centre[index])], HEIGHTS.marking, HIGHWAY_COLOURS.marking);
    }
  }

  private writeRampFan(surface: MeshAccumulator, curves: PlanarPoint[][], spreadsAtEnd: boolean): void {
    const mouthIndex = (curve: PlanarPoint[]) => (spreadsAtEnd ? curve.length - 1 : 0);
    const edges = curves.map((points) => ({ points, ...rampEdges(points) }));
    for (const entry of edges) this.writeRampSurface(surface, entry.left, entry.right);
    const mouthOf = (curve: PlanarPoint[]) => curve[mouthIndex(curve)];
    let first = edges[0];
    let last = edges[0];
    let widest = -1;
    for (const a of edges) {
      for (const b of edges) {
        const distance = Math.hypot(mouthOf(a.points).x - mouthOf(b.points).x, mouthOf(a.points).z - mouthOf(b.points).z);
        if (distance > widest) {
          widest = distance;
          first = a;
          last = b;
        }
      }
    }
    const outerEdge = (entry: typeof first, other: typeof first) => {
      const target = mouthOf(other.points);
      const index = mouthIndex(entry.points);
      const leftDistance = Math.hypot(entry.left[index].x - target.x, entry.left[index].z - target.z);
      const rightDistance = Math.hypot(entry.right[index].x - target.x, entry.right[index].z - target.z);
      return leftDistance > rightDistance ? entry.left : entry.right;
    };
    const firstOuter = outerEdge(first, last);
    const lastOuter = first === last ? (firstOuter === first.left ? first.right : first.left) : outerEdge(last, first);
    if (first !== last) this.writeRampSurface(surface, firstOuter, lastOuter);
    this.writeEdgeLine(surface, firstOuter, first.points);
    this.writeEdgeLine(surface, lastOuter, last.points);
  }

  private gantryPlans(carriageway: Carriageway, connections: HighwayConnection[]): GantryPlan[] {
    const plans: GantryPlan[] = [];
    const generic = (along: number): GantryPlan => ({
      carriageway,
      along,
      lines: [{ text: THROUGH_DESTINATIONS[carriageway], size: 44 }, { text: "Through traffic", size: 30 }],
      arrow: "up",
      signCentreLateral: HIGHWAY_INNER_EDGE_LATERAL + (HIGHWAY_LANES / 2) * LANE_WIDTH_METRES,
      signWidth: 7.5,
    });
    const offset = carriageway === 0 ? 0 : GENERIC_GANTRY_SPACING_METRES / 2;
    const exitLateral = HIGHWAY_LANES_EDGE_LATERAL;
    const name = this.cityName || "City";
    for (const connection of connections) {
      const diverge = connection.centreAlong + rampProfile(connection).divergeStart;
      plans.push({ carriageway, along: diverge - ADVANCE_SIGN_DISTANCE_METRES, lines: [{ text: name, size: 44 }, { text: `Exit ${ADVANCE_SIGN_DISTANCE_METRES} m`, size: 30 }], arrow: "exit", signCentreLateral: exitLateral - 2.2, signWidth: 7.5 });
      plans.push({ carriageway, along: diverge + 20, lines: [{ text: name, size: 44 }, { text: "City centre", size: 30 }], arrow: "exit", signCentreLateral: exitLateral, signWidth: 7.5 });
    }
    return plans.concat(this.genericGantries(offset, generic, connections));
  }

  private genericGantries(offset: number, generic: (along: number) => GantryPlan, connections: HighwayConnection[]): GantryPlan[] {
    const plans: GantryPlan[] = [];
    const tooClose = (along: number) => connections.some((connection) => Math.abs(along - (connection.centreAlong + rampProfile(connection).divergeStart)) < ADVANCE_SIGN_DISTANCE_METRES + 150);
    for (let cycle = -40; cycle <= 40; cycle++) {
      const along = cycle * GENERIC_GANTRY_SPACING_METRES + offset;
      if (!tooClose(along)) plans.push(generic(along));
    }
    return plans;
  }

  private writeGantry(extras: BufferGeometry[], group: Group, plan: GantryPlan): void {
    extras.push(placeInFrame(this.gantryGeometry, plan.carriageway, plan.along, 0.9));
    const back = buildSignBackGeometry(plan.signWidth);
    extras.push(placeInFrame(back, plan.carriageway, plan.along, plan.signCentreLateral));
    back.dispose();
    const face = new PlaneGeometry(plan.signWidth, GANTRY_SIGN_HEIGHT_METRES);
    face.rotateY(-Math.PI / 2);
    face.translate(0.05, GANTRY_SIGN_BOTTOM_METRES + GANTRY_SIGN_HEIGHT_METRES / 2, 0);
    const placed = placeInFrame(face, plan.carriageway, plan.along, plan.signCentreLateral);
    face.dispose();
    const material = new MeshStandardMaterial({ map: signTexture(plan.lines, plan.signWidth, plan.arrow), roughness: 0.55, side: DoubleSide });
    const mesh = new Mesh(placed, material);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}
