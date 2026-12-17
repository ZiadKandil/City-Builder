import { hasStaffCarPark } from "../buildings/parkingStalls";
import { buildingCentre, definitionOf, footprintTiles, isComplete, lotRectangle, nuisanceOf, specOf, type Building } from "../buildings/buildingTypes";
import { staffedShare } from "../buildings/serviceCoverage";
import { EAST, NORTH, SOUTH, WEST } from "../roads/roadTypes";
import type { ServiceCoverage, ServiceKind } from "../worldState";
import { METRES_PER_TILE } from "../units";
import { busServiceNear, metroStationNear, transitNetworkOf, type TransitNetwork } from "../transit/transitNetwork";

export type LifeRole = "home" | "work" | "none";

export interface BayPosition {
  id: number;
  x: number;
  z: number;
  lotBuildingId?: number;
}

export interface LifeInputs {
  buildings: Building[];
  elapsedMinutes: number;
  reachesRoad(building: Building): boolean;
  bays: BayPosition[];
  services: Record<ServiceKind, ServiceCoverage>;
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
  commuterBayIds: number[];
  parkingDemand: number;
  parkingSupply: number;
  parkingSatisfaction: number;
  visitorsPerDay: number;
  privateParking: boolean;
  nearbyNuisance: number;
  nearbyGreenery: number;
  metroAccess: boolean;
  busAccess: boolean;
  transitShare: number;
  blocker: LifeBlocker | null;
}

export interface CommuteSplit {
  walkPercent: number;
  carPercent: number;
  metroPercent: number;
  busPercent: number;
  metroRiders: number;
  busRiders: number;
}

export type LifeBlocker = "construction" | "no-road" | "no-jobs" | "jobs-full" | "no-workers" | "no-parking" | "no-homes" | "no-water" | "no-power";

export interface UtilityBalance {
  supply: number;
  demand: number;
}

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
  commute: CommuteSplit;
  transit: TransitNetwork;
  monthlyIncomeUsd: number;
  industrialPollutionWorkers: number;
  greenery: number;
  water: UtilityBalance;
  power: UtilityBalance;
}

export const WALK_TO_PARKING_METRES = 96;
export const COMMUTER_WALK_TO_PARKING_METRES = 240;
const FALLBACK_LOT_REACH_METRES = 192;
export const CARS_PER_RESIDENT = 0.4;
export const CARS_PER_WORKER = 0.6;
export const CARS_PER_DAILY_VISITOR = 0.02;
export const WORKFORCE_SHARE = 0.55;
export const ALLOWED_UNEMPLOYMENT = 0.08;
const STAFFING_WITHOUT_PARKING = 0.8;
const METRO_MOBILITY = 1;
const BUS_MOBILITY = 0.75;
const METRO_PREFERENCE = 0.55;
const BUS_PREFERENCE = 0.35;
const MOST_STAFF_ON_TRANSIT = 0.85;
const RESIDENT_TAX_PER_MONTH_USD = 14;
const LUXURY_RESIDENT_TAX_PER_MONTH_USD = 90;
const WATER_PER_RESIDENT = 0.2;
const POWER_PER_RESIDENT = 0.0012;
const WATER_PER_WORKER = { office: 0.05, light: 0.3, heavy: 0.6 } as const;
const POWER_PER_WORKER = { office: 0.0015, light: 0.004, heavy: 0.01 } as const;
const POLLUTION_WEIGHT = { office: 0, light: 0.4, heavy: 1.2 } as const;
const WORKER_TAX_PER_MONTH_USD = 20;
const ESSENTIAL_SERVICES: ServiceKind[] = ["police", "fire", "health", "education"];
const LEISURE_SERVICES: ServiceKind[] = ["entertainment", "parks", "civic"];
const NUISANCE_REACH_METRES = 220;
const GREENERY_REACH_METRES = 160;
const NUISANCE_PENALTY = 0.3;
const GREENERY_BONUS = 0.08;
const LOWEST_LOCAL_FACTOR = 0.4;
const HIGHEST_LOCAL_FACTOR = 1.15;
const MOVE_IN_SHARE_PER_HOUR = 0.6;
const MOVE_OUT_SHARE_PER_HOUR = 0.24;
const STAFF_CHANGE_SHARE_PER_HOUR = 0.9;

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

