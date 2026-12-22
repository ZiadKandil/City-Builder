import type { BufferGeometry } from "three";
import { ModelKit, PALETTE, type BuildingModel } from "./modelKit";

const HOTEL_WALLS = [0xf3ede2, 0xe4d6c0, 0xdfe5ea];
const HOTEL_ACCENT = 0x7a2f3a;
const GOLD = 0xd4b06a;
const POOL = 0x4fc3d9;
const POOL_EDGE = 0xeae4d6;
const PALM_TRUNK = 0x8a6a46;
const PALM_LEAF = 0x3f8f45;
const UMBRELLA_COLOURS = [0xe9573f, 0xf2c14e, 0x3a7ca5, 0xf4f1ea];
const DECK_WOOD = 0xa27c52;
const HULL_WHITE = 0xf6f6f3;
const HULL_NAVY = 0x1f3550;
const SAIL = 0xfbfaf6;
const MARINA_WATER = 0x2f7393;
const CONTAINER_COLOURS = [0xc0392b, 0x2e86c1, 0x27ae60, 0xd68910, 0x7d3c98, 0x566573, 0xe9ecef];
const CRANE_YELLOW = 0xe7b416;
const CRANE_RED = 0xc8372d;
const SHIP_HULL = 0x2b2f36;
const SHIP_BOTTOM = 0x9e2b25;
const RUNWAY = 0x3a3c3f;
const RUNWAY_MARK = 0xf4f4f2;
const TAXIWAY_LINE = 0xf2c230;
const APRON = 0x8d8f91;
const TERMINAL_GLASS = 0x7fa7c2;
const TERMINAL_ROOF = 0xe8eaec;
const PLANE_WHITE = 0xf3f4f6;
const PLANE_TAIL = [0x1f5fa8, 0xc8372d, 0x2b8a5e];

function palm(kit: ModelKit, x: number, z: number, height = 7): void {
  kit.cylinder(x, z, 0.18, 0.28, 0, height, PALM_TRUNK, 6);
  for (let leaf = 0; leaf < 5; leaf++) {
    const angle = (leaf / 5) * Math.PI * 2;
    kit.tiltedBox(x + Math.cos(angle) * 1.4, z + Math.sin(angle) * 1.4, 3.2, 0.9, height - 0.3, 0.12, -0.35, PALM_LEAF);
  }
}

function umbrella(kit: ModelKit, x: number, z: number, colour: number): void {
  kit.cylinder(x, z, 0.05, 0.05, 0, 2.2, PALETTE.white, 4);
  kit.cone(x, z, 1.4, 2.0, 0.5, colour, 8);
}

function pool(kit: ModelKit, cx: number, cz: number, width: number, depth: number): void {
  kit.box(cx, cz, width + 1.6, depth + 1.6, 0, 0.12, POOL_EDGE);
  kit.box(cx, cz, width, depth, 0.02, 0.13, POOL);
}

export function guesthouse(variant: number): BuildingModel {
  const kit = new ModelKit(1, 1);
  kit.lot(PALETTE.lawn);
  kit.paving(-7.9, 7.9, 3, 7.9, PALETTE.paving);
  const body = kit.body(-6.2, 6.2, -5.5, 3, 0, 9, HOTEL_WALLS[variant % HOTEL_WALLS.length]);
  kit.facadeWindows(body, "front", { fromY: 3.4, floors: 2, floorHeight: 2.8, spacing: 2.4, windowWidth: 1.1, windowHeight: 1.4 });
  kit.facadeWindows(body, "left", { fromY: 0.8, floors: 3, floorHeight: 2.8, spacing: 2.6, windowWidth: 1.1, windowHeight: 1.4 });
  kit.facadeWindows(body, "right", { fromY: 0.8, floors: 3, floorHeight: 2.8, spacing: 2.6, windowWidth: 1.1, windowHeight: 1.4 });
  kit.gable(0, -1.25, 13.2, 9.4, 9, 2.8, HOTEL_ACCENT);
  kit.door(0, 3, 1.6, 2.4, PALETTE.door);
  kit.canopy(0, 4, 4.2, 2, 2.7, HOTEL_ACCENT);
  kit.box(-3.6, 3.4, 2.8, 0.9, 0.6, 1.4, PALETTE.glassLight);
  kit.box(3.6, 3.4, 2.8, 0.9, 0.6, 1.4, PALETTE.glassLight);
  kit.sign({ text: "INN", x: 0, y: 3.25, z: 5.05, width: 2.4, height: 0.6, background: "#7a2f3a", foreground: "#f6e7c1", style: "serif" });
  kit.tree(-6, 6, 0.6);
  kit.tree(6, 6, 0.6, PALETTE.foliageLight);
  kit.bench(-4.5, 6.6);
  return kit.finish();
}

