import type { RandomSource } from "../random";
import { VEHICLE_DIMENSIONS } from "../units";
import type { VehicleKind } from "../traffic/vehicles";
import {
  CARRIAGEWAY_DIRECTION,
  CARRIAGEWAYS,
  HIGHWAY_LANES,
  HIGHWAY_SPEED_LIMIT,
  highwayLaneLateral,
  highwayPoint,
  rampProfile,
  type Carriageway,
  type HighwayConnection,
} from "./highwayLayout";

export interface HighwayVehicle {
  id: number;
  kind: VehicleKind;
  length: number;
  width: number;
  colourSeed: number;
  state: "driving";
  carriageway: Carriageway;
  lane: number;
  targetLane: number | null;
  laneChangeProgress: number;
  along: number;
  speed: number;
  desiredSpeed: number;
  acceleration: number;
  exitKey: string | null;
  exitAlong: number;
  consideredExitKey: string | null;
  nextDecisionTime: number;
  braking: boolean;
  indicator: -1 | 0 | 1;
  opacity: number;
  x: number;
  z: number;
  headingX: number;
  headingZ: number;
  previousX: number;
  previousZ: number;
  previousHeadingX: number;
  previousHeadingZ: number;
}

export interface HighwayObstacle {
  carriageway: Carriageway;
  lane: number;
  along: number;
  speed: number;
  length: number;
}

export interface HighwayArrival {
  vehicle: HighwayVehicle;
  connectionKey: string;
  overshoot: number;
}

interface LaneEntry {
  along: number;
  speed: number;
  length: number;
  vehicle: HighwayVehicle | null;
}

interface Profile {
  maxAcceleration: number;
  comfortableBraking: number;
}

const PROFILES: Record<VehicleKind, Profile> = {
  sedan: { maxAcceleration: 1.5, comfortableBraking: 2.2 },
  suv: { maxAcceleration: 1.4, comfortableBraking: 2.2 },
  van: { maxAcceleration: 1.1, comfortableBraking: 2.0 },
  truck: { maxAcceleration: 0.7, comfortableBraking: 1.8 },
  bus: { maxAcceleration: 0.8, comfortableBraking: 1.8 },
  "school-bus": { maxAcceleration: 0.8, comfortableBraking: 1.8 },
  ambulance: { maxAcceleration: 1.5, comfortableBraking: 2.2 },
  "fire-truck": { maxAcceleration: 1.0, comfortableBraking: 2.0 },
  "police-car": { maxAcceleration: 1.8, comfortableBraking: 2.4 },
};

const KIND_WEIGHTS: Array<[VehicleKind, number]> = [["sedan", 0.5], ["suv", 0.24], ["van", 0.11], ["truck", 0.15]];
const MINIMUM_GAP_METRES = 2.5;
const TIME_HEADWAY_SECONDS = 1.3;
const LANE_CHANGE_SECONDS = 4;
const SAFE_FOLLOWER_DECELERATION = 2;
const OVERTAKE_THRESHOLD = 0.25;
const KEEP_RIGHT_BIAS = 0.25;
const MERGE_COURTESY_BIAS = 0.6;
const DECISION_INTERVAL_SECONDS = 0.8;
const EXIT_PLANNING_METRES = 1500;
const EXIT_SLOWING_METRES = 450;
const EXIT_DECISION_NEAREST_METRES = 750;
const EXIT_APPROACH_SPEED = 24;
const SECTION_MARGIN_METRES = 2200;
const LOWEST_TRUCK_LANE = HIGHWAY_LANES - 2;
const BASE_SPAWN_GAP_METRES = 26;
const MEAN_EXTRA_SPAWN_GAP_METRES = [38, 38, 40, 44, 48, 54];
const MAXIMUM_EXIT_SHARE = 0.35;
const EMERGENCY_DECELERATION = 8;

function idmAcceleration(profile: Profile, speed: number, desiredSpeed: number, gap: number, closingSpeed: number): number {
  const free = 1 - Math.pow(speed / Math.max(desiredSpeed, 0.1), 4);
  const desiredGap = MINIMUM_GAP_METRES + Math.max(0, speed * TIME_HEADWAY_SECONDS + (speed * closingSpeed) / (2 * Math.sqrt(profile.maxAcceleration * profile.comfortableBraking)));
  const interaction = Math.pow(desiredGap / Math.max(gap, 0.05), 2);
  return profile.maxAcceleration * (free - interaction);
}

