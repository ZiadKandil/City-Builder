import { GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED } from "../calendar";
import { PARKING_BAY_LENGTH_METRES, VEHICLE_DIMENSIONS } from "../units";
import type { Direction } from "../roads/roadTypes";
import { tunnelVisibilityAt, type UnderpassIndex } from "../roads/underpass";
import { underpassVisibility } from "../roads/structures";
import type { RandomSource } from "../random";
import { linkElevationAt, ZEBRA_COURTESY_AFTER_VEHICLE_WAIT_SECONDS, type CrossingZone, type LaneGraph, type LaneLink } from "./laneGraph";
import type { LinkLocator } from "./linkLocator";
import { rightOf, type PathSample } from "./pathGeometry";
import { planRoute } from "./routing";
import type { SignalAspect } from "./signals";

export type VehicleKind = "sedan" | "suv" | "van" | "truck" | "bus" | "school-bus" | "ambulance" | "fire-truck" | "police-car";
export type ServiceVehicleKind = "school-bus" | "ambulance" | "fire-truck" | "police-car";
export type ResponderVehicleKind = "ambulance" | "fire-truck" | "police-car";

export interface ResponderDispatch {
  incidentId: number;
  kind: ResponderVehicleKind;
  station: ServicePlace;
  scene: ServicePlace;
  sceneSeconds: number;
}
export type ServiceRole = "home" | "school" | "hospital" | "business";
export type ErrandKind = "delivery" | "drop-off";
export type VehicleState = "driving" | "appearing" | "vanishing" | "parking" | "parked" | "leaving" | "merged";
type DestinationMode = "wander" | "park" | "leave" | "bus-stop" | "service-stop";

export type TripRole = "home" | "work" | "visit";

export interface TripPlace {
  buildingId: number;
  role: TripRole;
  weight: number;
  eveningVenue: boolean;
  bayIds: number[];
  entranceX: number;
  entranceZ: number;
}

export interface ServicePlace {
  buildingId: number;
  role: ServiceRole;
  weight: number;
  entranceX: number;
  entranceZ: number;
  freight?: boolean;
}

export interface TripPlan {
  places: TripPlace[];
  fleetTarget: number;
  busCount: number;
  servicePlaces: ServicePlace[];
  schoolBusCount: number;
  ambulanceCount: number;
  errandCount: number;
  staffCars: number;
  busDepots?: TransitHub[];
  metroStations?: TransitHub[];
}

export interface TransitHub {
  x: number;
  z: number;
  reachMetres: number;
  ridersPerDay: number;
}

export interface ServiceStop {
  linkId: number;
  along: number;
  x: number;
  z: number;
  entranceX: number;
  entranceZ: number;
  role: ServiceRole;
  dwellSeconds: number;
  incidentId?: number;
}

const ROUNDABOUT_CIRCULATION: Direction[] = [1, 8, 4, 2];

function ringStepsBetween(from: Direction, to: Direction): number {
  return (ROUNDABOUT_CIRCULATION.indexOf(to) - ROUNDABOUT_CIRCULATION.indexOf(from) + 4) % 4;
}

export interface BusStop {
  linkId: number;
  along: number;
  x: number;
  z: number;
  pullIn: number;
  shelterX?: number;
  shelterZ?: number;
  shelterRotationY?: number;
}

export interface WalkRequest {
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
}

interface Trip {
  place: TripPlace;
  circlingAttempts: number;
}

interface Destination {
  mode: DestinationMode;
  linkId: number;
  along: number;
  bayId: number | null;
}

export interface Vehicle {
  id: number;
  kind: VehicleKind;
  length: number;
  width: number;
  colourSeed: number;
  state: VehicleState;
  linkId: number;
  distance: number;
  speed: number;
  acceleration: number;
  lateral: number;
  lateralVelocity: number;
  laneChangeFromLinkId: number | null;
  route: number[];
  destination: Destination | null;
  committedLinkId: number | null;
  bayId: number | null;
  parkedUntil: number;
  stoppedSeconds: number;
  trip: Trip | null;
  parkedFor: TripPlace | null;
  previousRole: TripRole | null;
  commuter: boolean;
  busStopIndex: number;
  serviceStops: ServiceStop[];
  serviceStopIndex: number;
  emergency: boolean;
  errand: ErrandKind | null;
  dwellUntil: number;
  busBayLateral: number;
  opacity: number;
  braking: boolean;
  indicator: -1 | 0 | 1 | 2;
  x: number;
  z: number;
  headingX: number;
  headingZ: number;
  previousX: number;
  previousZ: number;
  previousHeadingX: number;
  previousHeadingZ: number;
  elevation: number;
  previousElevation: number;
}

export interface CrossingState {
  pedestriansOn: number;
  pedestriansWaiting: number;
  vehicleCommitted: boolean;
  vehicleInside: boolean;
  soonestVehicleSeconds: number;
  longestVehicleWaitSeconds: number;
  railClosed?: boolean;
}

export interface NearbyPedestrian {
  x: number;
  z: number;
  headingX: number;
  headingZ: number;
  speed: number;
  state: string;
  onAsphalt: boolean;
}

export interface TrafficEnvironment {
  graph: LaneGraph;
  locator: LinkLocator;
  time: number;
  crossingStates: CrossingState[];
  signalAspectFor(link: LaneLink): SignalAspect | null;
  pedestriansNear(x: number, z: number, radius: number, elevation?: number): NearbyPedestrian[];
  walkSignalOn(crossing: CrossingZone): boolean;
  mergeAllowed(carriageway: 0 | 1, along: number, speed: number, length: number): boolean;
  highwayLeaderAhead(carriageway: 0 | 1, along: number): { along: number; speed: number; length: number } | null;
}

export interface HighwayHandover {
  id: number;
  kind: VehicleKind;
  length: number;
  width: number;
  colourSeed: number;
  speed: number;
  x: number;
  z: number;
  headingX: number;
  headingZ: number;
  previousX: number;
  previousZ: number;
  previousHeadingX: number;
  previousHeadingZ: number;
}

interface OccupancyEntry {
  vehicle: Vehicle;
  distance: number;
}

interface ApproachRecord {
  vehicleId: number;
  secondsToStop: number;
  distanceToStop: number;
  speed: number;
  ready: boolean;
  waitedSeconds: number;
  heldOnlyByJunction: boolean;
}

interface Profile {
  maxAcceleration: number;
  comfortableBraking: number;
  speedFactor: number;
}

const PROFILES: Record<VehicleKind, Profile> = {
  sedan: { maxAcceleration: 1.7, comfortableBraking: 2.3, speedFactor: 1 },
  suv: { maxAcceleration: 1.6, comfortableBraking: 2.3, speedFactor: 1 },
  van: { maxAcceleration: 1.3, comfortableBraking: 2.1, speedFactor: 0.95 },
  truck: { maxAcceleration: 0.9, comfortableBraking: 1.9, speedFactor: 0.85 },
  bus: { maxAcceleration: 0.9, comfortableBraking: 1.8, speedFactor: 0.85 },
  "school-bus": { maxAcceleration: 0.9, comfortableBraking: 1.8, speedFactor: 0.85 },
  ambulance: { maxAcceleration: 1.7, comfortableBraking: 2.4, speedFactor: 1.05 },
  "fire-truck": { maxAcceleration: 1.2, comfortableBraking: 2.2, speedFactor: 1.05 },
  "police-car": { maxAcceleration: 2.0, comfortableBraking: 2.6, speedFactor: 1.12 },
};

const SERVICE_KINDS: readonly VehicleKind[] = ["school-bus", "ambulance", "fire-truck", "police-car"];
const RESPONDER_STATION_DWELL_SECONDS = 2;
const ZIPPER_MERGE_AFTER_STOPPED_SECONDS = 8;
const ZIPPER_MERGE_FOLLOWER_SPEED = 2;
const ZIPPER_MERGE_GAP_METRES = 2.5;
const SCHOOL_BUS_HOME_STOPS = 2;
const SCHOOL_CATCHMENT_METRES = 120;
const SCHOOL_BUS_HOME_DWELL_SECONDS = 10;
const SCHOOL_BUS_SCHOOL_DWELL_SECONDS = 20;
const AMBULANCE_PATIENT_DWELL_SECONDS = 25;
const AMBULANCE_HOSPITAL_DWELL_SECONDS = 12;
const SERVICE_STOP_SEARCH_METRES = 48;
const SERVICE_STOP_CROSSING_CLEARANCE_METRES = 8;
const SERVICE_SPAWN_BACKOFF_METRES = 14;
const SERVICE_MINIMUM_APPROACH_METRES = 6;
const ERRAND_DAY_START_HOUR = 6.5;
const ERRAND_DAY_END_HOUR = 20;
const ERRANDS_AT_NIGHT_SHARE = 0.25;
const ERRAND_SPAWNS_PER_CALL = 2;
const DELIVERY_DWELL_SECONDS = 22;
const DROP_OFF_DWELL_SECONDS = 8;
const ERRAND_DWELL_SPREAD = 0.5;
const FREIGHT_TRUCK_SHARE = 0.55;
const SHOP_DELIVERY_SHARE = 0.35;
const SECOND_DELIVERY_STOP_SHARE = 0.35;
const ERRAND_SPAWN_DISTANCE_METRES = 60;

export function isServiceVehicle(kind: VehicleKind): boolean {
  return SERVICE_KINDS.includes(kind);
}

function onServiceRoute(vehicle: Vehicle): boolean {
  return vehicle.serviceStops.length > 0;
}

export function errandsBusyAt(minuteOfDay: number): boolean {
  const hour = minuteOfDay / 60;
  return hour >= ERRAND_DAY_START_HOUR && hour < ERRAND_DAY_END_HOUR;
}

export function schoolBusesRunAt(minuteOfDay: number): boolean {
  const hour = minuteOfDay / 60;
  return (hour >= 6.5 && hour < 10) || (hour >= 14 && hour < 17.5);
}

const MINIMUM_GAP_METRES = 2;
const TIME_HEADWAY_SECONDS = 1.2;
const LOOKAHEAD_METRES = 80;
const EMERGENCY_DECELERATION = 8;
const HARD_BRAKING = 4;
const CORNER_BRAKING = 1.6;
const PRIORITY_GAP_SECONDS = 2.5;
const LANE_CHANGE_LATERAL_SPEED = 1.2;
const PARKING_LATERAL_SPEED = 0.9;
const STOP_LINE_CLEARANCE = 0.4;
const SIBLING_SHARED_METRES = 9;
const MERGE_AWARENESS_METRES = 30;
const STALE_COMMITMENT_SECONDS = 10;
const QUEUED_BEHIND_COMMITMENT_METRES = 4;
const PEDESTRIAN_STOP_CLEARANCE = 0.3;
const EXIT_SPACE_MARGIN_METRES = 2.5;
const LANE_CHANGE_GIVE_UP_METRES = 7;
const CROSSING_WAIT_REPORT_METRES = 5;
const KEEP_CLEAR_MARGIN_METRES = 1;
const KEEP_CLEAR_QUEUE_SPEED = 4;
const SPAWN_CROSSING_CLEARANCE_METRES = 4;
const STOPPED_FOR_PEDESTRIANS_SPEED = 0.8;
const LARGE_VEHICLE_LENGTH_METRES = 6;
const BEND_SWEEPING_LENGTH_METRES = 9;
const BEND_APPROACH_METRES = 25;
const BEND_LOOKAHEAD_METRES = 30;
const BEND_WAIT_SETBACK_METRES = 5;
const BEND_ENTRY_CLEARANCE_METRES = 4;
const BEND_STANDING_CLEARANCE_METRES = 2;
const PEDESTRIAN_PREDICTION_SECONDS = 2.5;
const ASSERTIVE_AFTER_WAITING_SECONDS = 20;
const ASSERTIVE_IGNORES_SLOWER_THAN = 3.5;
const COURTESY_AFTER_WAITING_SECONDS = 10;
const STALLED_COMMITMENT_SECONDS = 1.5;
const COURTESY_WAIT_MARGIN_SECONDS = 3;
const MAXIMUM_MANOEUVRE_YAW = 0.3;
const DRIVING_METRES_PER_VEHICLE = 110;
const FREE_FLOWING_EXIT_SPEED = 5;
const PEDESTRIAN_PASS_CLEARANCE = 1.25;
const PEDESTRIAN_PASSING_SPEED = 3;
const REPLAN_AFTER_STOPPED_SECONDS = 40;
const CREEPING_SPEED = 2;
const LOT_ENTRY_FADE_PER_SECOND = 4;
const LOT_TURN_IN_SPEED = 2.5;
const LOT_GATE_REACH_METRES = 1.5;

function isLotGate(graph: LaneGraph, destination: Destination): boolean {
  return destination.mode === "park" && destination.bayId !== null && graph.bays[destination.bayId]?.lotBuildingId !== undefined;
}
const GIVE_UP_AFTER_STOPPED_SECONDS = 150;
const KIND_WEIGHTS: Array<[VehicleKind, number]> = [["sedan", 0.55], ["suv", 0.25], ["van", 0.12], ["truck", 0.08]];
const ALL_KINDS: readonly VehicleKind[] = ["sedan", "suv", "van", "truck"];
const PARKABLE_KINDS: readonly VehicleKind[] = ["sedan", "suv", "van"];
const HIGHWAY_LEAVING_SHARE = 0.12;
const FADE_IN_DEFICIT_WITH_HIGHWAY = 0.25;
const CIRCLING_ATTEMPTS_BEFORE_GIVING_UP = 3;
const BUS_DWELL_SECONDS = 12;
const BUS_BAY_REJOIN_CLEARANCE_METRES = 24;
const BUS_BAY_OUT_OF_LANE_TOLERANCE_METRES = 0.4;
const NEAREST_BAYS_TO_CIRCLE_PAST = 40;
const RESIDENT_FLEET_CAP = 320;
const STAFF_ARRIVAL_START_HOUR = 6.5;
const STAFF_ALL_ARRIVED_HOUR = 9;
const STAFF_LEAVING_START_HOUR = 16.5;
const STAFF_ALL_LEFT_HOUR = 19;

export function staffPresenceShare(minuteOfDay: number): number {
  const hour = minuteOfDay / 60;
  if (hour < STAFF_ARRIVAL_START_HOUR || hour >= STAFF_ALL_LEFT_HOUR) return 0;
  if (hour < STAFF_ALL_ARRIVED_HOUR) return (hour - STAFF_ARRIVAL_START_HOUR) / (STAFF_ALL_ARRIVED_HOUR - STAFF_ARRIVAL_START_HOUR);
  if (hour < STAFF_LEAVING_START_HOUR) return 1;
  return 1 - (hour - STAFF_LEAVING_START_HOUR) / (STAFF_ALL_LEFT_HOUR - STAFF_LEAVING_START_HOUR);
}
const ROLE_WEIGHTS_BY_PERIOD: Record<"night" | "morning" | "day" | "evening", Record<TripRole, number>> = {
  night: { home: 0.85, work: 0.05, visit: 0.1 },
  morning: { home: 0.2, work: 0.65, visit: 0.15 },
  day: { home: 0.3, work: 0.2, visit: 0.5 },
  evening: { home: 0.5, work: 0.05, visit: 0.45 },
};

