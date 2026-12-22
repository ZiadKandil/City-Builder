import { isHighwayRow } from "../highway/highwayLayout";

export type Surface = "grass" | "forest" | "desert" | "beach" | "snow" | "rock";
export type Biome = "grassland" | "forest" | "desert" | "snow";
export type ZoneKind = "homes" | "shops" | "industry";

export const ZONE_KINDS: ZoneKind[] = ["homes", "shops", "industry"];
export const ZONE_LABELS: Record<ZoneKind, string> = { homes: "Home Zone", shops: "Shop Zone", industry: "Industry Zone" };

export const SURFACES: Surface[] = ["grass", "forest", "desert", "beach", "snow", "rock"];
export const BIOMES: Biome[] = ["grassland", "forest", "desert", "snow"];
export const BIOME_SURFACE: Record<Biome, Surface> = { grassland: "grass", forest: "forest", desert: "desert", snow: "snow" };
export const BIOME_LABELS: Record<Biome, string> = { grassland: "Green Meadows", forest: "Deep Forest", desert: "Desert", snow: "Snowy North" };
export const BIOME_DETAILS: Record<Biome, string> = {
  grassland: "Rolling grass with scattered woods.",
  forest: "Thick forest everywhere. Roads and buildings clear the trees.",
  desert: "Hot sand with shrubs and the odd palm.",
  snow: "Snow-covered land with pine forests.",
};
export const SURFACE_LABELS: Record<Surface, string> = { grass: "Grass", forest: "Forest", desert: "Desert Sand", beach: "Beach", snow: "Snow", rock: "Rock" };

export const LAND_HALF_EXTENT_TILES = 512;
export const MAXIMUM_LAND_HEIGHT = 6;
export const METRES_PER_LAND_LEVEL = 7;
export const WATER_SURFACE_DEPTH_METRES = 0.9;

export interface LandTile {
  x: number;
  z: number;
  surface?: Surface;
  water?: boolean;
  sea?: boolean;
  height?: number;
  zone?: ZoneKind;
}

export function landKey(x: number, z: number): string {
  return `${x},${z}`;
}

export function insideLandArea(x: number, z: number): boolean {
  return x >= -LAND_HALF_EXTENT_TILES && x < LAND_HALF_EXTENT_TILES && z >= -LAND_HALF_EXTENT_TILES && z < LAND_HALF_EXTENT_TILES;
}

export function landEditableAt(x: number, z: number): boolean {
  return insideLandArea(x, z) && !isHighwayRow(z);
}

export function isPlainLand(tile: Pick<LandTile, "surface" | "water" | "height"> | undefined): boolean {
  return !tile || (!tile.water && !tile.height);
}

export interface LandView {
  readonly biome: Biome;
  readonly version: number;
  get(x: number, z: number): LandTile | undefined;
  surfaceAt(x: number, z: number): Surface;
  isWater(x: number, z: number): boolean;
  heightAt(x: number, z: number): number;
}

export function landProblemFor(land: LandView | null | undefined, x: number, z: number): "water" | "mountain" | null {
  if (!land) return null;
  const tile = land.get(x, z);
  if (!tile) return null;
  if (tile.water) return "water";
  if (tile.height) return "mountain";
  return null;
}
