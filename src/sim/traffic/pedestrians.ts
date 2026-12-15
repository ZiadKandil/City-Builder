import type { RandomSource } from "../random";
import type { Direction } from "../roads/roadTypes";
import { ZEBRA_COURTESY_AFTER_VEHICLE_WAIT_SECONDS, type LaneGraph } from "./laneGraph";
import { MinHeap } from "./routing";
import { pedestrianWalkAllowed } from "./signals";
import type { CrossingState } from "./vehicles";
import type { WalkEdge, WalkGraph } from "./walkGraph";

export type PedestrianState = "walking" | "waiting" | "appearing" | "vanishing";

export interface Pedestrian {
  id: number;
  colourSeed: number;
  heightScale: number;
  state: PedestrianState;
  edgeId: number;
  fromNode: number;
  toNode: number;
  progress: number;
  path: number[];
  speed: number;
  opacity: number;
  walkPhase: number;
  onAsphalt: boolean;
  waitingSeconds: number;
  x: number;
  z: number;
  headingX: number;
  headingZ: number;
  previousX: number;
  previousZ: number;
  previousHeadingX: number;
  previousHeadingZ: number;
}

export interface PedestrianEnvironment {
  walk: WalkGraph;
  lanes: LaneGraph;
  time: number;
  crossingStates: CrossingState[];
  signalOffsetFor(junctionKey: string): number;
  vehicleBlocks(x: number, z: number, radius: number): boolean;
}

const TURN_BACK_AFTER_BLOCKED_SECONDS = 3;
const JUNCTION_COURTESY_AFTER_VEHICLE_WAIT_SECONDS = 5;
const KEEP_RIGHT_METRES = 0.45;
const CROSSING_COST_METRES = 8;
const UNMARKED_SAFETY_SECONDS = 2;
const MAXIMUM_PEDESTRIANS = 220;
const METRES_PER_PEDESTRIAN = 26;
const CELL_METRES = 6;

export class PedestrianSystem {
  pedestrians: Pedestrian[] = [];
  target = 0;
  private nextId = 1;
  private crossingCounts: Array<{ on: number; waiting: number }> = [];
  private edgeIndex = new Map<string, Array<{ edgeId: number; x: number; z: number }>>();

  constructor(private readonly random: RandomSource) {}

  get crossingPedestrians(): ReadonlyArray<{ on: number; waiting: number }> {
    return this.crossingCounts;
  }

  attachGraph(walk: WalkGraph): void {
    this.target = Math.min(MAXIMUM_PEDESTRIANS, Math.round(walk.totalLength / METRES_PER_PEDESTRIAN));
    this.edgeIndex.clear();
    for (const edge of walk.edges) {
      if (edge.kind === "crossing") continue;
      const from = walk.nodes[edge.from];
      const to = walk.nodes[edge.to];
      const samples = Math.max(1, Math.ceil(edge.length / 1.5));
      for (let index = 0; index <= samples; index++) {
        const t = index / samples;
        const x = from.x + (to.x - from.x) * t;
        const z = from.z + (to.z - from.z) * t;
        const key = `${Math.floor(x / CELL_METRES)},${Math.floor(z / CELL_METRES)}`;
        const bucket = this.edgeIndex.get(key);
        if (bucket) bucket.push({ edgeId: edge.id, x, z });
        else this.edgeIndex.set(key, [{ edgeId: edge.id, x, z }]);
      }
    }
  }

  capturePreviousPoses(): void {
    for (const pedestrian of this.pedestrians) {
      pedestrian.previousX = pedestrian.x;
      pedestrian.previousZ = pedestrian.z;
      pedestrian.previousHeadingX = pedestrian.headingX;
      pedestrian.previousHeadingZ = pedestrian.headingZ;
    }
  }

