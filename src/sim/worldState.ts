import type { TourismStatistics } from "./tourism/tourism";
import type { IncidentTally } from "./services/incidents";
import type { Biome, LandTile } from "./land/landTypes";
import type { OpenJobReason, VacantHomeReason } from "./life/cityLife";
import { NORTH, SOUTH, type RoadTile } from "./roads/roadTypes";
import type { Building } from "./buildings/buildingTypes";
import type { RailTile } from "./rail/railTypes";
import { HIGHWAY_SOUTH_EDGE_Z, SOUTH_CONNECTION_ROW } from "./highway/highwayLayout";

export type GameSpeed = 0 | 1 | 2 | 4;

export interface CameraState {
  targetX: number;
  targetZ: number;
  viewHeightMetres: number;
  rotationQuarterTurns: number;
}

export type ServiceKind = "police" | "fire" | "health" | "education" | "parks" | "civic" | "entertainment" | "banking";

export const SERVICE_KINDS: ServiceKind[] = ["police", "fire", "health", "education", "parks", "civic", "entertainment", "banking"];

export interface ServiceCoverage {
  capacity: number;
  capacityPercent: number;
}

export interface CityStatistics {
  population: number;
  housingCapacity: number;
  jobsFilled: number;
  jobsTotal: number;
  parkingUsed: number;
  parkingTotal: number;
  parkingStreetBays: number;
  happinessPercent: number | null;
  monthlyBalanceUsd: number;
  monthlyIncomeUsd: number;
  monthlyUpkeepUsd: number;
  services: Record<ServiceKind, ServiceCoverage>;
  entertainmentVarietyCount: number;
  trafficCongestionPercent: number;
  pollutionPercent: number;
  povertyPercent: number;
  workforce: number;
  parkingDemand: number;
  circlingDrivers: number;
  homesWithoutParking: number;
  vacantHomesBy?: Partial<Record<VacantHomeReason, number>>;
  openJobsBy?: Partial<Record<OpenJobReason, number>>;
  commuteWalkPercent: number;
  commuteCarPercent: number;
  commuteMetroPercent: number;
  commuteRailPercent: number;
  commuteBusPercent: number;
  waterSupply: number;
  waterDemand: number;
  powerSupply: number;
  powerDemand: number;
  incidents?: IncidentTally;
  tourism?: TourismStatistics;
}

export interface WorldState {
  cityId: string;
  cityName: string;
  seed: number;
  foundedAtIso: string;
  elapsedGameMinutes: number;
  speed: GameSpeed;
  camera: CameraState;
  statistics: CityStatistics;
  roads: RoadTile[];
  rails: RailTile[];
  buildings: Building[];
  land: LandTile[];
  biome: Biome;
}

export function createEmptyStatistics(): CityStatistics {
  return {
    population: 0,
    housingCapacity: 0,
    jobsFilled: 0,
    jobsTotal: 0,
    parkingUsed: 0,
    parkingTotal: 0,
    parkingStreetBays: 0,
    happinessPercent: null,
    monthlyBalanceUsd: 0,
    monthlyIncomeUsd: 0,
    monthlyUpkeepUsd: 0,
    services: createEmptyServiceCoverage(),
    entertainmentVarietyCount: 0,
    trafficCongestionPercent: 0,
    pollutionPercent: 0,
    povertyPercent: 0,
    ...createEmptyCityLifeStatistics(),
    ...createEmptyUtilityStatistics(),
  };
}

export function createEmptyCityLifeStatistics(): Pick<CityStatistics, "workforce" | "parkingDemand" | "circlingDrivers" | "homesWithoutParking" | "commuteWalkPercent" | "commuteCarPercent" | "commuteMetroPercent" | "commuteRailPercent" | "commuteBusPercent"> {
  return { workforce: 0, parkingDemand: 0, circlingDrivers: 0, homesWithoutParking: 0, commuteWalkPercent: 0, commuteCarPercent: 0, commuteMetroPercent: 0, commuteRailPercent: 0, commuteBusPercent: 0 };
}

export function createEmptyUtilityStatistics(): Pick<CityStatistics, "waterSupply" | "waterDemand" | "powerSupply" | "powerDemand"> {
  return { waterSupply: 0, waterDemand: 0, powerSupply: 0, powerDemand: 0 };
}

export function createEmptyServiceCoverage(): Record<ServiceKind, ServiceCoverage> {
  const services = {} as Record<ServiceKind, ServiceCoverage>;
  for (const kind of SERVICE_KINDS) services[kind] = { capacity: 0, capacityPercent: 0 };
  return services;
}

export function createNewWorld(seed: number, cityName: string, cityId: string, nowIso: string, biome: Biome = "grassland"): WorldState {
  return {
    cityId,
    cityName,
    seed,
    foundedAtIso: nowIso,
    elapsedGameMinutes: 0,
    speed: 1,
    camera: { targetX: 8, targetZ: HIGHWAY_SOUTH_EDGE_Z + 8, viewHeightMetres: 220, rotationQuarterTurns: 0 },
    statistics: createEmptyStatistics(),
    roads: createEntranceAvenue(),
    rails: [],
    buildings: [],
    land: [],
    biome,
  };
}

const ENTRANCE_AVENUE_TILES = 3;

export function createEntranceAvenue(): RoadTile[] {
  const tiles: RoadTile[] = [];
  for (let step = 0; step < ENTRANCE_AVENUE_TILES; step++) {
    const isLast = step === ENTRANCE_AVENUE_TILES - 1;
    tiles.push({ x: 0, z: SOUTH_CONNECTION_ROW + step, kind: "avenue", connections: NORTH | (isLast ? 0 : SOUTH), pavement: true, parking: false, lanesPerDirection: 2, trafficLights: false, crossing: false, cityGate: false });
  }
  return tiles;
}