function smoothStep(value: number): number {
  const clamped = Math.max(0, Math.min(1, value));
  return clamped * clamped * (3 - 2 * clamped);
}

export class HighwayTraffic {
  vehicles: HighwayVehicle[] = [];
  time = 0;
  exitShare = 0;
  private nextId = 10_000_000;
  private connections: HighwayConnection[] = [];
  private sectionStart: Record<Carriageway, number> = { 0: -SECTION_MARGIN_METRES, 1: -SECTION_MARGIN_METRES };
  private sectionEnd: Record<Carriageway, number> = { 0: SECTION_MARGIN_METRES, 1: SECTION_MARGIN_METRES };
  private lanes: LaneEntry[][][] = [[], []];
  private obstacles: HighwayObstacle[] = [];
  private nextSpawnGap: number[][] = [[], []];
  private populated = false;
  private arrivals: HighwayArrival[] = [];

  constructor(private readonly random: RandomSource) {}

  configure(connections: HighwayConnection[]): void {
    this.connections = connections;
    let minX = -SECTION_MARGIN_METRES;
    let maxX = SECTION_MARGIN_METRES;
    for (const connection of connections) {
      const x = CARRIAGEWAY_DIRECTION[connection.carriageway] * connection.centreAlong;
      minX = Math.min(minX, x - SECTION_MARGIN_METRES / 2);
      maxX = Math.max(maxX, x + SECTION_MARGIN_METRES / 2);
    }
    this.sectionStart = { 0: minX, 1: -maxX };
    this.sectionEnd = { 0: maxX, 1: -minX };
    for (const vehicle of this.vehicles) {
      if (vehicle.exitKey && !connections.some((connection) => connection.key === vehicle.exitKey)) vehicle.exitKey = null;
    }
    if (!this.populated) this.populate();
  }

  reset(): void {
    this.vehicles = [];
    this.arrivals = [];
    this.obstacles = [];
    this.time = 0;
    this.populated = false;
  }

  section(carriageway: Carriageway): { start: number; end: number } {
    return { start: this.sectionStart[carriageway], end: this.sectionEnd[carriageway] };
  }

  setObstacles(obstacles: HighwayObstacle[]): void {
    this.obstacles = obstacles;
  }

  takeArrivals(): HighwayArrival[] {
    const arrivals = this.arrivals;
    this.arrivals = [];
    return arrivals;
  }

  capturePreviousPoses(): void {
    for (const vehicle of this.vehicles) {
      vehicle.previousX = vehicle.x;
      vehicle.previousZ = vehicle.z;
      vehicle.previousHeadingX = vehicle.headingX;
      vehicle.previousHeadingZ = vehicle.headingZ;
    }
  }

  private populate(): void {
    this.populated = true;
    for (const carriageway of CARRIAGEWAYS) {
      for (let lane = 0; lane < HIGHWAY_LANES; lane++) {
        let along = this.sectionEnd[carriageway] - 10;
        while (along > this.sectionStart[carriageway] + 10) {
          const vehicle = this.createVehicle(carriageway, lane, along);
          this.vehicles.push(vehicle);
          along -= vehicle.length + this.randomGap(lane) * 1.15;
        }
        this.nextSpawnGap[carriageway][lane] = this.randomGap(lane);
      }
    }
    for (const vehicle of this.vehicles) {
      this.place(vehicle);
      this.settlePrevious(vehicle);
    }
  }

  private randomGap(lane: number): number {
    return BASE_SPAWN_GAP_METRES - Math.log(1 - this.random() * 0.98) * MEAN_EXTRA_SPAWN_GAP_METRES[lane];
  }

  private chooseKind(lane: number): VehicleKind {
    const weights = lane < LOWEST_TRUCK_LANE ? KIND_WEIGHTS.filter(([kind]) => kind !== "truck") : KIND_WEIGHTS.map(([kind, weight]) => [kind, kind === "truck" ? weight * (lane === HIGHWAY_LANES - 1 ? 2.2 : 1) : weight] as [VehicleKind, number]);
    let roll = this.random() * weights.reduce((total, [, weight]) => total + weight, 0);
    for (const [kind, weight] of weights) {
      if (roll < weight) return kind;
      roll -= weight;
    }
    return "sedan";
  }

