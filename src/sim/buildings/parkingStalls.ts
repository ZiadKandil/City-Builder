import { EAST, NORTH, WEST, type Direction } from "../roads/roadTypes";
import { METRES_PER_TILE } from "../units";
import { buildingCentre, definitionOf, type Building } from "./buildingTypes";

export interface ParkingStall {
  x: number;
  z: number;
  headingX: number;
  headingZ: number;
}

export interface ParkingSite {
  buildingId: number;
  hiddenInside: boolean;
  entranceX: number;
  entranceZ: number;
  stalls: ParkingStall[];
}

export const PARKING_TYPE_IDS = new Set(["parking-lot", "parking-garage"]);

const STALL_WIDTH_METRES = 2.4;
const OPEN_LOT_ROW_CENTRES = [-12.6, -2.5, 2.5, 12.6];
const GARAGE_STALL_SPACING_METRES = 2.6;
const GARAGE_ROW_SPACING_METRES = 5.2;

export function isParkingBuilding(typeId: string): boolean {
  return PARKING_TYPE_IDS.has(typeId);
}

export function stallCount(typeId: string): number {
  return isParkingBuilding(typeId) ? definitionOf(typeId).parkingBays ?? 0 : 0;
}

function rotateFromModelFrame(x: number, z: number, facing: Direction): { x: number; z: number } {
  if (facing === NORTH) return { x: -x, z: -z };
  if (facing === EAST) return { x: z, z: -x };
  if (facing === WEST) return { x: -z, z: x };
  return { x, z };
}

function openLotStallsInModelFrame(count: number, lotWidth: number): ParkingStall[] {
  const perRow = Math.max(1, Math.ceil(count / OPEN_LOT_ROW_CENTRES.length));
  const rowLength = perRow * STALL_WIDTH_METRES;
  const firstX = -Math.min(rowLength, lotWidth - 2) / 2 + STALL_WIDTH_METRES / 2;
  const stalls: ParkingStall[] = [];
  OPEN_LOT_ROW_CENTRES.forEach((rowZ, rowIndex) => {
    const facingBack = rowIndex % 2 === 0;
    for (let column = 0; column < perRow && stalls.length < count; column++) {
      stalls.push({ x: firstX + column * STALL_WIDTH_METRES, z: rowZ, headingX: 0, headingZ: facingBack ? -1 : 1 });
    }
  });
  return stalls;
}

function garageStallsInModelFrame(count: number, lotWidth: number, lotDepth: number): ParkingStall[] {
  const columns = Math.max(1, Math.floor((lotWidth - 4) / GARAGE_STALL_SPACING_METRES));
  const rows = Math.max(1, Math.floor((lotDepth - 8) / GARAGE_ROW_SPACING_METRES));
  const stalls: ParkingStall[] = [];
  for (let index = 0; index < count; index++) {
    const spot = index % (columns * rows);
    const column = spot % columns;
    const row = Math.floor(spot / columns);
    stalls.push({
      x: -((columns - 1) * GARAGE_STALL_SPACING_METRES) / 2 + column * GARAGE_STALL_SPACING_METRES,
      z: -((rows - 1) * GARAGE_ROW_SPACING_METRES) / 2 + row * GARAGE_ROW_SPACING_METRES - 2,
      headingX: 0,
      headingZ: row % 2 === 0 ? -1 : 1,
    });
  }
  return stalls;
}

export function parkingSiteOf(building: Pick<Building, "id" | "typeId" | "facing" | "x" | "z">, entrance: { x: number; z: number }): ParkingSite | null {
  if (!isParkingBuilding(building.typeId)) return null;
  const footprint = definitionOf(building.typeId).footprintTiles ?? { width: 1, depth: 1 };
  const lotWidth = footprint.width * METRES_PER_TILE;
  const lotDepth = footprint.depth * METRES_PER_TILE;
  const count = stallCount(building.typeId);
  const hiddenInside = building.typeId === "parking-garage";
  const modelStalls = hiddenInside ? garageStallsInModelFrame(count, lotWidth, lotDepth) : openLotStallsInModelFrame(count, lotWidth);
  const centre = buildingCentre(building);
  const stalls = modelStalls.map((stall) => {
    const position = rotateFromModelFrame(stall.x, stall.z, building.facing);
    const heading = rotateFromModelFrame(stall.headingX, stall.headingZ, building.facing);
    return { x: centre.x + position.x, z: centre.z + position.z, headingX: heading.x, headingZ: heading.z };
  });
  return { buildingId: building.id, hiddenInside, entranceX: entrance.x, entranceZ: entrance.z, stalls };
}
