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
  staffOnly: boolean;
  entranceX: number;
  entranceZ: number;
  stalls: ParkingStall[];
}

export const PARKING_TYPE_IDS = new Set(["parking-lot", "parking-garage"]);

const STALL_WIDTH_METRES = 2.4;
const OPEN_LOT_ROW_CENTRES = [-12.6, -2.5, 2.5, 12.6];
const GARAGE_STALL_SPACING_METRES = 2.6;
const GARAGE_ROW_SPACING_METRES = 5.2;

export interface StaffStallRow {
  centreX: number;
  z: number;
  stalls: number;
}

export const STAFF_STALL_WIDTH_METRES = 2.5;
export const STAFF_STALL_DEPTH_METRES = 5;

export const STAFF_CAR_PARKS: Record<string, StaffStallRow[]> = {
  "office-block": [{ centreX: 0, z: -13.2, stalls: 12 }],
  "tech-park": [{ centreX: 0, z: 12.6, stalls: 18 }],
  factory: [{ centreX: 0, z: 21.2, stalls: 18 }],
  hospital: [
    { centreX: -18, z: 11.5, stalls: 10 },
    { centreX: -18, z: 19.5, stalls: 10 },
  ],
  "city-hall": [
    { centreX: -12.5, z: 12.8, stalls: 5 },
    { centreX: 12.5, z: 12.8, stalls: 5 },
  ],
};

export function isParkingBuilding(typeId: string): boolean {
  return PARKING_TYPE_IDS.has(typeId);
}

export function hasStaffCarPark(typeId: string): boolean {
  return typeId in STAFF_CAR_PARKS;
}

export function stallCount(typeId: string): number {
  if (isParkingBuilding(typeId)) return definitionOf(typeId).parkingBays ?? 0;
  return (STAFF_CAR_PARKS[typeId] ?? []).reduce((total, row) => total + row.stalls, 0);
}

function staffStallsInModelFrame(rows: StaffStallRow[]): ParkingStall[] {
  const stalls: ParkingStall[] = [];
  for (const row of rows) {
    const firstX = row.centreX - ((row.stalls - 1) * STAFF_STALL_WIDTH_METRES) / 2;
    for (let index = 0; index < row.stalls; index++) stalls.push({ x: firstX + index * STAFF_STALL_WIDTH_METRES, z: row.z, headingX: 0, headingZ: row.z > 0 ? -1 : 1 });
  }
  return stalls;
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
  const firstX = -Math.min(rowLength, lotWidth - 0.8) / 2 + STALL_WIDTH_METRES / 2;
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
  const staffRows = STAFF_CAR_PARKS[building.typeId];
  if (!isParkingBuilding(building.typeId) && !staffRows) return null;
  const footprint = definitionOf(building.typeId).footprintTiles ?? { width: 1, depth: 1 };
  const lotWidth = footprint.width * METRES_PER_TILE;
  const lotDepth = footprint.depth * METRES_PER_TILE;
  const count = stallCount(building.typeId);
  const hiddenInside = building.typeId === "parking-garage";
  const modelStalls = staffRows ? staffStallsInModelFrame(staffRows) : hiddenInside ? garageStallsInModelFrame(count, lotWidth, lotDepth) : openLotStallsInModelFrame(count, lotWidth);
  const centre = buildingCentre(building);
  const stalls = modelStalls.map((stall) => {
    const position = rotateFromModelFrame(stall.x, stall.z, building.facing);
    const heading = rotateFromModelFrame(stall.headingX, stall.headingZ, building.facing);
    return { x: centre.x + position.x, z: centre.z + position.z, headingX: heading.x, headingZ: heading.z };
  });
  return { buildingId: building.id, hiddenInside, staffOnly: !!staffRows, entranceX: entrance.x, entranceZ: entrance.z, stalls };
}
