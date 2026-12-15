import { SERVICE_KINDS, type ServiceCoverage, type ServiceKind } from "../worldState";
import { buildingCentre, definitionOf, influenceRadiusMetres, isComplete, specOf, type Building, type InfluenceKind } from "./buildingTypes";

export interface BuildingTotals {
  housingCapacity: number;
  jobsTotal: number;
  upkeepUsd: number;
  services: Record<ServiceKind, ServiceCoverage>;
  entertainmentVarietyCount: number;
  completedCount: number;
  underConstructionCount: number;
}

export interface InfluenceSummary {
  kind: InfluenceKind;
  radiusMetres: number;
  homesInRange: Building[];
  homesOutOfRange: Building[];
  residentsInRange: number;
  servesResidents: number;
  cityCoveragePercent: number | null;
}

export function residentsOf(building: Building): number {
  return definitionOf(building.typeId).residents ?? 0;
}

function isHome(building: Building): boolean {
  return residentsOf(building) > 0;
}

function withinReach(service: Pick<Building, "typeId" | "facing" | "x" | "z">, home: Building, radiusMetres: number): boolean {
  const from = buildingCentre(service);
  const to = buildingCentre(home);
  return Math.hypot(from.x - to.x, from.z - to.z) <= radiusMetres;
}

export function computeBuildingTotals(buildings: Iterable<Building>, elapsedMinutes: number): BuildingTotals {
  const all = [...buildings];
  const complete = all.filter((building) => isComplete(building, elapsedMinutes));
  const homes = complete.filter(isHome);
  const totalResidents = homes.reduce((total, home) => total + residentsOf(home), 0);
  const services = {} as Record<ServiceKind, ServiceCoverage>;
  for (const kind of SERVICE_KINDS) {
    const providers = complete.filter((building) => specOf(building.typeId).influence === kind);
    const covered = homes.filter((home) => providers.some((provider) => withinReach(provider, home, influenceRadiusMetres(provider.typeId))));
    const coveredResidents = covered.reduce((total, home) => total + residentsOf(home), 0);
    const capacity = providers.reduce((total, provider) => total + specOf(provider.typeId).servesResidents, 0);
    services[kind] = {
      coveredHomesPercent: totalResidents > 0 ? (coveredResidents / totalResidents) * 100 : 0,
      capacityPercent: totalResidents > 0 ? Math.min(100, (capacity / totalResidents) * 100) : providers.length > 0 ? 100 : 0,
    };
  }
  const venueKinds = new Set(complete.filter((building) => specOf(building.typeId).entertainmentVenue).map((building) => building.typeId));
  return {
    housingCapacity: totalResidents,
    jobsTotal: complete.reduce((total, building) => total + (definitionOf(building.typeId).jobs ?? 0), 0),
    upkeepUsd: all.reduce((total, building) => total + definitionOf(building.typeId).upkeepMonthlyUsd, 0),
    services,
    entertainmentVarietyCount: venueKinds.size,
    completedCount: complete.length,
    underConstructionCount: all.length - complete.length,
  };
}

export function influenceSummary(source: Pick<Building, "id" | "typeId" | "facing" | "x" | "z">, buildings: Iterable<Building>, elapsedMinutes: number): InfluenceSummary | null {
  const kind = specOf(source.typeId).influence;
  const radiusMetres = influenceRadiusMetres(source.typeId);
  if (!kind || radiusMetres <= 0) return null;
  const all = [...buildings].filter((building) => building.id !== source.id);
  const homes = all.filter(isHome);
  const homesInRange = homes.filter((home) => withinReach(source, home, radiusMetres));
  const otherProviders = all.filter((building) => specOf(building.typeId).influence === kind && isComplete(building, elapsedMinutes));
  const homesOutOfRange = homes.filter((home) => !homesInRange.includes(home) && !otherProviders.some((provider) => withinReach(provider, home, influenceRadiusMetres(provider.typeId))));
  const totalResidents = homes.reduce((total, home) => total + residentsOf(home), 0);
  const coveredResidents = homes.filter((home) => !homesOutOfRange.includes(home)).reduce((total, home) => total + residentsOf(home), 0);
  return {
    kind,
    radiusMetres,
    homesInRange,
    homesOutOfRange,
    residentsInRange: homesInRange.reduce((total, home) => total + residentsOf(home), 0),
    servesResidents: specOf(source.typeId).servesResidents,
    cityCoveragePercent: totalResidents > 0 ? Math.round((coveredResidents / totalResidents) * 100) : null,
  };
}