export function cityHotel(variant: number): BuildingModel {
  const kit = new ModelKit(2, 2);
  kit.lot(PALETTE.paving);
  kit.paving(-15.9, 15.9, 8, 15.9, PALETTE.pavingDark);
  const podium = kit.body(-14, 14, -13, 8, 0, 7, PALETTE.stone);
  kit.facadeWindows(podium, "front", { fromY: 0.5, floors: 2, floorHeight: 3.2, spacing: 3, windowWidth: 2.2, windowHeight: 2.2, colour: PALETTE.glassDark });
  const tower = kit.body(-10, 10, -11, 4, 7, 58, HOTEL_WALLS[variant % HOTEL_WALLS.length]);
  kit.allWindows(tower, { fromY: 8, floors: 16, floorHeight: 3.1, spacing: 2.6, windowWidth: 1.5, windowHeight: 1.7, colour: PALETTE.glass });
  kit.floorBands(tower, 7, 17, PALETTE.stoneShade, 3.1);
  kit.parapet(tower, 1.2, HOTEL_ACCENT);
  kit.box(0, -3.5, 8, 6, 58, 2.4, PALETTE.roofDark);
  kit.canopy(0, 10.5, 12, 5, 4, GOLD);
  kit.door(0, 8, 4, 3, PALETTE.glassDark);
  for (const x of [-5.5, 5.5]) kit.box(x, 12.7, 0.4, 0.4, 0, 4, GOLD);
  kit.sign({ text: "GRAND HOTEL", x: 0, y: 55.4, z: 4.08, width: 14, height: 2.2, background: "#7a2f3a", foreground: "#f6e7c1", style: "serif" });
  kit.sign({ text: "HOTEL", x: 0, y: 5.6, z: 8.08, width: 7, height: 1.1, background: "#2b2b2b", foreground: "#d4b06a", style: "serif" });
  for (const x of [-13, 13]) kit.tree(x, 13, 0.7);
  kit.box(-9, 13.5, 4.4, 1.8, 0.1, 1.3, 0x1d1f22);
  kit.box(9, 13.5, 4.4, 1.8, 0.1, 1.3, 0xf2c230);
  return kit.finish();
}

export function beachResort(variant: number): BuildingModel {
  const kit = new ModelKit(4, 3);
  kit.lot(PALETTE.sand);
  kit.paving(-63.9, 63.9, 14, 23.9, PALETTE.paving);
  kit.paving(-10, 10, -6, 14, PALETTE.paving);
  const wall = HOTEL_WALLS[variant % HOTEL_WALLS.length];
  const main = kit.body(-14, 14, -4, 12, 0, 16, wall);
  kit.allWindows(main, { fromY: 1, floors: 5, floorHeight: 3, spacing: 2.8, windowWidth: 1.6, windowHeight: 1.8, colour: PALETTE.glassLight });
  kit.parapet(main, 0.8, HOTEL_ACCENT);
  for (const side of [-1, 1]) {
    const wing = kit.body(side > 0 ? 16 : -60, side > 0 ? 60 : -16, -2, 10, 0, 13, wall);
    kit.facadeWindows(wing, "back", { fromY: 1, floors: 4, floorHeight: 3, spacing: 3.2, windowWidth: 1.8, windowHeight: 1.8, colour: PALETTE.glassLight });
    kit.facadeWindows(wing, "front", { fromY: 1, floors: 4, floorHeight: 3, spacing: 3.2, windowWidth: 1.4, windowHeight: 1.6 });
    kit.floorBands(wing, 0, 4, PALETTE.white, 3);
    for (let x = wing.minX + 2; x < wing.maxX - 2; x += 3.2) for (let floor = 1; floor < 4; floor++) kit.box(x, wing.minZ - 0.6, 2.4, 1.2, floor * 3, 0.15, PALETTE.white);
  }
  kit.canopy(0, 15, 12, 6, 4.2, HOTEL_ACCENT);
  kit.door(0, 12, 4, 3, PALETTE.glassDark);
  kit.sign({ text: "PALM RESORT", x: 0, y: 14.2, z: 12.08, width: 14, height: 1.8, background: "#2f6f5e", foreground: "#fdf6e3", style: "serif" });
  pool(kit, -24, -15, 22, 8);
  pool(kit, 22, -15, 14, 7);
  for (let index = 0; index < 10; index++) umbrella(kit, -56 + index * 12, -21.5, UMBRELLA_COLOURS[index % UMBRELLA_COLOURS.length]);
  for (const [x, z] of [[-40, -10], [-8, -18], [8, -18], [40, -10], [-60, 18], [60, 18], [-30, 18], [30, 18]]) palm(kit, x, z, 7 + ((x + z) % 3));
  return kit.finish();
}

