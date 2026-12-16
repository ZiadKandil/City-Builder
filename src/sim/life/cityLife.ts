import { buildingCentre, definitionOf, frontTiles, influenceRadiusMetres, isComplete, lotRectangle, specOf, type Building } from "../buildings/buildingTypes";
import { EAST, NORTH, SOUTH, WEST } from "../roads/roadTypes";
import type { ServiceKind } from "../worldState";

export type LifeRole = "home" | "work" | "none";

export interface BayPosition {
  id: number;
  x: number;
  z: number;
}

export interface LifeInputs {
  buildings: Building[];
  elapsedMinutes: number;
  hasRoadAt(x: number, z: number): boolean;
  bays: BayPosition[];
}

export interface BuildingLife {
  buildingId: number;
  role: LifeRole;
  complete: boolean;
  capacity: number;
  occupants: number;
  target: number;
  roadAccess: boolean;
  entranceX: number;
  entranceZ: number;
  nearbyBayIds: number[];
  parkingDemand: number;
  parkingSupply: number;
  parkingSatisfaction: number;
  visitorsPerDay: number;
  servicesCovered: ServiceKind[];
  blocker: LifeBlocker | null;
}

export type LifeBlocker = "construction" | "no-road" | "no-jobs" | "no-workers" | "no-parking" | "no-homes";

export interface CityLifeAssessment {
  byBuilding: Map<number, BuildingLife>;
  population: number;
  housingCapacity: number;
  workforce: number;
  employed: number;
  jobsTotal: number;
  parkingDemand: number;
  homesWithoutParking: number;
  workplacesWithoutParking: number;
  residentCarsWithParking: number;
  visitorCarsPerHour: number;
  busServiceRunning: boolean;
  commute: { walkPercent: number; carPercent: number; busPercent: number };
  monthlyIncomeUsd: number;
  factoryWorkers: number;
}

export const WALK_TO_PARKING_METRES = 96;
export const CARS_PER_RESIDENT = 0.15;
export const CARS_PER_WORKER = 0.12;
export const CARS_PER_DAILY_VISITOR = 0.02;
export const WORKFORCE_SHARE = 0.55;
export const ALLOWED_UNEMPLOYMENT = 0.08;
export const BUS_SERVICE_MINIMUM_POPULATION = 150;
const RESIDENT_TAX_PER_MONTH_USD = 14;
const WORKER_TAX_PER_MONTH_USD = 20;
const ESSENTIAL_SERVICES: ServiceKind[] = ["police", "fire", "health", "education"];
const LEISURE_SERVICES: ServiceKind[] = ["entertainment", "parks", "civic"];
const MOVE_IN_SHARE_PER_HOUR = 0.1;
const MOVE_OUT_SHARE_PER_HOUR = 0.04;
const STAFF_CHANGE_SHARE_PER_HOUR = 0.15;

export function residentCapacity(typeId: string): number {
  return definitionOf(typeId).residents ?? 0;
}

export function jobCapacity(typeId: string): number {
  return definitionOf(typeId).jobs ?? 0;
}

export function roleOf(typeId: string): LifeRole {
  if (residentCapacity(typeId) > 0) return "home";
  if (jobCapacity(typeId) > 0) return "work";
  return "none";
}

export function entranceOf(building: Pick<Building, "typeId" | "facing" | "x" | "z">): { x: number; z: number } {
  const lot = lotRectangle(building);
  const centre = buildingCentre(building);
  if (building.facing === NORTH) return { x: centre.x, z: lot.minZ };
  if (building.facing === SOUTH) return { x: centre.x, z: lot.maxZ };
  if (building.facing === EAST) return { x: lot.maxX, z: centre.z };
  if (building.facing === WEST) return { x: lot.minX, z: centre.z };
  return centre;
}

function peakParkingDemand(building: Building, capacity: number): number {
  const role = roleOf(building.typeId);
  const visitors = definitionOf(building.typeId).visitors ?? 0;
  const people = role === "home" ? capacity * CARS_PER_RESIDENT : role === "work" ? capacity * CARS_PER_WORKER : 0;
  return people + visitors * CARS_PER_DAILY_VISITOR;
}

function coveredServices(building: Building, providers: Building[]): ServiceKind[] {
  const covered = new Set<ServiceKind>();
  const centre = buildingCentre(building);
  for (const provider of providers) {
    const kind = specOf(provider.typeId).influence;
    if (!kind || kind === "prosperity" || kind === "transport" || covered.has(kind)) continue;
    const from = buildingCentre(provider);
    if (Math.hypot(from.x - centre.x, from.z - centre.z) <= influenceRadiusMetres(provider.typeId)) covered.add(kind);
  }
  return [...covered];
}

function nearbyBays(entrance: { x: number; z: number }, bays: BayPosition[]): number[] {
  return bays
    .map((bay) => ({ id: bay.id, distance: Math.hypot(bay.x - entrance.x, bay.z - entrance.z) }))
    .filter((entry) => entry.distance <= WALK_TO_PARKING_METRES)
    .sort((first, second) => first.distance - second.distance)
    .map((entry) => entry.id);
}

