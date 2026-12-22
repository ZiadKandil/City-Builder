import { hasStaffCarPark } from "../buildings/parkingStalls";
import { buildingCentre, definitionOf, footprintTiles, isComplete, lotRectangle, nuisanceOf, specOf, type Building } from "../buildings/buildingTypes";
import { staffedShare } from "../buildings/serviceCoverage";
import { EAST, NORTH, SOUTH, WEST } from "../roads/roadTypes";
import type { ServiceCoverage, ServiceKind } from "../worldState";
import { METRES_PER_TILE } from "../units";
import { busServiceNear, metroStationNear, railStationNear, transitNetworkOf, type TransitNetwork } from "../transit/transitNetwork";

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
  baysVersion?: number;
  services: Record<ServiceKind, ServiceCoverage>;
  servedRailStationIds?: ReadonlySet<number>;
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
  railAccess: boolean;
  busAccess: boolean;
  transitShare: number;
  blocker: LifeBlocker | null;
}

export interface CommuteSplit {
  walkPercent: number;
  carPercent: number;
  metroPercent: number;
  railPercent: number;
  busPercent: number;
  metroRiders: number;
  railRiders: number;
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
  vacantHomesBy: Partial<Record<VacantHomeReason, number>>;
  openJobsBy: Partial<Record<OpenJobReason, number>>;
}

export type VacantHomeReason = "no-road" | "no-jobs" | "no-water" | "no-power" | "appeal" | "moving-in";
export type OpenJobReason = "no-road" | "hard-to-reach" | "no-workers" | "hiring";

function addTo<Reason extends string>(tally: Partial<Record<Reason, number>>, reason: Reason, amount: number): void {
  if (amount > 0) tally[reason] = (tally[reason] ?? 0) + amount;
}

export const WALK_TO_PARKING_METRES = 96;
export const COMMUTER_WALK_TO_PARKING_METRES = 240;
const FALLBACK_LOT_REACH_METRES = 192;
export const CARS_PER_RESIDENT = 0.4;
export const CARS_PER_WORKER = 0.6;
export const CARS_PER_DAILY_VISITOR = 0.02;
export const WORKFORCE_SHARE = 0.55;
export const ALLOWED_UNEMPLOYMENT = 0.05;
const STAFFING_WITHOUT_PARKING = 0.8;
const METRO_MOBILITY = 1;
const BUS_MOBILITY = 0.75;
const METRO_PREFERENCE = 0.55;
const BUS_PREFERENCE = 0.35;
const RAIL_PREFERENCE = 0.5;
const RAIL_MOBILITY = 1;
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

const BAY_CELL_METRES = 32;

interface LotBays {
  lotBuildingId: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  bays: BayPosition[];
}

interface BayIndex {
  streetCells: Map<string, BayPosition[]>;
  lots: LotBays[];
}

function bayCellKey(cellX: number, cellZ: number): string {
  return `${cellX},${cellZ}`;
}

function indexBays(bays: BayPosition[]): BayIndex {
  const streetCells = new Map<string, BayPosition[]>();
  const lotsById = new Map<number, LotBays>();
  for (const bay of bays) {
    if (bay.lotBuildingId === undefined) {
      const key = bayCellKey(Math.floor(bay.x / BAY_CELL_METRES), Math.floor(bay.z / BAY_CELL_METRES));
      const cell = streetCells.get(key);
      if (cell) cell.push(bay);
      else streetCells.set(key, [bay]);
      continue;
    }
    let lot = lotsById.get(bay.lotBuildingId);
    if (!lot) {
      lot = { lotBuildingId: bay.lotBuildingId, minX: bay.x, maxX: bay.x, minZ: bay.z, maxZ: bay.z, bays: [] };
      lotsById.set(bay.lotBuildingId, lot);
    }
    lot.minX = Math.min(lot.minX, bay.x);
    lot.maxX = Math.max(lot.maxX, bay.x);
    lot.minZ = Math.min(lot.minZ, bay.z);
    lot.maxZ = Math.max(lot.maxZ, bay.z);
    lot.bays.push(bay);
  }
  return { streetCells, lots: [...lotsById.values()] };
}