  step(environment: PedestrianEnvironment, dt: number): void {
    const walk = environment.walk;
    this.crossingCounts = environment.lanes.crossings.map(() => ({ on: 0, waiting: 0 }));
    for (const pedestrian of this.pedestrians) {
      this.update(pedestrian, environment, dt);
      const edge = walk.edges[pedestrian.edgeId];
      if (edge?.crossingId !== null && edge?.crossingId !== undefined && this.crossingCounts[edge.crossingId]) {
        if (pedestrian.state === "waiting") this.crossingCounts[edge.crossingId].waiting++;
        else this.crossingCounts[edge.crossingId].on++;
      }
    }
    this.pedestrians = this.pedestrians.filter((pedestrian) => !(pedestrian.state === "vanishing" && pedestrian.opacity <= 0));
  }

  private update(pedestrian: Pedestrian, environment: PedestrianEnvironment, dt: number): void {
    const walk = environment.walk;
    if (pedestrian.state === "appearing") {
      pedestrian.opacity = Math.min(1, pedestrian.opacity + dt * 1.5);
      if (pedestrian.opacity >= 1) pedestrian.state = "walking";
    }
    if (pedestrian.state === "vanishing") {
      pedestrian.opacity = Math.max(0, pedestrian.opacity - dt * 1.5);
      return;
    }
    const edge = walk.edges[pedestrian.edgeId];
    if (!edge) {
      pedestrian.state = "vanishing";
      return;
    }
    if (pedestrian.state === "waiting") {
      pedestrian.waitingSeconds += dt;
      if (!this.mayCross(pedestrian, edge, environment)) {
        this.place(pedestrian, walk);
        return;
      }
      pedestrian.state = "walking";
      pedestrian.waitingSeconds = 0;
    }
    const nextProgress = pedestrian.progress + pedestrian.speed * dt;
    if (edge.kind !== "pavement") {
      const probe = this.positionOn(walk, edge, pedestrian.fromNode, Math.min(edge.length, nextProgress + 0.4));
      if (environment.vehicleBlocks(probe.x, probe.z, 0.35) && !environment.vehicleBlocks(pedestrian.x, pedestrian.z, 0.05)) {
        pedestrian.waitingSeconds += dt;
        if (edge.kind !== "crossing" && pedestrian.waitingSeconds > TURN_BACK_AFTER_BLOCKED_SECONDS) this.turnBack(pedestrian, edge.length);
        this.place(pedestrian, walk);
        return;
      }
      pedestrian.waitingSeconds = 0;
    }
    pedestrian.progress = nextProgress;
    pedestrian.walkPhase += pedestrian.speed * dt * 1.6;
    if (pedestrian.progress >= edge.length) this.arrive(pedestrian, environment);
    this.place(pedestrian, walk);
  }

  private turnBack(pedestrian: Pedestrian, edgeLength: number): void {
    const from = pedestrian.fromNode;
    pedestrian.fromNode = pedestrian.toNode;
    pedestrian.toNode = from;
    pedestrian.progress = Math.max(0, edgeLength - pedestrian.progress);
    pedestrian.path = [];
    pedestrian.waitingSeconds = 0;
  }

  private arrive(pedestrian: Pedestrian, environment: PedestrianEnvironment): void {
    const walk = environment.walk;
    const overshoot = pedestrian.progress - walk.edges[pedestrian.edgeId].length;
    const atNode = pedestrian.toNode;
    if (pedestrian.path.length === 0) {
      if (this.pedestrians.length > this.target || this.random() < 0.3) {
        pedestrian.progress = walk.edges[pedestrian.edgeId].length;
        pedestrian.state = "vanishing";
        return;
      }
      this.choosePath(pedestrian, walk, atNode);
      if (pedestrian.path.length === 0) {
        pedestrian.progress = walk.edges[pedestrian.edgeId].length;
        pedestrian.state = "vanishing";
        return;
      }
    }
    const nextNode = pedestrian.path.shift()!;
    const nextEdge = this.edgeBetween(walk, atNode, nextNode);
    if (!nextEdge) {
      pedestrian.state = "vanishing";
      return;
    }
    pedestrian.edgeId = nextEdge.id;
    pedestrian.fromNode = atNode;
    pedestrian.toNode = nextNode;
    pedestrian.progress = Math.min(overshoot, 0.2);
    pedestrian.onAsphalt = nextEdge.kind !== "pavement";
    if (nextEdge.kind === "crossing" && !this.mayCross(pedestrian, nextEdge, environment)) {
      pedestrian.state = "waiting";
      pedestrian.progress = 0;
      pedestrian.onAsphalt = false;
    }
  }