function homeDesirability(life: BuildingLife): number {
  const essentials = ESSENTIAL_SERVICES.filter((kind) => life.servicesCovered.includes(kind)).length / ESSENTIAL_SERVICES.length;
  const leisure = LEISURE_SERVICES.some((kind) => life.servicesCovered.includes(kind)) ? 1 : 0;
  return 0.4 + 0.25 * life.parkingSatisfaction + 0.25 * essentials + 0.1 * leisure;
}

function workplaceStaffingShare(life: BuildingLife): number {
  return 0.6 + 0.4 * life.parkingSatisfaction;
}

export function assessCityLife(inputs: LifeInputs): CityLifeAssessment {
  const byBuilding = new Map<number, BuildingLife>();
  const complete = inputs.buildings.filter((building) => isComplete(building, inputs.elapsedMinutes));
  const providers = complete.filter((building) => specOf(building.typeId).influence !== null);
  for (const building of inputs.buildings) {
    const role = roleOf(building.typeId);
    const capacity = role === "home" ? residentCapacity(building.typeId) : role === "work" ? jobCapacity(building.typeId) : 0;
    const entrance = entranceOf(building);
    const isDone = isComplete(building, inputs.elapsedMinutes);
    byBuilding.set(building.id, {
      buildingId: building.id,
      role,
      complete: isDone,
      capacity,
      occupants: Math.min(building.occupants ?? 0, capacity),
      target: 0,
      roadAccess: frontTiles(building).some((tile) => inputs.hasRoadAt(tile.x, tile.z)),
      entranceX: entrance.x,
      entranceZ: entrance.z,
      nearbyBayIds: nearbyBays(entrance, inputs.bays),
      parkingDemand: isDone ? peakParkingDemand(building, capacity) : 0,
      parkingSupply: 0,
      parkingSatisfaction: 0,
      visitorsPerDay: isDone ? definitionOf(building.typeId).visitors ?? 0 : 0,
      servicesCovered: role === "home" ? coveredServices(building, providers) : [],
      blocker: null,
    });
  }
  shareBaysByDemand(byBuilding);

  const homes = [...byBuilding.values()].filter((life) => life.role === "home");
  const workplaces = [...byBuilding.values()].filter((life) => life.role === "work");
  const jobsTotal = workplaces.filter((life) => life.complete && life.roadAccess).reduce((total, life) => total + life.capacity, 0);
  const populationAllowedByJobs = jobsTotal > 0 ? (jobsTotal / WORKFORCE_SHARE) * (1 + ALLOWED_UNEMPLOYMENT) : 0;

  for (const home of homes) {
    if (!home.complete) home.blocker = "construction";
    else if (!home.roadAccess) home.blocker = "no-road";
    else if (jobsTotal === 0) home.blocker = "no-jobs";
    home.target = home.blocker ? 0 : home.capacity * homeDesirability(home);
  }
  const desiredPopulation = homes.reduce((total, home) => total + home.target, 0);
  const jobsLimitFactor = desiredPopulation > populationAllowedByJobs ? populationAllowedByJobs / desiredPopulation : 1;
  for (const home of homes) {
    home.target = Math.floor(home.target * jobsLimitFactor);
    if (!home.blocker && jobsLimitFactor < 0.98 && home.occupants >= home.target) home.blocker = "no-jobs";
    if (!home.blocker && home.nearbyBayIds.length === 0) home.blocker = "no-parking";
  }

  const population = homes.reduce((total, home) => total + home.occupants, 0);
  const workforce = Math.round(population * WORKFORCE_SHARE);
  const staffable = workplaces.map((life) => {
    if (!life.complete) life.blocker = "construction";
    else if (!life.roadAccess) life.blocker = "no-road";
    return life.blocker ? 0 : life.capacity * workplaceStaffingShare(life);
  });
  const staffableTotal = staffable.reduce((total, value) => total + value, 0);
  const fillFactor = staffableTotal > 0 ? Math.min(1, workforce / staffableTotal) : 0;
  workplaces.forEach((life, index) => {
    life.target = Math.floor(staffable[index] * fillFactor);
    if (!life.blocker && population === 0) life.blocker = "no-homes";
    else if (!life.blocker && life.target < life.capacity * 0.95 && fillFactor < 1) life.blocker = "no-workers";
    else if (!life.blocker && life.nearbyBayIds.length === 0) life.blocker = "no-parking";
  });

  const employed = workplaces.reduce((total, life) => total + life.occupants, 0);
  const parkingDemand = [...byBuilding.values()].reduce((total, life) => total + (life.role === "home" ? life.occupants * CARS_PER_RESIDENT : life.role === "work" ? life.occupants * CARS_PER_WORKER : 0) + life.visitorsPerDay * CARS_PER_DAILY_VISITOR, 0);
  const residentCarsWithParking = homes.reduce((total, home) => total + Math.min(home.occupants * CARS_PER_RESIDENT, home.parkingSupply), 0);
  const visitorCarsPerHour = [...byBuilding.values()].reduce((total, life) => total + (life.nearbyBayIds.length > 0 ? (life.visitorsPerDay * CARS_PER_DAILY_VISITOR * Math.min(1, population / 400)) / 6 : 0), 0);
  const busServiceRunning = population >= BUS_SERVICE_MINIMUM_POPULATION;
  const factoryWorkers = inputs.buildings.filter((building) => building.typeId === "factory").reduce((total, building) => total + (byBuilding.get(building.id)?.occupants ?? 0), 0);

  return {
    byBuilding,
    population,
    housingCapacity: homes.filter((home) => home.complete).reduce((total, home) => total + home.capacity, 0),
    workforce,
    employed,
    jobsTotal: workplaces.filter((life) => life.complete).reduce((total, life) => total + life.capacity, 0),
    parkingDemand: Math.round(parkingDemand),
    homesWithoutParking: homes.filter((home) => home.complete && home.nearbyBayIds.length === 0).length,
    workplacesWithoutParking: workplaces.filter((life) => life.complete && life.nearbyBayIds.length === 0).length,
    residentCarsWithParking: Math.floor(residentCarsWithParking),
    visitorCarsPerHour,
    busServiceRunning,
    commute: commuteShares(homes, workplaces, busServiceRunning),
    monthlyIncomeUsd: population * RESIDENT_TAX_PER_MONTH_USD + employed * WORKER_TAX_PER_MONTH_USD,
    factoryWorkers,
  };
}