function yacht(kit: ModelKit, x: number, z: number, length: number, sailing: boolean, alongX = false): void {
  const width = length * 0.32;
  const sizeX = alongX ? length : width;
  const sizeZ = alongX ? width : length;
  kit.box(x, z, sizeX, sizeZ, 0.1, 1.2, HULL_WHITE);
  kit.box(x, z, sizeX * 1.01, sizeZ * 1.01, 0.1, 0.3, HULL_NAVY);
  kit.box(x, z + (alongX ? 0 : length * 0.05), sizeX * (alongX ? 0.45 : 0.7), sizeZ * (alongX ? 0.7 : 0.45), 0.9, 1.1, sailing ? DECK_WOOD : HULL_WHITE);
  kit.box(x, z, sizeX * (alongX ? 0.4 : 0.6), sizeZ * (alongX ? 0.6 : 0.4), 1.9, 0.5, PALETTE.glassDark);
  if (sailing) {
    kit.box(x, z, 0.18, 0.18, 0.9, length * 0.95, PALETTE.metal);
    kit.box(x + (alongX ? -length * 0.12 : 0), z + (alongX ? 0 : -length * 0.12), alongX ? length * 0.26 : 0.06, alongX ? 0.06 : length * 0.26, 1.6, 0.25, SAIL);
  }
}

export function yachtMarina(variant: number): BuildingModel {
  const kit = new ModelKit(4, 3);
  kit.lot(PALETTE.paving);
  kit.box(0, -9, 63.6, 29.6, 0, 0.09, MARINA_WATER);
  kit.paving(-31.9, 31.9, 6, 23.9, PALETTE.pavingDark);
  kit.box(0, 6.4, 64, 1, 0, 0.5, PALETTE.stone);
  const club = kit.body(-26, -6, 9, 20, 0, 7, PALETTE.white);
  kit.facadeWindows(club, "back", { fromY: 0.6, floors: 2, floorHeight: 3.2, spacing: 2.8, windowWidth: 2.2, windowHeight: 2, colour: PALETTE.glassLight });
  kit.facadeWindows(club, "front", { fromY: 0.6, floors: 2, floorHeight: 3.2, spacing: 3, windowWidth: 1.6, windowHeight: 1.6 });
  kit.box(-16, 14.5, 22, 13, 7, 0.4, HULL_NAVY);
  kit.sign({ text: "YACHT CLUB", x: -16, y: 5.8, z: 20.08, width: 9, height: 1.1, background: "#1f3550", foreground: "#ffffff", style: "serif" });
  kit.box(10, 15, 12, 8, 0, 4, PALETTE.stone);
  kit.awning(10, 19, 12, 3.6, [0x1f3550, 0xffffff]);
  for (const x of [-24, -12, 0, 12, 24]) {
    kit.box(x, -8, 2.2, 28, 0.1, 0.3, DECK_WOOD);
    for (const z of [-18, -10, -2]) kit.box(x, z, 0.3, 0.3, 0.1, 1.1, PALETTE.metal);
  }
  kit.box(0, 5.2, 58, 2.4, 0.1, 0.3, DECK_WOOD);
  let boat = variant;
  for (const x of [-24, -12, 0, 12, 24]) {
    for (const [side, z] of [[-1, -16], [1, -9], [-1, -3], [1, -19]] as const) {
      if ((boat++ * 7) % 5 === 0) continue;
      yacht(kit, x + side * 3.6, z, 9 + (boat % 3) * 2.5, boat % 2 === 0);
    }
  }
  kit.box(26, 15, 8, 6, 0, 0.1, PALETTE.asphalt);
  kit.lamp(-30, 6.8);
  kit.lamp(30, 6.8);
  kit.tree(-30, 22, 0.7);
  kit.tree(30, 22, 0.7, PALETTE.foliageLight);
  return kit.finish();
}

