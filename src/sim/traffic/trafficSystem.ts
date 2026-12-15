import { createRandom } from "../random";
import type { RoadNetwork } from "../roads/roadNetwork";
import { buildLaneGraph, type LaneGraph, type LaneLink } from "./laneGraph";
import { LinkLocator } from "./linkLocator";
import { PedestrianSystem, type Pedestrian } from "./pedestrians";
import { junctionSignalOffset, signalAspect, type SignalAspect } from "./signals";
import { VehicleSystem, type CrossingState, type NearbyPedestrian, type TrafficEnvironment, type Vehicle } from "./vehicles";
import { buildWalkGraph, type WalkGraph } from "./walkGraph";

const GRID_CELL_METRES = 8;
const SPAWN_INTERVAL_SECONDS = 0.5;
const FREE_FLOW_SPEED_RATIO = 0.6;

export interface TrafficSummary {
  movingVehicles: number;
  parkedVehicles: number;
  pedestrians: number;
  congestionPercent: number;
}

export type FlowLevel = "empty" | "free" | "busy" | "slow" | "jammed";

function emptyCrossingState(): CrossingState {
  return { pedestriansOn: 0, pedestriansWaiting: 0, vehicleCommitted: false, vehicleInside: false, soonestVehicleSeconds: Infinity, longestVehicleWaitSeconds: 0 };
}

export class TrafficSystem {
  graph: LaneGraph = { links: [], junctions: new Map(), crossings: [], bays: [], totalLaneLength: 0 };
  walk: WalkGraph = { nodes: [], edges: [], totalLength: 0 };
  locator = new LinkLocator(this.graph);
  readonly vehicles: VehicleSystem;
  readonly pedestrians: PedestrianSystem;
  time = 0;
  private builtVersion = -1;
  private crossingStates: CrossingState[] = [];
  private spawnTimer = 0;
  private pedestrianGrid = new Map<string, Pedestrian[]>();
  private vehicleGrid = new Map<string, Vehicle[]>();
  private readonly signalOffsets = new Map<string, number>();
  private readonly environment: TrafficEnvironment;

  constructor(seed: number) {
    this.vehicles = new VehicleSystem(createRandom(seed ^ 0x51f15e));
    this.pedestrians = new PedestrianSystem(createRandom(seed ^ 0x2c1b3d));
    this.environment = {
      graph: this.graph,
      locator: this.locator,
      time: 0,
      crossingStates: this.crossingStates,
      signalAspectFor: (link) => this.signalAspectFor(link),
      pedestriansNear: (x, z, radius) => this.pedestriansNear(x, z, radius),
    };
  }

  sync(network: RoadNetwork): boolean {
    if (network.version === this.builtVersion) return false;
    this.builtVersion = network.version;
    this.graph = buildLaneGraph(network, network.all());
    this.walk = buildWalkGraph(network, network.all(), this.graph);
    this.locator = new LinkLocator(this.graph);
    this.signalOffsets.clear();
    this.crossingStates = this.graph.crossings.map(emptyCrossingState);
    this.vehicles.setFleetTarget(this.graph);
    this.vehicles.remapToGraph(this.graph, this.locator);
    this.pedestrians.remapToGraph(this.walk);
    this.environment.graph = this.graph;
    this.environment.locator = this.locator;
    this.environment.crossingStates = this.crossingStates;
    return true;
  }

  signalOffset(junctionKey: string): number {
    let offset = this.signalOffsets.get(junctionKey);
    if (offset === undefined) {
      offset = junctionSignalOffset(junctionKey);
      this.signalOffsets.set(junctionKey, offset);
    }
    return offset;
  }

  signalAspectFor(link: LaneLink): SignalAspect | null {
    const movement = link.junction;
    if (!movement) return null;
    const junction = this.graph.junctions.get(movement.junctionKey);
    if (!junction?.signalised) return null;
    return signalAspect(movement.signalGroup, this.time, this.signalOffset(movement.junctionKey));
  }

  step(dt: number): void {
    this.capturePreviousPoses();
    this.advanceWithoutCapture(dt);
  }

  tick(dt: number, substeps: number): void {
    this.capturePreviousPoses();
    for (let substep = 0; substep < substeps; substep++) this.advanceWithoutCapture(dt);
  }

  capturePreviousPoses(): void {
    this.vehicles.capturePreviousPoses();
    this.pedestrians.capturePreviousPoses();
  }

  private advanceWithoutCapture(dt: number): void {
    this.time += dt;
    this.environment.time = this.time;
    this.rebuildPedestrianGrid();
    this.vehicles.step(this.environment, dt);
    this.rebuildVehicleGrid();
    const reports = this.vehicles.crossingReports;
    const vehicleStates = this.graph.crossings.map((_, index) => {
      const report = reports[index] ?? emptyCrossingState();
      const previous = this.crossingStates[index];
      return { ...report, pedestriansOn: previous?.pedestriansOn ?? 0, pedestriansWaiting: previous?.pedestriansWaiting ?? 0 };
    });
    this.pedestrians.step(
      {
        walk: this.walk,
        lanes: this.graph,
        time: this.time,
        crossingStates: vehicleStates,
        signalOffsetFor: (key) => this.signalOffset(key),
        vehicleBlocks: (x, z, radius) => this.vehicleBlocks(x, z, radius),
      },
      dt,
    );
    const counts = this.pedestrians.crossingPedestrians;
    for (let index = 0; index < this.crossingStates.length; index++) {
      const state = vehicleStates[index];
      state.pedestriansOn = counts[index]?.on ?? 0;
      state.pedestriansWaiting = counts[index]?.waiting ?? 0;
      this.crossingStates[index] = state;
    }
    this.spawnTimer += dt;
    if (this.spawnTimer >= SPAWN_INTERVAL_SECONDS) {
      this.spawnTimer = 0;
      if (this.graph.links.length > 0) this.vehicles.spawn(this.graph, this.time);
      if (this.walk.edges.length > 0) this.pedestrians.spawn(this.walk);
    }
  }