function nearbyBays(entrance: { x: number; z: number }, index: BayIndex, radiusMetres: number, ownerId: number): number[] {
  const found: Array<{ id: number; distance: number }> = [];
  const firstCellX = Math.floor((entrance.x - radiusMetres) / BAY_CELL_METRES);
  const lastCellX = Math.floor((entrance.x + radiusMetres) / BAY_CELL_METRES);
  const firstCellZ = Math.floor((entrance.z - radiusMetres) / BAY_CELL_METRES);
  const lastCellZ = Math.floor((entrance.z + radiusMetres) / BAY_CELL_METRES);
  for (let cellX = firstCellX; cellX <= lastCellX; cellX++) {
    for (let cellZ = firstCellZ; cellZ <= lastCellZ; cellZ++) {
      for (const bay of index.streetCells.get(bayCellKey(cellX, cellZ)) ?? []) {
        const distance = Math.hypot(bay.x - entrance.x, bay.z - entrance.z);
        if (distance <= radiusMetres) found.push({ id: bay.id, distance });
      }
    }
  }
  for (const lot of index.lots) {
    if (lot.lotBuildingId === ownerId) {
      for (const bay of lot.bays) found.push({ id: bay.id, distance: 0 });
      continue;
    }
    const reach = bayReach(lot.bays[0], radiusMetres, ownerId);
    if (reach < 0) continue;
    const gapX = Math.max(0, lot.minX - entrance.x, entrance.x - lot.maxX);
    const gapZ = Math.max(0, lot.minZ - entrance.z, entrance.z - lot.maxZ);
    if (Math.hypot(gapX, gapZ) > reach) continue;
    for (const bay of lot.bays) {
      const distance = Math.hypot(bay.x - entrance.x, bay.z - entrance.z);
      if (distance <= reach) found.push({ id: bay.id, distance });
    }
  }
  return found.sort((first, second) => first.distance - second.distance).map((entry) => entry.id);
}

interface NearbyBayLists {
  nearby: number[];
  commuter: number[];
}

interface CachedBayLists extends NearbyBayLists {
  entrance: { x: number; z: number };
  ownerId: number;
  searchMetres: number;
}

const nearbyBayCache = { version: -1, bays: null as BayPosition[] | null, index: null as BayIndex | null, lists: new Map<string, CachedBayLists>() };

function bayPositionKey(bay: BayPosition): string {
  return `${Math.round(bay.x * 100)}|${Math.round(bay.z * 100)}|${bay.lotBuildingId ?? ""}`;
}

function streetCellSignatures(index: BayIndex): Map<string, string> {
  const signatures = new Map<string, string>();
  for (const [key, bays] of index.streetCells) signatures.set(key, bays.map(bayPositionKey).sort().join(";"));
  return signatures;
}

function lotSignatures(index: BayIndex): Map<number, { signature: string; lot: LotBays }> {
  const signatures = new Map<number, { signature: string; lot: LotBays }>();
  for (const lot of index.lots) signatures.set(lot.lotBuildingId, { signature: `${lotReach(lot.lotBuildingId)}#${lot.bays.map(bayPositionKey).sort().join(";")}`, lot });
  return signatures;
}

function changedKeys<Key, Value>(before: Map<Key, Value>, after: Map<Key, Value>, same: (first: Value, second: Value) => boolean): Key[] {
  const changed: Key[] = [];
  for (const [key, value] of before) {
    const now = after.get(key);
    if (now === undefined || !same(value, now)) changed.push(key);
  }
  for (const key of after.keys()) if (!before.has(key)) changed.push(key);
  return changed;
}

function lotTouches(lot: LotBays, entry: CachedBayLists): boolean {
  if (lot.lotBuildingId === entry.ownerId) return true;
  const reach = Math.max(entry.searchMetres, lotReach(lot.lotBuildingId));
  const gapX = Math.max(0, lot.minX - entry.entrance.x, entry.entrance.x - lot.maxX);
  const gapZ = Math.max(0, lot.minZ - entry.entrance.z, entry.entrance.z - lot.maxZ);
  return Math.hypot(gapX, gapZ) <= reach;
}