export function periodOfDay(minuteOfDay: number): "night" | "morning" | "day" | "evening" {
  const hour = minuteOfDay / 60;
  if (hour >= 6 && hour < 10) return "morning";
  if (hour >= 10 && hour < 17) return "day";
  if (hour >= 17 && hour < 22) return "evening";
  return "night";
}

export function carriagewayAlongOf(link: LaneLink, distance: number): number {
  const info = link.highway!;
  return info.alongStart + (distance / Math.max(link.path.length, 0.1)) * (info.alongEnd - info.alongStart);
}

function isBend(link: LaneLink): boolean {
  return link.junction === null && link.highway === null && link.turn !== "straight";
}

interface BendUse {
  sweepersOn: Set<number>;
  sweepersApproaching: Set<number>;
  othersOn: Set<number>;
}

function sharesStartWithSiblings(link: LaneLink): boolean {
  return link.junction !== null || link.highway?.role === "exit-curve";
}

function idmAcceleration(profile: Profile, speed: number, desiredSpeed: number, gap: number, closingSpeed: number): number {
  const free = 1 - Math.pow(speed / Math.max(desiredSpeed, 0.1), 4);
  const desiredGap = MINIMUM_GAP_METRES + Math.max(0, speed * TIME_HEADWAY_SECONDS + (speed * closingSpeed) / (2 * Math.sqrt(profile.maxAcceleration * profile.comfortableBraking)));
  const interaction = Math.pow(desiredGap / Math.max(gap, 0.05), 2);
  return profile.maxAcceleration * (free - interaction);
}

type ParkingBay = LaneGraph["bays"][number];

const BAY_LOOKUP_CELL_METRES = 4;
const SAME_BAY_METRES = 0.5;

function bayLookupKey(x: number, z: number): string {
  return `${Math.floor(x / BAY_LOOKUP_CELL_METRES)},${Math.floor(z / BAY_LOOKUP_CELL_METRES)}`;
}

function bayLookup(bays: ParkingBay[]): Map<string, ParkingBay[]> {
  const cells = new Map<string, ParkingBay[]>();
  for (const bay of bays) {
    const key = bayLookupKey(bay.x, bay.z);
    const cell = cells.get(key);
    if (cell) cell.push(bay);
    else cells.set(key, [bay]);
  }
  return cells;
}

function freeBayUnder(cells: Map<string, ParkingBay[]>, position: { x: number; z: number }, taken: Map<number, number>): ParkingBay | undefined {
  let best: ParkingBay | undefined;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      for (const bay of cells.get(bayLookupKey(position.x + dx * BAY_LOOKUP_CELL_METRES, position.z + dz * BAY_LOOKUP_CELL_METRES)) ?? []) {
        if (taken.has(bay.id) || Math.hypot(bay.x - position.x, bay.z - position.z) >= SAME_BAY_METRES) continue;
        if (!best || bay.id < best.id) best = bay;
      }
    }
  }
  return best;
}

export class VehicleSystem {
  vehicles: Vehicle[] = [];
  fleetTarget = 0;
  arrivalsByHighway = false;
  warmingUp = false;
  tripPlan: TripPlan | null = null;
  busStops: BusStop[] = [];
  minuteOfDay = 8 * 60;
  circlingVehicles = 0;
  private walkRequests: WalkRequest[] = [];
  private pendingDispatches: ResponderDispatch[] = [];
  private responderArrivals: number[] = [];
  private now = 0;
  private mergedOut: Vehicle[] = [];
  private nextId = 1;
  private occupancy = new Map<number, OccupancyEntry[]>();
  private junctionOccupants = new Map<string, Map<number, number>>();
  private approaches = new Map<number, ApproachRecord[]>();
  private nextApproaches = new Map<number, ApproachRecord[]>();
  private bayOccupant = new Map<number, number>();
  private nextCrossingReports: CrossingState[] = [];
  private readonly sample: PathSample = { x: 0, z: 0, headingX: 1, headingZ: 0 };

  constructor(private readonly random: RandomSource) {}

  get crossingReports(): CrossingState[] {
    return this.nextCrossingReports;
  }

  occupantOfBay(bayId: number): Vehicle | undefined {
    const vehicleId = this.bayOccupant.get(bayId);
    return vehicleId === undefined ? undefined : this.vehicleById.get(vehicleId) ?? this.vehicles.find((vehicle) => vehicle.id === vehicleId);
  }

  isBayTaken(bayId: number): boolean {
    return this.bayOccupant.has(bayId);
  }

  reattachLotBays(graph: LaneGraph, firstLotBayId: number): void {
    for (const bayId of [...this.bayOccupant.keys()]) if (bayId >= firstLotBayId) this.bayOccupant.delete(bayId);
    const lotBays = bayLookup(graph.bays.filter((candidate) => candidate.id >= firstLotBayId));
    for (const vehicle of this.vehicles) {
      if (vehicle.state === "parked" && vehicle.bayId !== null && vehicle.bayId >= firstLotBayId) {
        const bay = freeBayUnder(lotBays, vehicle, this.bayOccupant);
        if (bay) {
          vehicle.bayId = bay.id;
          this.bayOccupant.set(bay.id, vehicle.id);
        } else {
          vehicle.bayId = null;
          vehicle.state = "vanishing";
          vehicle.opacity = 0;
        }
        continue;
      }
      if (vehicle.state === "parking" && vehicle.bayId !== null && vehicle.bayId >= firstLotBayId) {
        vehicle.bayId = null;
        vehicle.state = "driving";
        vehicle.opacity = 1;
        this.chooseDestination(vehicle, graph);
        continue;
      }
      if (vehicle.destination?.mode === "park" && vehicle.destination.bayId !== null && vehicle.destination.bayId >= firstLotBayId) {
        vehicle.destination = null;
        this.chooseDestination(vehicle, graph);
      }
    }
  }

  setTripPlan(plan: TripPlan | null, graph: LaneGraph): void {
    this.tripPlan = plan;
    this.setFleetTarget(graph);
  }

  takeWalkRequests(): WalkRequest[] {
    const requests = this.walkRequests;
    this.walkRequests = [];
    return requests;
  }

  carCount(): number {
    let count = 0;
    for (const vehicle of this.vehicles) if (vehicle.kind !== "bus" && !isServiceVehicle(vehicle.kind) && vehicle.errand === null) count++;
    return count;
  }

  setFleetTarget(graph: LaneGraph): void {
    if (this.tripPlan) {
      this.refreshPlannedFleetTarget();
      return;
    }
    const driving = Math.round(graph.totalLaneLength / DRIVING_METRES_PER_VEHICLE);
    const parked = Math.round(graph.bays.length * 0.55);
    this.fleetTarget = Math.min(320, driving + parked);
  }

  private refreshPlannedFleetTarget(): void {
    if (!this.tripPlan) return;
    this.fleetTarget = Math.min(RESIDENT_FLEET_CAP, this.tripPlan.fleetTarget) + Math.round(this.tripPlan.staffCars * staffPresenceShare(this.minuteOfDay));
  }

  private staffWanted(): number {
    return Math.round((this.tripPlan?.staffCars ?? 0) * staffPresenceShare(this.minuteOfDay));
  }

  private commuterCount(): number {
    let count = 0;
    for (const vehicle of this.vehicles) if (vehicle.commuter) count++;
    return count;
  }

  finishAppearing(): void {
    for (const vehicle of this.vehicles) {
      if (vehicle.state !== "appearing") continue;
      vehicle.state = "driving";
      vehicle.opacity = 1;
    }
  }

  capturePreviousPoses(): void {
    for (const vehicle of this.vehicles) {
      vehicle.previousX = vehicle.x;
      vehicle.previousZ = vehicle.z;
      vehicle.previousHeadingX = vehicle.headingX;
      vehicle.previousHeadingZ = vehicle.headingZ;
      vehicle.previousElevation = vehicle.elevation;
    }
  }

  step(environment: TrafficEnvironment, dt: number): void {
    const graph = environment.graph;
    this.now = environment.time;
    this.rebuildOccupancy();
    this.rebuildBendUse(graph);
    this.departureSpotsThisStep.clear();
    this.approaches = this.nextApproaches;
    this.nextApproaches = new Map();
    this.nextCrossingReports = graph.crossings.map(() => ({ pedestriansOn: 0, pedestriansWaiting: 0, vehicleCommitted: false, vehicleInside: false, soonestVehicleSeconds: Infinity, longestVehicleWaitSeconds: 0 }));
    for (const vehicle of this.vehicles) {
      if (vehicle.state === "parked") this.updateParked(vehicle, environment);
      else this.updateMoving(vehicle, environment, dt);
    }
    this.circlingVehicles = 0;
    for (const vehicle of this.vehicles) {
      if (vehicle.state === "vanishing" && vehicle.opacity <= 0) this.releaseCommitment(vehicle);
      if (vehicle.state === "merged") this.mergedOut.push(vehicle);
      if (vehicle.trip && vehicle.trip.circlingAttempts > 0 && vehicle.destination?.mode === "wander") this.circlingVehicles++;
    }
    this.vehicles = this.vehicles.filter((vehicle) => !(vehicle.state === "vanishing" && vehicle.opacity <= 0) && vehicle.state !== "merged");
    for (const vehicle of this.vehicles) {
      this.place(vehicle, graph);
      if (this.underpasses.tunnelColumns.size > 0 && vehicle.state !== "vanishing" && vehicle.state !== "parked") vehicle.opacity = Math.min(vehicle.opacity, tunnelVisibilityAt(this.underpasses, vehicle.x, vehicle.z));
      if (vehicle.elevation < 0) vehicle.opacity = Math.min(vehicle.opacity, underpassVisibility(vehicle.elevation));
    }
  }

  private readonly vehicleById = new Map<number, Vehicle>();
  private readonly departureSpotsThisStep = new Set<string>();
  underpasses: UnderpassIndex = { bridgeColumns: new Set(), tunnelColumns: new Set() };
  private bendUse = new Map<string, BendUse>();

  private rebuildBendUse(graph: LaneGraph): void {
    this.bendUse.clear();
    const use = (tileKey: string) => {
      let entry = this.bendUse.get(tileKey);
      if (!entry) {
        entry = { sweepersOn: new Set(), sweepersApproaching: new Set(), othersOn: new Set() };
        this.bendUse.set(tileKey, entry);
      }
      return entry;
    };
    for (const vehicle of this.vehicles) {
      if (vehicle.state === "parked") continue;
      const link = graph.links[vehicle.linkId];
      if (!link) continue;
      const sweeping = vehicle.length > BEND_SWEEPING_LENGTH_METRES;
      const onTiles = new Set<string>();
      if (isBend(link)) onTiles.add(link.tileKey);
      if (vehicle.distance < vehicle.length / 2) for (const previousId of link.previous) if (isBend(graph.links[previousId])) onTiles.add(graph.links[previousId].tileKey);
      const nextId = vehicle.route[0] ?? link.next[0];
      const next = nextId !== undefined ? graph.links[nextId] : undefined;
      const frontToNext = link.path.length - vehicle.distance - vehicle.length / 2;
      const committedReach = vehicle.speed < STOPPED_FOR_PEDESTRIANS_SPEED ? BEND_STANDING_CLEARANCE_METRES : BEND_ENTRY_CLEARANCE_METRES + (vehicle.speed * vehicle.speed) / (2 * HARD_BRAKING);
      if (!sweeping && next && isBend(next) && frontToNext < committedReach) onTiles.add(next.tileKey);
      for (const tileKey of onTiles) (sweeping ? use(tileKey).sweepersOn : use(tileKey).othersOn).add(vehicle.id);
      if (!sweeping || vehicle.dwellUntil > 0) continue;
      if (next && isBend(next) && link.path.length - vehicle.distance < BEND_APPROACH_METRES + vehicle.length / 2) use(next.tileKey).sweepersApproaching.add(vehicle.id);
    }
  }

  private bendOccupiedFor(vehicle: Vehicle, link: LaneLink): boolean {
    const entry = this.bendUse.get(link.tileKey);
    if (!entry) return false;
    const anyoneElse = (ids: Set<number>) => ids.size > (ids.has(vehicle.id) ? 1 : 0);
    if (vehicle.length > BEND_SWEEPING_LENGTH_METRES) return anyoneElse(entry.othersOn) || anyoneElse(entry.sweepersOn);
    return anyoneElse(entry.sweepersOn) || anyoneElse(entry.sweepersApproaching);
  }

  private rebuildOccupancy(): void {
    this.occupancy.clear();
    this.vehicleById.clear();
    for (const vehicle of this.vehicles) this.vehicleById.set(vehicle.id, vehicle);
    const add = (linkId: number, vehicle: Vehicle, distance: number) => {
      const bucket = this.occupancy.get(linkId);
      if (bucket) bucket.push({ vehicle, distance });
      else this.occupancy.set(linkId, [{ vehicle, distance }]);
    };
    for (const vehicle of this.vehicles) {
      if (vehicle.state === "parked" || this.waitingInBusBay(vehicle)) continue;
      add(vehicle.linkId, vehicle, vehicle.distance);
      if (vehicle.laneChangeFromLinkId !== null) add(vehicle.laneChangeFromLinkId, vehicle, vehicle.distance);
    }
    for (const bucket of this.occupancy.values()) bucket.sort((first, second) => first.distance - second.distance);
  }

  private waitingInBusBay(vehicle: Vehicle): boolean {
    return vehicle.busBayLateral !== 0 && vehicle.dwellUntil > 0 && Math.abs(vehicle.lateral) >= Math.abs(vehicle.busBayLateral) - BUS_BAY_OUT_OF_LANE_TOLERANCE_METRES;
  }

  private profileOf(vehicle: Vehicle): Profile {
    return PROFILES[vehicle.kind];
  }

  private updateParked(vehicle: Vehicle, environment: TrafficEnvironment): void {
    if (environment.time < vehicle.parkedUntil || vehicle.bayId === null) return;
    const bay = environment.graph.bays[vehicle.bayId];
    if (!bay) return;
    if (this.fleetTarget < this.carCount() - 3) {
      vehicle.state = "vanishing";
      if (bay.lotBuildingId !== undefined) vehicle.opacity = 0;
      this.bayOccupant.delete(vehicle.bayId);
      vehicle.bayId = null;
      vehicle.linkId = bay.linkId;
      vehicle.distance = bay.alongLink;
      vehicle.lateral = bay.sideOffset;
      return;
    }
    const occupants = this.occupancy.get(bay.linkId) ?? [];
    const clear = occupants.every((entry) => entry.distance > bay.alongLink + vehicle.length + 3 || entry.distance < bay.alongLink - 22);
    const behind = environment.graph.links[bay.linkId].previous.every((previousId) => {
      const previousOccupants = this.occupancy.get(previousId) ?? [];
      const previousLength = environment.graph.links[previousId].path.length;
      return previousOccupants.every((entry) => previousLength - entry.distance + bay.alongLink > 22 || entry.vehicle.speed < 0.3);
    });
    const bayLinkLength = environment.graph.links[bay.linkId].path.length;
    const ahead = environment.graph.links[bay.linkId].next.every((nextId) => (this.occupancy.get(nextId) ?? []).every((entry) => bayLinkLength + entry.distance > bay.alongLink + vehicle.length + 3));
    const departureSpot = `${bay.linkId}:${Math.round(bay.alongLink)}`;
    if (!clear || !behind || !ahead || this.departureSpotsThisStep.has(departureSpot)) {
      vehicle.parkedUntil = environment.time + 1.5;
      return;
    }
    this.departureSpotsThisStep.add(departureSpot);
    this.bayOccupant.delete(vehicle.bayId);
    vehicle.bayId = null;
    vehicle.state = "leaving";
    if (bay.lotBuildingId !== undefined) vehicle.opacity = 0;
    vehicle.linkId = bay.linkId;
    vehicle.distance = bay.alongLink;
    vehicle.lateral = bay.sideOffset;
    vehicle.speed = 0;
    vehicle.destination = null;
    vehicle.previousRole = vehicle.parkedFor?.role ?? null;
    vehicle.parkedFor = null;
    vehicle.trip = null;
    this.chooseDestination(vehicle, environment.graph);
  }