function containerStack(kit: ModelKit, x: number, z: number, rows: number, columns: number, levels: number, seed: number): void {
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const height = 1 + ((seed + row * 3 + column * 5) % levels);
      for (let level = 0; level < height; level++) {
        kit.box(x + column * 6.4, z + row * 2.7, 6.1, 2.45, level * 2.6, 2.55, CONTAINER_COLOURS[(seed + row * 7 + column * 3 + level * 11) % CONTAINER_COLOURS.length]);
      }
    }
  }
}

function gantryCrane(kit: ModelKit, x: number, quayZ: number): void {
  for (const legX of [x - 7, x + 7]) {
    kit.box(legX, quayZ + 4, 1, 1, 0, 32, CRANE_YELLOW);
    kit.box(legX, quayZ + 16, 1, 1, 0, 32, CRANE_YELLOW);
  }
  kit.box(x, quayZ + 10, 15, 1.2, 30, 1.6, CRANE_YELLOW);
  kit.box(x, quayZ + 10, 15, 1.2, 15, 1.2, CRANE_YELLOW);
  kit.box(x, quayZ - 8, 3, 48, 32, 1.6, CRANE_YELLOW);
  kit.box(x, quayZ + 18, 4, 5, 33.6, 3, CRANE_RED);
  kit.box(x, quayZ - 14, 0.3, 0.3, 14, 18, PALETTE.metal);
  kit.box(x, quayZ - 14, 6, 2.4, 12, 2.2, CONTAINER_COLOURS[(x | 0) % CONTAINER_COLOURS.length]);
}

function cargoShip(kit: ModelKit, z: number, length: number): void {
  kit.box(0, z, length, 18, -1.5, 2, SHIP_BOTTOM);
  kit.box(0, z, length, 18, 0.5, 6, SHIP_HULL);
  kit.box(length / 2 - 2, z, 4, 12, 0.5, 6, SHIP_HULL);
  kit.box(-length / 2 + 9, z, 10, 16, 6.5, 14, PALETTE.white);
  kit.box(-length / 2 + 9, z, 10.2, 16.2, 17, 1.2, PALETTE.glassDark);
  kit.box(-length / 2 + 6, z, 2.4, 2.4, 20.5, 5, CRANE_RED);
  for (let bay = 0; bay < 10; bay++) {
    for (let row = 0; row < 5; row++) {
      const height = 1 + ((bay * 3 + row) % 3);
      for (let level = 0; level < height; level++) kit.box(-length / 2 + 22 + bay * 6.4, z - 6 + row * 3, 6.1, 2.45, 6.5 + level * 2.6, 2.55, CONTAINER_COLOURS[(bay * 5 + row * 3 + level) % CONTAINER_COLOURS.length]);
    }
  }
}

