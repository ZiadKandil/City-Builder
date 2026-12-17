import { createRandom } from "../random";
import type { RoadNetwork } from "../roads/roadNetwork";
import { buildLaneGraph, type LaneGraph, type LaneLink } from "./laneGraph";
import { LinkLocator } from "./linkLocator";
import { PedestrianSystem, type Pedestrian } from "./pedestrians";
import { junctionSignalOffset, pedestrianWalkAllowed, signalAspect, type SignalAspect } from "./signals";
import { VehicleSystem, type BusStop, type CrossingState, type NearbyPedestrian, type TrafficEnvironment, type TripPlan, type Vehicle } from "./vehicles";
import { buildWalkGraph, type WalkGraph } from "./walkGraph";
import { HighwayTraffic, type HighwayObstacle, type HighwayVehicle } from "../highway/highwayTraffic";
import { findHighwayConnections, HIGHWAY_LANES } from "../highway/highwayLayout";
import { carriagewayAlongOf } from "./vehicles";
import { parkingLotBays } from "./parkingLotBays";
import { indexUnderpasses, isUnderground } from "../roads/underpass";
import { isStructureTile, structureLevelOf } from "../roads/structures";
import type { ParkingSite } from "../buildings/parkingStalls";
import { crossSectionOf, travelLaneOffset } from "../roads/roadTypes";
import { TrainService } from "../rail/trainService";

const SAME_LEVEL_METRES = 2;
const GRID_CELL_METRES = 8;
const PEDESTRIAN_CELL_METRES = 16;

