import { SERVICE_KINDS, type ServiceCoverage, type ServiceKind } from "../worldState";
import { definitionOf, isComplete, specOf, type Building, type InfluenceKind } from "./buildingTypes";

export interface BuildingTotals {
  housingCapacity: number;
  jobsTotal: number;
  upkeepUsd: number;
  entertainmentVarietyCount: number;
  completedCount: number;
  underConstructionCount: number;
}

export interface CapacitySummary {
  kind: ServiceKind;
  handlesResidents: number;
  fullyStaffedResidents: number;
  cityHandlesResidents: number;
  cityResidents: number;
  capacityPercent: number | null;
}

export const MINIMUM_STAFFED_SHARE = 0.25;

export function residentsOf(building: Building): number {
  return definitionOf(building.typeId).residents ?? 0;
}

export function serviceKindOf(influence: InfluenceKind | null): ServiceKind | null {
  if (influence === null || influence === "transport") return null;
  return influence;
}

export function staffedShare(building: Building): number {
  const jobs = definitionOf(building.typeId).jobs ?? 0;
  if (jobs <= 0) return 1;
  return MINIMUM_STAFFED_SHARE + (1 - MINIMUM_STAFFED_SHARE) * Math.min(1, (building.occupants ?? 0) / jobs);
}

export function residentsHandled(building: Building): number {
  return Math.round(specOf(building.typeId).servesResidents * staffedShare(building));
}

export function computeBuildingTotals(buildings: Iterable<Building>, elapsedMinutes: number): BuildingTotals {
  const all = [...buildings];
  const complete = all.filter((building) => isComplete(building, elapsedMinutes));
  const venueKinds = new Set(complete.filter((building) => specOf(building.typeId).entertainmentVenue).map((building) => building.typeId));
  return {
    housingCapacity: complete.reduce((total, building) => total + residentsOf(building), 0),
    jobsTotal: complete.reduce((total, building) => total + (definitionOf(building.typeId).jobs ?? 0), 0),
    upkeepUsd: all.reduce((total, building) => total + definitionOf(building.typeId).upkeepMonthlyUsd, 0),
    entertainmentVarietyCount: venueKinds.size,
    completedCount: complete.length,
    underConstructionCount: all.length - complete.length,
  };
}

export function serviceCapacities(buildings: Iterable<Building>, elapsedMinutes: number, residents: number): Record<ServiceKind, ServiceCoverage> {
  const services = {} as Record<ServiceKind, ServiceCoverage>;
  for (const kind of SERVICE_KINDS) services[kind] = { capacity: 0, capacityPercent: 0 };
  for (const building of buildings) {
    const kind = serviceKindOf(specOf(building.typeId).influence);
    if (!kind || !isComplete(building, elapsedMinutes)) continue;
    services[kind].capacity += residentsHandled(building);
  }
  for (const kind of SERVICE_KINDS) {
    const service = services[kind];
    service.capacityPercent = residents > 0 ? Math.round((service.capacity / residents) * 100) : service.capacity > 0 ? 100 : 0;
  }
  return services;
}

export function capacitySummary(source: Building, buildings: Iterable<Building>, elapsedMinutes: number, residents: number): CapacitySummary | null {
  const kind = serviceKindOf(specOf(source.typeId).influence);
  if (!kind) return null;
  const others = [...buildings].filter((building) => building.id !== source.id);
  const handles = residentsHandled(source);
  const cityHandles = serviceCapacities(others, elapsedMinutes, residents)[kind].capacity + handles;
  return {
    kind,
    handlesResidents: handles,
    fullyStaffedResidents: specOf(source.typeId).servesResidents,
    cityHandlesResidents: cityHandles,
    cityResidents: residents,
    capacityPercent: residents > 0 ? Math.round((cityHandles / residents) * 100) : null,
  };
}
