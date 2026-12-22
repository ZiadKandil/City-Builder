export type ToolCategory = "land" | "roads" | "traffic" | "homes" | "work" | "services" | "utilities" | "fun" | "places";

export type CostUnit = "tile" | "each" | "lane-tile";

export interface ToolDefinition {
  id: string;
  category: ToolCategory;
  name: string;
  costUsd: number;
  costUnit: CostUnit;
  upkeepMonthlyUsd: number;
  residents?: number;
  jobs?: number;
  visitors?: number;
  parkingBays?: number;
  footprintTiles?: { width: number; depth: number };
  influenceRadiusTiles?: number;
  waterSupplyCubicMetresPerDay?: number;
  powerSupplyMegawatts?: number;
  unlocked: boolean;
}

export const CATEGORY_LABELS: Record<ToolCategory, string> = {
  land: "Land",
  roads: "Roads",
  traffic: "Traffic",
  homes: "Homes",
  work: "Work",
  services: "Services",
  utilities: "Utility",
  fun: "Fun",
  places: "Parks",
};

export const CATEGORY_ORDER: ToolCategory[] = ["land", "roads", "traffic", "homes", "work", "services", "utilities", "fun", "places"];

function tool(definition: Omit<ToolDefinition, "unlocked"> & { unlocked?: boolean }): ToolDefinition {
  return { unlocked: false, ...definition };
}

