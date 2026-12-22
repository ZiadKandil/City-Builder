import type { Building } from "../buildings/buildingTypes";
import { specOf } from "../buildings/buildingTypes";
import type { LandView } from "../land/landTypes";

export type TourismLimit = "no-hotels" | "no-gateway" | "attractions" | "beds" | "gateways" | null;

export interface TourismStatistics {
  touristsStaying: number;
  arrivalsPerDay: number;
  attractionPerDay: number;
  gatewayPerDay: number;
  hotelRooms: number;
  hotelBeds: number;
  hotelOccupancyPercent: number;
  airportCount: number;
  airportPassengersPerDay: number;
  flightsPerDay: number;
  portCount: number;
  cargoShipsPerWeek: number;
  marinaBerths: number;
  yachtsVisitingPerDay: number;
  touristSpendingMonthlyUsd: number;
  limitedBy: TourismLimit;
}

export interface TourismInputs {
  buildings: readonly Building[];
  isOperating: (building: Building) => boolean;
  land: LandView & { all(): Iterable<{ surface?: string; water?: boolean; height?: number }> };
  population: number;
  industryJobs: number;
}

export const HOTEL_ROOMS: Record<string, number> = { guesthouse: 10, "city-hotel": 220, "beach-resort": 360 };
export const MARINA_BERTHS = 36;
const GUESTS_PER_ROOM = 1.8;
const AVERAGE_STAY_NIGHTS = 3;
const SPENDING_PER_TOURIST_NIGHT_USD = 160;
const DAYS_PER_MONTH = 30;
const HIGHWAY_VISITORS_PER_DAY = 70;
const TRAIN_VISITORS_PER_DAY = 140;
const AIRPORT_VISITORS_PER_DAY = 2600;
const MARINA_VISITORS_PER_DAY = 45;
const BASE_ATTRACTION_PER_DAY = 25;
const SEATS_PER_FLIGHT = 160;
const LOAD_FACTOR = 0.82;
const RESIDENT_FLIGHTS_SHARE_PER_DAY = 0.004;
const MINIMUM_FLIGHTS_PER_AIRPORT = 6;
const CARGO_SHIPS_BASE_PER_WEEK = 2;
const INDUSTRY_JOBS_PER_EXTRA_SHIP = 700;
const MAXIMUM_SHIPS_PER_PORT_PER_WEEK = 14;

const ATTRACTION_PER_DAY: Record<string, number> = {
  museum: 260,
  theatre: 200,
  "observation-tower": 320,
  "botanical-garden": 200,
  "shopping-mall": 240,
  cinema: 60,
  "gym-sports": 30,
  "bowling-arcade": 40,
  restaurant: 30,
  cafe: 12,
  bakery: 10,
  "fountain-plaza": 40,
  "clock-tower": 90,
  "city-hall": 60,
  "yacht-marina": 180,
  "beach-resort": 260,
  "city-hotel": 40,
  park: 25,
  pond: 30,
  "urban-forest": 25,
  "sports-field": 20,
};

const BEACH_ATTRACTION_PER_TILE = 5;
const MAXIMUM_BEACH_ATTRACTION = 700;
const WATER_ATTRACTION_PER_TILE = 0.8;
const MAXIMUM_WATER_ATTRACTION = 360;
const MOUNTAIN_ATTRACTION_PER_TILE = 0.6;
const MAXIMUM_MOUNTAIN_ATTRACTION = 260;

export function emptyTourism(): TourismStatistics {
  return {
    touristsStaying: 0,
    arrivalsPerDay: 0,
    attractionPerDay: 0,
    gatewayPerDay: HIGHWAY_VISITORS_PER_DAY,
    hotelRooms: 0,
    hotelBeds: 0,
    hotelOccupancyPercent: 0,
    airportCount: 0,
    airportPassengersPerDay: 0,
    flightsPerDay: 0,
    portCount: 0,
    cargoShipsPerWeek: 0,
    marinaBerths: 0,
    yachtsVisitingPerDay: 0,
    touristSpendingMonthlyUsd: 0,
    limitedBy: "no-hotels",
  };
}

export interface LandScenery {
  beachTiles: number;
  waterTiles: number;
  mountainTiles: number;
}