  crossingState(crossingId: number): CrossingState | undefined {
    return this.crossingStates[crossingId];
  }

  private rebuildPedestrianGrid(): void {
    this.pedestrianGrid.clear();
    for (const pedestrian of this.pedestrians.pedestrians) {
      if (!pedestrian.onAsphalt || pedestrian.state === "waiting") continue;
      const key = `${Math.floor(pedestrian.x / GRID_CELL_METRES)},${Math.floor(pedestrian.z / GRID_CELL_METRES)}`;
      const bucket = this.pedestrianGrid.get(key);
      if (bucket) bucket.push(pedestrian);
      else this.pedestrianGrid.set(key, [pedestrian]);
    }
  }

  private rebuildVehicleGrid(): void {
    this.vehicleGrid.clear();
    for (const vehicle of this.vehicles.vehicles) {
      const key = `${Math.floor(vehicle.x / GRID_CELL_METRES)},${Math.floor(vehicle.z / GRID_CELL_METRES)}`;
      const bucket = this.vehicleGrid.get(key);
      if (bucket) bucket.push(vehicle);
      else this.vehicleGrid.set(key, [vehicle]);
    }
  }

  private pedestriansNear(x: number, z: number, radius: number): NearbyPedestrian[] {
    const result: Pedestrian[] = [];
    const minX = Math.floor((x - radius) / GRID_CELL_METRES);
    const maxX = Math.floor((x + radius) / GRID_CELL_METRES);
    const minZ = Math.floor((z - radius) / GRID_CELL_METRES);
    const maxZ = Math.floor((z + radius) / GRID_CELL_METRES);
    for (let cellZ = minZ; cellZ <= maxZ; cellZ++) {
      for (let cellX = minX; cellX <= maxX; cellX++) {
        for (const pedestrian of this.pedestrianGrid.get(`${cellX},${cellZ}`) ?? []) {
          if (Math.abs(pedestrian.x - x) <= radius && Math.abs(pedestrian.z - z) <= radius) result.push(pedestrian);
        }
      }
    }
    return result;
  }

  vehicleBlocks(x: number, z: number, radius: number): boolean {
    const cellX = Math.floor(x / GRID_CELL_METRES);
    const cellZ = Math.floor(z / GRID_CELL_METRES);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const vehicle of this.vehicleGrid.get(`${cellX + dx},${cellZ + dz}`) ?? []) {
          const offsetX = x - vehicle.x;
          const offsetZ = z - vehicle.z;
          const along = Math.abs(offsetX * vehicle.headingX + offsetZ * vehicle.headingZ);
          const across = Math.abs(-offsetX * vehicle.headingZ + offsetZ * vehicle.headingX);
          if (along <= vehicle.length / 2 + radius && across <= vehicle.width / 2 + radius) return true;
        }
      }
    }
    return false;
  }

  summary(): TrafficSummary {
    let moving = 0;
    let parked = 0;
    let speedRatioTotal = 0;
    for (const vehicle of this.vehicles.vehicles) {
      if (vehicle.state === "parked") {
        parked++;
        continue;
      }
      moving++;
      const link = this.graph.links[vehicle.linkId];
      speedRatioTotal += link ? Math.min(1, vehicle.speed / link.speedLimit) : 1;
    }
    const averageRatio = moving > 0 ? speedRatioTotal / moving : 1;
    return {
      movingVehicles: moving,
      parkedVehicles: parked,
      pedestrians: this.pedestrians.pedestrians.length,
      congestionPercent: moving > 0 ? Math.round(Math.max(0, Math.min(100, ((FREE_FLOW_SPEED_RATIO - averageRatio) / FREE_FLOW_SPEED_RATIO) * 100))) : 0,
    };
  }

  flowOnTiles(tileKeys: Set<string>): { level: FlowLevel; vehicles: number } {
    let count = 0;
    let ratioTotal = 0;
    for (const vehicle of this.vehicles.vehicles) {
      if (vehicle.state === "parked") continue;
      const link = this.graph.links[vehicle.linkId];
      if (!link || !tileKeys.has(link.tileKey)) continue;
      count++;
      ratioTotal += Math.min(1, vehicle.speed / link.speedLimit);
    }
    if (count === 0) return { level: "empty", vehicles: 0 };
    const ratio = ratioTotal / count;
    const level: FlowLevel = ratio > 0.7 ? "free" : ratio > 0.45 ? "busy" : ratio > 0.2 ? "slow" : "jammed";
    return { level, vehicles: count };
  }

  clear(): void {
    this.vehicles.clear();
    this.pedestrians.clear();
    this.builtVersion = -1;
    this.time = 0;
  }
}
