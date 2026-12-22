import { fractalNoise, hashToUnit } from "./random";
import { BIOME_SURFACE, type LandView } from "./land/landTypes";
import { terrainElevationAt } from "./land/terrainShape";
import { METRES_PER_TILE } from "./units";

export const VEGETATION_CHUNK_METRES = 128;
const CANDIDATE_SPACING_METRES = 8;
const OPEN_LAND_RADIUS_METRES = 260;

export type TreeSpecies = "broadleaf" | "conifer" | "columnar" | "birch" | "shrub" | "palm" | "cactus";

export const TREE_SPECIES: TreeSpecies[] = ["broadleaf", "conifer", "columnar", "birch", "shrub", "palm", "cactus"];

export const TREE_TRUNK_RADIUS_METRES: Record<TreeSpecies, number> = {
  broadleaf: 0.35,
  conifer: 0.3,
  columnar: 0.25,
  birch: 0.18,
  shrub: 0.6,
  palm: 0.3,
  cactus: 0.45,
};

export interface TreeInstance {
  x: number;
  z: number;
  species: TreeSpecies;
  scale: number;
  yawRadians: number;
  tint: number;
  y?: number;
}

export function forestDensityAt(seed: number, x: number, z: number): number {
  const largeScale = fractalNoise(seed + 11, x / 520, z / 520, 3);
  const smallScale = fractalNoise(seed + 23, x / 90, z / 90, 2);
  const forest = Math.max(0, (largeScale - 0.5) * 2.6);
  const scattered = 0.025 + Math.max(0, smallScale - 0.62) * 0.45;
  const distanceFromStart = Math.hypot(x, z);
  const openLandFactor = Math.min(1, Math.max(0.15, (distanceFromStart - OPEN_LAND_RADIUS_METRES * 0.5) / OPEN_LAND_RADIUS_METRES));
  return Math.min(0.85, (forest * forest + scattered) * openLandFactor);
}

function pickSpecies(seed: number, x: number, z: number, roll: number, density: number): TreeSpecies {
  const groveFlavour = fractalNoise(seed + 41, x / 300, z / 300, 2);
  if (roll < 0.14) return "shrub";
  if (density > 0.45 && groveFlavour > 0.55) return roll < 0.75 ? "conifer" : "broadleaf";
  if (groveFlavour < 0.38) return roll < 0.55 ? "birch" : roll < 0.8 ? "broadleaf" : "columnar";
  return roll < 0.68 ? "broadleaf" : roll < 0.84 ? "columnar" : roll < 0.93 ? "birch" : "conifer";
}

interface GroundCover {
  density: number;
  species: TreeSpecies | null;
}

function coverOnLand(land: LandView, seed: number, x: number, z: number, naturalDensity: number, roll: number): GroundCover | null {
  const tileX = Math.floor(x / METRES_PER_TILE);
  const tileZ = Math.floor(z / METRES_PER_TILE);
  const tile = land.get(tileX, tileZ);
  if (tile?.water) return null;
  const surface = tile?.surface ?? BIOME_SURFACE[land.biome];
  const painted = tile?.surface !== undefined;
  const raised = (tile?.height ?? 0) > 0;
  const openLand = Math.min(1, Math.max(0.15, (Math.hypot(x, z) - OPEN_LAND_RADIUS_METRES * 0.5) / OPEN_LAND_RADIUS_METRES));
  const grove = fractalNoise(seed + 59, x / 70, z / 70, 2);
  switch (surface) {
    case "forest": {
      const density = painted ? 0.62 + grove * 0.2 : Math.max(naturalDensity, (0.45 + grove * 0.3) * openLand);
      return { density, species: raised || roll > 0.7 ? "conifer" : null };
    }
    case "desert":
      return { density: naturalDensity * 0.22 + (painted ? 0.012 : 0), species: roll < 0.55 ? "cactus" : roll < 0.75 ? "palm" : "shrub" };
    case "beach":
      return { density: 0.035, species: roll < 0.8 ? "palm" : "shrub" };
    case "snow":
      return { density: naturalDensity * 0.85 + (raised ? 0.1 : 0), species: roll < 0.85 ? "conifer" : "birch" };
    case "rock":
      return { density: 0.03, species: roll < 0.6 ? "shrub" : "conifer" };
    case "grass":
      return { density: raised ? naturalDensity * 0.7 + 0.05 : naturalDensity, species: raised ? (roll < 0.6 ? "conifer" : null) : null };
  }
}

export function generateTreesInChunk(seed: number, chunkX: number, chunkZ: number, land?: LandView): TreeInstance[] {
  const trees: TreeInstance[] = [];
  const candidatesPerSide = VEGETATION_CHUNK_METRES / CANDIDATE_SPACING_METRES;
  const originX = chunkX * VEGETATION_CHUNK_METRES;
  const originZ = chunkZ * VEGETATION_CHUNK_METRES;
  for (let row = 0; row < candidatesPerSide; row++) {
    for (let column = 0; column < candidatesPerSide; column++) {
      const cellX = chunkX * candidatesPerSide + column;
      const cellZ = chunkZ * candidatesPerSide + row;
      const jitterX = hashToUnit(seed + 101, cellX, cellZ);
      const jitterZ = hashToUnit(seed + 202, cellX, cellZ);
      const x = originX + (column + 0.15 + jitterX * 0.7) * CANDIDATE_SPACING_METRES;
      const z = originZ + (row + 0.15 + jitterZ * 0.7) * CANDIDATE_SPACING_METRES;
      const naturalDensity = forestDensityAt(seed, x, z);
      const roll = hashToUnit(seed + 404, cellX, cellZ);
      const cover = land ? coverOnLand(land, seed, x, z, naturalDensity, roll) : { density: naturalDensity, species: null };
      if (!cover) continue;
      const density = cover.density;
      if (hashToUnit(seed + 303, cellX, cellZ) >= density) continue;
      trees.push({
        x,
        z,
        y: land ? terrainElevationAt(land, x, z) : 0,
        species: cover.species ?? pickSpecies(seed, x, z, roll, density),
        scale: 0.78 + hashToUnit(seed + 505, cellX, cellZ) * 0.5,
        yawRadians: hashToUnit(seed + 606, cellX, cellZ) * Math.PI * 2,
        tint: hashToUnit(seed + 707, cellX, cellZ),
      });
    }
  }
  return trees;
}