function workKind(typeId: string): "office" | "light" | "heavy" {
  return specOf(typeId).industry ?? "office";
}

function serviceShare(services: Record<ServiceKind, ServiceCoverage>, kind: ServiceKind): number {
  return Math.min(1, services[kind].capacityPercent / 100);
}

let lotReach: (buildingId: number) => number = () => FALLBACK_LOT_REACH_METRES;

export function parkingReachOf(typeId: string): number {
  return (definitionOf(typeId).influenceRadiusTiles ?? 0) * METRES_PER_TILE || FALLBACK_LOT_REACH_METRES;
}

function bayReach(bay: BayPosition, radiusMetres: number, ownerId: number): number {
  if (bay.lotBuildingId === undefined) return radiusMetres;
  if (bay.lotBuildingId === ownerId) return Infinity;
  const reach = lotReach(bay.lotBuildingId);
  return reach < 0 ? -1 : Math.max(radiusMetres, reach);
}

function nearbyBays(entrance: { x: number; z: number }, bays: BayPosition[], radiusMetres: number, ownerId: number): number[] {
  return bays
    .map((bay) => ({ id: bay.id, distance: bay.lotBuildingId === ownerId ? 0 : Math.hypot(bay.x - entrance.x, bay.z - entrance.z), reach: bayReach(bay, radiusMetres, ownerId) }))
    .filter((entry) => entry.distance <= entry.reach)
    .sort((first, second) => first.distance - second.distance)
    .map((entry) => entry.id);
}

export function localLivingFactor(nuisance: number, greenery: number): number {
  return Math.min(HIGHEST_LOCAL_FACTOR, Math.max(LOWEST_LOCAL_FACTOR, 1 - NUISANCE_PENALTY * nuisance + GREENERY_BONUS * greenery));
}

function homeDesirability(life: BuildingLife, services: Record<ServiceKind, ServiceCoverage>): number {
  const essentials = ESSENTIAL_SERVICES.reduce((total, kind) => total + serviceShare(services, kind), 0) / ESSENTIAL_SERVICES.length;
  const leisure = Math.max(...LEISURE_SERVICES.map((kind) => serviceShare(services, kind)));
  return (0.4 + 0.25 * mobilityOf(life) + 0.25 * essentials + 0.1 * leisure) * localLivingFactor(life.nearbyNuisance, life.nearbyGreenery);
}

function falloff(distance: number, reach: number): number {
  return Math.max(0, 1 - distance / reach);
}

function measureSurroundings(inputs: LifeInputs, byBuilding: Map<number, BuildingLife>): number {
  const sources = inputs.buildings
    .filter((building) => isComplete(building, inputs.elapsedMinutes))
    .map((building) => ({ centre: buildingCentre(building), nuisance: nuisanceOf(building.typeId), greenery: specOf(building.typeId).greenery * footprintTiles(building).length }))
    .filter((source) => source.nuisance > 0 || source.greenery > 0);
  for (const building of inputs.buildings) {
    const life = byBuilding.get(building.id)!;
    if (life.role !== "home") continue;
    const centre = buildingCentre(building);
    for (const source of sources) {
      const distance = Math.hypot(source.centre.x - centre.x, source.centre.z - centre.z);
      life.nearbyNuisance += source.nuisance * falloff(distance, NUISANCE_REACH_METRES);
      life.nearbyGreenery += (source.greenery / 4) * falloff(distance, GREENERY_REACH_METRES);
    }
  }
  return sources.reduce((total, source) => total + source.greenery, 0);
}

function mobilityOf(life: BuildingLife): number {
  return Math.max(life.parkingSatisfaction, life.metroAccess ? METRO_MOBILITY : 0, life.busAccess ? BUS_MOBILITY : 0);
}

function workplaceStaffingShare(life: BuildingLife): number {
  return STAFFING_WITHOUT_PARKING + (1 - STAFFING_WITHOUT_PARKING) * mobilityOf(life);
}

