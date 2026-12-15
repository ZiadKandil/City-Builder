import type { RoadTile } from "./roads/roadTypes";

export type GameSpeed = 0 | 1 | 2 | 4;

export interface CameraState {
  targetX: number;
  targetZ: number;
  viewHeightMetres: number;
  rotationQuarterTurns: number;
}

export type ServiceKind = "police" | "fire" | "health" | "education" | "parks" | "civic" | "entertainment";

export const SERVICE_KINDS: ServiceKind[] = ["police", "fire", "health", "education", "parks", "civic", "entertainment"];

export interface ServiceCoverage {
  coveredHomesPercent: number;
  capacityPercent: number;
}

export interface CityStatistics {
  population: number;
  housingCapacity: number;
  jobsFilled: number;
  jobsTotal: number;
  parkingUsed: number;
  parkingTotal: number;
  happinessPercent: number | null;
  monthlyBalanceUsd: number;
  monthlyIncomeUsd: number;
  monthlyUpkeepUsd: number;
  services: Record<ServiceKind, ServiceCoverage>;
  entertainmentVarietyCount: number;
  trafficCongestionPercent: number;
  pollutionPercent: number;
  povertyPercent: number;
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
}

export function createEmptyStatistics(): CityStatistics {
  return {
    population: 0,
    housingCapacity: 0,
    jobsFilled: 0,
    jobsTotal: 0,
    parkingUsed: 0,
    parkingTotal: 0,
    happinessPercent: null,
    monthlyBalanceUsd: 0,
    monthlyIncomeUsd: 0,
    monthlyUpkeepUsd: 0,
    services: createEmptyServiceCoverage(),
    entertainmentVarietyCount: 0,
    trafficCongestionPercent: 0,
    pollutionPercent: 0,
    povertyPercent: 0,
  };
}

export function createEmptyServiceCoverage(): Record<ServiceKind, ServiceCoverage> {
  const services = {} as Record<ServiceKind, ServiceCoverage>;
  for (const kind of SERVICE_KINDS) services[kind] = { coveredHomesPercent: 0, capacityPercent: 0 };
  return services;
}

export function createNewWorld(seed: number, cityName: string, cityId: string, nowIso: string): WorldState {
  return {
    cityId,
    cityName,
    seed,
    foundedAtIso: nowIso,
    elapsedGameMinutes: 0,
    speed: 1,
    camera: { targetX: 0, targetZ: 0, viewHeightMetres: 220, rotationQuarterTurns: 0 },
    statistics: createEmptyStatistics(),
    roads: [],
  };
}
