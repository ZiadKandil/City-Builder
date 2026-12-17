import { ModelKit, PALETTE, type BuildingModel } from "./modelKit";

const BUS_LIVERY = 0x2f6db5;
const BUS_ROOF = 0xf4f4f2;
const BUS_GLASS = 0x22313d;
const TYRE = 0x1d1f22;
const DEPOT_WALL = 0xd9d6cf;
const DEPOT_TRIM = 0x2f6db5;
const ROLLER_DOOR = 0x7b838a;
const METRO_RED = 0xc8372d;
const METRO_GLASS = 0x8fb8cc;
const METRO_FRAME = 0x3a4046;
const STAIR_DARK = 0x2a2d31;
const STAIR_STEP = 0x8d8a83;

function parkedBus(kit: ModelKit, centreX: number, centreZ: number): void {
  const length = 11;
  const width = 2.5;
  kit.box(centreX, centreZ, width, length, 0.4, 2.6, BUS_LIVERY);
  kit.box(centreX, centreZ, width + 0.04, length - 1.4, 1.45, 1.1, BUS_GLASS);
  kit.box(centreX, centreZ + length / 2 - 0.05, width - 0.3, 0.12, 1.2, 1.6, BUS_GLASS);
  kit.box(centreX, centreZ, width - 0.5, length - 0.6, 3.0, 0.22, BUS_ROOF);
  for (const along of [-3.6, 3.6]) {
    for (const side of [-1, 1]) kit.box(centreX + side * (width / 2 - 0.1), centreZ + along, 0.3, 1, 0, 0.95, TYRE);
  }
}

export function busDepot(): BuildingModel {
  const kit = new ModelKit(3, 2);
  kit.lot();
  kit.paving(-23.6, 23.6, -15.6, 12, PALETTE.asphalt);
  kit.paving(-6, 6, 12, kit.halfDepth - 0.1, PALETTE.asphalt);
  const hall = kit.body(-23, 4, -15.2, -2, 0, 8.5, DEPOT_WALL);
  kit.parapet(hall, 0.7, DEPOT_TRIM);
  kit.floorBands(hall, 0, 2, DEPOT_TRIM, 7.6);
  for (const x of [-18.5, -9.5, -0.5]) kit.door(x, -2, 4.4, 5.4, ROLLER_DOOR);
  for (const x of [-14, -5]) kit.box(x, -1.9, 0.5, 0.3, 0, 8.5, DEPOT_TRIM);
  kit.facadeWindows(hall, "front", { fromY: 6, floors: 1, floorHeight: 2.4, spacing: 3, windowWidth: 1.8, windowHeight: 0.9, colour: PALETTE.glassLight });
  for (let x = -21; x <= 2; x += 4.6) kit.box(x, -8.6, 3.2, 11, 8.5, 0.35, PALETTE.glassLight);
  const office = kit.body(9, 22.8, -15.2, -6, 0, 7, PALETTE.white);
  kit.facadeWindows(office, "front", { fromY: 0.4, floors: 2, floorHeight: 3.2, spacing: 2.6 });
  kit.facadeWindows(office, "left", { fromY: 0.4, floors: 2, floorHeight: 3.2, spacing: 2.6 });
  kit.parapet(office, 0.5, DEPOT_TRIM);
  kit.door(15.5, -6, 1.8, 2.4, PALETTE.glassDark);
  kit.sign({ text: "BUS DEPOT", x: -9.5, y: 7.3, z: -1.85, width: 9, height: 1.3, background: "#2f6db5", foreground: "#ffffff" });
  for (const x of [-18.5, -9.5, -0.5]) parkedBus(kit, x, 5);
  kit.box(16, 5.5, 11, 7, 4.6, 0.45, PALETTE.white);
  kit.box(16, 5.5, 11.2, 7.2, 5.05, 0.25, DEPOT_TRIM);
  for (const [x, z] of [[11.2, 2.6], [20.8, 2.6], [11.2, 8.4], [20.8, 8.4]]) kit.box(x, z, 0.35, 0.35, 0, 4.6, PALETTE.metal);
  for (const x of [13.5, 18.5]) {
    kit.box(x, 5.5, 1.1, 0.7, 0, 1.7, PALETTE.white);
    kit.box(x, 5.5, 1.15, 0.75, 1.2, 0.3, DEPOT_TRIM);
  }
  kit.hedge(-23.6, -23, -15.6, 11.8, 1.2);
  kit.hedge(23, 23.6, -15.6, 11.8, 1.2);
  kit.tree(22, 10.5, 0.8);
  kit.tree(-22, 10.5, 0.8);
  return kit.finish();
}