export function cargoPort(variant: number): BuildingModel {
  const kit = new ModelKit(8, 6);
  kit.lot(PALETTE.concrete);
  kit.paving(-63.9, 63.9, -47.9, -36, PALETTE.concreteDark);
  kit.box(0, -47.6, 128, 0.8, 0, 1.1, PALETTE.stoneShade);
  for (const x of [-60, -30, 0, 30, 60]) kit.box(x, -46.6, 0.8, 0.8, 1.1, 0.8, 0x2a2d31);
  containerStack(kit, -58, -30, 6, 6, 4, variant);
  containerStack(kit, 6, -30, 6, 7, 4, variant + 3);
  containerStack(kit, -58, -4, 4, 5, 3, variant + 5);
  const office = kit.body(36, 60, 22, 40, 0, 10, PALETTE.white);
  kit.facadeWindows(office, "front", { fromY: 0.6, floors: 3, floorHeight: 3.1, spacing: 2.6 });
  kit.parapet(office, 0.6, 0x2e86c1);
  kit.sign({ text: "CARGO PORT", x: 48, y: 8.4, z: 40.08, width: 12, height: 1.4, background: "#1f3550", foreground: "#ffffff" });
  const shed = kit.body(-60, -10, 18, 40, 0, 11, 0xb9bec3);
  kit.vault(-35, 29, 50, 22, 11, 4, 0x8d959c);
  for (const x of [-52, -40, -28, -16]) kit.door(x, 40, 6, 6, 0x6d7378);
  kit.facadeWindows(shed, "back", { fromY: 8, floors: 1, floorHeight: 2, spacing: 6, windowWidth: 4, windowHeight: 1, colour: PALETTE.glassLight });
  for (const x of [-36, 0, 36]) gantryCrane(kit, x, -44);
  for (let x = -60; x < 30; x += 9) kit.box(x, 8, 2.5, 12, 0, 0.05, 0xf4f4f2);
  for (const x of [-50, -30, -5, 15]) {
    kit.box(x, 12, 2.5, 4, 0.4, 3, CRANE_RED);
    kit.box(x, 6, 2.5, 12, 1.1, 2.6, CONTAINER_COLOURS[(x + 70) % CONTAINER_COLOURS.length]);
  }
  kit.box(20, 30, 14, 14, 0, 0.1, PALETTE.asphalt);
  kit.lamp(-62, 46);
  kit.lamp(62, 46);
  return kit.finish();
}

function parkedPlane(kit: ModelKit, x: number, z: number, scale: number, tail: number, noseToPositiveZ: boolean): void {
  const direction = noseToPositiveZ ? 1 : -1;
  const length = 34 * scale;
  kit.box(x, z, 3.8 * scale, length, 2 * scale, 3.8 * scale, PLANE_WHITE);
  kit.box(x, z, 34 * scale, 5 * scale, 2.6 * scale, 0.7 * scale, PLANE_WHITE);
  kit.box(x, z - direction * length * 0.43, 12 * scale, 3 * scale, 4.6 * scale, 0.5 * scale, PLANE_WHITE);
  kit.box(x, z - direction * length * 0.42, 0.6 * scale, 5 * scale, 5.6 * scale, 6 * scale, tail);
  for (const side of [-1, 1]) kit.cylinder(x + side * 7 * scale, z + direction * 1.2 * scale, 1.1 * scale, 1.1 * scale, 1.2 * scale, 1.4 * scale, PALETTE.metal, 8);
  kit.box(x, z + direction * length * 0.44, 2.6 * scale, 1.6 * scale, 4.6 * scale, 1 * scale, PALETTE.glassDark);
}