  private updateMoving(vehicle: Vehicle, environment: TrafficEnvironment, dt: number): void {
    const graph = environment.graph;
    const profile = this.profileOf(vehicle);
    if (vehicle.state === "appearing") {
      vehicle.opacity = Math.min(1, vehicle.opacity + dt);
      if (vehicle.opacity >= 1) vehicle.state = "driving";
    } else if (vehicle.opacity < 1 && vehicle.state !== "vanishing" && vehicle.state !== "parking") {
      vehicle.opacity = Math.min(1, vehicle.opacity + dt * LOT_ENTRY_FADE_PER_SECOND);
    }
    if (vehicle.state === "vanishing") {
      vehicle.opacity = Math.max(0, vehicle.opacity - dt * 1.2);
      vehicle.speed = Math.max(0, vehicle.speed - 3 * dt);
      vehicle.braking = true;
      return;
    }
    if (vehicle.state === "parking") {
      this.updateParkingManoeuvre(vehicle, graph, dt);
      return;
    }
    if (vehicle.dwellUntil > 0) {
      vehicle.speed = 0;
      vehicle.acceleration = 0;
      vehicle.braking = true;
      vehicle.indicator = onServiceRoute(vehicle) ? 2 : 1;
      vehicle.stoppedSeconds = 0;
      if (vehicle.busBayLateral !== 0) this.pullIntoBusBay(vehicle, dt);
      if (environment.time < vehicle.dwellUntil) return;
      if (vehicle.busBayLateral !== 0) {
        if (!this.busBayExitClear(vehicle, graph)) return;
        vehicle.busBayLateral = 0;
        vehicle.state = "leaving";
      }
      vehicle.dwellUntil = 0;
      vehicle.indicator = -1;
      if (onServiceRoute(vehicle)) {
        vehicle.serviceStopIndex++;
        if (vehicle.serviceStopIndex >= vehicle.serviceStops.length && vehicle.errand === null) {
          vehicle.state = "vanishing";
          return;
        }
        this.chooseDestination(vehicle, graph);
        return;
      }
      vehicle.busStopIndex = (vehicle.busStopIndex + 1) % Math.max(1, this.busStops.length);
      if (this.buses().length > (this.tripPlan?.busCount ?? 0) || this.busStops.length < 2) {
        vehicle.state = "vanishing";
        return;
      }
      this.chooseDestination(vehicle, graph);
    }
    if (!vehicle.destination || vehicle.route.length === 0 && vehicle.linkId !== vehicle.destination.linkId) this.chooseDestination(vehicle, graph);
    if (vehicle.state === "leaving") {
      const outward = Math.sign(vehicle.lateral) || 1;
      vehicle.lateral = Math.abs(vehicle.lateral) <= PARKING_LATERAL_SPEED * dt ? 0 : vehicle.lateral - outward * PARKING_LATERAL_SPEED * dt;
      vehicle.lateralVelocity = -outward * PARKING_LATERAL_SPEED;
      vehicle.indicator = outward > 0 ? -1 : 1;
      if (vehicle.lateral === 0) {
        vehicle.state = "driving";
        vehicle.lateralVelocity = 0;
      }
      if (Math.abs(vehicle.lateral) > 1.2) {
        vehicle.speed = 0;
        vehicle.braking = false;
        return;
      }
    }
    this.tryLaneChange(vehicle, graph);
    const acceleration = this.decideAcceleration(vehicle, environment, profile);
    vehicle.acceleration = acceleration;
    vehicle.braking = acceleration < -0.35 || (vehicle.speed < 0.3 && acceleration < 0.05);
    vehicle.speed = Math.max(0, vehicle.speed + acceleration * dt);
    if (vehicle.speed < 0.1) vehicle.stoppedSeconds += dt;
    else vehicle.stoppedSeconds = 0;
    this.advance(vehicle, graph, vehicle.speed * dt);
    if (vehicle.lateral !== 0 && vehicle.state === "driving") {
      const step = LANE_CHANGE_LATERAL_SPEED * dt;
      const before = vehicle.lateral;
      vehicle.lateral = Math.abs(vehicle.lateral) <= step ? 0 : vehicle.lateral - Math.sign(vehicle.lateral) * step;
      vehicle.lateralVelocity = (vehicle.lateral - before) / dt;
      if (Math.abs(vehicle.lateral) < 1.6) vehicle.laneChangeFromLinkId = null;
    } else if (vehicle.state === "driving") {
      vehicle.lateralVelocity = 0;
      vehicle.laneChangeFromLinkId = null;
    }
    this.checkArrival(vehicle, graph);
    this.releaseStalledRoundaboutCommitment(vehicle, graph);
    if (vehicle.stoppedSeconds > GIVE_UP_AFTER_STOPPED_SECONDS) {
      this.releaseCommitment(vehicle);
      vehicle.state = "vanishing";
    } else if (vehicle.stoppedSeconds > REPLAN_AFTER_STOPPED_SECONDS && Math.round(vehicle.stoppedSeconds * 10) % 150 === 0) {
      this.chooseDestination(vehicle, graph);
    }
  }

  private pullIntoBusBay(vehicle: Vehicle, dt: number): void {
    const target = vehicle.busBayLateral;
    const step = PARKING_LATERAL_SPEED * dt;
    const before = vehicle.lateral;
    vehicle.lateral = Math.abs(target - vehicle.lateral) <= step ? target : vehicle.lateral + Math.sign(target - vehicle.lateral) * step;
    vehicle.lateralVelocity = (vehicle.lateral - before) / dt;
    if (vehicle.lateral !== target) vehicle.indicator = target > 0 ? 1 : -1;
  }

  private busBayExitClear(vehicle: Vehicle, graph: LaneGraph): boolean {
    const link = graph.links[vehicle.linkId];
    if (!link) return true;
    const departureSpot = `${link.id}:${Math.round(vehicle.distance)}`;
    if (this.departureSpotsThisStep.has(departureSpot)) return false;
    const clearOnLink = (this.occupancy.get(link.id) ?? []).every((entry) => entry.vehicle === vehicle || entry.distance > vehicle.distance + vehicle.length + 3 || entry.distance < vehicle.distance - BUS_BAY_REJOIN_CLEARANCE_METRES);
    const clearBehind = link.previous.every((previousId) => {
      const previousLength = graph.links[previousId].path.length;
      return (this.occupancy.get(previousId) ?? []).every((entry) => previousLength - entry.distance + vehicle.distance > BUS_BAY_REJOIN_CLEARANCE_METRES || entry.vehicle.speed < 0.3);
    });
    if (!clearOnLink || !clearBehind) return false;
    this.departureSpotsThisStep.add(departureSpot);
    return true;
  }

  private updateParkingManoeuvre(vehicle: Vehicle, graph: LaneGraph, dt: number): void {
    const bay = vehicle.bayId !== null ? graph.bays[vehicle.bayId] : undefined;
    vehicle.speed = 0;
    vehicle.indicator = 1;
    vehicle.braking = true;
    if (!bay) {
      vehicle.state = "driving";
      return;
    }
    const kerbward = Math.sign(bay.sideOffset) || 1;
    vehicle.lateral = kerbward > 0 ? Math.min(bay.sideOffset, vehicle.lateral + PARKING_LATERAL_SPEED * dt) : Math.max(bay.sideOffset, vehicle.lateral - PARKING_LATERAL_SPEED * dt);
    vehicle.lateralVelocity = bay.lotBuildingId === undefined ? kerbward * PARKING_LATERAL_SPEED : 0;
    vehicle.indicator = kerbward > 0 ? 1 : -1;
    vehicle.distance += (bay.alongLink - vehicle.distance) * Math.min(1, dt * 2);
    if (bay.lotBuildingId !== undefined) vehicle.opacity = Math.max(0, vehicle.opacity - dt * LOT_ENTRY_FADE_PER_SECOND);
    const enteredLot = bay.lotBuildingId === undefined || vehicle.opacity <= 0;
    if (Math.abs(vehicle.lateral - bay.sideOffset) <= 0.001 && enteredLot) {
      if (bay.lotBuildingId !== undefined) vehicle.opacity = bay.hiddenInside ? 0 : 1;
      vehicle.state = "parked";
      vehicle.lateralVelocity = 0;
      vehicle.indicator = 0;
      vehicle.braking = false;
      vehicle.parkedFor = vehicle.trip?.place ?? null;
      vehicle.parkedUntil = vehicle.parkedFor ? this.now + this.stayingSeconds(vehicle.parkedFor) : this.randomParkingDuration();
      if (vehicle.parkedFor) this.walkRequests.push({ fromX: bay.x, fromZ: bay.z, toX: vehicle.parkedFor.entranceX, toZ: vehicle.parkedFor.entranceZ });
      vehicle.trip = null;
      this.releaseCommitment(vehicle);
    }
  }

  private parkedUntilBase = 0;

  private randomParkingDuration(): number {
    return this.parkedUntilBase + 25 + this.random() * 140;
  }

  private minutesUntil(targetMinuteOfDay: number, minuteOfDay: number): number {
    const difference = targetMinuteOfDay - minuteOfDay;
    return difference > 0 ? difference : difference + 24 * 60;
  }

  stayingSeconds(place: TripPlace, minuteOfDay = this.minuteOfDay): number {
    const period = periodOfDay(minuteOfDay);
    let minutes: number;
    if (place.role === "home") minutes = period === "evening" || period === "night" ? this.minutesUntil(7 * 60 + this.random() * 90, minuteOfDay) : 360 + this.random() * 300;
    else if (place.role === "work") minutes = period === "morning" ? this.minutesUntil(16 * 60 + 30 + this.random() * 90, minuteOfDay) : 240 + this.random() * 240;
    else minutes = place.eveningVenue && period === "evening" ? 210 + this.random() * 150 : 180 + this.random() * 200;
    return Math.min(minutes, 16 * 60) / GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED;
  }

  buses(): Vehicle[] {
    return this.vehicles.filter((vehicle) => vehicle.kind === "bus" && vehicle.state !== "vanishing");
  }

  private checkArrival(vehicle: Vehicle, graph: LaneGraph): void {
    const destination = vehicle.destination;
    if (!destination || vehicle.linkId !== destination.linkId) return;
    if (destination.mode === "park") {
      const lotGate = isLotGate(graph, destination);
      const arrived = lotGate ? Math.abs(vehicle.distance - destination.along) < LOT_GATE_REACH_METRES && vehicle.speed < LOT_TURN_IN_SPEED + 0.5 : Math.abs(vehicle.distance - destination.along) < 0.8 && vehicle.speed < 0.6;
      if (arrived && vehicle.lateral === 0) {
        vehicle.state = "parking";
        vehicle.bayId = destination.bayId;
        vehicle.destination = null;
        vehicle.route = [];
      } else if (vehicle.distance > destination.along + 1.5) {
        if (destination.bayId !== null) this.bayOccupant.delete(destination.bayId);
        vehicle.destination = null;
        this.chooseDestination(vehicle, graph);
      }
      return;
    }
    if (destination.mode === "service-stop") {
      if (Math.abs(vehicle.distance - destination.along) < 1.2 && vehicle.speed < 0.6) {
        const stop = vehicle.serviceStops[vehicle.serviceStopIndex];
        vehicle.dwellUntil = this.now + (stop?.dwellSeconds ?? BUS_DWELL_SECONDS);
        vehicle.destination = null;
        vehicle.route = [];
        if (stop?.incidentId !== undefined) {
          this.responderArrivals.push(stop.incidentId);
          vehicle.emergency = false;
        }
        if (stop) this.serviceWalk(vehicle, stop);
      } else if (vehicle.distance > destination.along + 1.5) {
        vehicle.destination = null;
        this.chooseDestination(vehicle, graph);
      }
      return;
    }
    if (destination.mode === "bus-stop") {
      if (Math.abs(vehicle.distance - destination.along) < 1.2 && vehicle.speed < 0.6) {
        vehicle.dwellUntil = this.now + BUS_DWELL_SECONDS;
        vehicle.busBayLateral = this.busStops.find((stop) => stop.linkId === destination.linkId && Math.abs(stop.along - destination.along) < 0.5)?.pullIn ?? 0;
        vehicle.destination = null;
        vehicle.route = [];
        this.walkRequests.push({ fromX: vehicle.x, fromZ: vehicle.z, toX: NaN, toZ: NaN });
      } else if (vehicle.distance > destination.along + 1.5) {
        vehicle.destination = null;
        this.chooseDestination(vehicle, graph);
      }
      return;
    }
    if (vehicle.distance >= destination.along) {
      if (destination.mode === "leave") {
        vehicle.state = "vanishing";
        return;
      }
      vehicle.destination = null;
      this.chooseDestination(vehicle, graph);
    }
  }

  private releaseStalledRoundaboutCommitment(vehicle: Vehicle, graph: LaneGraph): void {
    if (vehicle.committedLinkId === null || vehicle.committedLinkId === vehicle.linkId) return;
    if (!graph.links[vehicle.committedLinkId]?.junction?.roundabout) return;
    if (vehicle.stoppedSeconds > STALLED_COMMITMENT_SECONDS) this.releaseCommitment(vehicle);
  }

  private releaseCommitment(vehicle: Vehicle): void {
    if (vehicle.committedLinkId === null) return;
    for (const occupants of this.junctionOccupants.values()) occupants.delete(vehicle.id);
    vehicle.committedLinkId = null;
  }

