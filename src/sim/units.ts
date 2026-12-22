export const METRES_PER_TILE = 16;
export const LANE_WIDTH_METRES = 3.5;
export const PAVEMENT_WIDTH_METRES = 2.5;
export const PARKING_LANE_WIDTH_METRES = 2.5;
export const PARKING_BAY_LENGTH_METRES = 7;
export const FLOOR_HEIGHT_METRES = 3;
export const DOOR_HEIGHT_METRES = 2.1;
export const PEDESTRIAN_HEIGHT_METRES = 1.7;
export const STREET_LAMP_HEIGHT_METRES = 6;
export const BENCH_HEIGHT_METRES = 0.45;

export const VEHICLE_DIMENSIONS = {
  sedan: { width: 1.8, length: 4.5 },
  suv: { width: 1.9, length: 4.7 },
  van: { width: 2.0, length: 5.2 },
  truck: { width: 2.5, length: 7.5 },
  bus: { width: 2.5, length: 11 },
  "school-bus": { width: 2.4, length: 10 },
  ambulance: { width: 2.1, length: 6 },
  "fire-truck": { width: 2.5, length: 8.5 },
  "police-car": { width: 1.85, length: 4.8 },
} as const;

export function tileToMetres(tile: number): number {
  return tile * METRES_PER_TILE;
}

export function metresToTile(metres: number): number {
  return Math.floor(metres / METRES_PER_TILE);
}
