import { ModelKit, PALETTE, type BuildingModel } from "./modelKit";
import { STAFF_CAR_PARKS, STAFF_STALL_DEPTH_METRES, STAFF_STALL_WIDTH_METRES } from "../../sim/buildings/parkingStalls";

const LINE_PAINT = 0xf2f0ea;
const LOT_ROW_CENTRES = [-12.6, -2.5, 2.5, 12.6];
const STALL_WIDTH = 2.4;
const STALL_DEPTH = 4.8;
const PARKED_CAR_SHADES = [0xb23a32, 0x2f5d8a, 0xe3e1da, 0x2b2d30, 0x8c9399, 0x3f6b4a];

function stallMarkings(kit: ModelKit, rowZ: number, stallsPerRow: number): void {
  const rowLength = stallsPerRow * STALL_WIDTH;
  for (let line = 0; line <= stallsPerRow; line++) {
    kit.box(-rowLength / 2 + line * STALL_WIDTH, rowZ, 0.12, STALL_DEPTH, 0.08, 0.01, LINE_PAINT);
  }
}

function parkedCar(kit: ModelKit, x: number, z: number, bottom: number, shade: number, alongX = false): void {
  const length = 4.3;
  const width = 1.8;
  kit.box(x, z, alongX ? length : width, alongX ? width : length, bottom + 0.2, 0.7, shade);
  kit.box(x, z, alongX ? length * 0.55 : width * 0.9, alongX ? width * 0.9 : length * 0.55, bottom + 0.9, 0.5, PALETTE.glassDark);
}

export function parkingLot(): BuildingModel {
  const kit = new ModelKit(2, 2);
  kit.lot(PALETTE.lawnDark);
  kit.paving(-15.6, 15.6, -15.6, 15.9, PALETTE.asphalt);
  for (const rowZ of LOT_ROW_CENTRES) stallMarkings(kit, rowZ, 12);
  kit.box(0, 7.8, 28.8, 0.12, 0.08, 0.01, 0xe8c547);
  kit.box(0, -7.6, 28.8, 0.12, 0.08, 0.01, 0xe8c547);
  kit.box(0, 0, 28.8, 0.5, 0.08, 0.14, PALETTE.concrete);
  kit.hedge(-15.6, 15.6, -15.9, -15.2, 0.8);
  kit.hedge(-15.9, -15.2, -15.6, 9, 0.8);
  kit.hedge(15.2, 15.9, -15.6, 9, 0.8);
  for (const x of [-10, 0, 10]) kit.lamp(x, 0, 6);
  kit.box(13.8, 15, 1.6, 1.4, 0.08, 2.3, PALETTE.white);
  kit.box(13.8, 15, 1.9, 1.7, 2.38, 0.15, PALETTE.roofDark);
  kit.box(11.6, 15.3, 2.8, 0.12, 1.0, 0.1, 0xd94f3d);
  kit.cylinder(-14.6, 15.3, 0.08, 0.08, 0, 3.2, PALETTE.metal, 6);
  kit.sign({ text: "P", x: -14.6, y: 3.6, z: 15.4, width: 1.2, height: 1.2, background: "#1f5fae", foreground: "#ffffff" });
  return kit.finish();
}

export function parkingGarage(): BuildingModel {
  const kit = new ModelKit(2, 3);
  kit.lot(PALETTE.paving);
  const minX = -14.5;
  const maxX = 14.5;
  const minZ = -22.5;
  const maxZ = 19.5;
  const deckHeight = 3;
  const decks = 4;
  for (let deck = 0; deck <= decks; deck++) {
    const y = deck * deckHeight;
    kit.box(0, (minZ + maxZ) / 2, maxX - minX, maxZ - minZ, y, deck === 0 ? 0.1 : 0.35, deck === 0 ? PALETTE.asphalt : PALETTE.concrete);
    if (deck > 0) {
      kit.box(0, maxZ - 0.15, maxX - minX, 0.3, y + 0.35, 0.9, PALETTE.concreteDark);
      kit.box(0, minZ + 0.15, maxX - minX, 0.3, y + 0.35, 0.9, PALETTE.concreteDark);
      kit.box(minX + 0.15, (minZ + maxZ) / 2, 0.3, maxZ - minZ, y + 0.35, 0.9, PALETTE.concreteDark);
      kit.box(maxX - 0.15, (minZ + maxZ) / 2, 0.3, maxZ - minZ, y + 0.35, 0.9, PALETTE.concreteDark);
    }
  }
  for (let column = 0; column <= 5; column++) {
    for (const z of [minZ + 0.4, 0, maxZ - 0.4]) kit.box(minX + 0.4 + column * ((maxX - minX - 0.8) / 5), z, 0.6, 0.6, 0, decks * deckHeight, PALETTE.concrete);
  }
  kit.tiltedBox(10.5, 6, 5, 12, 1.5, 0.3, -0.25, PALETTE.concreteDark);
  kit.body(-14.5, -9.5, 15.5, 19.5, 0, decks * deckHeight + 3, PALETTE.concreteDark);
  kit.facadeWindows(kit.bodies[0], "front", { fromY: 1, floors: decks + 1, floorHeight: 3, spacing: 2.2, windowWidth: 0.9, windowHeight: 1.4 });
  for (let deck = 0; deck < decks; deck++) {
    for (let slot = 0; slot < 7; slot++) {
      if ((slot * 3 + deck * 5) % 4 === 0) continue;
      parkedCar(kit, -11 + slot * 3.2, deck % 2 === 0 ? -16 : -6, deck * deckHeight + (deck === 0 ? 0.1 : 0.35), PARKED_CAR_SHADES[(slot + deck * 2) % PARKED_CAR_SHADES.length]);
    }
  }
  kit.box(2, maxZ + 0.2, 6, 0.3, 2.6, 0.12, 0xd94f3d);
  kit.sign({ text: "P", x: -12, y: decks * deckHeight + 1.6, z: 19.6, width: 2.2, height: 2.2, background: "#1f5fae", foreground: "#ffffff" });
  kit.sign({ text: "PARKING", x: 4, y: decks * deckHeight + 0.9, z: 19.8, width: 9, height: 1.1, background: "#f1efe9", foreground: "#1f5fae" });
  return kit.finish();
}

export function staffCarPark(kit: ModelKit, typeId: string): void {
  for (const row of STAFF_CAR_PARKS[typeId] ?? []) {
    const rowLength = row.stalls * STAFF_STALL_WIDTH_METRES;
    const minX = row.centreX - rowLength / 2;
    kit.box(row.centreX, row.z, rowLength + 0.8, STAFF_STALL_DEPTH_METRES + 0.8, 0.08, 0.03, PALETTE.asphalt);
    for (let line = 0; line <= row.stalls; line++) kit.box(minX + line * STAFF_STALL_WIDTH_METRES, row.z, 0.12, STAFF_STALL_DEPTH_METRES - 0.4, 0.11, 0.01, LINE_PAINT);
  }
}
