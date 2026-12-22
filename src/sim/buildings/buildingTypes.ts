import { findTool, type ToolDefinition } from "../catalog";
import { DIRECTION_STEP, EAST, NORTH, SOUTH, WEST, type Direction } from "../roads/roadTypes";
import { FLOOR_HEIGHT_METRES, METRES_PER_TILE } from "../units";
import type { ServiceKind } from "../worldState";
import type { Rectangle } from "../roads/roadFootprint";

export interface Building {
  id: number;
  typeId: string;
  x: number;
  z: number;
  facing: Direction;
  constructionStartMinutes: number;
  variant: number;
  occupants?: number;
  grown?: boolean;
  fit?: Rectangle;
  forecourt?: Rectangle;
}

export type BuildingChanges = Map<number, Building | null>;

export type InfluenceKind = ServiceKind | "transport";

export interface BuildingSpec {
  floors: number;
  heightMetres: number;
  constructionHours: number;
  influence: InfluenceKind | null;
  servesResidents: number;
  usesCrane: boolean;
  entertainmentVenue: boolean;
  industry: "light" | "heavy" | null;
  luxury: boolean;
  privateParking: boolean;
  greenery: number;
}

function spec(floors: number, constructionHours: number, influence: InfluenceKind | null = null, servesResidents = 0, extra: Partial<BuildingSpec> = {}): BuildingSpec {
  return { floors, heightMetres: floors * FLOOR_HEIGHT_METRES, constructionHours, influence, servesResidents, usesCrane: floors >= 2, entertainmentVenue: false, industry: null, luxury: false, privateParking: false, greenery: 0, ...extra };
}

function green(servesResidents: number, greenery: number, extra: Partial<BuildingSpec> = {}): BuildingSpec {
  return spec(0, 3, "parks", servesResidents, { usesCrane: false, greenery, ...extra });
}

function venue(floors: number, constructionHours: number, servesResidents: number, extra: Partial<BuildingSpec> = {}): BuildingSpec {
  return spec(floors, constructionHours, "entertainment", servesResidents, { entertainmentVenue: true, ...extra });
}