function cellTouches([cellX, cellZ]: [number, number], entry: CachedBayLists): boolean {
  return cellX >= Math.floor((entry.entrance.x - entry.searchMetres) / BAY_CELL_METRES)
    && cellX <= Math.floor((entry.entrance.x + entry.searchMetres) / BAY_CELL_METRES)
    && cellZ >= Math.floor((entry.entrance.z - entry.searchMetres) / BAY_CELL_METRES)
    && cellZ <= Math.floor((entry.entrance.z + entry.searchMetres) / BAY_CELL_METRES);
}

function carryListsToNewBays(previousBays: BayPosition[], previousIndex: BayIndex, bays: BayPosition[], index: BayIndex): void {
  const newIdByPosition = new Map<string, number>();
  for (const bay of bays) {
    const key = bayPositionKey(bay);
    if (newIdByPosition.has(key)) {
      nearbyBayCache.lists.clear();
      return;
    }
    newIdByPosition.set(key, bay.id);
  }
  const newIdByPreviousId = new Map<number, number>();
  for (const bay of previousBays) {
    const newId = newIdByPosition.get(bayPositionKey(bay));
    if (newId !== undefined) newIdByPreviousId.set(bay.id, newId);
  }
  const changedCells = changedKeys(streetCellSignatures(previousIndex), streetCellSignatures(index), (first, second) => first === second).map((key) => key.split(",").map(Number) as [number, number]);
  const previousLots = lotSignatures(previousIndex);
  const currentLots = lotSignatures(index);
  const changedLots = changedKeys(previousLots, currentLots, (first, second) => first.signature === second.signature).flatMap((id) => [previousLots.get(id)?.lot, currentLots.get(id)?.lot]).filter((lot): lot is LotBays => lot !== undefined);
  const remap = (ids: number[]): number[] | null => {
    const mapped: number[] = [];
    for (const id of ids) {
      const newId = newIdByPreviousId.get(id);
      if (newId === undefined) return null;
      mapped.push(newId);
    }
    return mapped;
  };
  for (const [key, entry] of nearbyBayCache.lists) {
    if (changedCells.some((cell) => cellTouches(cell, entry)) || changedLots.some((lot) => lotTouches(lot, entry))) {
      nearbyBayCache.lists.delete(key);
      continue;
    }
    const nearby = remap(entry.nearby);
    const commuter = remap(entry.commuter);
    if (!nearby || !commuter) nearbyBayCache.lists.delete(key);
    else nearbyBayCache.lists.set(key, { ...entry, nearby, commuter });
  }
}