export const TOOL_CATALOG: ToolDefinition[] = [
  tool({ id: "zone-homes", category: "land", unlocked: true, name: "Home Zone", costUsd: 0, costUnit: "tile", upkeepMonthlyUsd: 0 }),
  tool({ id: "zone-shops", category: "land", unlocked: true, name: "Shop Zone", costUsd: 0, costUnit: "tile", upkeepMonthlyUsd: 0 }),
  tool({ id: "zone-industry", category: "land", unlocked: true, name: "Industry Zone", costUsd: 0, costUnit: "tile", upkeepMonthlyUsd: 0 }),
  tool({ id: "zone-remove", category: "land", unlocked: true, name: "Remove Zone", costUsd: 0, costUnit: "tile", upkeepMonthlyUsd: 0 }),
  tool({ id: "land-raise", category: "land", unlocked: true, name: "Raise Land", costUsd: 700, costUnit: "tile", upkeepMonthlyUsd: 0 }),
  tool({ id: "land-lower", category: "land", unlocked: true, name: "Lower Land", costUsd: 500, costUnit: "tile", upkeepMonthlyUsd: 0 }),
  tool({ id: "land-flatten", category: "land", unlocked: true, name: "Flatten", costUsd: 500, costUnit: "tile", upkeepMonthlyUsd: 0 }),
  tool({ id: "land-lake", category: "land", unlocked: true, name: "Lake", costUsd: 350, costUnit: "tile", upkeepMonthlyUsd: 0 }),
  tool({ id: "land-sea", category: "land", unlocked: true, name: "Sea", costUsd: 300, costUnit: "tile", upkeepMonthlyUsd: 0 }),
  tool({ id: "land-river", category: "land", unlocked: true, name: "River", costUsd: 350, costUnit: "tile", upkeepMonthlyUsd: 0 }),
  tool({ id: "land-grass", category: "land", unlocked: true, name: "Grass", costUsd: 40, costUnit: "tile", upkeepMonthlyUsd: 0 }),
  tool({ id: "land-forest", category: "land", unlocked: true, name: "Forest", costUsd: 40, costUnit: "tile", upkeepMonthlyUsd: 0 }),
  tool({ id: "land-desert", category: "land", unlocked: true, name: "Desert Sand", costUsd: 40, costUnit: "tile", upkeepMonthlyUsd: 0 }),
  tool({ id: "land-beach", category: "land", unlocked: true, name: "Beach", costUsd: 40, costUnit: "tile", upkeepMonthlyUsd: 0 }),
  tool({ id: "land-snow", category: "land", unlocked: true, name: "Snow", costUsd: 40, costUnit: "tile", upkeepMonthlyUsd: 0 }),
  tool({ id: "land-rock", category: "land", unlocked: true, name: "Rock", costUsd: 40, costUnit: "tile", upkeepMonthlyUsd: 0 }),
  tool({ id: "footpath", category: "roads", unlocked: true, name: "Footpath", costUsd: 250, costUnit: "tile", upkeepMonthlyUsd: 1 }),
  tool({ id: "small-street", category: "roads", unlocked: true, name: "Small Street", costUsd: 600, costUnit: "tile", upkeepMonthlyUsd: 4 }),
  tool({ id: "street", category: "roads", unlocked: true, name: "Street", costUsd: 900, costUnit: "tile", upkeepMonthlyUsd: 6 }),
  tool({ id: "street-parking", category: "roads", unlocked: true, name: "Street + Parking", costUsd: 1400, costUnit: "tile", upkeepMonthlyUsd: 9, parkingBays: 4 }),
  tool({ id: "avenue", category: "roads", unlocked: true, name: "Avenue", costUsd: 2200, costUnit: "tile", upkeepMonthlyUsd: 14 }),
  tool({ id: "slip-roads", category: "roads", unlocked: true, name: "Slip Roads", costUsd: 48000, costUnit: "each", upkeepMonthlyUsd: 120 }),
  tool({ id: "rail", category: "roads", unlocked: true, name: "Railway", costUsd: 3000, costUnit: "tile", upkeepMonthlyUsd: 18 }),
  tool({ id: "add-pavement", category: "roads", unlocked: true, name: "Add Pavement", costUsd: 300, costUnit: "tile", upkeepMonthlyUsd: 1 }),
  tool({ id: "add-parking-lanes", category: "roads", unlocked: true, name: "Add Parking Lanes", costUsd: 650, costUnit: "tile", upkeepMonthlyUsd: 3, parkingBays: 4 }),
  tool({ id: "widen", category: "roads", unlocked: true, name: "Widen Road", costUsd: 500, costUnit: "lane-tile", upkeepMonthlyUsd: 3 }),
  tool({ id: "remove-road", category: "roads", unlocked: true, name: "Remove Road", costUsd: 0, costUnit: "tile", upkeepMonthlyUsd: 0 }),
  tool({ id: "bridge", category: "roads", unlocked: true, name: "Bridge", costUsd: 38000, costUnit: "tile", upkeepMonthlyUsd: 45 }),
  tool({ id: "tunnel", category: "roads", unlocked: true, name: "Tunnel", costUsd: 52000, costUnit: "tile", upkeepMonthlyUsd: 60 }),

  tool({ id: "roundabout", category: "traffic", unlocked: true, name: "Roundabout", costUsd: 9000, costUnit: "each", upkeepMonthlyUsd: 35 }),
  tool({ id: "traffic-light", category: "traffic", unlocked: true, name: "Traffic Light", costUsd: 4500, costUnit: "each", upkeepMonthlyUsd: 25 }),
  tool({ id: "crosswalk", category: "traffic", unlocked: true, name: "Crosswalk", costUsd: 400, costUnit: "each", upkeepMonthlyUsd: 2 }),
  tool({ id: "u-turn", category: "traffic", unlocked: true, name: "U-Turn", costUsd: 2500, costUnit: "each", upkeepMonthlyUsd: 8 }),
  tool({ id: "slip-lane", category: "traffic", unlocked: true, name: "Slip Lane", costUsd: 900, costUnit: "tile", upkeepMonthlyUsd: 5 }),
  tool({ id: "one-way", category: "traffic", unlocked: true, name: "One-Way", costUsd: 150, costUnit: "each", upkeepMonthlyUsd: 1 }),
  tool({ id: "parking-lot", category: "traffic", unlocked: true, name: "Parking Lot", costUsd: 65000, costUnit: "each", upkeepMonthlyUsd: 450, parkingBays: 52, footprintTiles: { width: 2, depth: 2 }, influenceRadiusTiles: 12 }),
  tool({ id: "parking-garage", category: "traffic", unlocked: true, name: "Parking Garage", costUsd: 18000000, costUnit: "each", upkeepMonthlyUsd: 12000, parkingBays: 720, footprintTiles: { width: 2, depth: 3 }, influenceRadiusTiles: 18 }),

  tool({ id: "house", category: "homes", unlocked: true, name: "House", costUsd: 32000, costUnit: "each", upkeepMonthlyUsd: 40, residents: 4, footprintTiles: { width: 1, depth: 1 } }),
  tool({ id: "townhouses", category: "homes", unlocked: true, name: "Townhouses", costUsd: 95000, costUnit: "each", upkeepMonthlyUsd: 150, residents: 14, footprintTiles: { width: 2, depth: 1 } }),
  tool({ id: "apartment-building", category: "homes", unlocked: true, name: "Apartment Building", costUsd: 85000, costUnit: "each", upkeepMonthlyUsd: 400, residents: 120, footprintTiles: { width: 2, depth: 2 } }),
  tool({ id: "apartment-tower", category: "homes", unlocked: true, name: "Apartment Tower", costUsd: 240000, costUnit: "each", upkeepMonthlyUsd: 1100, residents: 320, footprintTiles: { width: 2, depth: 2 } }),
  tool({ id: "residential-skyscraper", category: "homes", unlocked: true, name: "Residential Skyscraper", costUsd: 780000, costUnit: "each", upkeepMonthlyUsd: 3600, residents: 900, footprintTiles: { width: 2, depth: 2 } }),
  tool({ id: "villa", category: "homes", unlocked: true, name: "Villa", costUsd: 420000, costUnit: "each", upkeepMonthlyUsd: 300, residents: 6, footprintTiles: { width: 2, depth: 2 } }),
  tool({ id: "gated-compound", category: "homes", unlocked: true, name: "Gated Compound", costUsd: 3200000, costUnit: "each", upkeepMonthlyUsd: 4200, residents: 160, footprintTiles: { width: 5, depth: 5 } }),

  tool({ id: "corner-shops", category: "work", unlocked: true, name: "Corner Shops", costUsd: 38000, costUnit: "each", upkeepMonthlyUsd: 180, jobs: 14, visitors: 90, footprintTiles: { width: 1, depth: 1 } }),
  tool({ id: "supermarket", category: "work", unlocked: true, name: "Supermarket", costUsd: 70000, costUnit: "each", upkeepMonthlyUsd: 320, jobs: 55, visitors: 400, footprintTiles: { width: 2, depth: 2 } }),
  tool({ id: "office-block", category: "work", unlocked: true, name: "Office Block", costUsd: 180000, costUnit: "each", upkeepMonthlyUsd: 700, jobs: 260, visitors: 30, footprintTiles: { width: 2, depth: 2 } }),
  tool({ id: "bank", category: "work", unlocked: true, name: "Bank", costUsd: 120000, costUnit: "each", upkeepMonthlyUsd: 500, jobs: 45, visitors: 120, footprintTiles: { width: 2, depth: 1 }, influenceRadiusTiles: 8 }),
  tool({ id: "office-skyscraper", category: "work", unlocked: true, name: "Office Skyscraper", costUsd: 950000, costUnit: "each", upkeepMonthlyUsd: 3800, jobs: 1600, visitors: 200, footprintTiles: { width: 2, depth: 2 } }),
  tool({ id: "tech-park", category: "work", unlocked: true, name: "Tech Park", costUsd: 480000, costUnit: "each", upkeepMonthlyUsd: 2000, jobs: 520, visitors: 60, footprintTiles: { width: 3, depth: 2 } }),
  tool({ id: "factory", category: "work", unlocked: true, name: "Factory", costUsd: 160000, costUnit: "each", upkeepMonthlyUsd: 900, jobs: 180, footprintTiles: { width: 3, depth: 3 } }),
  tool({ id: "workshop", category: "work", unlocked: true, name: "Workshop", costUsd: 45000, costUnit: "each", upkeepMonthlyUsd: 150, jobs: 18, visitors: 20, footprintTiles: { width: 1, depth: 1 } }),
  tool({ id: "warehouse", category: "work", unlocked: true, name: "Warehouse", costUsd: 90000, costUnit: "each", upkeepMonthlyUsd: 300, jobs: 40, footprintTiles: { width: 2, depth: 2 } }),
  tool({ id: "logistics-depot", category: "work", unlocked: true, name: "Logistics Depot", costUsd: 210000, costUnit: "each", upkeepMonthlyUsd: 800, jobs: 140, footprintTiles: { width: 3, depth: 2 } }),
  tool({ id: "food-processing", category: "work", unlocked: true, name: "Food Processing Plant", costUsd: 300000, costUnit: "each", upkeepMonthlyUsd: 1200, jobs: 220, footprintTiles: { width: 3, depth: 3 } }),
  tool({ id: "recycling-centre", category: "work", unlocked: true, name: "Recycling Centre", costUsd: 120000, costUnit: "each", upkeepMonthlyUsd: 500, jobs: 45, visitors: 40, footprintTiles: { width: 2, depth: 2 } }),
  tool({ id: "chemical-plant", category: "work", unlocked: true, name: "Chemical Plant", costUsd: 650000, costUnit: "each", upkeepMonthlyUsd: 2600, jobs: 260, footprintTiles: { width: 3, depth: 3 } }),
  tool({ id: "steel-mill", category: "work", unlocked: true, name: "Steel Mill", costUsd: 900000, costUnit: "each", upkeepMonthlyUsd: 3400, jobs: 450, footprintTiles: { width: 4, depth: 3 } }),
  tool({ id: "car-plant", category: "work", unlocked: true, name: "Car Assembly Plant", costUsd: 1400000, costUnit: "each", upkeepMonthlyUsd: 5000, jobs: 700, footprintTiles: { width: 4, depth: 4 } }),

  tool({ id: "city-hall", category: "services", unlocked: true, name: "City Hall", costUsd: 250000, costUnit: "each", upkeepMonthlyUsd: 1500, jobs: 80, visitors: 150, footprintTiles: { width: 3, depth: 2 }, influenceRadiusTiles: 14 }),
  tool({ id: "police-station", category: "services", unlocked: true, name: "Police Station", costUsd: 110000, costUnit: "each", upkeepMonthlyUsd: 1200, jobs: 50, footprintTiles: { width: 2, depth: 2 }, influenceRadiusTiles: 10 }),
  tool({ id: "fire-station", category: "services", unlocked: true, name: "Fire Station", costUsd: 105000, costUnit: "each", upkeepMonthlyUsd: 1100, jobs: 40, footprintTiles: { width: 2, depth: 2 }, influenceRadiusTiles: 10 }),
  tool({ id: "hospital", category: "services", unlocked: true, name: "Hospital", costUsd: 420000, costUnit: "each", upkeepMonthlyUsd: 3500, jobs: 300, visitors: 250, footprintTiles: { width: 4, depth: 3 }, influenceRadiusTiles: 16 }),
  tool({ id: "school", category: "services", unlocked: true, name: "School", costUsd: 150000, costUnit: "each", upkeepMonthlyUsd: 1300, jobs: 60, visitors: 600, footprintTiles: { width: 3, depth: 3 }, influenceRadiusTiles: 9 }),
  tool({ id: "community-centre", category: "services", unlocked: true, name: "Community Centre", costUsd: 65000, costUnit: "each", upkeepMonthlyUsd: 400, jobs: 15, visitors: 200, footprintTiles: { width: 2, depth: 2 }, influenceRadiusTiles: 8 }),
  tool({ id: "park", category: "places", unlocked: true, name: "Park", costUsd: 18000, costUnit: "each", upkeepMonthlyUsd: 90, jobs: 4, visitors: 150, footprintTiles: { width: 2, depth: 2 }, influenceRadiusTiles: 6 }),

  tool({ id: "bus-depot", category: "utilities", unlocked: true, name: "Bus Depot", costUsd: 420000, costUnit: "each", upkeepMonthlyUsd: 2600, jobs: 60, footprintTiles: { width: 3, depth: 2 }, influenceRadiusTiles: 45 }),
  tool({ id: "train-station", category: "utilities", unlocked: true, name: "Train Station", costUsd: 1600000, costUnit: "each", upkeepMonthlyUsd: 5200, jobs: 70, footprintTiles: { width: 4, depth: 2 }, influenceRadiusTiles: 36 }),
  tool({ id: "airport", category: "utilities", unlocked: true, name: "Airport", costUsd: 240000000, costUnit: "each", upkeepMonthlyUsd: 1400000, jobs: 900, visitors: 700, footprintTiles: { width: 12, depth: 8 } }),
  tool({ id: "port", category: "utilities", unlocked: true, name: "Cargo Port", costUsd: 160000000, costUnit: "each", upkeepMonthlyUsd: 900000, jobs: 600, visitors: 40, footprintTiles: { width: 8, depth: 6 } }),
  tool({ id: "metro-station", category: "utilities", unlocked: true, name: "Metro Station", costUsd: 1200000, costUnit: "each", upkeepMonthlyUsd: 4500, jobs: 30, footprintTiles: { width: 2, depth: 2 }, influenceRadiusTiles: 28 }),
  tool({ id: "water-tower", category: "utilities", unlocked: true, name: "Water Tower", costUsd: 60000, costUnit: "each", upkeepMonthlyUsd: 250, jobs: 4, waterSupplyCubicMetresPerDay: 400, footprintTiles: { width: 1, depth: 1 } }),
  tool({ id: "pumping-station", category: "utilities", unlocked: true, name: "Pumping Station", costUsd: 180000, costUnit: "each", upkeepMonthlyUsd: 700, jobs: 20, waterSupplyCubicMetresPerDay: 2000, footprintTiles: { width: 2, depth: 2 } }),
  tool({ id: "water-treatment", category: "utilities", unlocked: true, name: "Water Treatment Plant", costUsd: 520000, costUnit: "each", upkeepMonthlyUsd: 2200, jobs: 60, waterSupplyCubicMetresPerDay: 8000, footprintTiles: { width: 3, depth: 3 } }),
  tool({ id: "wind-turbine", category: "utilities", unlocked: true, name: "Wind Turbine", costUsd: 90000, costUnit: "each", upkeepMonthlyUsd: 150, jobs: 1, powerSupplyMegawatts: 1.5, footprintTiles: { width: 1, depth: 1 } }),
  tool({ id: "solar-farm", category: "utilities", unlocked: true, name: "Solar Farm", costUsd: 240000, costUnit: "each", upkeepMonthlyUsd: 400, jobs: 6, powerSupplyMegawatts: 5, footprintTiles: { width: 3, depth: 3 } }),
  tool({ id: "gas-power-plant", category: "utilities", unlocked: true, name: "Gas Power Plant", costUsd: 700000, costUnit: "each", upkeepMonthlyUsd: 3000, jobs: 80, powerSupplyMegawatts: 40, footprintTiles: { width: 3, depth: 3 } }),

  tool({ id: "guesthouse", category: "fun", unlocked: true, name: "Guesthouse", costUsd: 85000, costUnit: "each", upkeepMonthlyUsd: 300, jobs: 6, visitors: 30, footprintTiles: { width: 1, depth: 1 } }),
  tool({ id: "city-hotel", category: "fun", unlocked: true, name: "City Hotel", costUsd: 2200000, costUnit: "each", upkeepMonthlyUsd: 9000, jobs: 140, visitors: 260, footprintTiles: { width: 2, depth: 2 } }),
  tool({ id: "beach-resort", category: "fun", unlocked: true, name: "Beach Resort", costUsd: 4800000, costUnit: "each", upkeepMonthlyUsd: 16000, jobs: 260, visitors: 300, footprintTiles: { width: 4, depth: 3 }, influenceRadiusTiles: 10 }),
  tool({ id: "yacht-marina", category: "fun", unlocked: true, name: "Yacht Marina", costUsd: 1300000, costUnit: "each", upkeepMonthlyUsd: 4200, jobs: 24, visitors: 160, footprintTiles: { width: 4, depth: 3 }, influenceRadiusTiles: 10 }),
  tool({ id: "cafe", category: "fun", unlocked: true, name: "Café", costUsd: 28000, costUnit: "each", upkeepMonthlyUsd: 120, jobs: 8, visitors: 60, footprintTiles: { width: 1, depth: 1 }, influenceRadiusTiles: 4 }),
  tool({ id: "bakery", category: "fun", unlocked: true, name: "Bakery", costUsd: 24000, costUnit: "each", upkeepMonthlyUsd: 100, jobs: 6, visitors: 70, footprintTiles: { width: 1, depth: 1 }, influenceRadiusTiles: 4 }),
  tool({ id: "restaurant", category: "fun", unlocked: true, name: "Restaurant", costUsd: 52000, costUnit: "each", upkeepMonthlyUsd: 260, jobs: 22, visitors: 120, footprintTiles: { width: 2, depth: 1 }, influenceRadiusTiles: 5 }),
  tool({ id: "cinema", category: "fun", unlocked: true, name: "Cinema", costUsd: 140000, costUnit: "each", upkeepMonthlyUsd: 700, jobs: 30, visitors: 450, footprintTiles: { width: 3, depth: 2 }, influenceRadiusTiles: 9 }),
  tool({ id: "shopping-mall", category: "fun", unlocked: true, name: "Shopping Mall", costUsd: 520000, costUnit: "each", upkeepMonthlyUsd: 2600, jobs: 340, visitors: 2400, footprintTiles: { width: 5, depth: 4 }, influenceRadiusTiles: 14 }),
  tool({ id: "theatre", category: "fun", unlocked: true, name: "Theatre", costUsd: 210000, costUnit: "each", upkeepMonthlyUsd: 900, jobs: 45, visitors: 600, footprintTiles: { width: 3, depth: 3 }, influenceRadiusTiles: 10 }),
  tool({ id: "gym-sports", category: "fun", unlocked: true, name: "Gym & Sports Centre", costUsd: 120000, costUnit: "each", upkeepMonthlyUsd: 600, jobs: 25, visitors: 350, footprintTiles: { width: 3, depth: 2 }, influenceRadiusTiles: 8 }),
  tool({ id: "bowling-arcade", category: "fun", unlocked: true, name: "Bowling & Arcade", costUsd: 90000, costUnit: "each", upkeepMonthlyUsd: 420, jobs: 20, visitors: 260, footprintTiles: { width: 2, depth: 2 }, influenceRadiusTiles: 7 }),
  tool({ id: "museum", category: "fun", unlocked: true, name: "Museum", costUsd: 260000, costUnit: "each", upkeepMonthlyUsd: 1100, jobs: 40, visitors: 500, footprintTiles: { width: 3, depth: 3 }, influenceRadiusTiles: 11 }),

  tool({ id: "city-gate", category: "places", unlocked: true, name: "City Gate", costUsd: 75000, costUnit: "each", upkeepMonthlyUsd: 150 }),
  tool({ id: "playground", category: "places", unlocked: true, name: "Playground", costUsd: 9000, costUnit: "each", upkeepMonthlyUsd: 40, visitors: 80, footprintTiles: { width: 1, depth: 1 }, influenceRadiusTiles: 4 }),
  tool({ id: "community-garden", category: "places", unlocked: true, name: "Community Garden", costUsd: 12000, costUnit: "each", upkeepMonthlyUsd: 50, jobs: 2, visitors: 60, footprintTiles: { width: 2, depth: 1 }, influenceRadiusTiles: 4 }),
  tool({ id: "dog-park", category: "places", unlocked: true, name: "Dog Park", costUsd: 14000, costUnit: "each", upkeepMonthlyUsd: 60, visitors: 90, footprintTiles: { width: 2, depth: 2 }, influenceRadiusTiles: 5 }),
  tool({ id: "skate-park", category: "places", unlocked: true, name: "Skate Park", costUsd: 26000, costUnit: "each", upkeepMonthlyUsd: 70, visitors: 110, footprintTiles: { width: 2, depth: 2 }, influenceRadiusTiles: 5 }),
  tool({ id: "sports-field", category: "places", unlocked: true, name: "Sports Field", costUsd: 45000, costUnit: "each", upkeepMonthlyUsd: 200, jobs: 4, visitors: 300, footprintTiles: { width: 3, depth: 2 }, influenceRadiusTiles: 7 }),
  tool({ id: "pond", category: "places", unlocked: true, name: "Pond", costUsd: 32000, costUnit: "each", upkeepMonthlyUsd: 90, visitors: 120, footprintTiles: { width: 2, depth: 2 }, influenceRadiusTiles: 6 }),
  tool({ id: "urban-forest", category: "places", unlocked: true, name: "Urban Forest", costUsd: 40000, costUnit: "each", upkeepMonthlyUsd: 120, jobs: 3, visitors: 100, footprintTiles: { width: 3, depth: 3 }, influenceRadiusTiles: 8 }),
  tool({ id: "botanical-garden", category: "places", unlocked: true, name: "Botanical Garden", costUsd: 160000, costUnit: "each", upkeepMonthlyUsd: 700, jobs: 25, visitors: 500, footprintTiles: { width: 3, depth: 3 }, influenceRadiusTiles: 10 }),
  tool({ id: "fountain-plaza", category: "places", unlocked: true, name: "Fountain Plaza", costUsd: 30000, costUnit: "each", upkeepMonthlyUsd: 80, visitors: 120, footprintTiles: { width: 2, depth: 2 }, influenceRadiusTiles: 5 }),
  tool({ id: "clock-tower", category: "places", unlocked: true, name: "Clock Tower", costUsd: 95000, costUnit: "each", upkeepMonthlyUsd: 120, visitors: 80, footprintTiles: { width: 1, depth: 1 }, influenceRadiusTiles: 6 }),
  tool({ id: "observation-tower", category: "places", unlocked: true, name: "Observation Tower", costUsd: 340000, costUnit: "each", upkeepMonthlyUsd: 600, jobs: 18, visitors: 400, footprintTiles: { width: 2, depth: 2 }, influenceRadiusTiles: 10 }),
];