  private advance(vehicle: Vehicle, graph: LaneGraph, travel: number): void {
    vehicle.distance += travel;
    for (let guard = 0; guard < 8; guard++) {
      const link = graph.links[vehicle.linkId];
      if (vehicle.distance <= link.path.length) return;
      let nextId: number | undefined;
      while (vehicle.route.length > 0 && nextId === undefined) {
        const candidate = vehicle.route[0];
        if (link.next.includes(candidate)) nextId = candidate;
        vehicle.route.shift();
        if (nextId === undefined) vehicle.route = [];
      }
      if (nextId === undefined) {
        if (link.next.length === 0 && link.highway?.role === "merge") {
          vehicle.state = "merged";
          return;
        }
        if (link.next.length === 0) {
          vehicle.distance = link.path.length;
          vehicle.speed = 0;
          return;
        }
        nextId = vehicle.committedLinkId !== null && link.next.includes(vehicle.committedLinkId) ? vehicle.committedLinkId : link.next[0];
        vehicle.destination = null;
      }
      if (vehicle.committedLinkId === vehicle.linkId) this.releaseCommitment(vehicle);
      vehicle.distance -= link.path.length;
      vehicle.linkId = nextId;
      vehicle.laneChangeFromLinkId = null;
      const entered = graph.links[nextId];
      if (entered.junction && vehicle.committedLinkId !== nextId) this.commit(vehicle, entered);
    }
  }

  private commit(vehicle: Vehicle, link: LaneLink): void {
    if (!link.junction) return;
    this.releaseCommitment(vehicle);
    let occupants = this.junctionOccupants.get(link.junction.junctionKey);
    if (!occupants) {
      occupants = new Map();
      this.junctionOccupants.set(link.junction.junctionKey, occupants);
    }
    occupants.set(vehicle.id, link.id);
    vehicle.committedLinkId = link.id;
  }

  private tryLaneChange(vehicle: Vehicle, graph: LaneGraph): void {
    if (vehicle.route.length === 0 || vehicle.lateral !== 0 || vehicle.state !== "driving") return;
    const link = graph.links[vehicle.linkId];
    const target = vehicle.route[0];
    if (!link.laneNeighbours.includes(target)) return;
    const targetLink = graph.links[target];
    const mapped = (vehicle.distance / Math.max(link.path.length, 0.1)) * targetLink.path.length;
    const occupants = this.occupancy.get(target) ?? [];
    const zipping = vehicle.stoppedSeconds > ZIPPER_MERGE_AFTER_STOPPED_SECONDS;
    const followerRoom = (follower: Vehicle) =>
      zipping && follower.speed < ZIPPER_MERGE_FOLLOWER_SPEED ? ZIPPER_MERGE_GAP_METRES : 4 + Math.max(0, follower.speed - vehicle.speed) * 2 + follower.speed * 0.6;
    const safe = occupants.every((entry) => {
      if (entry.vehicle === vehicle) return true;
      const ahead = entry.distance - mapped;
      const bumper = (entry.vehicle.length + vehicle.length) / 2;
      if (ahead >= 0) return ahead - bumper > (zipping ? ZIPPER_MERGE_GAP_METRES : 3 + Math.max(0, vehicle.speed - entry.vehicle.speed) * 1.5);
      return -ahead - bumper > followerRoom(entry.vehicle);
    });
    const continuationId = vehicle.route[1] !== undefined && targetLink.next.includes(vehicle.route[1]) ? vehicle.route[1] : targetLink.next[0];
    const continuationLeader = continuationId === undefined ? undefined : (this.occupancy.get(continuationId) ?? []).find((entry) => entry.vehicle !== vehicle);
    const safeAhead = !continuationLeader || targetLink.path.length - mapped + continuationLeader.distance - (continuationLeader.vehicle.length + vehicle.length) / 2 > 3 + Math.max(0, vehicle.speed - continuationLeader.vehicle.speed) * 1.5;
    const safeBehind = targetLink.previous.every((previousId) => (this.occupancy.get(previousId) ?? []).every((entry) => {
      if (entry.vehicle === vehicle) return true;
      const behind = mapped + this.linkLength(previousId) - entry.distance;
      return behind - (entry.vehicle.length + vehicle.length) / 2 > followerRoom(entry.vehicle);
    }));
    const remaining = link.path.length - vehicle.distance;
    if (!safe || !safeAhead || !safeBehind) {
      if (remaining < LANE_CHANGE_GIVE_UP_METRES + (vehicle.speed * vehicle.speed) / 4) {
        vehicle.route = [];
        vehicle.destination = vehicle.destination && vehicle.destination.mode === "park" ? vehicle.destination : null;
        this.replanFrom(vehicle, graph, false);
      }
      return;
    }
    const here = link.path.sample(vehicle.distance, this.sample);
    const fromX = here.x;
    const fromZ = here.z;
    const there = targetLink.path.sample(mapped, this.sample);
    const right = rightOf({ x: there.headingX, z: there.headingZ });
    vehicle.lateral = (fromX - there.x) * right.x + (fromZ - there.z) * right.z;
    vehicle.laneChangeFromLinkId = vehicle.linkId;
    vehicle.linkId = target;
    vehicle.distance = mapped;
    vehicle.route.shift();
  }

  private decideAcceleration(vehicle: Vehicle, environment: TrafficEnvironment, profile: Profile): number {
    const graph = environment.graph;
    const currentLink = graph.links[vehicle.linkId];
    const halfLength = vehicle.length / 2;
    let desiredSpeed = currentLink.speedLimit * profile.speedFactor;
    let acceleration = Infinity;
    const obstacle = (centreDistanceToFront: number, obstacleSpeed: number) => {
      const gap = centreDistanceToFront - halfLength;
      acceleration = Math.min(acceleration, idmAcceleration(profile, vehicle.speed, desiredSpeed, gap, vehicle.speed - obstacleSpeed));
    };
    const stopAt = (centreDistanceToLine: number) => obstacle(centreDistanceToLine + MINIMUM_GAP_METRES - STOP_LINE_CLEARANCE, 0);
    vehicle.indicator = 0;
    let offset = -vehicle.distance;
    let routeIndex = -1;
    let link: LaneLink = currentLink;
    let junctionHandled = false;
    let previousLink: LaneLink | null = null;
    let laneChangeAlong = -1;
    while (offset < LOOKAHEAD_METRES) {
      const fromAlong = link === currentLink ? vehicle.distance : Math.max(0, laneChangeAlong);
      laneChangeAlong = -1;
      if (link !== currentLink) {
        const limit = link.speedLimit * profile.speedFactor;
        const distanceToLink = Math.max(0, offset - halfLength);
        desiredSpeed = Math.min(desiredSpeed, Math.sqrt(limit * limit + 2 * CORNER_BRAKING * distanceToLink));
        if (offset < 30 && link.turn !== "straight" && vehicle.indicator === 0) vehicle.indicator = link.turn === "right" ? 1 : -1;
      }
      this.considerLeaders(vehicle, link, offset, fromAlong, obstacle);
      if (previousLink) this.considerMerges(vehicle, link, previousLink, offset, obstacle);
      if (link.junction && !junctionHandled && vehicle.committedLinkId !== link.id) {
        junctionHandled = !link.junction.laneDrop;
        const exitLinkId = vehicle.route[routeIndex + 1] ?? link.next[0];
        this.handleJunction(vehicle, link, exitLinkId, vehicle.route[routeIndex + 2], offset, environment, profile, stopAt);
      } else if (link.junction && !link.junction.laneDrop) {
        junctionHandled = true;
        const queuedBehindSomeone = offset - halfLength > QUEUED_BEHIND_COMMITMENT_METRES;
        if (link !== currentLink && vehicle.committedLinkId === link.id && queuedBehindSomeone && vehicle.stoppedSeconds > STALE_COMMITMENT_SECONDS) this.releaseCommitment(vehicle);
      }
      this.considerCrossings(vehicle, link, offset, fromAlong, environment, stopAt);
      if (link !== currentLink && isBend(link) && offset < BEND_LOOKAHEAD_METRES) {
        const setback = vehicle.length > BEND_SWEEPING_LENGTH_METRES ? 0 : BEND_WAIT_SETBACK_METRES;
        if (offset - setback - halfLength > (vehicle.speed * vehicle.speed) / (2 * HARD_BRAKING) && this.bendOccupiedFor(vehicle, link)) stopAt(offset - setback);
      }
      if (link.highway?.role === "merge") this.handleMerge(vehicle, link, currentLink, offset, environment, profile, obstacle, stopAt);
      const destination = vehicle.destination;
      if (destination && (destination.mode === "park" || destination.mode === "bus-stop" || destination.mode === "service-stop") && destination.linkId === link.id && offset + destination.along > -1) {
        obstacle(offset + destination.along + halfLength + MINIMUM_GAP_METRES, isLotGate(graph, destination) ? LOT_TURN_IN_SPEED : 0);
        if (offset + destination.along < 25) vehicle.indicator = 1;
      }
      routeIndex++;
      const plannedId = vehicle.route[routeIndex];
      offset += link.path.length;
      if (plannedId === undefined && link.next.length === 0) {
        if (link.highway?.role !== "merge") stopAt(offset);
        break;
      }
      const nextId = plannedId ?? link.next[0];
      const nextLink = graph.links[nextId];
      if (!link.next.includes(nextId)) {
        if (!link.laneNeighbours.includes(nextId)) break;
        for (const continuingId of link.next) this.considerLeaders(vehicle, graph.links[continuingId], offset, 0, obstacle);
        if (link === currentLink) vehicle.indicator = nextLink.laneIndex < link.laneIndex ? -1 : 1;
        laneChangeAlong = (fromAlong / Math.max(link.path.length, 0.1)) * nextLink.path.length;
        offset += fromAlong - link.path.length - laneChangeAlong;
        if (link.junction) junctionHandled = false;
        previousLink = null;
        link = nextLink;
        continue;
      }
      previousLink = link;
      link = nextLink;
    }
    this.considerPedestrians(vehicle, environment, obstacle, (cap) => {
      desiredSpeed = Math.min(desiredSpeed, cap);
    });
    const free = idmAcceleration(profile, vehicle.speed, desiredSpeed, Infinity, 0);
    acceleration = Math.min(acceleration, free);
    if (vehicle.state === "leaving") vehicle.indicator = vehicle.lateral < 0 ? 1 : -1;
    return Math.max(-EMERGENCY_DECELERATION, acceleration);
  }

  private handleMerge(vehicle: Vehicle, mergeLink: LaneLink, currentLink: LaneLink, offset: number, environment: TrafficEnvironment, profile: Profile, obstacle: (distance: number, speed: number) => void, stopAt: (distance: number) => void): void {
    const info = mergeLink.highway!;
    const myAlong = currentLink.highway ? carriagewayAlongOf(currentLink, vehicle.distance) : info.alongStart - offset;
    const onMergeLink = mergeLink === currentLink;
    if (!onMergeLink && vehicle.committedLinkId !== mergeLink.id) {
      const allowed = environment.mergeAllowed(info.carriageway, myAlong, vehicle.speed, vehicle.length);
      const brakingDistance = (vehicle.speed * vehicle.speed) / (2 * profile.comfortableBraking);
      const distanceToGate = offset - vehicle.length / 2;
      if (!allowed) {
        if (distanceToGate > brakingDistance * 0.6 + 1) {
          stopAt(offset);
          vehicle.indicator = -1;
          return;
        }
      } else if (distanceToGate < brakingDistance + 8) {
        vehicle.committedLinkId = mergeLink.id;
      }
    }
    vehicle.indicator = -1;
    const leader = environment.highwayLeaderAhead(info.carriageway, myAlong);
    if (leader && (onMergeLink || leader.along > info.alongStart)) obstacle(leader.along - leader.length / 2 - myAlong, leader.speed);
  }

  private considerLeaders(vehicle: Vehicle, link: LaneLink, offset: number, fromAlong: number, obstacle: (distance: number, speed: number) => void): void {
    const occupants = this.occupancy.get(link.id);
    if (occupants) {
      for (const entry of occupants) {
        if (entry.vehicle === vehicle || entry.distance < fromAlong - 0.001) continue;
        if (entry.distance === fromAlong && entry.vehicle.id < vehicle.id) continue;
        obstacle(offset + entry.distance - entry.vehicle.length / 2, entry.vehicle.state === "parking" || entry.vehicle.state === "leaving" ? 0 : entry.vehicle.speed);
        break;
      }
    }
    if (link.turn === "u-turn" && !link.junction) this.considerTurningNeighbours(vehicle, link, offset, fromAlong, obstacle);
    if (!sharesStartWithSiblings(link)) return;
    for (const siblingId of this.siblingLinks.get(link.laneGroupKey) ?? []) {
      if (siblingId === link.id) continue;
      for (const entry of this.occupancy.get(siblingId) ?? []) {
        if (entry.vehicle === vehicle || entry.distance < fromAlong - 0.001) continue;
        const sharedAlong = link.siblingSharedAlong?.get(siblingId);
        if (sharedAlong === undefined ? entry.distance > SIBLING_SHARED_METRES + fromAlong : entry.distance - entry.vehicle.length / 2 > sharedAlong) break;
        if (entry.distance === fromAlong && entry.vehicle.id < vehicle.id) continue;
        obstacle(offset + entry.distance - entry.vehicle.length / 2, entry.vehicle.speed);
        break;
      }
    }
  }

  private considerMerges(vehicle: Vehicle, link: LaneLink, previousLink: LaneLink, offset: number, obstacle: (distance: number, speed: number) => void): void {
    if (link.previous.length < 2 || link.junction || previousLink.junction) return;
    const myDistanceToMerge = offset;
    const mergeAwarenessMetres = link.highway ? Math.max(MERGE_AWARENESS_METRES, ...link.previous.map((id) => this.linkLength(id))) : MERGE_AWARENESS_METRES;
    for (const otherId of link.previous) {
      if (otherId === previousLink.id) continue;
      const occupants = this.occupancy.get(otherId);
      if (!occupants) continue;
      const otherLength = this.linkLength(otherId);
      let nearestAhead: { vehicle: Vehicle; distanceToMerge: number } | null = null;
      for (let index = occupants.length - 1; index >= 0; index--) {
        const entry = occupants[index];
        if (entry.vehicle === vehicle) continue;
        const theirDistanceToMerge = otherLength - entry.distance;
        if (theirDistanceToMerge > mergeAwarenessMetres) break;
        const theyAreAhead = theirDistanceToMerge < myDistanceToMerge - 0.5 || (Math.abs(theirDistanceToMerge - myDistanceToMerge) <= 0.5 && entry.vehicle.id < vehicle.id);
        if (!theyAreAhead) break;
        nearestAhead = { vehicle: entry.vehicle, distanceToMerge: theirDistanceToMerge };
      }
      if (nearestAhead) obstacle(myDistanceToMerge - nearestAhead.distanceToMerge - nearestAhead.vehicle.length / 2, nearestAhead.vehicle.speed);
    }
  }

  private linkLengthLookup: ((id: number) => number) | null = null;
  private readonly siblingLinks = new Map<string, number[]>();
  private readonly deadEndTurnLinks = new Map<string, number[]>();

  private considerTurningNeighbours(vehicle: Vehicle, link: LaneLink, offset: number, fromAlong: number, obstacle: (distance: number, speed: number) => void): void {
    for (const otherId of this.deadEndTurnLinks.get(link.tileKey) ?? []) {
      if (otherId === link.id) continue;
      const otherLength = Math.max(this.linkLength(otherId), 0.1);
      for (const entry of this.occupancy.get(otherId) ?? []) {
        if (entry.vehicle === vehicle) continue;
        const equivalentAlong = (entry.distance / otherLength) * link.path.length;
        if (equivalentAlong < fromAlong - 0.001) continue;
        if (Math.abs(equivalentAlong - fromAlong) <= 0.001 && entry.vehicle.id < vehicle.id) continue;
        obstacle(offset + equivalentAlong - entry.vehicle.length / 2, entry.vehicle.speed);
        break;
      }
    }
  }