function cachedNearbyBays(inputs: LifeInputs, building: Building, role: LifeRole, entrance: { x: number; z: number }): NearbyBayLists {
  const version = inputs.baysVersion ?? -1;
  if (version < 0 || nearbyBayCache.version !== version || nearbyBayCache.bays !== inputs.bays) {
    const index = indexBays(inputs.bays);
    if (version >= 0 && nearbyBayCache.bays && nearbyBayCache.index) carryListsToNewBays(nearbyBayCache.bays, nearbyBayCache.index, inputs.bays, index);
    else nearbyBayCache.lists.clear();
    nearbyBayCache.version = version;
    nearbyBayCache.bays = inputs.bays;
    nearbyBayCache.index = index;
  }
  const key = `${building.id}|${building.typeId}|${entrance.x}|${entrance.z}`;
  const cached = version >= 0 ? nearbyBayCache.lists.get(key) : undefined;
  if (cached) return cached;
  const index = nearbyBayCache.index!;
  const lists: CachedBayLists = {
    nearby: nearbyBays(entrance, index, WALK_TO_PARKING_METRES, building.id),
    commuter: role === "home" ? [] : nearbyBays(entrance, index, COMMUTER_WALK_TO_PARKING_METRES, building.id),
    entrance: { ...entrance },
    ownerId: building.id,
    searchMetres: role === "home" ? WALK_TO_PARKING_METRES : COMMUTER_WALK_TO_PARKING_METRES,
  };
  if (version >= 0) nearbyBayCache.lists.set(key, lists);
  return lists;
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
  return Math.max(life.parkingSatisfaction, life.metroAccess ? METRO_MOBILITY : 0, life.railAccess ? RAIL_MOBILITY : 0, life.busAccess ? BUS_MOBILITY : 0);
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
  const transit = transitNetworkOf(inputs.buildings, inputs.elapsedMinutes, entranceOf, inputs.reachesRoad, inputs.servedRailStationIds);
  const byBuilding = new Map<number, BuildingLife>();
  for (const building of inputs.buildings) {
    const role = roleOf(building.typeId);
    const capacity = role === "home" ? residentCapacity(building.typeId) : role === "work" ? jobCapacity(building.typeId) : 0;
    const entrance = entranceOf(building);
    const isDone = isComplete(building, inputs.elapsedMinutes);
    const bayLists = cachedNearbyBays(inputs, building, role, entrance);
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
      nearbyBayIds: bayLists.nearby,
      commuterBayIds: bayLists.commuter,
      parkingDemand: isDone ? peakParkingDemand(building, capacity) : 0,
      parkingSupply: 0,
      parkingSatisfaction: 0,
      visitorsPerDay: isDone ? definitionOf(building.typeId).visitors ?? 0 : 0,
      privateParking: specOf(building.typeId).privateParking,
      nearbyNuisance: 0,
      nearbyGreenery: 0,
      metroAccess: metroStationNear(transit, entrance.x, entrance.z) !== null,
      railAccess: railStationNear(transit, entrance.x, entrance.z) !== null,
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
  const vacantHomesBy: Partial<Record<VacantHomeReason, number>> = {};
  for (const home of homes) {
    const appealTarget = home.target;
    home.target = Math.floor(home.target * limitFactor);
    if (home.complete) {
      const vacant = Math.max(0, home.capacity - home.occupants);
      if (home.blocker === "no-road" || home.blocker === "no-jobs" || home.blocker === "no-water" || home.blocker === "no-power") addTo(vacantHomesBy, home.blocker, vacant);
      else {
        const movingIn = Math.min(vacant, Math.max(0, home.target - home.occupants));
        const heldBack = Math.min(vacant - movingIn, Math.max(0, Math.ceil(appealTarget) - home.target));
        addTo(vacantHomesBy, "moving-in", movingIn);
        addTo(vacantHomesBy, binding.blocker as VacantHomeReason, heldBack);
        addTo(vacantHomesBy, "appeal", vacant - movingIn - heldBack);
      }
    }
    if (!home.blocker && limitFactor < 0.98 && home.occupants >= home.target) home.blocker = binding.blocker === "no-jobs" ? "jobs-full" : binding.blocker;
    if (!home.blocker && home.nearbyBayIds.length === 0 && !home.privateParking && !home.metroAccess && !home.railAccess && !home.busAccess) home.blocker = "no-parking";
  }

  const population = homes.reduce((total, home) => total + home.occupants, 0);
  const workforce = Math.round(population * WORKFORCE_SHARE);
  const staffable = workplaces.map((life) => {
    if (!life.complete) life.blocker = "construction";
    else if (!life.roadAccess) life.blocker = "no-road";
    return life.blocker ? 0 : life.capacity * workplaceStaffingShare(life);
  });
  const priorities = workplaces.map((life) => staffingPriorityOf(typeIdOf(inputs, life.buildingId)));
  const fillFactors = new Map<StaffingPriority, number>();
  let unassignedWorkers = workforce;
  for (const priority of STAFFING_PRIORITIES) {
    const wanted = staffable.reduce((total, value, index) => total + (priorities[index] === priority ? value : 0), 0);
    const factor = wanted > 0 ? Math.min(1, unassignedWorkers / wanted) : 1;
    fillFactors.set(priority, factor);
    unassignedWorkers = Math.max(0, unassignedWorkers - wanted * factor);
  }
  const openJobsBy: Partial<Record<OpenJobReason, number>> = {};
  workplaces.forEach((life, index) => {
    const fillFactor = fillFactors.get(priorities[index])!;
    life.target = Math.floor(staffable[index] * fillFactor);
    if (life.complete) {
      const open = Math.max(0, life.capacity - life.occupants);
      if (life.blocker === "no-road") addTo(openJobsBy, "no-road", open);
      else {
        const hiring = Math.min(open, Math.max(0, life.target - life.occupants));
        const noWorkers = Math.min(open - hiring, Math.max(0, Math.ceil(staffable[index]) - life.target));
        addTo(openJobsBy, "hiring", hiring);
        addTo(openJobsBy, "no-workers", noWorkers);
        addTo(openJobsBy, "hard-to-reach", open - hiring - noWorkers);
      }
    }
    if (!life.blocker && population === 0) life.blocker = "no-homes";
    else if (!life.blocker && life.target < life.capacity * 0.95 && fillFactor < 1) life.blocker = "no-workers";
    else if (!life.blocker && life.nearbyBayIds.length === 0 && life.commuterBayIds.length === 0 && !life.metroAccess && !life.railAccess && !life.busAccess) life.blocker = "no-parking";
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
  const transitCommuterShare = employed > 0 ? Math.min(1, (commute.metroRiders + commute.railRiders + commute.busRiders) / employed) : 0;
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
    vacantHomesBy,
    openJobsBy,
  };
}

const typeIdsByBuildings = new WeakMap<Building[], Map<number, string>>();

function typeIdOf(inputs: LifeInputs, buildingId: number): string {
  let typeIds = typeIdsByBuildings.get(inputs.buildings);
  if (!typeIds) {
    typeIds = new Map(inputs.buildings.map((building) => [building.id, building.typeId]));
    typeIdsByBuildings.set(inputs.buildings, typeIds);
  }
  return typeIds.get(buildingId)!;
}

type StaffingPriority = "utility" | "public-service" | "business";

const STAFFING_PRIORITIES: StaffingPriority[] = ["utility", "public-service", "business"];

function staffingPriorityOf(typeId: string): StaffingPriority {
  const definition = definitionOf(typeId);
  if ((definition.waterSupplyCubicMetresPerDay ?? 0) > 0 || (definition.powerSupplyMegawatts ?? 0) > 0) return "utility";
  return specOf(typeId).servesResidents > 0 ? "public-service" : "business";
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
  const jobShareWhere = (served: (life: BuildingLife) => boolean) => (staffTotal > 0 ? staffed.filter(served).reduce((total, life) => total + life.occupants, 0) / staffTotal : 0);
  const metroJobShare = jobShareWhere((life) => life.metroAccess);
  const railJobShare = jobShareWhere((life) => life.railAccess);
  const busJobShare = jobShareWhere((life) => life.busAccess);
  let walk = 0;
  let car = 0;
  let metro = 0;
  let rail = 0;
  let bus = 0;
  const homeSplits = new Map<BuildingLife, { metro: number; rail: number; bus: number }>();
  for (const home of homes) {
    if (home.occupants <= 0) continue;
    const averageDistance = staffTotal > 0 ? staffed.reduce((total, life) => total + Math.hypot(life.entranceX - home.entranceX, life.entranceZ - home.entranceZ) * life.occupants, 0) / staffTotal : 0;
    const walkShare = averageDistance < 300 ? 0.6 : averageDistance < 700 ? 0.3 : 0.08;
    const motorised = 1 - walkShare;
    const metroShare = home.metroAccess ? motorised * METRO_PREFERENCE * metroJobShare : 0;
    const railShare = home.railAccess ? (motorised - metroShare) * RAIL_PREFERENCE * railJobShare : 0;
    const busShare = home.busAccess ? (motorised - metroShare - railShare) * BUS_PREFERENCE * busJobShare : 0;
    const carShare = (motorised - metroShare - railShare - busShare) * Math.max(home.parkingSatisfaction, home.privateParking ? 1 : 0.5);
    homeSplits.set(home, { metro: metroShare, rail: railShare, bus: busShare });
    metro += metroShare * home.occupants;
    rail += railShare * home.occupants;
    bus += busShare * home.occupants;
    car += carShare * home.occupants;
    walk += (1 - metroShare - railShare - busShare - carShare) * home.occupants;
  }
  const scaleFor = (riders: number, capacity: number) => (riders > capacity / WORKFORCE_SHARE ? capacity / WORKFORCE_SHARE / riders : 1);
  const metroScale = scaleFor(metro, transit.metroCapacity);
  const railScale = scaleFor(rail, transit.railCapacity);
  const busScale = scaleFor(bus, transit.busCapacity);
  car += metro * (1 - metroScale) + rail * (1 - railScale) + bus * (1 - busScale);
  metro *= metroScale;
  rail *= railScale;
  bus *= busScale;
  for (const [home, split] of homeSplits) home.transitShare = split.metro * metroScale + split.rail * railScale + split.bus * busScale;
  const servedByTransit = (life: BuildingLife) => life.metroAccess || life.railAccess || life.busAccess;
  const servedStaff = staffed.filter(servedByTransit).reduce((total, life) => total + life.occupants, 0);
  const servedStaffTransitShare = servedStaff > 0 ? Math.min(MOST_STAFF_ON_TRANSIT, ((metro + rail + bus) * WORKFORCE_SHARE) / servedStaff) : 0;
  for (const life of staffed) if (servedByTransit(life)) life.transitShare = servedStaffTransitShare;
  const total = walk + car + metro + rail + bus;
  if (total <= 0) return { walkPercent: 0, carPercent: 0, metroPercent: 0, railPercent: 0, busPercent: 0, metroRiders: 0, railRiders: 0, busRiders: 0 };
  const percent = (value: number) => Math.round((value / total) * 100);
  const metroPercent = percent(metro);
  const railPercent = percent(rail);
  const busPercent = percent(bus);
  const walkPercent = percent(walk);
  return {
    walkPercent,
    carPercent: Math.max(0, 100 - walkPercent - metroPercent - railPercent - busPercent),
    metroPercent,
    railPercent,
    busPercent,
    metroRiders: Math.round(metro * WORKFORCE_SHARE),
    railRiders: Math.round(rail * WORKFORCE_SHARE),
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

export type ProblemKind = "homes-no-road" | "homes-unattractive" | "homes-no-parking" | "work-no-road" | "work-hard-to-reach";

export const PROBLEM_NOUNS: Record<ProblemKind, string> = {
  "homes-no-road": "homes with no road at the door",
  "homes-unattractive": "homes people don't want yet",
  "homes-no-parking": "homes with no parking nearby",
  "work-no-road": "workplaces with no road at the door",
  "work-hard-to-reach": "workplaces that are hard to reach",
};

const HELD_BACK_CITYWIDE: Array<LifeBlocker | null> = ["no-power", "no-water", "no-jobs", "jobs-full"];

function hasProblem(life: BuildingLife, kind: ProblemKind): boolean {
  if (!life.complete) return false;
  switch (kind) {
    case "homes-no-road":
      return life.role === "home" && !life.roadAccess;
    case "homes-unattractive":
      return life.role === "home" && life.roadAccess && !HELD_BACK_CITYWIDE.includes(life.blocker) && life.target < life.capacity && life.occupants < life.capacity;
    case "homes-no-parking":
      return life.role === "home" && life.nearbyBayIds.length === 0 && !life.privateParking;
    case "work-no-road":
      return life.role === "work" && !life.roadAccess;
    case "work-hard-to-reach":
      return life.role === "work" && life.roadAccess && workplaceStaffingShare(life) < 0.999 && life.occupants < life.capacity;
  }
}

export function problemBuildingIds(assessment: Pick<CityLifeAssessment, "byBuilding">, kind: ProblemKind): number[] {
  return [...assessment.byBuilding.values()]
    .filter((life) => hasProblem(life, kind))
    .sort((first, second) => second.capacity - second.occupants - (first.capacity - first.occupants) || first.buildingId - second.buildingId)
    .map((life) => life.buildingId);
}