function stairEntrance(kit: ModelKit, centreX: number, centreZ: number): void {
  const width = 4.2;
  const length = 9;
  kit.box(centreX, centreZ, width + 0.8, length + 0.8, 0.04, 0.5, PALETTE.concrete);
  kit.box(centreX, centreZ, width, length, 0.5, 0.06, STAIR_DARK);
  for (let step = 0; step < 9; step++) kit.box(centreX, centreZ - length / 2 + 0.5 + step * 1, width - 0.4, 0.3, 0.56, 0.02, STAIR_STEP);
  kit.box(centreX - width / 2 - 0.25, centreZ, 0.12, length, 0.5, 1, PALETTE.metal);
  kit.box(centreX + width / 2 + 0.25, centreZ, 0.12, length, 0.5, 1, PALETTE.metal);
  for (const along of [-length / 2, 0, length / 2]) {
    for (const side of [-1, 1]) kit.box(centreX + side * (width / 2 + 0.3), centreZ + along, 0.18, 0.18, 0.5, 2.9, METRO_FRAME);
  }
  kit.tiltedBox(centreX, centreZ, width + 1.4, length + 0.6, 3.55, 0.12, 0.08, METRO_GLASS);
  for (const side of [-1, 1]) kit.box(centreX + side * (width / 2 + 0.7), centreZ, 0.16, length + 0.6, 3.25, 0.4, METRO_RED);
  kit.box(centreX, centreZ - length / 2 - 0.1, width + 1, 0.15, 0.5, 2.6, METRO_GLASS);
}

export function metroStation(): BuildingModel {
  const kit = new ModelKit(2, 2);
  kit.lot(PALETTE.lawnDark);
  kit.paving(-15.6, 15.6, -15.6, kit.halfDepth - 0.1, PALETTE.paving);
  kit.paving(-15.6, 15.6, 6, kit.halfDepth - 0.1, PALETTE.pavingDark);
  stairEntrance(kit, -6, 0);
  const lift = kit.body(4, 8.5, -6.5, -2, 0.04, 4.2, METRO_GLASS);
  kit.parapet(lift, 0.35, METRO_FRAME);
  kit.door(6.25, -2, 1.4, 2.3, METRO_FRAME);
  const kiosk = kit.body(4, 12, -14.6, -9.5, 0.04, 3.4, PALETTE.white);
  kit.facadeWindows(kiosk, "front", { fromY: 0.3, floors: 1, floorHeight: 3, spacing: 2.4, windowWidth: 1.6, windowHeight: 1.6, colour: PALETTE.glassLight });
  kit.parapet(kiosk, 0.3, METRO_RED);
  kit.box(9.5, 8, 0.5, 0.5, 0.04, 6.2, METRO_FRAME);
  kit.box(9.5, 8, 1.7, 1.7, 5.4, 1.7, METRO_RED);
  const pylonFace = 0.87;
  for (const [dx, dz, rotationY] of [[0, pylonFace, 0], [0, -pylonFace, Math.PI], [pylonFace, 0, Math.PI / 2], [-pylonFace, 0, -Math.PI / 2]]) {
    kit.sign({ text: "M", x: 9.5 + dx, y: 6.25, z: 8 + dz, width: 1.4, height: 1.4, rotationY, background: "#c8372d", foreground: "#ffffff" });
  }
  kit.sign({ text: "METRO", x: -6, y: 3.0, z: 4.55, width: 4.4, height: 0.7, background: "#c8372d", foreground: "#ffffff" });
  kit.bench(1.5, 9, true);
  kit.bench(-12.5, 9, true);
  kit.tree(-13, -12, 0.9);
  kit.tree(13.5, 3, 0.8);
  kit.tree(-1, -12.5, 0.85);
  kit.hedge(-15.6, -14.9, -15.6, 5, 0.9);
  for (const x of [-1.5, 1.5]) kit.box(x, 12, 0.2, 0.2, 0.04, 0.9, PALETTE.metal);
  kit.box(0, 12, 3.4, 0.12, 0.85, 0.12, PALETTE.metal);
  return kit.finish();
}

const STATION_BRICK = 0xa45a3f;
const STATION_STONE = 0xe3d9c4;
const STATION_ROOF = 0x4e5d63;
const STATION_GREEN = 0x2f5d50;
const CLOCK_FACE = 0xf7f3e8;
const TAXI_YELLOW = 0xf2c230;

