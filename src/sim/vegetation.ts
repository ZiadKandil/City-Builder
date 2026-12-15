import { fractalNoise, hashToUnit } from "./random";

export const VEGETATION_CHUNK_METRES = 128;
const CANDIDATE_SPACING_METRES = 8;
const OPEN_LAND_RADIUS_METRES = 260;

export type TreeSpecies = "broadleaf" | "conifer" | "columnar" | "birch" | "shrub";

export const TREE_SPECIES: TreeSpecies[] = ["broadleaf", "conifer", "columnar", "birch", "shrub"];

export const TREE_TRUNK_RADIUS_METRES: Record<TreeSpecies, number> = {
  broadleaf: 0.35,
  conifer: 0.3,
  columnar: 0.25,
  birch: 0.18,
  shrub: 0.6,
};

export interface TreeInstance {
  x: number;
  z: number;
  species: TreeSpecies;
  scale: number;
  yawRadians: number;
  tint: number;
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

export function generateTreesInChunk(seed: number, chunkX: number, chunkZ: number): TreeInstance[] {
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
      const density = forestDensityAt(seed, x, z);
      if (hashToUnit(seed + 303, cellX, cellZ) >= density) continue;
      const roll = hashToUnit(seed + 404, cellX, cellZ);
      trees.push({
        x,
        z,
        species: pickSpecies(seed, x, z, roll, density),
        scale: 0.78 + hashToUnit(seed + 505, cellX, cellZ) * 0.5,
        yawRadians: hashToUnit(seed + 606, cellX, cellZ) * Math.PI * 2,
        tint: hashToUnit(seed + 707, cellX, cellZ),
      });
    }
  }
  return trees;
}