function gridKey(cellX: number, cellZ: number): number {
  return (cellX + 50000) * 100000 + (cellZ + 50000);
}
const SPAWN_INTERVAL_SECONDS = 0.5;
const WARM_UP_SECONDS = 30;
const WARM_UP_STEP_SECONDS = 0.1;
const WARM_UP_VEHICLE_BUDGET = 40;
const WARM_UP_PEDESTRIAN_BUDGET = 30;
const FREE_FLOW_SPEED_RATIO = 0.6;
const DIVERGE_OVERLAP_FRACTION = 0.55;
const MERGE_OVERLAP_FRACTION = 0;
const EXIT_SHARE_PER_DEFICIT = 0.6;
const MINIMUM_EXIT_SHARE = 0.03;
const MAXIMUM_BUS_STOPS = 8;
const BUS_STOPS_PER_DEPOT = 8;
const MOST_BUS_STOPS = 20;
const SHELTER_SETBACK_METRES = 1.2;
const METRO_RIDER_SPACING_SECONDS = { busiest: 2.5, quietest: 14 };
const METRO_RIDERS_FOR_BUSIEST_STATION = 1500;
const METRO_SERVICE_HOURS = { first: 6, last: 23 };
const BUS_STOP_SEARCH_METRES = 60;
const MINIMUM_BUS_STOP_SPACING_METRES = 120;
const BUS_RIDERS_PER_STOP = 2;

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
  graph: LaneGraph = { links: [], junctions: new Map(), crossings: [], bays: [], busBays: [], totalLaneLength: 0 };
  walk: WalkGraph = { nodes: [], edges: [], totalLength: 0 };
  locator = new LinkLocator(this.graph);
  readonly vehicles: VehicleSystem;
  readonly pedestrians: PedestrianSystem;
  readonly highway: HighwayTraffic;
  readonly trains = new TrainService();
  private levelCrossingIds: number[] = [];
  time = 0;
  arrivalsFromHighway = 0;
  private network: RoadNetwork | null = null;
  private tripPlanInUse: TripPlan | null = null;
  private metroRiderClocks: number[] = [];
  private readonly random: () => number;
  departuresToHighway = 0;
  private divergeLinkByConnection = new Map<string, number>();
  private builtVersion = -1;
  private parkingSites: ParkingSite[] = [];
  private parkingSitesSignature = "";
  private roadBayCount = 0;
  private crossingStates: CrossingState[] = [];
  private spawnTimer = 0;
  private pedestrianGrid = new Map<number, Pedestrian[]>();
  private vehicleGrid = new Map<number, Vehicle[]>();
  private readonly signalOffsets = new Map<string, number>();
  private readonly environment: TrafficEnvironment;

  constructor(seed: number) {
    this.vehicles = new VehicleSystem(createRandom(seed ^ 0x51f15e));
    this.pedestrians = new PedestrianSystem(createRandom(seed ^ 0x2c1b3d));
    this.random = createRandom(seed ^ 0x6e7a11);
    this.highway = new HighwayTraffic(createRandom(seed ^ 0x4817a3));
    this.highway.configure([]);
    this.environment = {
      graph: this.graph,
      locator: this.locator,
      time: 0,
      crossingStates: this.crossingStates,
      signalAspectFor: (link) => this.signalAspectFor(link),
      pedestriansNear: (x, z, radius, elevation) => this.pedestriansNear(x, z, radius, elevation),
      walkSignalOn: (crossing) => pedestrianWalkAllowed(crossing.armDirection, this.time, this.signalOffset(crossing.junctionKey ?? "")),
      mergeAllowed: (carriageway, along, speed, length) => this.highway.canMerge(carriageway, along, speed, length),
      highwayLeaderAhead: (carriageway, along) => this.highway.leaderAhead(carriageway, along),
    };
  }

  baysVersion = 0;

  sync(network: RoadNetwork): boolean {
    if (network.version === this.builtVersion) return false;
    this.builtVersion = network.version;
    this.network = network;
    this.graph = buildLaneGraph(network, network.all());
    this.roadBayCount = this.graph.bays.length;
    this.graph.bays.push(...parkingLotBays(this.graph, this.parkingSites, this.roadBayCount));
    this.baysVersion++;
    this.walk = buildWalkGraph(network, [...network.all()].filter((tile) => !isUnderground(tile) && structureLevelOf(tile) !== -1), this.graph);
    this.vehicles.underpasses = indexUnderpasses(network.all());
    this.locator = new LinkLocator(this.graph);
    this.signalOffsets.clear();
    this.crossingStates = this.graph.crossings.map(emptyCrossingState);
    this.levelCrossingIds = this.graph.crossings.filter((crossing) => crossing.kind === "rail").map((crossing) => crossing.id);
    this.vehicles.setFleetTarget(this.graph);
    const connections = findHighwayConnections(network.all());
    this.highway.configure(connections);
    this.vehicles.arrivalsByHighway = connections.length > 0;
    this.divergeLinkByConnection.clear();
    for (const link of this.graph.links) if (link.highway?.role === "diverge") this.divergeLinkByConnection.set(link.highway.connectionKey, link.id);
    this.vehicles.busStops = this.tripPlanInUse && this.tripPlanInUse.busCount > 0 ? this.chooseBusStops(this.tripPlanInUse) : [];
    this.vehicles.remapToGraph(this.graph, this.locator);
    this.pedestrians.remapToGraph(this.walk);
    this.environment.graph = this.graph;
    this.environment.locator = this.locator;
    this.environment.crossingStates = this.crossingStates;
    return true;
  }

  get parkingLotStallCount(): number {
    return this.graph.bays.length - this.roadBayCount;
  }

  parkingLotUse(buildingId: number): { stalls: number; used: number } {
    let stalls = 0;
    let used = 0;
    for (let bayId = this.roadBayCount; bayId < this.graph.bays.length; bayId++) {
      if (this.graph.bays[bayId].lotBuildingId !== buildingId) continue;
      stalls++;
      const occupant = this.vehicles.occupantOfBay(bayId);
      if (occupant && occupant.state === "parked") used++;
    }
    return { stalls, used };
  }

  setParkingSites(sites: ParkingSite[]): void {
    const signature = JSON.stringify(sites.map((site) => [site.buildingId, site.entranceX, site.entranceZ, site.stalls.length, site.stalls[0]?.x, site.stalls[0]?.z]));
    if (signature === this.parkingSitesSignature) return;
    this.parkingSitesSignature = signature;
    this.parkingSites = sites;
    this.graph.bays.length = this.roadBayCount;
    this.graph.bays.push(...parkingLotBays(this.graph, sites, this.roadBayCount));
    this.baysVersion++;
    this.vehicles.reattachLotBays(this.graph, this.roadBayCount);
  }

  setTripPlan(plan: TripPlan | null, pedestrianTarget: number | null): void {
    this.tripPlanInUse = plan;
    this.vehicles.setTripPlan(plan, this.graph);
    this.vehicles.busStops = plan && plan.busCount > 0 ? this.chooseBusStops(plan) : [];
    this.pedestrians.setTarget(this.walk, pedestrianTarget);
  }

  setMinuteOfDay(minuteOfDay: number): void {
    this.vehicles.minuteOfDay = minuteOfDay;
  }

  private busStopCandidates(): LaneLink[] {
    return this.graph.links.filter((link) => {
      if (link.junction || link.highway !== null || link.turn !== "straight" || link.grade || link.path.length < 14 || link.crossings.length > 0 || link.laneIndex !== link.laneCount - 1) return false;
      const tile = this.network?.getByKey(link.tileKey);
      return !tile || (crossSectionOf(tile).pavementWidth > 0 && !isStructureTile(tile) && !tile.underpass);
    });
  }

  private shelterFor(link: LaneLink, along: number): Pick<BusStop, "shelterX" | "shelterZ" | "shelterRotationY"> {
    const tile = this.network?.getByKey(link.tileKey);
    if (!tile) return {};
    const section = crossSectionOf(tile);
    const sample = { x: 0, z: 0, headingX: 1, headingZ: 0 };
    link.path.sample(along, sample);
    const lateral = section.carriagewayHalf + Math.min(SHELTER_SETBACK_METRES, section.pavementWidth * 0.5) - travelLaneOffset(section, link.laneIndex);
    return {
      shelterX: sample.x - sample.headingZ * lateral,
      shelterZ: sample.z + sample.headingX * lateral,
      shelterRotationY: Math.atan2(sample.headingZ, -sample.headingX),
    };
  }

  private chooseBusStops(plan: TripPlan): BusStop[] {
    const depots = plan.busDepots ?? [];
    const candidates = this.busStopCandidates();
    const limit = depots.length > 0 ? Math.min(MOST_BUS_STOPS, BUS_STOPS_PER_DEPOT * depots.length) : MAXIMUM_BUS_STOPS;
    const stops: BusStop[] = this.graph.busBays.slice(0, limit).map((bay) => ({ linkId: bay.linkId, along: bay.along, x: bay.x, z: bay.z, pullIn: bay.sideOffset }));
    const served = (x: number, z: number) => depots.length === 0 || depots.some((depot) => Math.hypot(depot.x - x, depot.z - z) <= depot.reachMetres);
    const anchors = [
      ...depots.map((depot) => ({ entranceX: depot.x, entranceZ: depot.z })),
      ...[...plan.places].filter((place) => served(place.entranceX, place.entranceZ)).sort((first, second) => second.weight - first.weight),
    ];
    const sample = { x: 0, z: 0, headingX: 1, headingZ: 0 };
    for (const place of anchors) {
      if (stops.length >= limit) break;
      let best: { stop: BusStop; distance: number } | null = null;
      for (const link of candidates) {
        const point = link.path.sample(link.path.length / 2, sample);
        const distance = Math.hypot(point.x - place.entranceX, point.z - place.entranceZ);
        if (distance > BUS_STOP_SEARCH_METRES || (best && distance >= best.distance)) continue;
        best = { stop: { linkId: link.id, along: link.path.length / 2, x: point.x, z: point.z, pullIn: 0 }, distance };
      }
      if (!best) continue;
      const chosen = best.stop;
      if (stops.some((stop) => Math.hypot(stop.x - chosen.x, stop.z - chosen.z) < MINIMUM_BUS_STOP_SPACING_METRES)) continue;
      stops.push({ ...chosen, ...this.shelterFor(this.graph.links[chosen.linkId], chosen.along) });
    }
    const ordered: BusStop[] = [];
    const remaining = [...stops];
    let current = remaining.shift();
    while (current) {
      ordered.push(current);
      const from: BusStop = current;
      remaining.sort((first, second) => Math.hypot(first.x - from.x, first.z - from.z) - Math.hypot(second.x - from.x, second.z - from.z));
      current = remaining.shift();
    }
    return ordered;
  }

  private stepMetroRiders(dt: number): void {
    const stations = this.tripPlanInUse?.metroStations ?? [];
    if (stations.length === 0 || this.walk.edges.length === 0) return;
    const hour = this.vehicles.minuteOfDay / 60;
    if (hour < METRO_SERVICE_HOURS.first || hour >= METRO_SERVICE_HOURS.last) return;
    const places = this.tripPlanInUse?.places ?? [];
    stations.forEach((station, index) => {
      if (station.ridersPerDay <= 0) return;
      const busyness = Math.min(1, station.ridersPerDay / METRO_RIDERS_FOR_BUSIEST_STATION);
      const spacing = METRO_RIDER_SPACING_SECONDS.quietest - (METRO_RIDER_SPACING_SECONDS.quietest - METRO_RIDER_SPACING_SECONDS.busiest) * busyness;
      this.metroRiderClocks[index] = (this.metroRiderClocks[index] ?? this.random() * spacing) + dt;
      if (this.metroRiderClocks[index] < spacing) return;
      this.metroRiderClocks[index] = 0;
      const nearby = places.filter((place) => place.role !== "visit" && Math.hypot(place.entranceX - station.x, place.entranceZ - station.z) <= station.reachMetres);
      const place = nearby[Math.floor(this.random() * nearby.length)];
      if (!place) return;
      if (this.random() < 0.5) this.pedestrians.spawnErrand(this.walk, station.x, station.z, place.entranceX, place.entranceZ);
      else this.pedestrians.spawnErrand(this.walk, place.entranceX, place.entranceZ, station.x, station.z);
    });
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

  warmUp(): void {
    if (this.graph.links.length === 0 && this.walk.edges.length === 0) return;
    this.vehicles.warmingUp = true;
    const steps = Math.round(WARM_UP_SECONDS / WARM_UP_STEP_SECONDS);
    for (let step = 0; step < steps; step++) {
      if (step % 10 === 0) {
        if (this.graph.links.length > 0) this.vehicles.spawn(this.graph, this.time, WARM_UP_VEHICLE_BUDGET);
        if (this.walk.edges.length > 0) this.pedestrians.spawn(this.walk, WARM_UP_PEDESTRIAN_BUDGET);
      }
      this.advanceWithoutCapture(WARM_UP_STEP_SECONDS);
    }
    this.vehicles.warmingUp = false;
    this.vehicles.finishAppearing();
    this.pedestrians.finishAppearing();
    this.capturePreviousPoses();
  }

  capturePreviousPoses(): void {
    this.vehicles.capturePreviousPoses();
    this.pedestrians.capturePreviousPoses();
    this.highway.capturePreviousPoses();
  }

  private advanceWithoutCapture(dt: number): void {
    this.time += dt;
    this.environment.time = this.time;
    this.updateLevelCrossings();
    this.rebuildPedestrianGrid();
    this.stepHighway(dt);
    this.vehicles.step(this.environment, dt);
    for (const merged of this.vehicles.takeMerged()) {
      const link = this.graph.links[merged.linkId];
      if (!link?.highway) continue;
      this.highway.adoptMergedVehicle(merged, link.highway.carriageway, link.highway.alongEnd);
      this.departuresToHighway++;
    }
    this.stepMetroRiders(dt);
    for (const request of this.vehicles.takeWalkRequests()) {
      const riders = Number.isFinite(request.toX) ? 1 : BUS_RIDERS_PER_STOP;
      for (let rider = 0; rider < riders; rider++) this.pedestrians.spawnErrand(this.walk, request.fromX, request.fromZ, request.toX, request.toZ);
    }
    this.rebuildVehicleGrid();
    const reports = this.vehicles.crossingReports;
    const vehicleStates = this.graph.crossings.map((_, index) => {
      const report = reports[index] ?? emptyCrossingState();
      const previous = this.crossingStates[index];
      return { ...report, pedestriansOn: previous?.pedestriansOn ?? 0, pedestriansWaiting: previous?.pedestriansWaiting ?? 0, railClosed: previous?.railClosed ?? false };
    });
    this.pedestrians.step(
      {
        walk: this.walk,
        lanes: this.graph,
        time: this.time,
        crossingStates: vehicleStates,
        signalOffsetFor: (key) => this.signalOffset(key),
        vehicleBlocks: (x, z, radius, elevation) => this.vehicleBlocks(x, z, radius, elevation),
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

  private updateLevelCrossings(): void {
    for (const crossingId of this.levelCrossingIds) {
      const state = this.crossingStates[crossingId];
      const crossing = this.graph.crossings[crossingId];
      if (state && crossing) state.railClosed = this.trains.crossingPhase(crossing.tileKey, this.time).closed;
    }
  }

  levelCrossingClosed(tileKey: string): boolean {
    return this.trains.crossingPhase(tileKey, this.time).closed;
  }

  private stepHighway(dt: number): void {
    const obstacles: HighwayObstacle[] = [];
    for (const vehicle of this.vehicles.vehicles) {
      const link = this.graph.links[vehicle.linkId];
      const info = link?.highway;
      if (!info || (info.role !== "diverge" && info.role !== "merge")) continue;
      const fraction = vehicle.distance / Math.max(link.path.length, 0.1);
      const overlaps = info.role === "diverge" ? fraction < DIVERGE_OVERLAP_FRACTION : fraction >= MERGE_OVERLAP_FRACTION;
      if (overlaps) obstacles.push({ carriageway: info.carriageway, lane: HIGHWAY_LANES - 1, along: carriagewayAlongOf(link, vehicle.distance), speed: vehicle.speed, length: vehicle.length });
    }
    this.highway.setObstacles(obstacles);
    const target = this.vehicles.fleetTarget;
    const deficit = target > 0 ? (target - this.vehicles.carCount()) / target : 0;
    this.highway.exitShare = this.divergeLinkByConnection.size > 0 && target > 0 ? Math.max(MINIMUM_EXIT_SHARE, deficit * EXIT_SHARE_PER_DEFICIT) : 0;
    this.highway.step(dt, (vehicle, connectionKey, overshoot) => this.acceptHighwayExit(vehicle, connectionKey, overshoot));
  }

  private acceptHighwayExit(vehicle: HighwayVehicle, connectionKey: string, overshoot: number): boolean {
    const linkId = this.divergeLinkByConnection.get(connectionKey);
    if (linkId === undefined) return false;
    if (this.vehicles.carCount() > this.vehicles.fleetTarget + 10) return false;
    const link = this.graph.links[linkId];
    const distance = Math.min(overshoot, link.path.length - 1);
    if (!this.vehicles.hasRoomAtStart(linkId, distance, vehicle.length)) return false;
    this.vehicles.adoptFromHighway(vehicle, linkId, distance, this.graph);
    this.arrivalsFromHighway++;
    return true;
  }

  crossingState(crossingId: number): CrossingState | undefined {
    return this.crossingStates[crossingId];
  }

  private rebuildPedestrianGrid(): void {
    this.pedestrianGrid.clear();
    for (const pedestrian of this.pedestrians.pedestrians) {
      if (!pedestrian.onAsphalt || pedestrian.state === "waiting") continue;
      const key = gridKey(Math.floor(pedestrian.x / PEDESTRIAN_CELL_METRES), Math.floor(pedestrian.z / PEDESTRIAN_CELL_METRES));
      const bucket = this.pedestrianGrid.get(key);
      if (bucket) bucket.push(pedestrian);
      else this.pedestrianGrid.set(key, [pedestrian]);
    }
  }

  private rebuildVehicleGrid(): void {
    this.vehicleGrid.clear();
    for (const vehicle of this.vehicles.vehicles) {
      const key = gridKey(Math.floor(vehicle.x / GRID_CELL_METRES), Math.floor(vehicle.z / GRID_CELL_METRES));
      const bucket = this.vehicleGrid.get(key);
      if (bucket) bucket.push(vehicle);
      else this.vehicleGrid.set(key, [vehicle]);
    }
  }

  private pedestriansNear(x: number, z: number, radius: number, elevation = 0): NearbyPedestrian[] {
    const result: Pedestrian[] = [];
    if (this.pedestrianGrid.size === 0) return result;
    const minX = Math.floor((x - radius) / PEDESTRIAN_CELL_METRES);
    const maxX = Math.floor((x + radius) / PEDESTRIAN_CELL_METRES);
    const minZ = Math.floor((z - radius) / PEDESTRIAN_CELL_METRES);
    const maxZ = Math.floor((z + radius) / PEDESTRIAN_CELL_METRES);
    for (let cellZ = minZ; cellZ <= maxZ; cellZ++) {
      for (let cellX = minX; cellX <= maxX; cellX++) {
        const bucket = this.pedestrianGrid.get(gridKey(cellX, cellZ));
        if (!bucket) continue;
        for (const pedestrian of bucket) {
          if (Math.abs(pedestrian.x - x) <= radius && Math.abs(pedestrian.z - z) <= radius && Math.abs(pedestrian.elevation - elevation) < SAME_LEVEL_METRES) result.push(pedestrian);
        }
      }
    }
    return result;
  }

  vehicleBlocks(x: number, z: number, radius: number, elevation = 0): boolean {
    const cellX = Math.floor(x / GRID_CELL_METRES);
    const cellZ = Math.floor(z / GRID_CELL_METRES);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bucket = this.vehicleGrid.get(gridKey(cellX + dx, cellZ + dz));
        if (!bucket) continue;
        for (const vehicle of bucket) {
          if (Math.abs(vehicle.elevation - elevation) >= SAME_LEVEL_METRES) continue;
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
    this.highway.reset();
    this.builtVersion = -1;
    this.time = 0;
  }
}