function shareBaysByDemand(byBuilding: Map<number, BuildingLife>): void {
  const claimants = new Map<number, BuildingLife[]>();
  for (const life of byBuilding.values()) {
    if (life.parkingDemand <= 0) continue;
    for (const bayId of life.nearbyBayIds) {
      const list = claimants.get(bayId);
      if (list) list.push(life);
      else claimants.set(bayId, [life]);
    }
  }
  for (const lives of claimants.values()) {
    const totalDemand = lives.reduce((total, life) => total + life.parkingDemand, 0);
    for (const life of lives) life.parkingSupply += life.parkingDemand / totalDemand;
  }
  for (const life of byBuilding.values()) {
    life.parkingSatisfaction = life.parkingDemand > 0 ? Math.min(1, life.parkingSupply / life.parkingDemand) : life.nearbyBayIds.length > 0 ? 1 : 0;
  }
}

function commuteShares(homes: BuildingLife[], workplaces: BuildingLife[], busRunning: boolean): { walkPercent: number; carPercent: number; busPercent: number } {
  let walk = 0;
  let car = 0;
  let bus = 0;
  const staffed = workplaces.filter((life) => life.occupants > 0);
  const staffTotal = staffed.reduce((total, life) => total + life.occupants, 0);
  for (const home of homes) {
    if (home.occupants <= 0) continue;
    const averageDistance = staffTotal > 0 ? staffed.reduce((total, life) => total + Math.hypot(life.entranceX - home.entranceX, life.entranceZ - home.entranceZ) * life.occupants, 0) / staffTotal : 0;
    const walkShare = averageDistance < 300 ? 0.6 : averageDistance < 700 ? 0.3 : 0.08;
    const motorised = 1 - walkShare;
    const carShare = motorised * home.parkingSatisfaction * (busRunning ? 0.7 : 1);
    const busShare = busRunning ? motorised - carShare : 0;
    const walkers = walkShare + (busRunning ? 0 : motorised - carShare);
    walk += walkers * home.occupants;
    car += carShare * home.occupants;
    bus += busShare * home.occupants;
  }
  const total = walk + car + bus;
  if (total <= 0) return { walkPercent: 0, carPercent: 0, busPercent: 0 };
  const walkPercent = Math.round((walk / total) * 100);
  const busPercent = Math.round((bus / total) * 100);
  return { walkPercent, carPercent: 100 - walkPercent - busPercent, busPercent };
}

export function advanceOccupancy(buildings: Building[], assessment: CityLifeAssessment, hours: number): boolean {
  let changed = false;
  for (const building of buildings) {
    const life = assessment.byBuilding.get(building.id);
    if (!life) continue;
    const current = Math.min(building.occupants ?? 0, life.capacity);
    let next = current;
    if (life.role === "home") {
      if (current < life.target) next = Math.min(life.target, current + Math.max(2, Math.round(life.capacity * MOVE_IN_SHARE_PER_HOUR * hours)));
      else if (current > life.target) next = Math.max(life.target, current - Math.max(1, Math.round(life.capacity * MOVE_OUT_SHARE_PER_HOUR * hours)));
    } else if (life.role === "work") {
      const step = Math.max(1, Math.round(life.capacity * STAFF_CHANGE_SHARE_PER_HOUR * hours));
      next = current < life.target ? Math.min(life.target, current + step) : Math.max(life.target, current - step);
    } else next = 0;
    if (next !== (building.occupants ?? 0)) {
      building.occupants = next;
      life.occupants = next;
      changed = true;
    }
  }
  return changed;
}