export const BUILDING_SPECS: Record<string, BuildingSpec> = {
  house: spec(2, 4, null, 0, { usesCrane: false, privateParking: true, heightMetres: 8 }),
  townhouses: spec(3, 6, null, 0, { usesCrane: false, heightMetres: 10 }),
  "apartment-building": spec(6, 10),
  "apartment-tower": spec(16, 20),
  "residential-skyscraper": spec(42, 36),
  "parking-lot": spec(0, 2, null, 0, { usesCrane: false, heightMetres: 0.5 }),
  "parking-garage": spec(12, 30, null, 0, { heightMetres: 39 }),
  villa: spec(2, 8, null, 0, { luxury: true, privateParking: true, usesCrane: false, heightMetres: 7.5 }),
  "gated-compound": spec(3, 30, null, 0, { luxury: true, privateParking: true, heightMetres: 10 }),
  "office-skyscraper": spec(48, 40),
  "tech-park": spec(5, 18),
  workshop: spec(1, 3, null, 0, { industry: "light", heightMetres: 6, usesCrane: false }),
  warehouse: spec(2, 5, null, 0, { industry: "light", heightMetres: 9 }),
  "logistics-depot": spec(2, 8, null, 0, { industry: "light", heightMetres: 10 }),
  "food-processing": spec(3, 12, null, 0, { industry: "light", heightMetres: 12 }),
  "recycling-centre": spec(2, 6, null, 0, { industry: "light", heightMetres: 10 }),
  "chemical-plant": spec(3, 16, null, 0, { industry: "heavy", heightMetres: 26 }),
  "steel-mill": spec(4, 22, null, 0, { industry: "heavy", heightMetres: 34 }),
  "car-plant": spec(3, 24, null, 0, { industry: "light", heightMetres: 14 }),
  "water-tower": spec(1, 5, null, 0, { heightMetres: 22, usesCrane: true }),
  "pumping-station": spec(2, 8, null, 0, { heightMetres: 8 }),
  "water-treatment": spec(2, 16, null, 0, { heightMetres: 9 }),
  "wind-turbine": spec(1, 6, null, 0, { heightMetres: 48, usesCrane: true }),
  "solar-farm": spec(0, 8, null, 0, { heightMetres: 3, usesCrane: false }),
  "gas-power-plant": spec(3, 20, null, 0, { industry: "heavy", heightMetres: 40 }),
  "corner-shops": spec(2, 4),
  supermarket: spec(2, 6, null, 0, { heightMetres: 7 }),
  "office-block": spec(10, 16),
  bank: spec(3, 8, "banking", 8000, { heightMetres: 12 }),
  factory: spec(3, 10, null, 0, { heightMetres: 11, industry: "heavy" }),
  "city-hall": spec(3, 16, "civic", 25000, { heightMetres: 22 }),
  "police-station": spec(3, 9, "police", 6000),
  "fire-station": spec(2, 8, "fire", 6000, { heightMetres: 14 }),
  hospital: spec(6, 20, "health", 10000),
  school: spec(3, 12, "education", 4000),
  "community-centre": spec(2, 6, "civic", 3000),
  park: green(2000, 1),
  "train-station": spec(1, 24, "transport", 0, { heightMetres: 11, usesCrane: false }),
  "bus-depot": spec(1, 10, "transport", 0, { heightMetres: 9, usesCrane: false }),
  "metro-station": spec(1, 20, "transport", 0, { heightMetres: 5.5, usesCrane: false }),
  guesthouse: spec(3, 8, null, 0, { heightMetres: 9.5, usesCrane: false }),
  "city-hotel": spec(16, 40, null, 0, { luxury: true }),
  "beach-resort": spec(4, 36, null, 0, { luxury: true, greenery: 0.6, heightMetres: 14 }),
  "yacht-marina": venue(1, 14, 2000, { heightMetres: 7, usesCrane: false, luxury: true }),
  airport: spec(1, 96, "transport", 0, { heightMetres: 34, usesCrane: true }),
  port: spec(1, 72, null, 0, { heightMetres: 42, usesCrane: true, industry: "heavy" }),
  cafe: venue(2, 4, 600),
  bakery: venue(2, 4, 700),
  restaurant: venue(2, 5, 1200),
  cinema: venue(3, 10, 4000, { heightMetres: 12 }),
  "shopping-mall": venue(3, 18, 12000, { heightMetres: 15 }),
  theatre: venue(3, 14, 5000, { heightMetres: 18 }),
  "gym-sports": venue(2, 9, 3000, { heightMetres: 11 }),
  "bowling-arcade": venue(2, 8, 2500, { heightMetres: 8 }),
  museum: venue(3, 14, 5000, { heightMetres: 14 }),
  "fountain-plaza": green(1200, 0.3),
  playground: green(800, 0.4),
  "community-garden": green(900, 0.8),
  "dog-park": green(1000, 0.8),
  "skate-park": green(1200, 0.2),
  "sports-field": green(2500, 0.7),
  pond: green(1800, 1.2),
  "urban-forest": green(2500, 2.5),
  "botanical-garden": green(4000, 1.8, { heightMetres: 9, constructionHours: 10 }),
  "clock-tower": spec(1, 6, "civic", 1500, { heightMetres: 26, usesCrane: true }),
  "observation-tower": spec(1, 16, "entertainment", 3000, { heightMetres: 64, usesCrane: true }),
};

export const FRONT_SETBACK_METRES = 4;
export const SIDE_SETBACK_METRES = 1;

export function isBuildingTool(tool: ToolDefinition): boolean {
  return tool.id in BUILDING_SPECS && !!tool.footprintTiles;
}

export function specOf(typeId: string): BuildingSpec {
  return BUILDING_SPECS[typeId];
}

export function definitionOf(typeId: string): ToolDefinition {
  const definition = findTool(typeId);
  if (!definition) throw new Error(`Unknown building type ${typeId}`);
  return definition;
}

export function footprintSize(typeId: string, facing: Direction): { tilesX: number; tilesZ: number } {
  const footprint = definitionOf(typeId).footprintTiles ?? { width: 1, depth: 1 };
  if (facing === NORTH || facing === SOUTH) return { tilesX: footprint.width, tilesZ: footprint.depth };
  return { tilesX: footprint.depth, tilesZ: footprint.width };
}

export function originForAnchor(typeId: string, facing: Direction, anchor: { x: number; z: number }): { x: number; z: number } {
  const { tilesX, tilesZ } = footprintSize(typeId, facing);
  return { x: anchor.x - Math.floor((tilesX - 1) / 2), z: anchor.z - Math.floor((tilesZ - 1) / 2) };
}

export function anchorOf(building: Pick<Building, "typeId" | "facing" | "x" | "z">): { x: number; z: number } {
  const { tilesX, tilesZ } = footprintSize(building.typeId, building.facing);
  return { x: building.x + Math.floor((tilesX - 1) / 2), z: building.z + Math.floor((tilesZ - 1) / 2) };
}