export function assessCityLife(inputs: LifeInputs): CityLifeAssessment {
  const typeById = new Map(inputs.buildings.map((building) => [building.id, building.typeId]));
  lotReach = (buildingId) => {
    const typeId = typeById.get(buildingId) ?? "parking-lot";
    return hasStaffCarPark(typeId) ? -1 : parkingReachOf(typeId);
  };
  const transit = transitNetworkOf(inputs.buildings, inputs.elapsedMinutes, entranceOf, inputs.reachesRoad);
  const byBuilding = new Map<number, BuildingLife>();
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
      roadAccess: inputs.reachesRoad(building),
      entranceX: entrance.x,
      entranceZ: entrance.z,
      nearbyBayIds: nearbyBays(entrance, inputs.bays, WALK_TO_PARKING_METRES, building.id),
      commuterBayIds: role === "home" ? [] : nearbyBays(entrance, inputs.bays, COMMUTER_WALK_TO_PARKING_METRES, building.id),
      parkingDemand: isDone ? peakParkingDemand(building, capacity) : 0,
      parkingSupply: 0,
      parkingSatisfaction: 0,
      visitorsPerDay: isDone ? definitionOf(building.typeId).visitors ?? 0 : 0,
      privateParking: specOf(building.typeId).privateParking,
      nearbyNuisance: 0,
      nearbyGreenery: 0,
      metroAccess: metroStationNear(transit, entrance.x, entrance.z) !== null,
      busAccess: busServiceNear(transit, entrance.x, entrance.z) !== null,
      transitShare: 0,
      blocker: null,
    });
  }
  shareBaysByDemand(byBuilding);
  const greenery = measureSurroundings(inputs, byBuilding);

  const homes = [...byBuilding.values()].filter((life) => life.role === "home");
  const workplaces = [...byBuilding.values()].filter((life) => life.role === "work");
  const jobsTotal = workplaces.filter((life) => life.complete && life.roadAccess).reduce((total, life) => total + life.capacity, 0);
  const fillableJobs = workplaces.filter((life) => life.complete && life.roadAccess).reduce((total, life) => total + life.capacity * workplaceStaffingShare(life), 0);
  const populationAllowedByJobs = jobsTotal > 0 ? (fillableJobs / WORKFORCE_SHARE) * (1 + ALLOWED_UNEMPLOYMENT) : 0;
  const operating = inputs.buildings.filter((building) => isComplete(building, inputs.elapsedMinutes) && byBuilding.get(building.id)!.roadAccess);
  const water: UtilityBalance = { supply: operating.reduce((total, building) => total + (definitionOf(building.typeId).waterSupplyCubicMetresPerDay ?? 0) * staffedShare(building), 0), demand: 0 };
  const power: UtilityBalance = { supply: operating.reduce((total, building) => total + (definitionOf(building.typeId).powerSupplyMegawatts ?? 0) * staffedShare(building), 0), demand: 0 };
  const staffableWorkplaces = workplaces.filter((life) => life.complete && life.roadAccess);
  const jobMix = (rates: Record<"office" | "light" | "heavy", number>) => (jobsTotal > 0 ? staffableWorkplaces.reduce((total, life) => total + life.capacity * rates[workKind(typeIdOf(inputs, life.buildingId))], 0) / jobsTotal : rates.office);
  const waterPerResident = WATER_PER_RESIDENT + WORKFORCE_SHARE * jobMix(WATER_PER_WORKER);
  const powerPerResident = POWER_PER_RESIDENT + WORKFORCE_SHARE * jobMix(POWER_PER_WORKER);
  const limits: Array<{ blocker: LifeBlocker; allowed: number }> = [
    { blocker: "no-jobs", allowed: populationAllowedByJobs },
    { blocker: "no-water", allowed: water.supply / waterPerResident },
    { blocker: "no-power", allowed: power.supply / powerPerResident },
  ];

  for (const home of homes) {
    if (!home.complete) home.blocker = "construction";
    else if (!home.roadAccess) home.blocker = "no-road";
    else home.blocker = limits.find((limit) => limit.allowed <= 0)?.blocker ?? null;
    home.target = home.blocker ? 0 : home.capacity * homeDesirability(home, inputs.services);
  }
  const desiredPopulation = homes.reduce((total, home) => total + home.target, 0);
  const binding = limits.reduce((tightest, limit) => (limit.allowed < tightest.allowed ? limit : tightest));
  const limitFactor = desiredPopulation > binding.allowed ? binding.allowed / desiredPopulation : 1;
  for (const home of homes) {
    home.target = Math.floor(home.target * limitFactor);
    if (!home.blocker && limitFactor < 0.98 && home.occupants >= home.target) home.blocker = binding.blocker === "no-jobs" ? "jobs-full" : binding.blocker;
    if (!home.blocker && home.nearbyBayIds.length === 0 && !home.privateParking && !home.metroAccess && !home.busAccess) home.blocker = "no-parking";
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
    else if (!life.blocker && life.nearbyBayIds.length === 0 && life.commuterBayIds.length === 0 && !life.metroAccess && !life.busAccess) life.blocker = "no-parking";
  });
  for (const life of byBuilding.values()) {
    if (life.role === "home") {
      water.demand += life.occupants * WATER_PER_RESIDENT;
      power.demand += life.occupants * POWER_PER_RESIDENT;
    } else if (life.role === "work") {
      const kind = workKind(typeIdOf(inputs, life.buildingId));
      water.demand += life.occupants * WATER_PER_WORKER[kind];
      power.demand += life.occupants * POWER_PER_WORKER[kind];
    }
  }

  const employed = workplaces.reduce((total, life) => total + life.occupants, 0);
  const commute = commuteShares(homes, workplaces, transit);
  const residentCars = homes.reduce((total, home) => total + home.occupants * CARS_PER_RESIDENT, 0);
  const visitorCars = [...byBuilding.values()].reduce((total, life) => total + life.visitorsPerDay * CARS_PER_DAILY_VISITOR, 0);
  const transitCommuterShare = employed > 0 ? Math.min(1, (commute.metroRiders + commute.busRiders) / employed) : 0;
  const workerCars = employed * CARS_PER_WORKER * (1 - transitCommuterShare);
  const parkingDemand = residentCars + workerCars + visitorCars;
  const residentCarsWithParking = homes.reduce((total, home) => total + Math.min(home.occupants * CARS_PER_RESIDENT, home.privateParking ? Infinity : home.parkingSupply), 0);
  const visitorCarsPerHour = [...byBuilding.values()].reduce((total, life) => total + (life.nearbyBayIds.length > 0 ? (life.visitorsPerDay * CARS_PER_DAILY_VISITOR * Math.min(1, population / 400)) / 6 : 0), 0);
  const industrialPollutionWorkers = workplaces.reduce((total, life) => total + life.occupants * POLLUTION_WEIGHT[workKind(typeIdOf(inputs, life.buildingId))], 0);
  const luxuryResidents = homes.filter((home) => specOf(typeIdOf(inputs, home.buildingId)).luxury).reduce((total, home) => total + home.occupants, 0);

  return {
    byBuilding,
    population,
    housingCapacity: homes.filter((home) => home.complete).reduce((total, home) => total + home.capacity, 0),
    workforce,
    employed,
    jobsTotal: workplaces.filter((life) => life.complete).reduce((total, life) => total + life.capacity, 0),
    parkingDemand: Math.round(parkingDemand),
    homesWithoutParking: homes.filter((home) => home.complete && home.nearbyBayIds.length === 0 && !home.privateParking).length,
    workplacesWithoutParking: workplaces.filter((life) => life.complete && life.nearbyBayIds.length === 0).length,
    residentCarsWithParking: Math.floor(residentCarsWithParking),
    visitorCarsPerHour,
    commute,
    transit,
    monthlyIncomeUsd: (population - luxuryResidents) * RESIDENT_TAX_PER_MONTH_USD + luxuryResidents * LUXURY_RESIDENT_TAX_PER_MONTH_USD + employed * WORKER_TAX_PER_MONTH_USD,
    industrialPollutionWorkers,
    greenery,
    water: { supply: Math.round(water.supply), demand: Math.round(water.demand) },
    power: { supply: Math.round(power.supply * 10) / 10, demand: Math.round(power.demand * 10) / 10 },
  };
}

