import { crossSectionOf, EAST, tileCentre, type RoadTile } from "./roadTypes";
import type { Rectangle } from "./roadFootprint";

export const CITY_GATE_PILLAR_WIDTH = 1.6;
const PILLAR_CLEARANCE_METRES = 1.5;
const PILLAR_BASE_MARGIN_METRES = 0.3;

export interface GatePillar {
  x: number;
  z: number;
}

export function runsEastWest(tile: RoadTile): boolean {
  return (tile.connections & EAST) !== 0;
}

export function cityGateHalfSpan(tile: RoadTile): number {
  return crossSectionOf(tile).corridorHalf + PILLAR_CLEARANCE_METRES + CITY_GATE_PILLAR_WIDTH / 2;
}

export function cityGatePillars(tile: RoadTile): GatePillar[] {
  const halfSpan = cityGateHalfSpan(tile);
  const centreX = tileCentre(tile.x);
  const centreZ = tileCentre(tile.z);
  if (runsEastWest(tile)) return [{ x: centreX, z: centreZ - halfSpan }, { x: centreX, z: centreZ + halfSpan }];
  return [{ x: centreX - halfSpan, z: centreZ }, { x: centreX + halfSpan, z: centreZ }];
}

export function cityGatePillarRectangles(tile: RoadTile): Rectangle[] {
  const half = CITY_GATE_PILLAR_WIDTH / 2 + PILLAR_BASE_MARGIN_METRES;
  return cityGatePillars(tile).map((pillar) => ({ minX: pillar.x - half, maxX: pillar.x + half, minZ: pillar.z - half, maxZ: pillar.z + half }));
}