export function footprintTiles(building: Pick<Building, "typeId" | "facing" | "x" | "z">): Array<{ x: number; z: number }> {
  const { tilesX, tilesZ } = footprintSize(building.typeId, building.facing);
  const tiles: Array<{ x: number; z: number }> = [];
  for (let dz = 0; dz < tilesZ; dz++) for (let dx = 0; dx < tilesX; dx++) tiles.push({ x: building.x + dx, z: building.z + dz });
  return tiles;
}

export function lotRectangle(building: Pick<Building, "typeId" | "facing" | "x" | "z">): Rectangle {
  const { tilesX, tilesZ } = footprintSize(building.typeId, building.facing);
  return { minX: building.x * METRES_PER_TILE, maxX: (building.x + tilesX) * METRES_PER_TILE, minZ: building.z * METRES_PER_TILE, maxZ: (building.z + tilesZ) * METRES_PER_TILE };
}

export function solidRectangle(building: Pick<Building, "typeId" | "facing" | "x" | "z" | "fit">): Rectangle {
  return building.fit ?? defaultSolidRectangle(building);
}

export function defaultSolidRectangle(building: Pick<Building, "typeId" | "facing" | "x" | "z">): Rectangle {
  const lot = lotRectangle(building);
  const inset = (direction: Direction) => (building.facing === direction ? FRONT_SETBACK_METRES : SIDE_SETBACK_METRES);
  return { minX: lot.minX + inset(WEST), maxX: lot.maxX - inset(EAST), minZ: lot.minZ + inset(NORTH), maxZ: lot.maxZ - inset(SOUTH) };
}

export function buildingCentre(building: Pick<Building, "typeId" | "facing" | "x" | "z">): { x: number; z: number } {
  const lot = lotRectangle(building);
  return { x: (lot.minX + lot.maxX) / 2, z: (lot.minZ + lot.maxZ) / 2 };
}

export interface ModelPlacement {
  x: number;
  z: number;
  scale: number;
}

export function modelPlacement(building: Pick<Building, "typeId" | "facing" | "x" | "z" | "fit">): ModelPlacement {
  const centre = buildingCentre(building);
  if (!building.fit) return { x: centre.x, z: centre.z, scale: 1 };
  const original = defaultSolidRectangle(building);
  const fit = building.fit;
  const scale = Math.min(1, (fit.maxX - fit.minX) / (original.maxX - original.minX), (fit.maxZ - fit.minZ) / (original.maxZ - original.minZ));
  const originalCentreX = (original.minX + original.maxX) / 2;
  const originalCentreZ = (original.minZ + original.maxZ) / 2;
  return {
    x: (fit.minX + fit.maxX) / 2 + scale * (centre.x - originalCentreX),
    z: (fit.minZ + fit.maxZ) / 2 + scale * (centre.z - originalCentreZ),
    scale,
  };
}

export function frontTiles(building: Pick<Building, "typeId" | "facing" | "x" | "z">): Array<{ x: number; z: number }> {
  const step = DIRECTION_STEP[building.facing];
  const { tilesX, tilesZ } = footprintSize(building.typeId, building.facing);
  return footprintTiles(building)
    .filter((tile) => {
      if (step.dx === 1) return tile.x === building.x + tilesX - 1;
      if (step.dx === -1) return tile.x === building.x;
      if (step.dz === 1) return tile.z === building.z + tilesZ - 1;
      return tile.z === building.z;
    })
    .map((tile) => ({ x: tile.x + step.dx, z: tile.z + step.dz }));
}

const CONSTRUCTION_SPEED_UP = 6;

export function constructionMinutes(typeId: string): number {
  return (specOf(typeId).constructionHours * 60) / CONSTRUCTION_SPEED_UP;
}

export function constructionProgress(building: Building, elapsedMinutes: number): number {
  return Math.max(0, Math.min(1, (elapsedMinutes - building.constructionStartMinutes) / constructionMinutes(building.typeId)));
}

export function isComplete(building: Building, elapsedMinutes: number): boolean {
  return constructionProgress(building, elapsedMinutes) >= 1;
}

const NUISANCE_BY_INDUSTRY = { light: 0.35, heavy: 1 } as const;

export function nuisanceOf(typeId: string): number {
  const industry = specOf(typeId).industry;
  return industry ? NUISANCE_BY_INDUSTRY[industry] : 0;
}

export function influenceRadiusMetres(typeId: string): number {
  return (definitionOf(typeId).influenceRadiusTiles ?? 0) * METRES_PER_TILE;
}

export function rotateClockwise(facing: Direction): Direction {
  return (facing === NORTH ? EAST : facing === EAST ? SOUTH : facing === SOUTH ? WEST : NORTH) as Direction;
}