export function landScenery(land: TourismInputs["land"]): LandScenery {
  let beachTiles = 0;
  let waterTiles = 0;
  let mountainTiles = 0;
  for (const tile of land.all()) {
    if (tile.water) waterTiles++;
    else if (tile.surface === "beach") beachTiles++;
    if ((tile.height ?? 0) >= 2) mountainTiles++;
  }
  return { beachTiles, waterTiles, mountainTiles };
}

export function sceneryAttraction(scenery: LandScenery): number {
  return (
    Math.min(MAXIMUM_BEACH_ATTRACTION, scenery.beachTiles * BEACH_ATTRACTION_PER_TILE) +
    Math.min(MAXIMUM_WATER_ATTRACTION, scenery.waterTiles * WATER_ATTRACTION_PER_TILE) +
    Math.min(MAXIMUM_MOUNTAIN_ATTRACTION, scenery.mountainTiles * MOUNTAIN_ATTRACTION_PER_TILE)
  );
}

export function assessTourism(inputs: TourismInputs, scenery: LandScenery): TourismStatistics {
  const result = emptyTourism();
  let attraction = BASE_ATTRACTION_PER_DAY + sceneryAttraction(scenery);
  let gateway = HIGHWAY_VISITORS_PER_DAY;
  let airportGateway = 0;
  for (const building of inputs.buildings) {
    if (!inputs.isOperating(building)) continue;
    const type = building.typeId;
    attraction += ATTRACTION_PER_DAY[type] ?? (specOf(type).greenery > 0 ? 15 * specOf(type).greenery : 0);
    result.hotelRooms += HOTEL_ROOMS[type] ?? 0;
    if (type === "airport") {
      result.airportCount++;
      airportGateway += AIRPORT_VISITORS_PER_DAY;
    } else if (type === "train-station") gateway += TRAIN_VISITORS_PER_DAY;
    else if (type === "yacht-marina") {
      result.marinaBerths += MARINA_BERTHS;
      gateway += MARINA_VISITORS_PER_DAY;
    } else if (type === "port") result.portCount++;
  }
  gateway += airportGateway;
  result.hotelBeds = Math.round(result.hotelRooms * GUESTS_PER_ROOM);
  result.attractionPerDay = Math.round(attraction);
  result.gatewayPerDay = gateway;
  const bedLimit = result.hotelBeds / AVERAGE_STAY_NIGHTS;
  const arrivals = Math.max(0, Math.min(attraction, gateway, bedLimit));
  result.arrivalsPerDay = Math.round(arrivals);
  result.touristsStaying = Math.round(Math.min(result.hotelBeds, arrivals * AVERAGE_STAY_NIGHTS));
  result.hotelOccupancyPercent = result.hotelBeds > 0 ? Math.round((result.touristsStaying / result.hotelBeds) * 100) : 0;
  result.touristSpendingMonthlyUsd = Math.round(result.touristsStaying * SPENDING_PER_TOURIST_NIGHT_USD * DAYS_PER_MONTH);
  if (result.airportCount > 0) {
    const flownShare = gateway > 0 ? airportGateway / gateway : 0;
    const residentsFlying = inputs.population * RESIDENT_FLIGHTS_SHARE_PER_DAY;
    result.airportPassengersPerDay = Math.round(arrivals * flownShare * 2 + residentsFlying * 2);
    result.flightsPerDay = Math.max(MINIMUM_FLIGHTS_PER_AIRPORT * result.airportCount, Math.ceil(result.airportPassengersPerDay / (SEATS_PER_FLIGHT * LOAD_FACTOR)));
  }
  if (result.portCount > 0) {
    const perPort = Math.min(MAXIMUM_SHIPS_PER_PORT_PER_WEEK, CARGO_SHIPS_BASE_PER_WEEK + Math.floor(inputs.industryJobs / INDUSTRY_JOBS_PER_EXTRA_SHIP / result.portCount));
    result.cargoShipsPerWeek = perPort * result.portCount;
  }
  result.yachtsVisitingPerDay = Math.round(Math.min(result.marinaBerths * 0.4, arrivals * 0.03 + result.marinaBerths * 0.15));
  if (result.hotelRooms === 0) result.limitedBy = "no-hotels";
  else if (bedLimit <= Math.min(attraction, gateway)) result.limitedBy = "beds";
  else if (attraction <= gateway) result.limitedBy = "attractions";
  else result.limitedBy = result.airportCount === 0 ? "no-gateway" : "gateways";
  return result;
}