  private desiredSpeedFor(kind: VehicleKind, lane: number): number {
    if (kind === "truck") return 22 + this.random() * 2;
    if (kind === "van") return 24 + this.random() * 4;
    const laneBonus = (HIGHWAY_LANES - 1 - lane) * 0.8;
    return HIGHWAY_SPEED_LIMIT - 3 + this.random() * 5 + laneBonus;
  }

  private createVehicle(carriageway: Carriageway, lane: number, along: number): HighwayVehicle {
    const kind = this.chooseKind(lane);
    const dimensions = VEHICLE_DIMENSIONS[kind];
    const desiredSpeed = this.desiredSpeedFor(kind, lane);
    const vehicle: HighwayVehicle = {
      id: this.nextId++,
      kind,
      length: dimensions.length,
      width: dimensions.width,
      colourSeed: this.random(),
      state: "driving",
      carriageway,
      lane,
      targetLane: null,
      laneChangeProgress: 0,
      along,
      speed: desiredSpeed * 0.92,
      desiredSpeed,
      acceleration: 0,
      exitKey: null,
      exitAlong: Infinity,
      consideredExitKey: null,
      nextDecisionTime: this.time + this.random() * DECISION_INTERVAL_SECONDS,
      braking: false,
      indicator: 0,
      opacity: 1,
      x: 0,
      z: 0,
      headingX: 1,
      headingZ: 0,
      previousX: 0,
      previousZ: 0,
      previousHeadingX: 1,
      previousHeadingZ: 0,
    };
    return vehicle;
  }

  private considerExit(vehicle: HighwayVehicle): void {
    if (vehicle.exitKey || vehicle.kind === "truck") return;
    const ahead = this.connections.find((connection) => {
      if (connection.carriageway !== vehicle.carriageway) return false;
      const distance = connection.centreAlong + rampProfile(connection).divergeStart - vehicle.along;
      return distance > EXIT_DECISION_NEAREST_METRES && distance < EXIT_PLANNING_METRES;
    });
    if (!ahead || vehicle.consideredExitKey === ahead.key) return;
    vehicle.consideredExitKey = ahead.key;
    if (this.random() >= Math.min(MAXIMUM_EXIT_SHARE, this.exitShare)) return;
    vehicle.exitKey = ahead.key;
    vehicle.exitAlong = ahead.centreAlong + rampProfile(ahead).divergeStart;
  }

  adoptMergedVehicle(source: { id: number; kind: VehicleKind; length: number; width: number; colourSeed: number; speed: number; x: number; z: number; headingX: number; headingZ: number; previousX: number; previousZ: number; previousHeadingX: number; previousHeadingZ: number }, carriageway: Carriageway, along: number): void {
    const desiredSpeed = this.desiredSpeedFor(source.kind, HIGHWAY_LANES - 1);
    this.vehicles.push({
      id: source.id,
      kind: source.kind,
      length: source.length,
      width: source.width,
      colourSeed: source.colourSeed,
      state: "driving",
      carriageway,
      lane: HIGHWAY_LANES - 1,
      targetLane: null,
      laneChangeProgress: 0,
      along,
      speed: source.speed,
      desiredSpeed,
      acceleration: 0,
      exitKey: null,
      exitAlong: Infinity,
      consideredExitKey: null,
      nextDecisionTime: this.time + 3,
      braking: false,
      indicator: 0,
      opacity: 1,
      x: source.x,
      z: source.z,
      headingX: source.headingX,
      headingZ: source.headingZ,
      previousX: source.previousX,
      previousZ: source.previousZ,
      previousHeadingX: source.previousHeadingX,
      previousHeadingZ: source.previousHeadingZ,
    });
  }