export function toolsInCategory(category: ToolCategory): ToolDefinition[] {
  const tools = TOOL_CATALOG.filter((definition) => definition.category === category);
  return [...tools.filter((definition) => definition.unlocked), ...tools.filter((definition) => !definition.unlocked)];
}

export function findTool(id: string): ToolDefinition | undefined {
  return TOOL_CATALOG.find((definition) => definition.id === id);
}

export function formatUsd(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  const absolute = Math.abs(Math.round(amount));
  if (absolute >= 1_000_000) {
    const millions = absolute / 1_000_000;
    return `${sign}$${millions >= 10 ? millions.toFixed(0) : millions.toFixed(1).replace(/\.0$/, "")}M`;
  }
  return `${sign}$${absolute.toLocaleString("en-US")}`;
}

export function formatSignedUsd(amount: number): string {
  return amount >= 0 ? `+${formatUsd(amount)}` : formatUsd(amount);
}

export function describeCost(definition: ToolDefinition): string {
  if (definition.costUsd === 0) return "Free";
  const unitSuffix = definition.costUnit === "tile" ? "/tile" : definition.costUnit === "lane-tile" ? "/lane·tile" : "";
  return `${formatUsd(definition.costUsd)}${unitSuffix}`;
}

export function describePeople(definition: ToolDefinition): string[] {
  const lines: string[] = [];
  if (definition.residents) lines.push(`+${definition.residents} residents`);
  if (definition.jobs) lines.push(`+${definition.jobs} jobs`);
  if (definition.visitors) lines.push(`${definition.visitors} visitors/day`);
  if (definition.waterSupplyCubicMetresPerDay) lines.push(`${definition.waterSupplyCubicMetresPerDay.toLocaleString("en-US")} m³ water/day`);
  if (definition.powerSupplyMegawatts) lines.push(`${definition.powerSupplyMegawatts} MW power`);
  if (definition.parkingBays) lines.push(`+${definition.parkingBays} parking${definition.costUnit === "tile" ? "/tile" : ""}`);
  return lines;
}
