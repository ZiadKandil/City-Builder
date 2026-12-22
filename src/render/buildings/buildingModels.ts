import type { BuildingModel } from "./modelKit";
import { apartmentBuilding, apartmentTower, bank, cornerShops, factory, officeBlock, supermarket } from "./homeAndWorkModels";
import { cityHall, communityCentre, fireStation, hospital, park, policeStation, school } from "./civicModels";
import { carPlant, chemicalPlant, foodProcessing, logisticsDepot, recyclingCentre, steelMill, warehouse, workshop } from "./industryModels";
import { gatedCompound, officeSkyscraper, residentialSkyscraper, techPark, villa } from "./towerAndLuxuryModels";
import { gasPowerPlant, pumpingStation, solarFarm, waterTower, waterTreatment, windTurbine } from "./utilityModels";
import { parkingGarage, parkingLot } from "./parkingModels";
import { house, townhouses } from "./houseModels";
import { airport, beachResort, cargoPort, cityHotel, guesthouse, yachtMarina } from "./tourismModels";
import { busDepot, metroStation, trainStation } from "./transitModels";
import { botanicalGarden, communityGarden, dogPark, playground, pond, skatePark, sportsField, urbanForest } from "./natureModels";
import { bakery, bowlingArcade, cafe, cinema, clockTower, fountainPlaza, gymSports, museum, observationTower, restaurant, shoppingMall, theatre } from "./leisureModels";

export const MODEL_VARIANTS = 4;

const MODEL_BUILDERS: Record<string, (variant: number) => BuildingModel> = {
  "apartment-building": apartmentBuilding,
  "apartment-tower": apartmentTower,
  "corner-shops": cornerShops,
  house,
  townhouses,
  guesthouse,
  "city-hotel": cityHotel,
  "beach-resort": beachResort,
  "yacht-marina": yachtMarina,
  airport,
  port: cargoPort,
  supermarket,
  "office-block": officeBlock,
  bank: () => bank(),
  factory: () => factory(),
  "city-hall": () => cityHall(),
  "police-station": () => policeStation(),
  "fire-station": () => fireStation(),
  hospital: () => hospital(),
  school: () => school(),
  "community-centre": () => communityCentre(),
  park,
  cafe,
  bakery: () => bakery(),
  restaurant,
  cinema: () => cinema(),
  "shopping-mall": () => shoppingMall(),
  theatre: () => theatre(),
  "gym-sports": () => gymSports(),
  "bowling-arcade": () => bowlingArcade(),
  museum: () => museum(),
  "fountain-plaza": () => fountainPlaza(),
  "clock-tower": () => clockTower(),
  "observation-tower": () => observationTower(),
  "residential-skyscraper": residentialSkyscraper,
  villa,
  "gated-compound": () => gatedCompound(),
  "office-skyscraper": officeSkyscraper,
  "tech-park": () => techPark(),
  workshop: () => workshop(),
  warehouse,
  "logistics-depot": () => logisticsDepot(),
  "food-processing": () => foodProcessing(),
  "recycling-centre": () => recyclingCentre(),
  "chemical-plant": () => chemicalPlant(),
  "steel-mill": () => steelMill(),
  "car-plant": () => carPlant(),
  "water-tower": () => waterTower(),
  "pumping-station": () => pumpingStation(),
  "water-treatment": () => waterTreatment(),
  "wind-turbine": () => windTurbine(),
  "solar-farm": () => solarFarm(),
  "gas-power-plant": () => gasPowerPlant(),
  "bus-depot": () => busDepot(),
  "metro-station": () => metroStation(),
  "train-station": () => trainStation(),
  playground: () => playground(),
  "parking-lot": () => parkingLot(),
  "parking-garage": () => parkingGarage(),
  "community-garden": () => communityGarden(),
  "dog-park": () => dogPark(),
  "skate-park": () => skatePark(),
  "sports-field": () => sportsField(),
  pond: () => pond(),
  "urban-forest": () => urbanForest(),
  "botanical-garden": () => botanicalGarden(),
};

const VARIED_TYPES = new Set(["house", "townhouses", "guesthouse", "city-hotel", "beach-resort", "yacht-marina", "airport", "port", "apartment-building", "apartment-tower", "corner-shops", "supermarket", "office-block", "park", "cafe", "restaurant", "residential-skyscraper", "office-skyscraper", "villa", "warehouse"]);
const cache = new Map<string, BuildingModel>();

export function modelVariant(typeId: string, variant: number): number {
  return VARIED_TYPES.has(typeId) ? ((variant % MODEL_VARIANTS) + MODEL_VARIANTS) % MODEL_VARIANTS : 0;
}

export function modelKey(typeId: string, variant: number): string {
  return `${typeId}:${modelVariant(typeId, variant)}`;
}

export function hasModel(typeId: string): boolean {
  return typeId in MODEL_BUILDERS;
}

export function buildingModel(typeId: string, variant: number): BuildingModel {
  const key = modelKey(typeId, variant);
  let model = cache.get(key);
  if (!model) {
    model = MODEL_BUILDERS[typeId](modelVariant(typeId, variant));
    cache.set(key, model);
  }
  return model;
}