  step(dt: number, exitAccepted: (vehicle: HighwayVehicle, connectionKey: string, overshoot: number) => boolean): void {
    this.time += dt;
    this.rebuildLanes();
    for (const vehicle of this.vehicles) this.decideLaneChange(vehicle);
    this.rebuildLanes();
    for (const vehicle of this.vehicles) vehicle.acceleration = this.accelerationOf(vehicle);
    const leaving = new Set<HighwayVehicle>();
    for (const vehicle of this.vehicles) {
      vehicle.speed = Math.max(0, vehicle.speed + vehicle.acceleration * dt);
      vehicle.along += vehicle.speed * dt;
      vehicle.braking = vehicle.acceleration < -0.6;
      if (vehicle.targetLane !== null) {
        vehicle.laneChangeProgress += dt / LANE_CHANGE_SECONDS;
        if (vehicle.laneChangeProgress >= 1) {
          vehicle.lane = vehicle.targetLane;
          vehicle.targetLane = null;
          vehicle.laneChangeProgress = 0;
        }
      }
      vehicle.indicator = vehicle.targetLane !== null ? (vehicle.targetLane < vehicle.lane ? -1 : 1) : 0;
      if (vehicle.exitKey && vehicle.lane === HIGHWAY_LANES - 1 && vehicle.targetLane === null && vehicle.exitAlong - vehicle.along < 160) vehicle.indicator = 1;
      if (vehicle.exitKey && vehicle.along >= vehicle.exitAlong) {
        const overshoot = vehicle.along - vehicle.exitAlong;
        const inPosition = vehicle.lane === HIGHWAY_LANES - 1 && vehicle.targetLane === null;
        if (inPosition && exitAccepted(vehicle, vehicle.exitKey, overshoot)) {
          leaving.add(vehicle);
          continue;
        }
        vehicle.exitKey = null;
        vehicle.exitAlong = Infinity;
      }
      if (vehicle.along > this.sectionEnd[vehicle.carriageway]) leaving.add(vehicle);
    }
    if (leaving.size > 0) this.vehicles = this.vehicles.filter((vehicle) => !leaving.has(vehicle));
    this.spawn();
    for (const vehicle of this.vehicles) this.place(vehicle);
  }

  private rebuildLanes(): void {
    for (const carriageway of CARRIAGEWAYS) {
      const lanes: LaneEntry[][] = [];
      for (let lane = 0; lane < HIGHWAY_LANES; lane++) lanes.push([]);
      this.lanes[carriageway] = lanes;
    }
    for (const vehicle of this.vehicles) {
      const lanes = this.lanes[vehicle.carriageway];
      const entry: LaneEntry = { along: vehicle.along, speed: vehicle.speed, length: vehicle.length, vehicle };
      lanes[vehicle.lane].push(entry);
      if (vehicle.targetLane !== null) lanes[vehicle.targetLane].push({ ...entry });
    }
    for (const obstacle of this.obstacles) {
      const lane = this.lanes[obstacle.carriageway][obstacle.lane];
      if (lane) lane.push({ along: obstacle.along, speed: obstacle.speed, length: obstacle.length, vehicle: null });
    }
    for (const carriageway of CARRIAGEWAYS) for (const lane of this.lanes[carriageway]) lane.sort((first, second) => first.along - second.along);
  }