  private mayCross(pedestrian: Pedestrian, edge: WalkEdge, environment: PedestrianEnvironment): boolean {
    if (edge.crossingId === null) return true;
    const crossing = environment.lanes.crossings[edge.crossingId];
    const state = environment.crossingStates[edge.crossingId];
    if (!crossing || !state) return true;
    if (state.vehicleInside || state.vehicleCommitted) return false;
    if (crossing.kind === "signal") {
      return pedestrianWalkAllowed(crossing.armDirection as Direction, environment.time, environment.signalOffsetFor(crossing.junctionKey ?? ""));
    }
    if (crossing.kind === "zebra") return state.longestVehicleWaitSeconds < ZEBRA_COURTESY_AFTER_VEHICLE_WAIT_SECONDS;
    if (state.longestVehicleWaitSeconds > JUNCTION_COURTESY_AFTER_VEHICLE_WAIT_SECONDS && pedestrian.waitingSeconds < 40) return false;
    const crossingSeconds = edge.length / pedestrian.speed;
    return state.soonestVehicleSeconds > crossingSeconds + UNMARKED_SAFETY_SECONDS || pedestrian.waitingSeconds > 40 && state.soonestVehicleSeconds > 2.5;
  }

  private edgeBetween(walk: WalkGraph, from: number, to: number): WalkEdge | undefined {
    for (const edgeId of walk.nodes[from].edges) {
      const edge = walk.edges[edgeId];
      if ((edge.from === from && edge.to === to) || (edge.to === from && edge.from === to)) return edge;
    }
    return undefined;
  }

  private positionOn(walk: WalkGraph, edge: WalkEdge, fromNode: number, progress: number): { x: number; z: number; headingX: number; headingZ: number } {
    const from = walk.nodes[fromNode];
    const to = walk.nodes[fromNode === edge.from ? edge.to : edge.from];
    const length = edge.length || 1;
    const t = Math.max(0, Math.min(1, progress / length));
    const headingX = (to.x - from.x) / length;
    const headingZ = (to.z - from.z) / length;
    const keepRight = edge.kind === "road-edge" ? 0 : KEEP_RIGHT_METRES;
    return { x: from.x + (to.x - from.x) * t - headingZ * keepRight, z: from.z + (to.z - from.z) * t + headingX * keepRight, headingX, headingZ };
  }

  private place(pedestrian: Pedestrian, walk: WalkGraph): void {
    const edge = walk.edges[pedestrian.edgeId];
    if (!edge) return;
    const position = this.positionOn(walk, edge, pedestrian.fromNode, pedestrian.progress);
    pedestrian.x = position.x;
    pedestrian.z = position.z;
    if (Math.abs(position.headingX) + Math.abs(position.headingZ) > 0.01) {
      pedestrian.headingX = position.headingX;
      pedestrian.headingZ = position.headingZ;
    }
  }

  private choosePath(pedestrian: Pedestrian, walk: WalkGraph, fromNode: number): void {
    pedestrian.path = [];
    for (let attempt = 0; attempt < 4; attempt++) {
      const target = Math.floor(this.random() * walk.nodes.length);
      if (target === fromNode) continue;
      const path = this.findPath(walk, fromNode, target);
      if (path && path.length > 0) {
        pedestrian.path = path;
        return;
      }
    }
  }