  private linkLength(id: number): number {
    return this.linkLengthLookup ? this.linkLengthLookup(id) : 0;
  }

  private handleJunction(vehicle: Vehicle, link: LaneLink, exitLinkId: number | undefined, linkAfterExitId: number | undefined, offset: number, environment: TrafficEnvironment, profile: Profile, stopAt: (distance: number) => void): void {
    const movement = link.junction!;
    const centreToStop = offset + movement.stopDistance - vehicle.length / 2;
    const waitingSpot = vehicle.committedLinkId === link.id ? null : this.crossingTooCloseToStopLine(vehicle, link, environment.graph);
    const beforeWaitingSpot = waitingSpot !== null && centreToStop > waitingSpot.centreToStopAtEntry - 0.5;
    const centreToWaitingSpot = beforeWaitingSpot ? centreToStop - Math.max(0, waitingSpot.centreToStopAtEntry) : centreToStop;
    const secondsToStop = centreToWaitingSpot / Math.max(vehicle.speed, 0.5);
    const records = this.nextApproaches.get(link.id);
    const record: ApproachRecord = { vehicleId: vehicle.id, secondsToStop, distanceToStop: centreToWaitingSpot, speed: vehicle.speed, ready: true, waitedSeconds: vehicle.stoppedSeconds, heldOnlyByJunction: false };
    if (records) records.push(record);
    else this.nextApproaches.set(link.id, [record]);
    if (centreToStop > 60) return;
    this.announceAdjacentApproach(vehicle, link, exitLinkId, centreToStop, environment.graph);
    const junctionClear = this.conflictingOccupantsCleared(vehicle, link, environment.graph);
    const roomToEnter = junctionClear && this.hasRoomToEnter(vehicle, link, exitLinkId, centreToStop, environment) && this.adjacentJunctionClear(vehicle, exitLinkId, linkAfterExitId, environment);
    const brakingDistance = (vehicle.speed * vehicle.speed) / (2 * profile.comfortableBraking);
    const stoppingMargin = vehicle.speed < CREEPING_SPEED ? 0 : 1;
    const courteous = vehicle.committedLinkId !== link.id && centreToWaitingSpot > brakingDistance + stoppingMargin && this.someoneWaitedTooLong(vehicle, link);
    record.ready = roomToEnter && !courteous;
    record.heldOnlyByJunction = !junctionClear && !courteous && vehicle.stoppedSeconds > COURTESY_AFTER_WAITING_SECONDS && this.hasRoomToEnter(vehicle, link, exitLinkId, centreToStop, environment);
    const permitted = record.ready && this.noPriorityTraffic(vehicle, link, environment);
    if (permitted) {
      if (centreToWaitingSpot <= Math.max(2.5, brakingDistance + 3)) this.commit(vehicle, link);
      return;
    }
    if (centreToStop < -1.5) {
      record.ready = true;
      this.commit(vehicle, link);
      return;
    }
    const canWaitBeforeCrossing = waitingSpot !== null && centreToStop - waitingSpot.centreToStopAtEntry > brakingDistance + 0.3;
    stopAt((canWaitBeforeCrossing ? centreToStop - waitingSpot.centreToStopAtEntry : centreToStop) + vehicle.length / 2);
  }

  private announceAdjacentApproach(vehicle: Vehicle, link: LaneLink, exitLinkId: number | undefined, centreToStop: number, graph: LaneGraph): void {
    if (exitLinkId === undefined || !graph.links[exitLinkId]?.junction) return;
    const distanceToStop = centreToStop + link.path.length;
    const record: ApproachRecord = { vehicleId: vehicle.id, secondsToStop: distanceToStop / Math.max(vehicle.speed, 0.5), distanceToStop, speed: Math.max(vehicle.speed, 1.1), ready: true, waitedSeconds: vehicle.stoppedSeconds, heldOnlyByJunction: false };
    const records = this.nextApproaches.get(exitLinkId);
    if (records) records.push(record);
    else this.nextApproaches.set(exitLinkId, [record]);
  }

  private adjacentJunctionClear(vehicle: Vehicle, exitLinkId: number | undefined, linkAfterExitId: number | undefined, environment: TrafficEnvironment): boolean {
    if (exitLinkId === undefined) return true;
    const exitLink = environment.graph.links[exitLinkId];
    if (!exitLink?.junction || vehicle.committedLinkId === exitLinkId) return true;
    const afterExit = linkAfterExitId !== undefined && exitLink.next.includes(linkAfterExitId) ? linkAfterExitId : exitLink.next[0];
    return this.conflictingOccupantsCleared(vehicle, exitLink, environment.graph) && this.hasRoomToEnter(vehicle, exitLink, afterExit, 0, environment) && this.noPriorityTraffic(vehicle, exitLink, environment);
  }

  private crossingTooCloseToStopLine(vehicle: Vehicle, junctionLink: LaneLink, graph: LaneGraph): { centreToStopAtEntry: number } | null {
    const approach = graph.links[vehicle.linkId];
    if (!approach || approach.junction || !approach.next.includes(junctionLink.id) || !junctionLink.junction) return null;
    const stopBeyondLinkEnd = Math.min(0, junctionLink.junction.stopDistance);
    for (const crossingOnLink of approach.crossings) {
      if (graph.crossings[crossingOnLink.crossingId]?.kind !== "zebra") continue;
      const roomAfterCrossing = approach.path.length - crossingOnLink.exit + stopBeyondLinkEnd;
      if (roomAfterCrossing >= vehicle.length + KEEP_CLEAR_MARGIN_METRES) continue;
      return { centreToStopAtEntry: approach.path.length - crossingOnLink.enter + junctionLink.junction.stopDistance };
    }
    return null;
  }

  private hasRoomToEnter(vehicle: Vehicle, link: LaneLink, exitLinkId: number | undefined, centreToStop: number, environment: TrafficEnvironment): boolean {
    const graph = environment.graph;
    const movement = link.junction!;
    const aspect = environment.signalAspectFor(link);
    if (aspect === "red") return false;
    if (aspect === "amber" && centreToStop > (vehicle.speed * vehicle.speed) / (2 * HARD_BRAKING) + 1) return false;
    const occupants = this.junctionOccupants.get(movement.junctionKey);
    if (exitLinkId === undefined) return true;
    const exitLink = graph.links[exitLinkId];
    let crossingToClear = 0;
    for (const crossingOnExit of exitLink.crossings) if (crossingOnExit.enter < vehicle.length + EXIT_SPACE_MARGIN_METRES) crossingToClear = Math.max(crossingToClear, crossingOnExit.exit + MINIMUM_GAP_METRES);
    if (this.freeSpaceAfterJunction(vehicle, exitLinkId, graph) < crossingToClear + vehicle.length + EXIT_SPACE_MARGIN_METRES) return false;
    for (const crossingOnExit of exitLink.crossings) {
      if (crossingOnExit.enter > vehicle.length + EXIT_SPACE_MARGIN_METRES) continue;
      const state = environment.crossingStates[crossingOnExit.crossingId];
      const crossing = graph.crossings[crossingOnExit.crossingId];
      if (centreToStop < 4) this.reportWaitAt(crossingOnExit.crossingId, vehicle);
      if (state && crossing && this.crossingBlocked(crossing, state)) return false;
    }
    if (occupants) {
      let sameExit = 0;
      for (const [occupantId, occupiedLink] of occupants) {
        if (occupantId !== vehicle.id && graph.links[occupiedLink].next.includes(exitLinkId)) sameExit += 7;
      }
      if (sameExit > 0 && this.freeSpaceAfterJunction(vehicle, exitLinkId, graph) < sameExit + vehicle.length + 2 * EXIT_SPACE_MARGIN_METRES) return false;
    }
    return true;
  }

  private conflictingOccupantsCleared(vehicle: Vehicle, link: LaneLink, graph: LaneGraph): boolean {
    const movement = link.junction!;
    const occupants = this.junctionOccupants.get(movement.junctionKey);
    if (!occupants) return true;
    for (const [occupantId, occupiedLink] of occupants) {
      if (occupantId === vehicle.id) continue;
      const occupant = this.vehicleById.get(occupantId);
      const eitherLarge = vehicle.length > LARGE_VEHICLE_LENGTH_METRES || (occupant !== undefined && occupant.length > LARGE_VEHICLE_LENGTH_METRES);
      if (!movement.conflicts.includes(occupiedLink) && !(eitherLarge && movement.largeVehicleConflicts.includes(occupiedLink))) continue;
      const clearedAlong = graph.links[occupiedLink].junction?.conflictClearedAlong.get(link.id);
      const occupantCleared = occupant !== undefined && clearedAlong !== undefined && occupant.linkId === occupiedLink && occupant.distance - occupant.length / 2 > clearedAlong + 0.5;
      if (!occupantCleared) return false;
    }
    return true;
  }

  private freeSpaceAfterJunction(vehicle: Vehicle, exitLinkId: number, graph: LaneGraph): number {
    let offset = 0;
    let linkId: number | undefined = exitLinkId;
    let routeIndex = vehicle.route.indexOf(exitLinkId);
    while (linkId !== undefined && offset < 40) {
      const exitOccupants = this.occupancy.get(linkId);
      if (exitOccupants && exitOccupants.length > 0) {
        const rear = exitOccupants[0];
        const space = offset + rear.distance - rear.vehicle.length / 2;
        if (rear.vehicle.speed > FREE_FLOWING_EXIT_SPEED) return Math.max(space, space + rear.vehicle.speed * 2);
        return space;
      }
      const link: LaneLink = graph.links[linkId];
      offset += link.path.length;
      if (link.junction) return offset;
      const nextId: number | undefined = routeIndex >= 0 ? vehicle.route[routeIndex + 1] : undefined;
      linkId = nextId !== undefined && link.next.includes(nextId) ? nextId : link.next.length === 1 ? link.next[0] : undefined;
      if (routeIndex >= 0) routeIndex++;
    }
    return offset;
  }

  private noPriorityTraffic(vehicle: Vehicle, link: LaneLink, environment: TrafficEnvironment): boolean {
    const graph = environment.graph;
    const clearDistance = link.path.length + vehicle.length;
    const acceleration = this.profileOf(vehicle).maxAcceleration;
    const secondsToClear = Math.min(clearDistance / Math.max(vehicle.speed, 0.1), (-vehicle.speed + Math.sqrt(vehicle.speed * vehicle.speed + 2 * acceleration * clearDistance)) / acceleration);
    const gapNeeded = PRIORITY_GAP_SECONDS + secondsToClear;
    for (const conflictId of link.junction!.conflicts) {
      const conflict = graph.links[conflictId];
      if (!this.hasPriority(conflict, link)) continue;
      if (environment.signalAspectFor(conflict) === "red") continue;
      for (const approach of this.approaches.get(conflictId) ?? []) {
        if (approach.vehicleId === vehicle.id) continue;
        const assertive = vehicle.stoppedSeconds > ASSERTIVE_AFTER_WAITING_SECONDS;
        const yieldsToAssertive = assertive && approach.speed < ASSERTIVE_IGNORES_SLOWER_THAN && approach.distanceToStop > approach.speed * approach.speed / 2 + 3;
        const moving = approach.speed > 1 && !yieldsToAssertive && approach.secondsToStop < gapNeeded && approach.ready;
        const waitingAtLine = approach.distanceToStop < 4 && approach.speed <= 1 && approach.ready;
        if (moving || waitingAtLine) return false;
      }
    }
    return true;
  }

  private someoneWaitedTooLong(vehicle: Vehicle, link: LaneLink): boolean {
    for (const conflictId of link.junction!.conflicts) {
      for (const approach of this.approaches.get(conflictId) ?? []) {
        if (approach.vehicleId === vehicle.id || !(approach.ready || approach.heldOnlyByJunction) || approach.speed > 1 || approach.distanceToStop > 4) continue;
        if (approach.waitedSeconds > COURTESY_AFTER_WAITING_SECONDS && approach.waitedSeconds > vehicle.stoppedSeconds + COURTESY_WAIT_MARGIN_SECONDS) return true;
      }
    }
    return false;
  }

  private hasPriority(other: LaneLink, mine: LaneLink): boolean {
    const otherMovement = other.junction!;
    const myMovement = mine.junction!;
    if (otherMovement.approachRank !== myMovement.approachRank) return otherMovement.approachRank > myMovement.approachRank;
    if (myMovement.approach === otherMovement.approach) return false;
    if (myMovement.roundabout) {
      const stepsAround = ringStepsBetween(otherMovement.approach, myMovement.approach);
      return stepsAround === 1 || (stepsAround === 2 && otherMovement.approach < myMovement.approach);
    }
    if (mine.turn === "u-turn" && other.turn === "u-turn") return otherMovement.approach < myMovement.approach;
    const opposite = (myMovement.approach | otherMovement.approach) === 5 || (myMovement.approach | otherMovement.approach) === 10;
    if (opposite) return mine.turn === "left" && other.turn !== "left";
    const otherFromMyRight = this.isFromRight(myMovement.approach, otherMovement.approach);
    return otherFromMyRight && mine.turn !== "right";
  }

  private isFromRight(myApproach: number, otherApproach: number): boolean {
    const clockwise: Record<number, number> = { 1: 2, 2: 4, 4: 8, 8: 1 };
    return clockwise[myApproach] === otherApproach;
  }

  private considerCrossings(vehicle: Vehicle, link: LaneLink, offset: number, fromAlong: number, environment: TrafficEnvironment, stopAt: (distance: number) => void): void {
    for (const crossingOnLink of link.crossings) {
      if (crossingOnLink.exit < fromAlong - vehicle.length) continue;
      const centreToEnter = offset + crossingOnLink.enter - vehicle.length / 2;
      const centreToExit = offset + crossingOnLink.exit + vehicle.length / 2;
      if (centreToExit < 0) continue;
      const report = this.nextCrossingReports[crossingOnLink.crossingId];
      const state = environment.crossingStates[crossingOnLink.crossingId];
      const crossing = environment.graph.crossings[crossingOnLink.crossingId];
      if (!report || !crossing) continue;
      const inside = centreToEnter <= 0;
      const standing = vehicle.speed < STOPPED_FOR_PEDESTRIANS_SPEED;
      const canStop = standing || centreToEnter > (vehicle.speed * vehicle.speed) / (2 * HARD_BRAKING) + 0.3;
      if (inside) report.vehicleInside = true;
      else if (centreToEnter < 45 && vehicle.speed > STOPPED_FOR_PEDESTRIANS_SPEED) report.soonestVehicleSeconds = Math.min(report.soonestVehicleSeconds, centreToEnter / vehicle.speed);
      const canStopComfortably = standing || centreToEnter > (vehicle.speed * vehicle.speed) / (2 * this.profileOf(vehicle).comfortableBraking) + 0.3;
      if (!canStopComfortably && centreToEnter < 30) report.vehicleCommitted = true;
      if (inside || !canStop || !state) continue;
      const heldByQueue = !link.junction && this.queueCoversCrossingExit(vehicle, link, crossingOnLink.exit);
      if (!heldByQueue && centreToEnter < vehicle.length / 2 + CROSSING_WAIT_REPORT_METRES) this.reportWaitAt(crossingOnLink.crossingId, vehicle);
      const yieldsToWalkSignal = crossing.kind === "signal" && state.pedestriansWaiting > 0 && canStopComfortably && environment.walkSignalOn(crossing);
      if (this.crossingBlocked(crossing, state) || yieldsToWalkSignal || heldByQueue) stopAt(centreToEnter + vehicle.length / 2 - 0.3);
    }
  }