function waitingTaxi(kit: ModelKit, centreX: number, centreZ: number): void {
  kit.box(centreX, centreZ, 4.5, 1.8, 0.3, 0.8, TAXI_YELLOW);
  kit.box(centreX - 0.2, centreZ, 2.4, 1.6, 1.1, 0.55, BUS_GLASS);
  kit.box(centreX - 0.2, centreZ, 2.3, 1.55, 1.65, 0.08, TAXI_YELLOW);
  for (const along of [-1.4, 1.4]) {
    for (const side of [-1, 1]) kit.box(centreX + along, centreZ + side * 0.85, 0.65, 0.2, 0, 0.65, TYRE);
  }
}

export function trainStation(): BuildingModel {
  const kit = new ModelKit(4, 2);
  kit.lot(PALETTE.lawnDark);
  kit.paving(-kit.halfWidth + 0.4, kit.halfWidth - 0.4, -kit.halfDepth + 0.2, -6, PALETTE.paving);
  kit.paving(-kit.halfWidth + 0.4, kit.halfWidth - 0.4, 4, kit.halfDepth - 0.1, PALETTE.pavingDark);
  kit.paving(-22, 22, 7, 13.5, PALETTE.asphalt);
  const hall = kit.body(-13, 13, -14.5, 4, 0, 9, STATION_BRICK);
  kit.floorBands(hall, 0, 1, STATION_STONE, 8.6);
  kit.vault(0, -5.25, 26.4, 18.8, 9, 5.5, STATION_ROOF);
  kit.box(0, 4.05, 26.4, 0.3, 9, 0.5, STATION_STONE);
  kit.facadeWindows(hall, "front", { fromY: 3.2, floors: 1, floorHeight: 5, spacing: 4, windowWidth: 2.4, windowHeight: 4, colour: PALETTE.glassLight });
  kit.facadeWindows(hall, "back", { fromY: 3.2, floors: 1, floorHeight: 5, spacing: 4, windowWidth: 2.4, windowHeight: 4, colour: PALETTE.glassLight });
  for (const x of [-4, 0, 4]) kit.door(x, 4, 2.4, 3.2, PALETTE.glassDark);
  kit.canopy(0, 5.6, 16, 3.2, 3.6, STATION_GREEN);
  for (const x of [-7.5, 7.5]) kit.box(x, 7, 0.25, 0.25, 0, 3.6, STATION_GREEN);
  kit.sign({ text: "STATION", x: 0, y: 6.9, z: 4.2, width: 10, height: 1.3, background: "#2f5d50", foreground: "#ffffff" });
  for (const side of [-1, 1]) {
    const wing = kit.body(side > 0 ? 13 : -26, side > 0 ? 26 : -13, -12, 2, 0, 6, STATION_BRICK);
    kit.gable(side * 19.5, -5, 13, 14, 6, 2.6, STATION_ROOF);
    kit.floorBands(wing, 0, 1, STATION_STONE, 5.6);
    kit.facadeWindows(wing, "front", { fromY: 1.2, floors: 1, floorHeight: 4, spacing: 3, windowWidth: 1.3, windowHeight: 2.2, colour: PALETTE.glassLight });
  }
  const tower = kit.body(15, 20, -1, 4, 0, 19, STATION_STONE);
  kit.parapet(tower, 0.5, STATION_ROOF);
  kit.cone(17.5, 1.5, 3.4, 19, 4, STATION_GREEN, 4);
  for (const [dx, dz, rotationY] of [[0, 2.55, 0], [2.55, 0, Math.PI / 2], [-2.55, 0, -Math.PI / 2]] as const) {
    kit.sign({ text: "◷", x: 17.5 + dx, y: 15.5, z: 1.5 + dz, width: 2.6, height: 2.6, rotationY, background: "#f7f3e8", foreground: "#22313d" });
  }
  kit.box(17.5, 1.5, 3, 3, 13.8, 0.2, CLOCK_FACE);
  for (const x of [-8, 0, 8]) waitingTaxi(kit, x, 10.2);
  for (const x of [-27, -20, 20, 27]) kit.tree(x, 10, 0.85);
  for (const x of [-11, 11]) kit.lamp(x, 14.5);
  kit.bench(-9, 13.8, true);
  kit.bench(9, 13.8, true);
  return kit.finish();
}
