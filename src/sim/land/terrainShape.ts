import { hashToUnit } from "../random";
import { METRES_PER_LAND_LEVEL, type LandView } from "./landTypes";
import { METRES_PER_TILE } from "../units";

export const TERRAIN_LATTICE_METRES = METRES_PER_TILE / 2;
const ROUGHNESS_METRES = 2.2;
const FOOTHILL_SHARE = 0.55;

export function latticeElevation(land: LandView, u: number, v: number): number {
  const oddU = (u & 1) === 1;
  const oddV = (v & 1) === 1;
  const tileX = Math.floor(u / 2);
  const tileZ = Math.floor(v / 2);
  const neighbours: number[] = oddU && oddV
    ? [land.heightAt(tileX, tileZ)]
    : oddU
      ? [land.heightAt(tileX, tileZ - 1), land.heightAt(tileX, tileZ)]
      : oddV
        ? [land.heightAt(tileX - 1, tileZ), land.heightAt(tileX, tileZ)]
        : [land.heightAt(tileX - 1, tileZ - 1), land.heightAt(tileX, tileZ - 1), land.heightAt(tileX - 1, tileZ), land.heightAt(tileX, tileZ)];
  let height = Math.min(...neighbours) <= 0 ? 0 : neighbours.reduce((total, value) => total + value, 0) / neighbours.length;
  if (oddU && oddV && height > 0) {
    const besideFlat = land.heightAt(tileX - 1, tileZ) <= 0 || land.heightAt(tileX + 1, tileZ) <= 0 || land.heightAt(tileX, tileZ - 1) <= 0 || land.heightAt(tileX, tileZ + 1) <= 0;
    if (besideFlat) height *= FOOTHILL_SHARE;
  }
  if (height <= 0) return 0;
  const roughness = (hashToUnit(977, u, v) - 0.5) * ROUGHNESS_METRES * Math.min(1, height);
  return Math.max(0.3, height * METRES_PER_LAND_LEVEL + roughness);
}

export function terrainElevationAt(land: LandView, x: number, z: number): number {
  const gridX = x / TERRAIN_LATTICE_METRES;
  const gridZ = z / TERRAIN_LATTICE_METRES;
  const u = Math.floor(gridX);
  const v = Math.floor(gridZ);
  const fractionX = gridX - u;
  const fractionZ = gridZ - v;
  const tileX = Math.floor(u / 2);
  const tileZ = Math.floor(v / 2);
  let anyRaised = false;
  for (let dz = -1; dz <= 1 && !anyRaised; dz++) for (let dx = -1; dx <= 1 && !anyRaised; dx++) anyRaised = land.heightAt(tileX + dx, tileZ + dz) > 0;
  if (!anyRaised) return 0;
  const a = latticeElevation(land, u, v);
  const b = latticeElevation(land, u + 1, v);
  const c = latticeElevation(land, u, v + 1);
  const d = latticeElevation(land, u + 1, v + 1);
  if (fractionX + fractionZ <= 1) return a + (b - a) * fractionX + (c - a) * fractionZ;
  return d + (c - d) * (1 - fractionX) + (b - d) * (1 - fractionZ);
}