  private queueCoversCrossingExit(vehicle: Vehicle, link: LaneLink, crossingExit: number): boolean {
    const roomNeeded = vehicle.length + MINIMUM_GAP_METRES + KEEP_CLEAR_MARGIN_METRES;
    const isQueued = (rear: number, speed: number) => speed < KEEP_CLEAR_QUEUE_SPEED && rear < roomNeeded;
    for (const entry of this.occupancy.get(link.id) ?? []) {
      if (entry.vehicle === vehicle || entry.distance <= crossingExit - entry.vehicle.length / 2) continue;
      return isQueued(entry.distance - entry.vehicle.length / 2 - crossingExit, entry.vehicle.speed);
    }
    const remaining = link.path.length - crossingExit;
    if (remaining >= roomNeeded) return false;
    return link.next.some((nextId) => {
      const first = (this.occupancy.get(nextId) ?? []).find((entry) => entry.vehicle !== vehicle);
      return first !== undefined && isQueued(remaining + first.distance - first.vehicle.length / 2, first.vehicle.speed);
    });
  }

  private reportWaitAt(crossingId: number, vehicle: Vehicle): void {
    const report = this.nextCrossingReports[crossingId];
    if (report) report.longestVehicleWaitSeconds = Math.max(report.longestVehicleWaitSeconds, vehicle.stoppedSeconds);
  }

  private crossingBlocked(crossing: CrossingZone, state: CrossingState): boolean {
    if (crossing.kind === "rail") return state.railClosed === true;
    if (state.pedestriansOn > 0) return true;
    return crossing.kind === "zebra" && state.pedestriansWaiting > 0 && state.longestVehicleWaitSeconds < ZEBRA_COURTESY_AFTER_VEHICLE_WAIT_SECONDS;
  }

  private considerPedestrians(vehicle: Vehicle, environment: TrafficEnvironment, obstacle: (distance: number, speed: number) => void, capSpeed: (cap: number) => void): void {
    const graph = environment.graph;
    const reach = Math.min(28, (vehicle.speed * vehicle.speed) / 3 + 10);
    const halfWidth = vehicle.width / 2;
    const halfLength = vehicle.length / 2;
    const nearby = environment.pedestriansNear(vehicle.x, vehicle.z, reach + halfLength + PEDESTRIAN_PASS_CLEARANCE + PEDESTRIAN_PREDICTION_SECONDS * 1.6, vehicle.elevation);
    if (nearby.length === 0) return;
    const predicted = nearby.map((pedestrian) => {
      const moving = pedestrian.state === "walking" && pedestrian.onAsphalt;
      return { pedestrian, moving };
    });
    let link = graph.links[vehicle.linkId];
    let along = vehicle.distance;
    let travelled = 0;
    let routeIndex = 0;
    let passingCapped = false;
    while (travelled <= reach) {
      if (along > link.path.length) {
        along -= link.path.length;
        const nextId = vehicle.route[routeIndex++] ?? link.next[0];
        if (nextId === undefined || !link.next.includes(nextId)) return;
        link = graph.links[nextId];
        continue;
      }
      const pose = link.path.sample(along, this.sample);
      const lateralShift = travelled === 0 ? vehicle.lateral : 0;
      const centreX = pose.x - pose.headingZ * lateralShift;
      const centreZ = pose.z + pose.headingX * lateralShift;
      const secondsToReach = Math.min(PEDESTRIAN_PREDICTION_SECONDS, travelled / Math.max(vehicle.speed, 1.5) + 1);
      for (const { pedestrian, moving } of predicted) {
        if (this.pedestrianObstructs(vehicle, pose, centreX, centreZ, pedestrian.x, pedestrian.z, travelled, halfLength, halfWidth)) {
          obstacle(travelled + halfLength, 0);
          return;
        }
        if (moving) {
          const futureX = pedestrian.x + pedestrian.headingX * pedestrian.speed * secondsToReach;
          const futureZ = pedestrian.z + pedestrian.headingZ * pedestrian.speed * secondsToReach;
          if (this.pedestrianObstructs(vehicle, pose, centreX, centreZ, futureX, futureZ, travelled, halfLength, halfWidth)) {
            obstacle(travelled + halfLength, 0);
            return;
          }
        }
        if (passingCapped) continue;
        const offsetX = pedestrian.x - centreX;
        const offsetZ = pedestrian.z - centreZ;
        const longitudinal = offsetX * pose.headingX + offsetZ * pose.headingZ;
        const lateral = Math.abs(-offsetX * pose.headingZ + offsetZ * pose.headingX);
        if (longitudinal < -halfLength - 0.3 || longitudinal > halfLength + 0.6) continue;
        if (lateral < halfWidth + PEDESTRIAN_PASS_CLEARANCE) {
          passingCapped = true;
          capSpeed(Math.sqrt(PEDESTRIAN_PASSING_SPEED * PEDESTRIAN_PASSING_SPEED + 2 * CORNER_BRAKING * travelled));
        }
      }
      along += 1;
      travelled += 1;
    }
  }

  private pedestrianObstructs(vehicle: Vehicle, pose: PathSample, centreX: number, centreZ: number, x: number, z: number, travelled: number, halfLength: number, halfWidth: number): boolean {
    const offsetX = x - centreX;
    const offsetZ = z - centreZ;
    const longitudinal = offsetX * pose.headingX + offsetZ * pose.headingZ;
    const lateral = Math.abs(-offsetX * pose.headingZ + offsetZ * pose.headingX);
    if (longitudinal < -halfLength - 0.3 || longitudinal > halfLength + 0.6) return false;
    if (travelled === 0 && longitudinal < -halfLength + 0.5 && vehicle.speed > 0.2) return false;
    return lateral < halfWidth + PEDESTRIAN_STOP_CLEARANCE;
  }

  private place(vehicle: Vehicle, graph: LaneGraph): void {
    if (vehicle.state === "parked" && vehicle.bayId !== null) {
      const bay = graph.bays[vehicle.bayId];
      if (bay) {
        vehicle.x = bay.x;
        vehicle.z = bay.z;
        vehicle.headingX = bay.headingX;
        vehicle.headingZ = bay.headingZ;
      }
      vehicle.elevation = 0;
      return;
    }
    const link = graph.links[vehicle.linkId];
    if (!link) return;
    vehicle.elevation = linkElevationAt(link, vehicle.distance);
    const point = link.path.sample(vehicle.distance, this.sample);
    const right = rightOf({ x: point.headingX, z: point.headingZ });
    vehicle.x = point.x + right.x * vehicle.lateral;
    vehicle.z = point.z + right.z * vehicle.lateral;
    const yaw = Math.max(-MAXIMUM_MANOEUVRE_YAW, Math.min(MAXIMUM_MANOEUVRE_YAW, vehicle.lateralVelocity / Math.max(vehicle.speed, vehicle.state === "driving" ? 2.5 : 1.6)));
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    vehicle.headingX = point.headingX * cos - point.headingZ * sin;
    vehicle.headingZ = point.headingX * sin + point.headingZ * cos;
  }

  chooseDestination(vehicle: Vehicle, graph: LaneGraph, allowLaneChangeFromStart = true): void {
    if (vehicle.destination?.mode === "park" && vehicle.destination.bayId !== null && this.bayOccupant.get(vehicle.destination.bayId) === vehicle.id) {
      this.bayOccupant.delete(vehicle.destination.bayId);
    }
    vehicle.destination = null;
    vehicle.route = [];
    for (let attempt = 0; attempt < 6; attempt++) {
      const destination = this.pickDestination(vehicle, graph);
      if (!destination) break;
      const route = this.routeFromHere(vehicle, graph, destination.linkId, allowLaneChangeFromStart && vehicle.lateral === 0 && vehicle.distance < graph.links[vehicle.linkId].path.length - 3);
      if (route && (route.length > 0 || destination.along > vehicle.distance + 5)) {
        if (destination.bayId !== null) this.bayOccupant.set(destination.bayId, vehicle.id);
        vehicle.destination = destination;
        vehicle.route = route;
        return;
      }
      if (vehicle.kind === "bus") vehicle.busStopIndex = (vehicle.busStopIndex + 1) % Math.max(1, this.busStops.length);
      if (onServiceRoute(vehicle)) vehicle.serviceStopIndex++;
    }
    if (onServiceRoute(vehicle) && vehicle.state !== "vanishing") vehicle.state = "vanishing";
  }

  private replanFrom(vehicle: Vehicle, graph: LaneGraph, allowLaneChange: boolean): void {
    const destination = vehicle.destination;
    if (!destination) {
      this.chooseDestination(vehicle, graph, allowLaneChange);
      return;
    }
    const route = this.routeFromHere(vehicle, graph, destination.linkId, allowLaneChange);
    if (route) vehicle.route = route;
    else this.chooseDestination(vehicle, graph, allowLaneChange);
  }

  private routeFromHere(vehicle: Vehicle, graph: LaneGraph, toLinkId: number, allowLaneChange: boolean): number[] | null {
    const committed = vehicle.committedLinkId;
    const current = graph.links[vehicle.linkId];
    if (committed !== null && committed !== vehicle.linkId && !current.next.includes(committed)) this.releaseCommitment(vehicle);
    if (committed !== null && committed !== vehicle.linkId && current.next.includes(committed)) {
      if (committed === toLinkId) return [committed];
      const onward = planRoute(graph, { from: committed, to: toLinkId, allowLaneChangeFromStart: false });
      return onward ? [committed, ...onward] : null;
    }
    return planRoute(graph, { from: vehicle.linkId, to: toLinkId, allowLaneChangeFromStart: allowLaneChange });
  }

  private pickDestination(vehicle: Vehicle, graph: LaneGraph): Destination | null {
    const links = graph.links;
    if (links.length === 0) return null;
    if (vehicle.kind === "bus") return this.nextBusStop(vehicle);
    if (onServiceRoute(vehicle)) {
      const stop = vehicle.serviceStops[vehicle.serviceStopIndex];
      if (stop) return { mode: "service-stop", linkId: stop.linkId, along: stop.along, bayId: null };
      return vehicle.errand ? this.leaveTheCity(graph) : null;
    }
    const excess = this.carCount() > this.fleetTarget + 3;
    if (this.tripPlan && this.tripPlan.places.length > 0 && !excess && vehicle.length <= PARKING_BAY_LENGTH_METRES - 1) {
      const destination = this.tripDestination(vehicle, graph);
      if (destination) return destination;
    }
    vehicle.trip = null;
    const highwayExits = links.filter((link) => link.highway?.role === "merge");
    if (highwayExits.length > 0 && (excess || this.random() < HIGHWAY_LEAVING_SHARE)) {
      const exit = highwayExits[Math.floor(this.random() * highwayExits.length)];
      return { mode: "leave", linkId: exit.id, along: Infinity, bayId: null };
    }
    if (excess) {
      const exits = links.filter((link) => link.turn === "u-turn" && !link.junction);
      if (exits.length > 0) {
        const exit = exits[Math.floor(this.random() * exits.length)];
        return { mode: "leave", linkId: exit.id, along: exit.path.length / 2, bayId: null };
      }
    }
    if (graph.bays.length > 0 && vehicle.length <= PARKING_BAY_LENGTH_METRES - 1 && this.random() < 0.45) {
      for (let attempt = 0; attempt < 8; attempt++) {
        const bay = graph.bays[Math.floor(this.random() * graph.bays.length)];
        if (this.bayOccupant.has(bay.id) || bay.linkId === vehicle.linkId) continue;
        return { mode: "park", linkId: bay.linkId, along: bay.alongLink, bayId: bay.id };
      }
    }
    const candidate = links[Math.floor(this.random() * links.length)];
    const unsuitable = (link: LaneLink) => !!link.junction || link.turn === "u-turn" || link.highway !== null;
    if (unsuitable(candidate)) {
      const fallback = links.find((link, index) => index >= candidate.id && !unsuitable(link)) ?? links.find((link) => !unsuitable(link));
      if (!fallback) return { mode: "wander", linkId: candidate.id, along: candidate.path.length / 2, bayId: null };
      return { mode: "wander", linkId: fallback.id, along: fallback.path.length / 2, bayId: null };
    }
    return { mode: "wander", linkId: candidate.id, along: candidate.path.length / 2, bayId: null };
  }

  private nextBusStop(vehicle: Vehicle): Destination | null {
    if (this.busStops.length === 0) return null;
    const stop = this.busStops[vehicle.busStopIndex % this.busStops.length];
    return { mode: "bus-stop", linkId: stop.linkId, along: stop.along, bayId: null };
  }

  private pickPlace(role: TripRole | null): TripPlace | null {
    const places = this.tripPlan?.places ?? [];
    const evening = periodOfDay(this.minuteOfDay) === "evening";
    const weightOf = (place: TripPlace) => (role === null || place.role === role ? place.weight * (evening && place.eveningVenue ? 3 : 1) : 0);
    const total = places.reduce((sum, place) => sum + weightOf(place), 0);
    if (total <= 0) return null;
    let roll = this.random() * total;
    for (const place of places) {
      roll -= weightOf(place);
      if (roll < 0) return place;
    }
    return places[places.length - 1];
  }

  private onShift(): boolean {
    return staffPresenceShare(this.minuteOfDay) > 0 && this.minuteOfDay / 60 < STAFF_LEAVING_START_HOUR;
  }

  private commuterRole(vehicle: Vehicle): TripRole {
    if (this.onShift() && vehicle.previousRole !== "work") return "work";
    return vehicle.previousRole === "work" ? "home" : this.chooseTripRole(vehicle.previousRole);
  }

  private chooseTripRole(previousRole: TripRole | null): TripRole {
    const weights = { ...ROLE_WEIGHTS_BY_PERIOD[periodOfDay(this.minuteOfDay)] };
    if (previousRole === "home") weights.home = 0;
    else if (previousRole !== null) weights.home += 0.4;
    const roles: TripRole[] = ["home", "work", "visit"];
    let roll = this.random() * roles.reduce((total, role) => total + weights[role], 0);
    for (const role of roles) {
      roll -= weights[role];
      if (roll < 0) return role;
    }
    return "visit";
  }

  private freeBayNear(place: TripPlace, vehicle: Vehicle, graph: LaneGraph): number | null {
    for (const bayId of place.bayIds) {
      const bay = graph.bays[bayId];
      if (!bay || this.bayOccupant.has(bayId)) continue;
      if (bay.linkId === vehicle.linkId && bay.alongLink < vehicle.distance + 12) continue;
      return bayId;
    }
    return null;
  }