function typeIdOf(inputs: LifeInputs, buildingId: number): string {
  return inputs.buildings.find((building) => building.id === buildingId)!.typeId;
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
    if (life.privateParking) {
      life.parkingSupply = life.parkingDemand;
      life.parkingSatisfaction = 1;
      continue;
    }
    life.parkingSatisfaction = life.parkingDemand > 0 ? Math.min(1, life.parkingSupply / life.parkingDemand) : life.nearbyBayIds.length > 0 ? 1 : 0;
  }
}

function commuteShares(homes: BuildingLife[], workplaces: BuildingLife[], transit: TransitNetwork): CommuteSplit {
  const staffed = workplaces.filter((life) => life.occupants > 0);
  const staffTotal = staffed.reduce((total, life) => total + life.occupants, 0);
  const metroJobShare = staffTotal > 0 ? staffed.filter((life) => life.metroAccess).reduce((total, life) => total + life.occupants, 0) / staffTotal : 0;
  const busJobShare = staffTotal > 0 ? staffed.filter((life) => life.busAccess).reduce((total, life) => total + life.occupants, 0) / staffTotal : 0;
  let walk = 0;
  let car = 0;
  let metro = 0;
  let bus = 0;
  const homeSplits = new Map<BuildingLife, { metro: number; bus: number }>();
  for (const home of homes) {
    if (home.occupants <= 0) continue;
    const averageDistance = staffTotal > 0 ? staffed.reduce((total, life) => total + Math.hypot(life.entranceX - home.entranceX, life.entranceZ - home.entranceZ) * life.occupants, 0) / staffTotal : 0;
    const walkShare = averageDistance < 300 ? 0.6 : averageDistance < 700 ? 0.3 : 0.08;
    const motorised = 1 - walkShare;
    const metroShare = home.metroAccess ? motorised * METRO_PREFERENCE * metroJobShare : 0;
    const busShare = home.busAccess ? (motorised - metroShare) * BUS_PREFERENCE * busJobShare : 0;
    const carShare = (motorised - metroShare - busShare) * Math.max(home.parkingSatisfaction, home.privateParking ? 1 : 0.5);
    homeSplits.set(home, { metro: metroShare, bus: busShare });
    metro += metroShare * home.occupants;
    bus += busShare * home.occupants;
    car += carShare * home.occupants;
    walk += (1 - metroShare - busShare - carShare) * home.occupants;
  }
  const metroLimit = transit.metroCapacity / WORKFORCE_SHARE;
  const busLimit = transit.busCapacity / WORKFORCE_SHARE;
  const metroScale = metro > metroLimit ? metroLimit / metro : 1;
  const busScale = bus > busLimit ? busLimit / bus : 1;
  car += metro * (1 - metroScale) + bus * (1 - busScale);
  metro *= metroScale;
  bus *= busScale;
  for (const [home, split] of homeSplits) home.transitShare = split.metro * metroScale + split.bus * busScale;
  const servedStaff = staffed.filter((life) => life.metroAccess || life.busAccess).reduce((total, life) => total + life.occupants, 0);
  const servedStaffTransitShare = servedStaff > 0 ? Math.min(MOST_STAFF_ON_TRANSIT, ((metro + bus) * WORKFORCE_SHARE) / servedStaff) : 0;
  for (const life of staffed) if (life.metroAccess || life.busAccess) life.transitShare = servedStaffTransitShare;
  const total = walk + car + metro + bus;
  if (total <= 0) return { walkPercent: 0, carPercent: 0, metroPercent: 0, busPercent: 0, metroRiders: 0, busRiders: 0 };
  const percent = (value: number) => Math.round((value / total) * 100);
  const metroPercent = percent(metro);
  const busPercent = percent(bus);
  const walkPercent = percent(walk);
  return {
    walkPercent,
    carPercent: Math.max(0, 100 - walkPercent - metroPercent - busPercent),
    metroPercent,
    busPercent,
    metroRiders: Math.round(metro * WORKFORCE_SHARE),
    busRiders: Math.round(bus * WORKFORCE_SHARE),
  };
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