  private leaderIn(carriageway: Carriageway, lane: number, along: number, self: HighwayVehicle | null): LaneEntry | null {
    const entries = this.lanes[carriageway][lane];
    if (!entries) return null;
    let low = 0;
    let high = entries.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (entries[middle].along <= along) low = middle + 1;
      else high = middle;
    }
    for (let index = low - 1; index >= 0 && entries[index].along === along; index--) {
      if (entries[index].vehicle !== self && self !== null && entries[index].vehicle !== null && entries[index].vehicle!.id < self.id) return entries[index];
    }
    for (let index = low; index < entries.length; index++) if (entries[index].vehicle !== self) return entries[index];
    return null;
  }

  private followerIn(carriageway: Carriageway, lane: number, along: number, self: HighwayVehicle): LaneEntry | null {
    const entries = this.lanes[carriageway][lane];
    if (!entries) return null;
    let low = 0;
    let high = entries.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (entries[middle].along < along) low = middle + 1;
      else high = middle;
    }
    for (let index = low - 1; index >= 0; index--) if (entries[index].vehicle !== self) return entries[index];
    return null;
  }

  private desiredSpeedNow(vehicle: HighwayVehicle): number {
    if (vehicle.exitKey && vehicle.exitAlong - vehicle.along < EXIT_SLOWING_METRES) return Math.min(vehicle.desiredSpeed, EXIT_APPROACH_SPEED);
    return vehicle.desiredSpeed;
  }

  private accelerationBehind(vehicle: HighwayVehicle, lane: number): number {
    const profile = PROFILES[vehicle.kind];
    const leader = this.leaderIn(vehicle.carriageway, lane, vehicle.along, vehicle);
    const desired = this.desiredSpeedNow(vehicle);
    if (!leader) return idmAcceleration(profile, vehicle.speed, desired, Infinity, 0);
    const gap = leader.along - leader.length / 2 - (vehicle.along + vehicle.length / 2);
    return idmAcceleration(profile, vehicle.speed, desired, gap, vehicle.speed - leader.speed);
  }

  private accelerationOf(vehicle: HighwayVehicle): number {
    let acceleration = this.accelerationBehind(vehicle, vehicle.lane);
    if (vehicle.targetLane !== null) acceleration = Math.min(acceleration, this.accelerationBehind(vehicle, vehicle.targetLane));
    if (vehicle.exitKey && vehicle.lane !== HIGHWAY_LANES - 1 && vehicle.targetLane === null && vehicle.exitAlong - vehicle.along < 150 + (HIGHWAY_LANES - 1 - vehicle.lane) * 110) {
      acceleration = Math.min(acceleration, -0.8);
    }
    return Math.max(-EMERGENCY_DECELERATION, acceleration);
  }

  private followerAccelerationIf(follower: LaneEntry, leaderAlong: number, leaderLength: number, leaderSpeed: number): number {
    const vehicle = follower.vehicle;
    if (!vehicle) return 0;
    const gap = leaderAlong - leaderLength / 2 - (follower.along + follower.length / 2);
    return idmAcceleration(PROFILES[vehicle.kind], vehicle.speed, this.desiredSpeedNow(vehicle), gap, vehicle.speed - leaderSpeed);
  }

  private laneIsSafe(vehicle: HighwayVehicle, lane: number): boolean {
    const leader = this.leaderIn(vehicle.carriageway, lane, vehicle.along, vehicle);
    if (leader) {
      const closingSpeed = Math.max(0, vehicle.speed - leader.speed);
      const neededGap = MINIMUM_GAP_METRES + vehicle.speed * 0.5 + (closingSpeed * closingSpeed) / (2 * SAFE_FOLLOWER_DECELERATION);
      if (leader.along - leader.length / 2 - (vehicle.along + vehicle.length / 2) < neededGap) return false;
    }
    const follower = this.followerIn(vehicle.carriageway, lane, vehicle.along, vehicle);
    if (!follower) return true;
    const gap = vehicle.along - vehicle.length / 2 - (follower.along + follower.length / 2);
    if (gap < MINIMUM_GAP_METRES + follower.speed * 0.6) return false;
    if (!follower.vehicle) return false;
    return this.followerAccelerationIf(follower, vehicle.along, vehicle.length, vehicle.speed) > -SAFE_FOLLOWER_DECELERATION;
  }

  private nearEntryMerge(vehicle: HighwayVehicle): boolean {
    for (const connection of this.connections) {
      if (connection.carriageway !== vehicle.carriageway) continue;
      const profile = rampProfile(connection);
      const mergeStart = connection.centreAlong + profile.curveEnd;
      const mergeEnd = connection.centreAlong + profile.mergeEnd;
      if (vehicle.along > mergeStart - 250 && vehicle.along < mergeEnd) return true;
    }
    return false;
  }

  private decideLaneChange(vehicle: HighwayVehicle): void {
    if (vehicle.targetLane !== null || this.time < vehicle.nextDecisionTime) return;
    vehicle.nextDecisionTime = this.time + DECISION_INTERVAL_SECONDS;
    this.considerExit(vehicle);
    if (vehicle.along > this.sectionEnd[vehicle.carriageway] - 150 || vehicle.along < this.sectionStart[vehicle.carriageway] + 50) return;
    const lane = vehicle.lane;
    const right = lane + 1 < HIGHWAY_LANES ? lane + 1 : null;
    const left = lane - 1 >= 0 && !(vehicle.kind === "truck" && lane - 1 < LOWEST_TRUCK_LANE) ? lane - 1 : null;
    if (vehicle.exitKey && vehicle.exitAlong - vehicle.along < EXIT_PLANNING_METRES) {
      if (right !== null && this.laneIsSafe(vehicle, right)) this.startLaneChange(vehicle, right);
      return;
    }
    const current = this.accelerationBehind(vehicle, lane);
    const courtesy = lane === HIGHWAY_LANES - 1 && this.nearEntryMerge(vehicle) ? MERGE_COURTESY_BIAS : 0;
    if (left !== null) {
      const gain = this.accelerationBehind(vehicle, left) - current;
      if (gain + courtesy > OVERTAKE_THRESHOLD && this.laneIsSafe(vehicle, left)) {
        this.startLaneChange(vehicle, left);
        return;
      }
    }
    if (right !== null && !(right === HIGHWAY_LANES - 1 && this.nearEntryMerge(vehicle))) {
      const gain = this.accelerationBehind(vehicle, right) - current;
      if (gain + KEEP_RIGHT_BIAS > 0 && vehicle.speed > 8 && this.laneIsSafe(vehicle, right)) this.startLaneChange(vehicle, right);
    }
  }

  private startLaneChange(vehicle: HighwayVehicle, lane: number): void {
    vehicle.targetLane = lane;
    vehicle.laneChangeProgress = 0;
    this.lanes[vehicle.carriageway][lane].push({ along: vehicle.along, speed: vehicle.speed, length: vehicle.length, vehicle });
    this.lanes[vehicle.carriageway][lane].sort((first, second) => first.along - second.along);
  }

  canMerge(carriageway: Carriageway, along: number, speed: number, length: number): boolean {
    const lane = HIGHWAY_LANES - 1;
    const leader = this.leaderIn(carriageway, lane, along, null);
    if (leader && leader.along - leader.length / 2 - (along + length / 2) < Math.max(6, speed * 0.7)) return false;
    const entries = this.lanes[carriageway][lane] ?? [];
    for (let index = entries.length - 1; index >= 0; index--) {
      const entry = entries[index];
      if (entry.along >= along) continue;
      const gap = along - length / 2 - (entry.along + entry.length / 2);
      return gap > 6 + entry.speed * 0.9 + Math.max(0, entry.speed - speed) * 2.2;
    }
    return true;
  }

  leaderAhead(carriageway: Carriageway, along: number): { along: number; speed: number; length: number } | null {
    const leader = this.leaderIn(carriageway, HIGHWAY_LANES - 1, along, null);
    return leader ? { along: leader.along, speed: leader.speed, length: leader.length } : null;
  }

  private spawn(): void {
    for (const carriageway of CARRIAGEWAYS) {
      const start = this.sectionStart[carriageway];
      for (let lane = 0; lane < HIGHWAY_LANES; lane++) {
        const entries = this.lanes[carriageway][lane];
        const last = entries.find((entry) => entry.vehicle !== null && entry.vehicle.along >= start - 20);
        const clearance = last ? last.along - last.length / 2 - start : Infinity;
        if (clearance < this.nextSpawnGap[carriageway][lane]) continue;
        const vehicle = this.createVehicle(carriageway, lane, start);
        if (last) vehicle.speed = Math.min(vehicle.speed, last.speed + 1);
        this.place(vehicle);
        this.settlePrevious(vehicle);
        this.vehicles.push(vehicle);
        this.nextSpawnGap[carriageway][lane] = this.randomGap(lane) + vehicle.length;
      }
    }
  }

  private place(vehicle: HighwayVehicle): void {
    const fromLateral = highwayLaneLateral(vehicle.lane);
    const toLateral = vehicle.targetLane !== null ? highwayLaneLateral(vehicle.targetLane) : fromLateral;
    const progress = vehicle.laneChangeProgress;
    const lateral = fromLateral + (toLateral - fromLateral) * smoothStep(progress);
    const lateralSlope = vehicle.targetLane !== null ? ((toLateral - fromLateral) * 6 * progress * (1 - progress)) / (LANE_CHANGE_SECONDS * Math.max(vehicle.speed, 3)) : 0;
    const point = highwayPoint(vehicle.carriageway, vehicle.along, lateral);
    const direction = CARRIAGEWAY_DIRECTION[vehicle.carriageway];
    const norm = Math.hypot(1, lateralSlope);
    vehicle.x = point.x;
    vehicle.z = point.z;
    vehicle.headingX = direction / norm;
    vehicle.headingZ = (direction * lateralSlope) / norm;
  }

  private settlePrevious(vehicle: HighwayVehicle): void {
    vehicle.previousX = vehicle.x;
    vehicle.previousZ = vehicle.z;
    vehicle.previousHeadingX = vehicle.headingX;
    vehicle.previousHeadingZ = vehicle.headingZ;
  }
}