  private tripDestination(vehicle: Vehicle, graph: LaneGraph): Destination | null {
    const circling = vehicle.trip && vehicle.trip.circlingAttempts > 0 ? vehicle.trip : null;
    if (circling && circling.circlingAttempts > CIRCLING_ATTEMPTS_BEFORE_GIVING_UP) {
      vehicle.trip = null;
      return this.leaveTheCity(graph);
    }
    if (!vehicle.commuter && !circling && vehicle.previousRole !== "work" && this.onShift() && this.commuterCount() < this.staffWanted()) vehicle.commuter = true;
    const role = vehicle.commuter ? this.commuterRole(vehicle) : this.chooseTripRole(vehicle.previousRole);
    const place = circling?.place ?? this.pickPlace(role) ?? this.pickPlace(null);
    if (!place || place.bayIds.length === 0) return null;
    const bayId = this.freeBayNear(place, vehicle, graph);
    if (bayId !== null) {
      const bay = graph.bays[bayId];
      vehicle.trip = { place, circlingAttempts: circling?.circlingAttempts ?? 0 };
      return { mode: "park", linkId: bay.linkId, along: bay.alongLink, bayId };
    }
    vehicle.trip = { place, circlingAttempts: (circling?.circlingAttempts ?? 0) + 1 };
    const searchBay = graph.bays[place.bayIds[Math.floor(this.random() * Math.min(place.bayIds.length, NEAREST_BAYS_TO_CIRCLE_PAST))]];
    if (!searchBay) return null;
    const searchLink = graph.links[searchBay.linkId];
    const next = searchLink.next.map((id) => graph.links[id]).find((link) => !link.junction && link.highway === null) ?? searchLink;
    return { mode: "wander", linkId: next.id, along: next.path.length / 2, bayId: null };
  }

  private leaveTheCity(graph: LaneGraph): Destination | null {
    const highwayExits = graph.links.filter((link) => link.highway?.role === "merge");
    if (highwayExits.length > 0) {
      const exit = highwayExits[Math.floor(this.random() * highwayExits.length)];
      return { mode: "leave", linkId: exit.id, along: Infinity, bayId: null };
    }
    const turns = graph.links.filter((link) => link.turn === "u-turn" && !link.junction);
    if (turns.length === 0) return null;
    const exit = turns[Math.floor(this.random() * turns.length)];
    return { mode: "leave", linkId: exit.id, along: exit.path.length / 2, bayId: null };
  }

  attachGraph(graph: LaneGraph): void {
    this.linkLengthLookup = (id: number) => graph.links[id]?.path.length ?? 0;
    this.siblingLinks.clear();
    this.deadEndTurnLinks.clear();
    for (const link of graph.links) {
      if (link.turn === "u-turn" && !link.junction) {
        const turns = this.deadEndTurnLinks.get(link.tileKey);
        if (turns) turns.push(link.id);
        else this.deadEndTurnLinks.set(link.tileKey, [link.id]);
      }
      if (!sharesStartWithSiblings(link)) continue;
      const bucket = this.siblingLinks.get(link.laneGroupKey);
      if (bucket) bucket.push(link.id);
      else this.siblingLinks.set(link.laneGroupKey, [link.id]);
    }
  }

  setClock(time: number): void {
    this.parkedUntilBase = time;
  }

  spawn(graph: LaneGraph, time: number, budget = 6): void {
    this.parkedUntilBase = time;
    this.now = time;
    if (this.tripPlan) {
      this.spawnForPlan(graph, time, budget);
      return;
    }
    while (this.vehicles.length < this.fleetTarget && budget-- > 0) {
      const freeBays = graph.bays.filter((bay) => !this.bayOccupant.has(bay.id) && this.nobodyManoeuvringAt(bay));
      const parkedShare = graph.bays.length > 0 ? this.vehicles.filter((vehicle) => vehicle.state === "parked").length / graph.bays.length : 1;
      if (freeBays.length > 0 && parkedShare < 0.5) {
        const bay = freeBays[Math.floor(this.random() * freeBays.length)];
        const vehicle = this.createVehicle(bay.linkId, bay.alongLink, PARKABLE_KINDS);
        vehicle.state = "parked";
        vehicle.bayId = bay.id;
        vehicle.lateral = bay.sideOffset;
        vehicle.opacity = bay.hiddenInside ? 0 : 1;
        vehicle.parkedUntil = time + 2 + this.random() * 60;
        this.bayOccupant.set(bay.id, vehicle.id);
        this.place(vehicle, graph);
        this.settlePrevious(vehicle);
        this.vehicles.push(vehicle);
        continue;
      }
      if (this.arrivalsByHighway && !this.warmingUp && this.vehicles.length > this.fleetTarget * (1 - FADE_IN_DEFICIT_WITH_HIGHWAY)) return;
      const spot = this.findFreeSpot(graph);
      if (!spot) return;
      const vehicle = this.createVehicle(spot.linkId, spot.along);
      vehicle.state = "appearing";
      vehicle.opacity = 0;
      this.place(vehicle, graph);
      this.settlePrevious(vehicle);
      this.vehicles.push(vehicle);
      this.chooseDestination(vehicle, graph);
    }
  }

  private spawnForPlan(graph: LaneGraph, time: number, budget: number): void {
    this.refreshPlannedFleetTarget();
    const staffWanted = this.staffWanted();
    while (this.carCount() < this.fleetTarget && this.commuterCount() < staffWanted && budget-- > 0) {
      if (!this.spawnCommuter(graph, time)) break;
    }
    while (this.carCount() < this.fleetTarget && budget-- > 0) {
      const home = this.pickPlace("home");
      const bayId = home ? home.bayIds.find((id) => !this.bayOccupant.has(id) && this.nobodyManoeuvringAt(graph.bays[id])) : undefined;
      if (home && bayId !== undefined) {
        const bay = graph.bays[bayId];
        const vehicle = this.createVehicle(bay.linkId, bay.alongLink, PARKABLE_KINDS);
        vehicle.state = "parked";
        vehicle.bayId = bay.id;
        vehicle.lateral = bay.sideOffset;
        vehicle.opacity = bay.hiddenInside ? 0 : 1;
        vehicle.parkedFor = home;
        vehicle.parkedUntil = time + 2 + this.random() * this.stayingSeconds(home);
        this.bayOccupant.set(bay.id, vehicle.id);
        this.place(vehicle, graph);
        this.settlePrevious(vehicle);
        this.vehicles.push(vehicle);
        continue;
      }
      if (this.arrivalsByHighway && !this.warmingUp) break;
      const spot = this.findFreeSpot(graph);
      if (!spot) break;
      const vehicle = this.createVehicle(spot.linkId, spot.along, PARKABLE_KINDS);
      vehicle.state = "appearing";
      vehicle.opacity = 0;
      this.place(vehicle, graph);
      this.settlePrevious(vehicle);
      this.vehicles.push(vehicle);
      this.chooseDestination(vehicle, graph);
    }
    this.spawnBuses(graph);
    this.spawnServiceVehicles(graph);
    this.launchDispatches(graph);
    this.spawnErrands(graph);
  }

  private spawnCommuter(graph: LaneGraph, time: number): boolean {
    const workplace = this.pickPlace("work");
    if (!workplace) return false;
    if (this.warmingUp) {
      const bayId = workplace.bayIds.find((id) => !this.bayOccupant.has(id) && this.nobodyManoeuvringAt(graph.bays[id]));
      if (bayId === undefined) return false;
      const bay = graph.bays[bayId];
      const vehicle = this.createVehicle(bay.linkId, bay.alongLink, PARKABLE_KINDS);
      vehicle.commuter = true;
      vehicle.state = "parked";
      vehicle.bayId = bay.id;
      vehicle.lateral = bay.sideOffset;
      vehicle.opacity = bay.hiddenInside ? 0 : 1;
      vehicle.parkedFor = workplace;
      vehicle.previousRole = "work";
      vehicle.parkedUntil = time + 2 + this.random() * this.stayingSeconds(workplace);
      this.bayOccupant.set(bay.id, vehicle.id);
      this.place(vehicle, graph);
      this.settlePrevious(vehicle);
      this.vehicles.push(vehicle);
      return true;
    }
    if (this.arrivalsByHighway) return false;
    const spot = this.findFreeSpot(graph);
    if (!spot) return false;
    const vehicle = this.createVehicle(spot.linkId, spot.along, PARKABLE_KINDS);
    vehicle.commuter = true;
    vehicle.previousRole = "home";
    vehicle.state = "appearing";
    vehicle.opacity = 0;
    this.place(vehicle, graph);
    this.settlePrevious(vehicle);
    this.vehicles.push(vehicle);
    this.chooseDestination(vehicle, graph);
    return true;
  }

  serviceVehicles(kind: ServiceVehicleKind): Vehicle[] {
    return this.vehicles.filter((vehicle) => vehicle.kind === kind && vehicle.state !== "vanishing");
  }

  private serviceStopCache = new Map<string, ServiceStop | null>();

  private serviceStopFor(place: ServicePlace, graph: LaneGraph, vehicleLength: number): ServiceStop | null {
    const cacheKey = `${place.buildingId}:${place.role}:${vehicleLength}`;
    const cached = this.serviceStopCache.get(cacheKey);
    if (cached !== undefined) return cached;
    const sample = { x: 0, z: 0, headingX: 1, headingZ: 0 };
    let best: { stop: ServiceStop; distance: number } | null = null;
    for (const link of graph.links) {
      if (link.junction || link.highway !== null || link.turn !== "straight" || link.laneIndex !== link.laneCount - 1 || link.path.length < vehicleLength + 4) continue;
      for (let along = vehicleLength / 2 + 1; along <= link.path.length - vehicleLength / 2 - 1; along += 2) {
        const point = link.path.sample(along, sample);
        const distance = Math.hypot(point.x - place.entranceX, point.z - place.entranceZ);
        if (distance > SERVICE_STOP_SEARCH_METRES || (best && distance >= best.distance)) continue;
        if (link.crossings.some((crossing) => along + vehicleLength / 2 + SERVICE_STOP_CROSSING_CLEARANCE_METRES > crossing.enter && along - vehicleLength / 2 - SERVICE_STOP_CROSSING_CLEARANCE_METRES < crossing.exit)) continue;
        best = { stop: { linkId: link.id, along, x: point.x, z: point.z, entranceX: place.entranceX, entranceZ: place.entranceZ, role: place.role, dwellSeconds: 0 }, distance };
      }
    }
    const stop = best?.stop ?? null;
    this.serviceStopCache.set(cacheKey, stop);
    return stop;
  }

  private pickServicePlaces(role: ServiceRole, count: number, near: ServicePlace | null = null): ServicePlace[] {
    const candidates = (this.tripPlan?.servicePlaces ?? []).filter((place) => place.role === role);
    const weightOf = (place: ServicePlace) => (near ? place.weight / (1 + (Math.hypot(place.entranceX - near.entranceX, place.entranceZ - near.entranceZ) / SCHOOL_CATCHMENT_METRES) ** 2) : place.weight);
    const chosen: ServicePlace[] = [];
    for (let attempt = 0; attempt < count * 4 && chosen.length < count && candidates.length > 0; attempt++) {
      const total = candidates.reduce((sum, place) => sum + weightOf(place), 0);
      let roll = this.random() * total;
      const place = candidates.find((candidate) => (roll -= weightOf(candidate)) < 0) ?? candidates[candidates.length - 1];
      if (!chosen.includes(place)) chosen.push(place);
    }
    return chosen;
  }

  private serviceRoute(kind: ServiceVehicleKind, graph: LaneGraph): ServiceStop[] | null {
    const length = VEHICLE_DIMENSIONS[kind].length;
    const withDwell = (place: ServicePlace, dwellSeconds: number) => {
      const stop = this.serviceStopFor(place, graph, length);
      return stop ? { ...stop, dwellSeconds } : null;
    };
    if (kind === "school-bus") {
      const [school] = this.pickServicePlaces("school", 1);
      if (!school) return null;
      const homes = this.pickServicePlaces("home", SCHOOL_BUS_HOME_STOPS, school).map((home) => withDwell(home, SCHOOL_BUS_HOME_DWELL_SECONDS)).filter((stop): stop is ServiceStop => stop !== null);
      const schoolStop = withDwell(school, SCHOOL_BUS_SCHOOL_DWELL_SECONDS);
      if (!schoolStop || homes.length === 0) return null;
      homes.sort((first, second) => Math.hypot(second.x - schoolStop.x, second.z - schoolStop.z) - Math.hypot(first.x - schoolStop.x, first.z - schoolStop.z));
      return periodOfDay(this.minuteOfDay) === "morning" ? [...homes, schoolStop] : [{ ...schoolStop, dwellSeconds: SCHOOL_BUS_HOME_DWELL_SECONDS }, ...homes.reverse()];
    }
    const [hospital] = this.pickServicePlaces("hospital", 1);
    const [home] = this.pickServicePlaces("home", 1);
    if (!hospital || !home) return null;
    const hospitalStop = withDwell(hospital, AMBULANCE_HOSPITAL_DWELL_SECONDS);
    const patientStop = withDwell(home, AMBULANCE_PATIENT_DWELL_SECONDS);
    if (!hospitalStop || !patientStop) return null;
    return [patientStop, hospitalStop];
  }

  dispatchResponder(dispatch: ResponderDispatch): void {
    this.pendingDispatches.push(dispatch);
  }

  keepDispatchesFor(activeIncidentIds: ReadonlySet<number>): void {
    this.pendingDispatches = this.pendingDispatches.filter((dispatch) => activeIncidentIds.has(dispatch.incidentId));
  }

  takeResponderArrivals(): number[] {
    const arrivals = this.responderArrivals;
    this.responderArrivals = [];
    return arrivals;
  }

  respondersOnDuty(): Vehicle[] {
    return this.vehicles.filter((vehicle) => vehicle.emergency && vehicle.state !== "vanishing");
  }

  private launchDispatches(graph: LaneGraph): void {
    if (this.pendingDispatches.length === 0) return;
    const waiting: ResponderDispatch[] = [];
    for (const dispatch of this.pendingDispatches) {
      const length = VEHICLE_DIMENSIONS[dispatch.kind].length;
      const stationStop = this.serviceStopFor(dispatch.station, graph, length);
      const sceneStop = this.serviceStopFor(dispatch.scene, graph, length);
      if (!stationStop || !sceneStop) continue;
      const link = graph.links[stationStop.linkId];
      if (!link || !this.spotIsFree(graph, link, stationStop.along)) {
        waiting.push(dispatch);
        continue;
      }
      const vehicle = this.createVehicle(link.id, stationStop.along, [dispatch.kind]);
      vehicle.emergency = true;
      vehicle.serviceStops = [{ ...sceneStop, dwellSeconds: dispatch.sceneSeconds, incidentId: dispatch.incidentId }, { ...stationStop, dwellSeconds: RESPONDER_STATION_DWELL_SECONDS }];
      vehicle.serviceStopIndex = 0;
      vehicle.state = "appearing";
      vehicle.opacity = 0;
      this.place(vehicle, graph);
      this.settlePrevious(vehicle);
      this.vehicles.push(vehicle);
      this.chooseDestination(vehicle, graph);
    }
    this.pendingDispatches = waiting;
  }

