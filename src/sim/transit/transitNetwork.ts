import { definitionOf, isComplete, type Building } from "../buildings/buildingTypes";
import { METRES_PER_TILE } from "../units";

export type TransitMode = "metro" | "bus";

export interface TransitStop {
  buildingId: number;
  mode: TransitMode;
  x: number;
  z: number;
}

export interface TransitNetwork {
  metroStations: TransitStop[];
  busDepots: TransitStop[];
  metroRunning: boolean;
  busRunning: boolean;
  metroCapacity: number;
  busCapacity: number;
}

export const METRO_STATION_TYPE = "metro-station";
export const BUS_DEPOT_TYPE = "bus-depot";
export const METRO_RIDERS_PER_STATION = 2500;
export const BUS_RIDERS_PER_DEPOT = 1200;
export const MINIMUM_METRO_STATIONS = 2;

export function transitModeOf(typeId: string): TransitMode | null {
  if (typeId === METRO_STATION_TYPE) return "metro";
  if (typeId === BUS_DEPOT_TYPE) return "bus";
  return null;
}

export function transitReachMetres(typeId: string): number {
  return (definitionOf(typeId).influenceRadiusTiles ?? 0) * METRES_PER_TILE;
}

export const NO_TRANSIT: TransitNetwork = { metroStations: [], busDepots: [], metroRunning: false, busRunning: false, metroCapacity: 0, busCapacity: 0 };

export function transitNetworkOf(buildings: Iterable<Building>, elapsedMinutes: number, entranceOf: (building: Building) => { x: number; z: number }, reachesRoad: (building: Building) => boolean): TransitNetwork {
  const metroStations: TransitStop[] = [];
  const busDepots: TransitStop[] = [];
  for (const building of buildings) {
    const mode = transitModeOf(building.typeId);
    if (!mode || !isComplete(building, elapsedMinutes) || !reachesRoad(building)) continue;
    const entrance = entranceOf(building);
    const stop = { buildingId: building.id, mode, x: entrance.x, z: entrance.z };
    if (mode === "metro") metroStations.push(stop);
    else busDepots.push(stop);
  }
  const metroRunning = metroStations.length >= MINIMUM_METRO_STATIONS;
  return {
    metroStations,
    busDepots,
    metroRunning,
    busRunning: busDepots.length > 0,
    metroCapacity: metroRunning ? metroStations.length * METRO_RIDERS_PER_STATION : 0,
    busCapacity: busDepots.length * BUS_RIDERS_PER_DEPOT,
  };
}

function nearestWithin(stops: TransitStop[], x: number, z: number, reachMetres: number): TransitStop | null {
  let best: TransitStop | null = null;
  let bestDistance = reachMetres;
  for (const stop of stops) {
    const distance = Math.hypot(stop.x - x, stop.z - z);
    if (distance <= bestDistance) {
      best = stop;
      bestDistance = distance;
    }
  }
  return best;
}

export function metroStationNear(network: TransitNetwork, x: number, z: number): TransitStop | null {
  return network.metroRunning ? nearestWithin(network.metroStations, x, z, transitReachMetres(METRO_STATION_TYPE)) : null;
}

export function busServiceNear(network: TransitNetwork, x: number, z: number): TransitStop | null {
  return network.busRunning ? nearestWithin(network.busDepots, x, z, transitReachMetres(BUS_DEPOT_TYPE)) : null;
}

export function metroLineOrder(stations: TransitStop[]): TransitStop[] {
  if (stations.length <= 2) return [...stations];
  const westmost = stations.reduce((best, station) => (station.x + station.z < best.x + best.z ? station : best));
  const ordered = [westmost];
  const remaining = stations.filter((station) => station !== westmost);
  while (remaining.length > 0) {
    const last = ordered[ordered.length - 1];
    remaining.sort((first, second) => Math.hypot(first.x - last.x, first.z - last.z) - Math.hypot(second.x - last.x, second.z - last.z));
    ordered.push(remaining.shift()!);
  }
  return ordered;
}