  private findPath(walk: WalkGraph, from: number, to: number): number[] | null {
    const cost = new Map<number, number>([[from, 0]]);
    const cameFrom = new Map<number, number>();
    const heap = new MinHeap();
    heap.push(from, 0);
    const target = walk.nodes[to];
    const closed = new Set<number>();
    while (heap.size > 0) {
      const current = heap.pop();
      if (closed.has(current)) continue;
      closed.add(current);
      if (current === to) break;
      for (const edgeId of walk.nodes[current].edges) {
        const edge = walk.edges[edgeId];
        const neighbour = edge.from === current ? edge.to : edge.from;
        const newCost = cost.get(current)! + edge.length + (edge.kind === "crossing" ? CROSSING_COST_METRES : 0);
        if (newCost >= (cost.get(neighbour) ?? Infinity)) continue;
        cost.set(neighbour, newCost);
        cameFrom.set(neighbour, current);
        const node = walk.nodes[neighbour];
        heap.push(neighbour, newCost + Math.hypot(node.x - target.x, node.z - target.z));
      }
    }
    if (!cameFrom.has(to)) return null;
    const path: number[] = [];
    let walker = to;
    while (walker !== from) {
      path.push(walker);
      walker = cameFrom.get(walker)!;
    }
    return path.reverse();
  }

  spawn(walk: WalkGraph): void {
    const pavements = walk.edges.filter((edge) => edge.kind === "pavement" && edge.length > 2);
    const candidates = pavements.length > 0 ? pavements : walk.edges.filter((edge) => edge.kind !== "crossing" && edge.length > 2);
    if (candidates.length === 0) return;
    let budget = 3;
    while (this.pedestrians.length < this.target && budget-- > 0) {
      const edge = candidates[Math.floor(this.random() * candidates.length)];
      const forward = this.random() < 0.5;
      const pedestrian: Pedestrian = {
        id: this.nextId++,
        colourSeed: this.random(),
        heightScale: 0.92 + this.random() * 0.14,
        state: "appearing",
        edgeId: edge.id,
        fromNode: forward ? edge.from : edge.to,
        toNode: forward ? edge.to : edge.from,
        progress: this.random() * edge.length,
        path: [],
        speed: 1.15 + this.random() * 0.4,
        opacity: 0,
        walkPhase: this.random() * 10,
        onAsphalt: edge.kind !== "pavement",
        waitingSeconds: 0,
        x: 0,
        z: 0,
        headingX: 1,
        headingZ: 0,
        previousX: 0,
        previousZ: 0,
        previousHeadingX: 1,
        previousHeadingZ: 0,
      };
      this.choosePath(pedestrian, walk, pedestrian.toNode);
      this.place(pedestrian, walk);
      pedestrian.previousX = pedestrian.x;
      pedestrian.previousZ = pedestrian.z;
      pedestrian.previousHeadingX = pedestrian.headingX;
      pedestrian.previousHeadingZ = pedestrian.headingZ;
      this.pedestrians.push(pedestrian);
    }
  }

  remapToGraph(walk: WalkGraph): void {
    this.attachGraph(walk);
    const survivors: Pedestrian[] = [];
    for (const pedestrian of this.pedestrians) {
      const cellX = Math.floor(pedestrian.x / CELL_METRES);
      const cellZ = Math.floor(pedestrian.z / CELL_METRES);
      let best: { edgeId: number; distance: number } | null = null;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          for (const entry of this.edgeIndex.get(`${cellX + dx},${cellZ + dz}`) ?? []) {
            const distance = Math.hypot(entry.x - pedestrian.x, entry.z - pedestrian.z);
            if (distance < 2.5 && (!best || distance < best.distance)) best = { edgeId: entry.edgeId, distance };
          }
        }
      }
      if (!best) continue;
      const edge = walk.edges[best.edgeId];
      const from = walk.nodes[edge.from];
      pedestrian.edgeId = edge.id;
      pedestrian.fromNode = edge.from;
      pedestrian.toNode = edge.to;
      pedestrian.progress = Math.min(edge.length, Math.hypot(pedestrian.x - from.x, pedestrian.z - from.z));
      pedestrian.state = pedestrian.state === "waiting" ? "walking" : pedestrian.state;
      this.choosePath(pedestrian, walk, pedestrian.toNode);
      survivors.push(pedestrian);
    }
    this.pedestrians = survivors;
  }

  clear(): void {
    this.pedestrians = [];
  }
}