  private spawnServiceVehicles(graph: LaneGraph): void {
    const plan = this.tripPlan;
    if (!plan) return;
    const wanted: Array<[ServiceVehicleKind, number]> = [
      ["school-bus", schoolBusesRunAt(this.minuteOfDay) ? plan.schoolBusCount : 0],
      ["ambulance", plan.ambulanceCount],
    ];
    const respondingAmbulances = this.vehicles.filter((vehicle) => vehicle.kind === "ambulance" && vehicle.serviceStops.some((stop) => stop.incidentId !== undefined)).length;
    wanted[1][1] = Math.max(0, wanted[1][1] - respondingAmbulances);
    for (const [kind, count] of wanted) {
      if (this.serviceVehicles(kind).length >= count) continue;
      const stops = this.serviceRoute(kind, graph);
      if (!stops) continue;
      const first = stops[0];
      const link = graph.links[first.linkId];
      if (!link) continue;
      const backedOff = Math.max(VEHICLE_DIMENSIONS[kind].length / 2 + 0.5, first.along - SERVICE_SPAWN_BACKOFF_METRES);
      const startsAtStop = first.along - backedOff < SERVICE_MINIMUM_APPROACH_METRES;
      const along = startsAtStop ? first.along : backedOff;
      if (!this.spotIsFree(graph, link, along)) continue;
      const vehicle = this.createVehicle(link.id, along, [kind]);
      vehicle.serviceStops = stops;
      vehicle.serviceStopIndex = 0;
      vehicle.state = "appearing";
      vehicle.opacity = 0;
      this.place(vehicle, graph);
      this.settlePrevious(vehicle);
      this.vehicles.push(vehicle);
      if (startsAtStop) {
        vehicle.dwellUntil = this.now + first.dwellSeconds;
        this.serviceWalk(vehicle, first);
      } else this.chooseDestination(vehicle, graph);
    }
  }

  errandVehicles(): Vehicle[] {
    return this.vehicles.filter((vehicle) => vehicle.errand !== null && vehicle.state !== "vanishing");
  }

  errandsWanted(): number {
    const count = this.tripPlan?.errandCount ?? 0;
    return errandsBusyAt(this.minuteOfDay) ? count : Math.round(count * ERRANDS_AT_NIGHT_SHARE);
  }

  private spawnErrands(graph: LaneGraph): void {
    let missing = this.errandsWanted() - this.errandVehicles().length;
    for (let attempt = 0; attempt < ERRAND_SPAWNS_PER_CALL && missing > 0; attempt++) {
      const [place] = this.pickServicePlaces("business", 1);
      if (!place) return;
      const errand: ErrandKind = place.freight || this.random() < SHOP_DELIVERY_SHARE ? "delivery" : "drop-off";
      const kinds: readonly VehicleKind[] = errand === "drop-off" ? ["sedan", "suv"] : place.freight && this.random() < FREIGHT_TRUCK_SHARE ? ["truck"] : ["van"];
      const vehicleKind = kinds.length === 1 ? kinds[0] : this.random() < 0.6 ? kinds[0] : kinds[1];
      const length = VEHICLE_DIMENSIONS[vehicleKind].length;
      const dwellBase = errand === "delivery" ? DELIVERY_DWELL_SECONDS : DROP_OFF_DWELL_SECONDS;
      const dwell = () => dwellBase * (1 - ERRAND_DWELL_SPREAD / 2 + this.random() * ERRAND_DWELL_SPREAD);
      const first = this.serviceStopFor(place, graph, length);
      if (!first) continue;
      const stops: ServiceStop[] = [{ ...first, dwellSeconds: dwell() }];
      if (errand === "delivery" && this.random() < SECOND_DELIVERY_STOP_SHARE) {
        const [second] = this.pickServicePlaces("business", 1, place);
        const secondStop = second && second.buildingId !== place.buildingId ? this.serviceStopFor(second, graph, length) : null;
        if (secondStop) stops.push({ ...secondStop, dwellSeconds: dwell() });
      }
      const spot = this.findFreeSpot(graph);
      if (!spot) return;
      const spotLink = graph.links[spot.linkId];
      const spotPoint = spotLink.path.sample(spot.along, { x: 0, z: 0, headingX: 1, headingZ: 0 });
      if (Math.hypot(spotPoint.x - first.x, spotPoint.z - first.z) < ERRAND_SPAWN_DISTANCE_METRES) continue;
      const vehicle = this.createVehicle(spot.linkId, spot.along, [vehicleKind]);
      vehicle.errand = errand;
      vehicle.serviceStops = stops;
      vehicle.serviceStopIndex = 0;
      vehicle.state = "appearing";
      vehicle.opacity = 0;
      this.place(vehicle, graph);
      this.settlePrevious(vehicle);
      this.vehicles.push(vehicle);
      this.chooseDestination(vehicle, graph);
      missing--;
    }
  }

  private serviceWalk(vehicle: Vehicle, stop: ServiceStop): void {
    vehicle.indicator = 2;
    if (vehicle.errand) {
      const toBuilding = { fromX: vehicle.x, fromZ: vehicle.z, toX: stop.entranceX, toZ: stop.entranceZ };
      const toVehicle = { fromX: stop.entranceX, fromZ: stop.entranceZ, toX: vehicle.x, toZ: vehicle.z };
      if (vehicle.errand === "delivery") this.walkRequests.push(toBuilding, toVehicle);
      else this.walkRequests.push(this.random() < 0.7 ? toBuilding : toVehicle);
      return;
    }
    const toBuilding = { fromX: vehicle.x, fromZ: vehicle.z, toX: stop.entranceX, toZ: stop.entranceZ };
    const toVehicle = { fromX: stop.entranceX, fromZ: stop.entranceZ, toX: vehicle.x, toZ: vehicle.z };
    if (vehicle.kind === "ambulance") {
      if (stop.role === "home") this.walkRequests.push(toBuilding);
      return;
    }
    const morning = periodOfDay(this.minuteOfDay) === "morning";
    const riders = stop.role === "school" ? 4 : 2;
    for (let rider = 0; rider < riders; rider++) {
      if (stop.role === "school") this.walkRequests.push(morning ? toBuilding : toVehicle);
      else this.walkRequests.push(morning ? toVehicle : toBuilding);
    }
  }

  private spawnBuses(graph: LaneGraph): void {
    const wanted = this.busStops.length >= 2 ? this.tripPlan?.busCount ?? 0 : 0;
    if (this.buses().length >= wanted) return;
    const stopIndex = Math.floor(this.random() * this.busStops.length);
    const stop = this.busStops[stopIndex];
    const link = graph.links[stop.linkId];
    if (!link) return;
    const along = Math.max(VEHICLE_DIMENSIONS.bus.length, stop.along - 14);
    if (!this.spotIsFree(graph, link, along)) return;
    const vehicle = this.createVehicle(link.id, along, ["bus"]);
    vehicle.busStopIndex = stopIndex;
    vehicle.state = "appearing";
    vehicle.opacity = 0;
    this.place(vehicle, graph);
    this.settlePrevious(vehicle);
    this.vehicles.push(vehicle);
    this.chooseDestination(vehicle, graph);
  }

  private nobodyManoeuvringAt(bay: { linkId: number; alongLink: number }): boolean {
    return this.vehicles.every((other) => other.state === "parked" || other.linkId !== bay.linkId || Math.abs(other.distance - bay.alongLink) > PARKING_BAY_LENGTH_METRES || other.lateral < 0.5);
  }

  private findFreeSpot(graph: LaneGraph): { linkId: number; along: number } | null {
    const deadEnds = graph.links.filter((link) => link.turn === "u-turn" && !link.junction);
    const candidates = deadEnds.length > 0 && this.random() < 0.6 ? deadEnds : graph.links.filter((link) => !link.junction && link.turn === "straight" && link.path.length > 10 && link.highway === null);
    for (let attempt = 0; attempt < 12; attempt++) {
      const link = candidates[Math.floor(this.random() * candidates.length)];
      if (!link) return null;
      const along = link.turn === "u-turn" && !link.junction ? link.path.length * 0.55 : link.path.length / 2;
      const onCrossing = link.crossings.some((crossing) => along + SPAWN_CROSSING_CLEARANCE_METRES > crossing.enter && along - SPAWN_CROSSING_CLEARANCE_METRES < crossing.exit);
      if (!onCrossing && this.spotIsFree(graph, link, along)) return { linkId: link.id, along };
    }
    return null;
  }

  private spotIsFree(graph: LaneGraph, link: LaneLink, along: number): boolean {
    const point = link.path.sample(along, { x: 0, z: 0, headingX: 0, headingZ: 0 });
    for (const vehicle of this.vehicles) {
      if (Math.hypot(vehicle.x - point.x, vehicle.z - point.z) < 14) return false;
    }
    for (const nextId of link.next) {
      const occupants = this.occupancy.get(nextId);
      if (occupants && occupants.length > 0 && occupants[0].distance < 10) return false;
    }
    return graph.links.length > 0;
  }

  private createVehicle(linkId: number, distance: number, allowedKinds: readonly VehicleKind[] = ALL_KINDS): Vehicle {
    const weights: Array<[VehicleKind, number]> = allowedKinds.length === 1 ? [[allowedKinds[0], 1]] : KIND_WEIGHTS.filter(([candidate]) => allowedKinds.includes(candidate));
    let roll = this.random() * weights.reduce((total, [, weight]) => total + weight, 0);
    let kind: VehicleKind = "sedan";
    for (const [candidate, weight] of weights) {
      if (roll < weight) {
        kind = candidate;
        break;
      }
      roll -= weight;
    }
    const dimensions = VEHICLE_DIMENSIONS[kind];
    return {
      id: this.nextId++,
      kind,
      length: dimensions.length,
      width: dimensions.width,
      colourSeed: this.random(),
      state: "driving",
      linkId,
      distance,
      speed: 0,
      acceleration: 0,
      lateral: 0,
      lateralVelocity: 0,
      laneChangeFromLinkId: null,
      route: [],
      destination: null,
      committedLinkId: null,
      bayId: null,
      parkedUntil: 0,
      stoppedSeconds: 0,
      trip: null,
      parkedFor: null,
      previousRole: null,
      commuter: false,
      busStopIndex: 0,
      serviceStops: [],
      serviceStopIndex: 0,
      emergency: false,
      errand: null,
      dwellUntil: 0,
      busBayLateral: 0,
      opacity: 1,
      braking: false,
      indicator: 0,
      x: 0,
      z: 0,
      headingX: 1,
      headingZ: 0,
      previousX: 0,
      previousZ: 0,
      previousHeadingX: 1,
      previousHeadingZ: 0,
      elevation: 0,
      previousElevation: 0,
    };
  }

  private settlePrevious(vehicle: Vehicle): void {
    vehicle.previousX = vehicle.x;
    vehicle.previousZ = vehicle.z;
    vehicle.previousHeadingX = vehicle.headingX;
    vehicle.previousHeadingZ = vehicle.headingZ;
    vehicle.previousElevation = vehicle.elevation;
  }

  remapToGraph(graph: LaneGraph, locator: LinkLocator): void {
    this.serviceStopCache.clear();
    this.junctionOccupants.clear();
    this.approaches.clear();
    this.nextApproaches.clear();
    this.bayOccupant.clear();
    this.attachGraph(graph);
    const survivors: Vehicle[] = [];
    const allBays = bayLookup(graph.bays);
    for (const vehicle of this.vehicles) {
      vehicle.committedLinkId = null;
      vehicle.laneChangeFromLinkId = null;
      vehicle.trip = null;
      vehicle.parkedFor = null;
      vehicle.dwellUntil = 0;
      if (onServiceRoute(vehicle) || vehicle.busBayLateral !== 0) continue;
      if (vehicle.state === "parked") {
        const bay = freeBayUnder(allBays, vehicle, this.bayOccupant);
        if (bay) {
          vehicle.bayId = bay.id;
          this.bayOccupant.set(bay.id, vehicle.id);
          survivors.push(vehicle);
        }
        continue;
      }
      const located = locator.locate(vehicle.x, vehicle.z, vehicle.headingX, vehicle.headingZ, 2.5);
      if (!located) continue;
      vehicle.linkId = located.linkId;
      vehicle.distance = located.along;
      vehicle.lateral = 0;
      vehicle.route = [];
      vehicle.bayId = null;
      if (vehicle.state === "parking") vehicle.state = "driving";
      vehicle.destination = null;
      survivors.push(vehicle);
    }
    this.vehicles = survivors;
    this.rebuildOccupancy();
    for (const vehicle of this.vehicles) {
      if (vehicle.state === "parked") continue;
      const link = graph.links[vehicle.linkId];
      if (link.junction && vehicle.distance > Math.max(0, link.junction.stopDistance)) this.commit(vehicle, link);
      this.chooseDestination(vehicle, graph);
    }
  }

  takeMerged(): Vehicle[] {
    const merged = this.mergedOut;
    this.mergedOut = [];
    return merged;
  }

  hasRoomAtStart(linkId: number, distance: number, length: number): boolean {
    const occupants = this.occupancy.get(linkId) ?? [];
    return occupants.every((entry) => entry.distance - entry.vehicle.length / 2 > distance + length / 2 + 12 || entry.distance + entry.vehicle.length / 2 < distance - length / 2 - 4);
  }

  adoptFromHighway(source: HighwayHandover, linkId: number, distance: number, graph: LaneGraph): void {
    const vehicle = this.createVehicle(linkId, distance);
    vehicle.id = source.id;
    vehicle.kind = source.kind;
    vehicle.length = source.length;
    vehicle.width = source.width;
    vehicle.colourSeed = source.colourSeed;
    vehicle.speed = source.speed;
    this.place(vehicle, graph);
    vehicle.previousX = source.previousX;
    vehicle.previousZ = source.previousZ;
    vehicle.previousHeadingX = source.previousHeadingX;
    vehicle.previousHeadingZ = source.previousHeadingZ;
    vehicle.previousElevation = vehicle.elevation;
    this.vehicles.push(vehicle);
    this.vehicleById.set(vehicle.id, vehicle);
    const bucket = this.occupancy.get(linkId);
    if (bucket) {
      bucket.push({ vehicle, distance });
      bucket.sort((first, second) => first.distance - second.distance);
    } else this.occupancy.set(linkId, [{ vehicle, distance }]);
    if (vehicle.length <= PARKING_BAY_LENGTH_METRES - 1 && this.commuterCount() < this.staffWanted()) {
      vehicle.commuter = true;
      vehicle.previousRole = "home";
    }
    this.chooseDestination(vehicle, graph, false);
  }

  clear(): void {
    this.mergedOut = [];
    this.vehicles = [];
    this.occupancy.clear();
    this.junctionOccupants.clear();
    this.approaches.clear();
    this.nextApproaches.clear();
    this.bayOccupant.clear();
  }

  occupantsOf(linkId: number): ReadonlyArray<{ vehicle: Vehicle; distance: number }> {
    return this.occupancy.get(linkId) ?? [];
  }
}