export function airport(variant: number): BuildingModel {
  const kit = new ModelKit(12, 8);
  kit.lot(PALETTE.lawn);
  kit.box(0, -42, 184, 26, 0, 0.06, PALETTE.lawnDark);
  kit.box(0, -42, 180, 13, 0.06, 0.08, RUNWAY);
  for (let x = -76; x <= 76; x += 12) kit.box(x, -42, 6, 0.5, 0.15, 0.02, RUNWAY_MARK);
  for (const end of [-1, 1]) {
    for (let stripe = -4; stripe <= 4; stripe++) kit.box(end * 86, -42 + stripe * 1.3, 5, 0.7, 0.15, 0.02, RUNWAY_MARK);
    kit.box(end * 80, -42, 0.8, 11, 0.15, 0.02, RUNWAY_MARK);
  }
  for (const x of [-60, 60]) {
    kit.box(x, -24, 10, 24, 0.06, 0.08, RUNWAY);
    kit.box(x, -24, 0.4, 24, 0.15, 0.02, TAXIWAY_LINE);
  }
  kit.box(0, -12, 150, 10, 0.06, 0.08, RUNWAY);
  kit.box(0, -12, 150, 0.4, 0.15, 0.02, TAXIWAY_LINE);
  kit.box(0, 6, 150, 26, 0.06, 0.09, APRON);
  for (let x = -60; x <= 60; x += 30) kit.box(x, 8, 0.4, 20, 0.16, 0.02, TAXIWAY_LINE);
  const terminal = kit.body(-58, 58, 19, 42, 0, 14, PALETTE.white);
  kit.facadeWindows(terminal, "back", { fromY: 1, floors: 2, floorHeight: 5.5, spacing: 4, windowWidth: 3.4, windowHeight: 4.2, colour: TERMINAL_GLASS });
  kit.facadeWindows(terminal, "front", { fromY: 1, floors: 2, floorHeight: 5.5, spacing: 4, windowWidth: 3.4, windowHeight: 4.2, colour: TERMINAL_GLASS });
  kit.vault(0, 30.5, 118, 25, 14, 5, TERMINAL_ROOF);
  for (const x of [-45, -15, 15, 45]) {
    kit.box(x, 16, 3, 8, 4, 3.2, PALETTE.concreteDark);
    kit.box(x, 11.5, 4, 3, 3.6, 4, PALETTE.white);
  }
  kit.canopy(0, 46, 90, 6, 5, PALETTE.white);
  kit.paving(-95.9, 95.9, 44, 63.9, PALETTE.asphalt);
  for (let x = -90; x <= 90; x += 6) if (Math.abs(x) > 50) kit.box(x, 56, 0.3, 8, 0.1, 0.03, 0xf4f4f2);
  kit.sign({ text: "AIRPORT", x: 0, y: 10.5, z: 42.08, width: 22, height: 2.6, background: "#1f3550", foreground: "#ffffff" });
  kit.cylinder(74, 34, 2.2, 3, 0, 28, PALETTE.white, 10);
  kit.cylinder(74, 34, 5.4, 4.4, 28, 4.2, TERMINAL_GLASS, 10);
  kit.cylinder(74, 34, 5.8, 5.8, 32.2, 1, PALETTE.roofDark, 10);
  kit.cylinder(74, 34, 0.2, 0.2, 33, 4, CRANE_RED, 4);
  const hangar = kit.body(-92, -66, 16, 40, 0, 13, 0xb9bec3);
  kit.vault(-79, 28, 26, 24, 13, 5, 0x8d959c);
  kit.door(-79, 16, 20, 11, 0x6d7378, "back");
  kit.facadeWindows(hangar, "left", { fromY: 9, floors: 1, floorHeight: 2, spacing: 5, windowWidth: 3, windowHeight: 1, colour: TERMINAL_GLASS });
  parkedPlane(kit, -45, 0, 1, PLANE_TAIL[variant % PLANE_TAIL.length], true);
  parkedPlane(kit, 15, 0, 1, PLANE_TAIL[(variant + 1) % PLANE_TAIL.length], true);
  parkedPlane(kit, 45, 2, 0.8, PLANE_TAIL[(variant + 2) % PLANE_TAIL.length], true);
  for (const [x, z] of [[-30, 2], [30, 4]]) {
    kit.box(x, z, 2, 4, 0.3, 1.6, CRANE_YELLOW);
    kit.box(x + 4, z + 3, 2.2, 3, 0.3, 1.8, PALETTE.white);
  }
  for (let x = -88; x <= 88; x += 8) kit.box(x, -63.6, 0.15, 0.15, 0, 2.2, PALETTE.metal);
  kit.box(0, -63.6, 192, 0.05, 0.4, 1.8, 0x9aa1a6);
  for (const x of [-88, 88]) kit.tree(x, 60, 0.9);
  return kit.finish();
}

export const CARGO_SHIP_LENGTH_METRES = 112;

export function cargoShipGeometry(): BufferGeometry {
  const kit = new ModelKit(8, 2);
  cargoShip(kit, 0, CARGO_SHIP_LENGTH_METRES);
  return kit.finish().geometry;
}

export function sailingYachtGeometry(): BufferGeometry {
  const kit = new ModelKit(1, 1);
  const length = 11;
  yacht(kit, 0, 0, length, false, true);
  kit.box(0.4, 0, 0.2, 0.2, 1.3, length * 1.15, PALETTE.metal);
  kit.box(-1.5, 0, 3.6, 0.1, 1.8, length * 0.95, SAIL);
  kit.box(2.5, 0, 3.4, 0.1, 1.8, length * 0.7, SAIL);
  return kit.finish().geometry;
}
