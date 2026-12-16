import { ModelKit, PALETTE, type BuildingModel } from "./modelKit";
import { staffCarPark } from "./parkingModels";

const APARTMENT_WALLS = [0xe8e1d3, 0xd8c3a4, 0xc7735a, 0xb8c2c8];
const APARTMENT_ACCENTS = [0x8a6f55, 0x6f7f8a, 0xe9e3d6, 0x4f6170];
const AWNING_SETS = [[0x2f6f5e, 0xf1efe9], [0xb3413a, 0xf1efe9], [0x2b4f7a, 0xe7d9b8], [0xd2902b, 0xf4ecdc]];

export function apartmentBuilding(variant: number): BuildingModel {
  const kit = new ModelKit(2, 2);
  const wall = APARTMENT_WALLS[variant % 4];
  const accent = APARTMENT_ACCENTS[variant % 4];
  const upperFloors = [5, 6, 4, 5][variant % 4];
  const groundHeight = 4.2;
  kit.lot();
  kit.paving(-15.9, 15.9, 8, 15.9);
  kit.entrancePath(0, 3, 8);
  const top = groundHeight + upperFloors * 3;
  const body = kit.body(-12, 12, -11, 8, 0, top, wall);
  kit.box(0, -1.5, 24.2, 19.2, 0, groundHeight, PALETTE.concrete);
  for (const shopX of [-8, 8]) {
    kit.box(shopX, 8.04, 6.4, 0.1, 0.3, 3.2, PALETTE.glassLight);
    kit.box(shopX, 8.05, 6.8, 0.14, 3.5, 0.5, accent);
    kit.awning(shopX, 8.1, 6.4, 3.3, AWNING_SETS[(variant + (shopX > 0 ? 1 : 0)) % 4]);
  }
  kit.door(0, 8, 2.2, 2.6, PALETTE.glassDark);
  kit.canopy(0, 8, 3.6, 1.4, 2.9, accent);
  kit.floorBands(body, groundHeight, upperFloors + 1, accent);
  kit.facadeWindows(body, "front", { fromY: groundHeight, floors: upperFloors, spacing: 3.4, windowWidth: 1.5 });
  kit.facadeWindows(body, "back", { fromY: groundHeight, floors: upperFloors, spacing: 3.4 });
  kit.facadeWindows(body, "left", { fromY: groundHeight, floors: upperFloors, spacing: 3.6 });
  kit.facadeWindows(body, "right", { fromY: groundHeight, floors: upperFloors, spacing: 3.6 });
  kit.facadeWindows(body, "back", { fromY: 0.6, floors: 1, floorHeight: groundHeight, spacing: 4.5, windowHeight: 2 });
  for (let floor = 0; floor < upperFloors; floor++) {
    const y = groundHeight + floor * 3 + 0.05;
    for (const balconyX of [-6.8, 0, 6.8]) {
      kit.box(balconyX, 8.7, 3.4, 1.4, y, 0.18, PALETTE.white);
      kit.box(balconyX, 9.35, 3.4, 0.08, y + 0.18, 1, PALETTE.glassLight);
      kit.box(balconyX, 8.7, 3.4, 1.4, y + 1.18, 0.06, PALETTE.metal);
    }
  }
  kit.parapet(body, 0.8, accent);
  kit.box(-6, -4, 4, 4, top, 2.6, wall);
  kit.rooftopUnits(body, 3, variant + 3);
  kit.hedge(-15.6, -13, -14, 7);
  kit.hedge(13, 15.6, -14, 7);
  kit.tree(-13.8, -13.5, 0.9);
  kit.tree(13.8, -13.5, 1);
  kit.bench(-4.5, 12.8);
  kit.bench(4.5, 12.8);
  return kit.finish();
}

export function apartmentTower(variant: number): BuildingModel {
  const kit = new ModelKit(2, 2);
  const wall = [0xece8df, 0xcfd6da, 0xd9c8ae, 0xb6aea4][variant % 4];
  const accent = [0x5b6f7f, 0x8b5e46, 0x3f5d58, 0x2f3d4c][variant % 4];
  const floors = [15, 17, 14, 16][variant % 4];
  const lobby = 4.5;
  kit.lot();
  kit.paving(-15.9, 15.9, 5, 15.9);
  kit.paving(-12, 12, -12, 5, PALETTE.pavingDark);
  const top = lobby + floors * 3;
  const tower = kit.body(-9, 9, -9, 6, 0, top, wall);
  kit.box(0, -1.5, 18.3, 15.3, 0, lobby, PALETTE.glassDark);
  kit.door(0, 6, 3, 3, PALETTE.glassLight);
  kit.canopy(0, 6, 6, 2.2, 3.6, accent);
  kit.floorBands(tower, lobby, floors + 1, accent);
  kit.allWindows(tower, { fromY: lobby, floors, spacing: 3, windowWidth: 1.7, windowHeight: 1.8 });
  for (let floor = 0; floor < floors; floor++) {
    const y = lobby + floor * 3 + 0.05;
    for (const [x, z, width, depth] of [[7.6, 7, 2.8, 2], [-7.6, 7, 2.8, 2], [10, 4.4, 2, 2.8], [-10, 4.4, 2, 2.8]]) {
      kit.box(x, z, width, depth, y, 0.16, PALETTE.white);
      kit.box(x, z, width, depth, y + 0.16, 0.95, PALETTE.glassLight);
    }
  }
  kit.box(0, -1.5, 14, 11, top, 2.8, accent);
  kit.box(0, -1.5, 18.4, 15.4, top, 0.35, accent);
  kit.cylinder(4, -5, 0.08, 0.08, top + 2.8, 4, PALETTE.metal, 4);
  for (const x of [-12.5, 12.5]) {
    kit.tree(x, 10.5, 0.85);
    kit.tree(x, -13, 1);
  }
  kit.bench(-5, 11);
  kit.bench(5, 11);
  kit.lamp(-8, 13);
  kit.lamp(8, 13);
  return kit.finish();
}

export function cornerShops(variant: number): BuildingModel {
  const kit = new ModelKit(1, 1);
  const wall = [0xe2d6c0, 0xc98b6b, 0xd8dde0, 0xcab48f][variant % 4];
  kit.lot(PALETTE.paving);
  const body = kit.body(-6.5, 6.5, -6.5, 3.6, 0, 7.4, wall);
  kit.box(-3.2, 3.66, 5.6, 0.1, 0.3, 3, PALETTE.glassLight);
  kit.box(3.2, 3.66, 5.6, 0.1, 0.3, 3, PALETTE.glassLight);
  kit.awning(-3.2, 3.7, 5.6, 3.3, AWNING_SETS[variant % 4], 1.4);
  kit.awning(3.2, 3.7, 5.6, 3.3, AWNING_SETS[(variant + 2) % 4], 1.4);
  kit.facadeWindows(body, "front", { fromY: 4.1, floors: 1, spacing: 3, windowWidth: 1.3 });
  kit.facadeWindows(body, "left", { fromY: 4.1, floors: 1, spacing: 3 });
  kit.facadeWindows(body, "right", { fromY: 4.1, floors: 1, spacing: 3 });
  kit.parapet(body, 0.6, PALETTE.concreteDark);
  kit.box(-5.5, 5.3, 1.2, 0.8, 0, 0.9, 0xc9853c);
  kit.box(-4.1, 5.3, 1.2, 0.8, 0, 0.9, 0x5f8f3c);
  kit.sign({ text: "SHOPS", x: 0, y: 4.35, z: 3.75, width: 5, height: 0.8, background: "#24343f", foreground: "#f7e7b4" });
  return kit.finish();
}

export function supermarket(variant: number): BuildingModel {
  const kit = new ModelKit(2, 2);
  kit.lot(PALETTE.paving);
  const body = kit.body(-14, 14, -13, 7, 0, 7, [0xe6e3dc, 0xdedbd2, 0xe9e6e0, 0xd9d6cf][variant % 4]);
  kit.box(0, 7.06, 20, 0.12, 0, 4.2, PALETTE.glassLight);
  kit.box(0, 7.1, 28.2, 0.3, 4.2, 0.6, 0x2f8a52);
  kit.box(0, 8.2, 9, 2.4, 3.9, 0.3, 0x2f8a52);
  kit.cylinder(-4.2, 9.3, 0.12, 0.12, 0, 3.9, PALETTE.metal, 6);
  kit.cylinder(4.2, 9.3, 0.12, 0.12, 0, 3.9, PALETTE.metal, 6);
  kit.parapet(body, 1.2, 0xd1cec6);
  kit.rooftopUnits(body, 5, variant + 11);
  kit.box(10, 10.5, 4, 2, 0, 1.1, PALETTE.metal);
  kit.box(-10, 10.5, 3, 1.6, 0, 0.9, 0x5b8f3f);
  kit.tree(-13.5, 12.5, 0.8);
  kit.tree(13.5, 12.5, 0.8);
  kit.sign({ text: "SUPERMARKET", x: 0, y: 5.6, z: 7.13, width: 12, height: 1.6, background: "#2f8a52", foreground: "#ffffff" });
  return kit.finish();
}

export function officeBlock(variant: number): BuildingModel {
  const kit = new ModelKit(2, 2);
  const glass = [PALETTE.glass, 0x4f7a7a, 0x6d7f95, 0x3f5f80][variant % 4];
  const spandrel = [0xd7d9da, 0xbfc4c6, 0xe3ded4, 0xa9b0b5][variant % 4];
  const floors = [10, 11, 9, 12][variant % 4];
  kit.lot(PALETTE.paving);
  kit.box(0, 13, 31.8, 5.6, 0.04, 0.05, PALETTE.lawn);
  const top = 4.5 + floors * 3.4;
  const body = kit.body(-11, 11, -10, 7, 0, top, glass);
  kit.box(0, -1.5, 22.3, 17.3, 0, 4.5, PALETTE.glassDark);
  for (let floor = 0; floor <= floors; floor++) kit.box(0, -1.5, 22.25, 17.25, 4.5 + floor * 3.4 - 0.5, 0.7, spandrel);
  for (const x of [-11, -5.5, 0, 5.5, 11]) {
    kit.box(x, 7.05, 0.3, 0.2, 4.5, top - 4.5, spandrel);
    kit.box(x, -10.05, 0.3, 0.2, 4.5, top - 4.5, spandrel);
  }
  kit.door(0, 7, 3.4, 3.2, PALETTE.glassLight);
  kit.canopy(0, 7, 8, 3, 4, spandrel);
  kit.box(2, -3, 12, 9, top, 3.5, PALETTE.concreteDark);
  kit.parapet(body, 0.9, spandrel);
  kit.tree(-13, 13, 0.9);
  kit.tree(13, 13, 0.9);
  kit.bench(-7, 12.4);
  kit.bench(7, 12.4);
  staffCarPark(kit, "office-block");
  return kit.finish();
}

export function bank(): BuildingModel {
  const kit = new ModelKit(2, 1);
  kit.lot(PALETTE.paving);
  const body = kit.body(-13, 13, -6.5, 1.6, 0, 11, PALETTE.stone);
  kit.box(0, -2.45, 26.4, 8.5, 0, 0.8, PALETTE.stoneShade);
  kit.box(0, 2.6, 15, 2.2, 0, 0.3, PALETTE.stoneShade);
  kit.box(0, 3.5, 15, 0.8, 0, 0.15, PALETTE.stoneShade);
  for (const x of [-6, -3.6, -1.2, 1.2, 3.6, 6]) kit.cylinder(x, 2.8, 0.42, 0.48, 0.3, 7.6, PALETTE.white, 12);
  kit.box(0, 2.4, 14.6, 2.6, 7.9, 1, PALETTE.stone);
  kit.gable(0, 2.4, 14.6, 2.6, 8.9, 2, PALETTE.stoneShade);
  kit.facadeWindows(body, "front", { fromY: 0.8, floors: 3, floorHeight: 3.3, spacing: 3, windowWidth: 1.3, windowHeight: 2, skip: (column) => column >= 2 && column <= 5 });
  kit.facadeWindows(body, "left", { fromY: 0.8, floors: 3, floorHeight: 3.3, spacing: 3 });
  kit.facadeWindows(body, "right", { fromY: 0.8, floors: 3, floorHeight: 3.3, spacing: 3 });
  kit.door(0, 1.6, 2.4, 3.4, 0x5a4630);
  kit.parapet(body, 0.9, PALETTE.stoneShade);
  kit.sign({ text: "BANK", x: 0, y: 8.4, z: 3.72, width: 5.4, height: 0.8, background: "#d9d0bd", foreground: "#4a3b22", style: "serif" });
  return kit.finish();
}

export function factory(): BuildingModel {
  const kit = new ModelKit(3, 3);
  kit.lot(PALETTE.concrete);
  const hall = kit.body(-21, 9, -21, 5, 0, 8, 0xb9bdbf);
  for (let index = 0; index < 6; index++) {
    const z = -21 + index * 4.33 + 2.17;
    kit.tiltedBox(-6, z, 30, 4.5, 9, 0.2, -0.45, PALETTE.roof);
    kit.box(-6, z - 2, 30, 0.2, 8, 2, PALETTE.glassLight);
  }
  kit.facadeWindows(hall, "left", { fromY: 4, floors: 1, floorHeight: 4, spacing: 4, windowWidth: 2.6, windowHeight: 1.4 });
  for (const x of [-16, -8, 0]) kit.box(x, 5.05, 4.5, 0.15, 0, 5, 0x5f6a70);
  kit.box(-8, 7, 22, 4, 0, 0.9, PALETTE.concreteDark);
  const office = kit.body(12, 22, -6, 14, 0, 10.2, 0xe2ddd2);
  kit.floorBands(office, 0, 3, 0x5f7f99, 3.4);
  kit.allWindows(office, { fromY: 0, floors: 3, floorHeight: 3.4, spacing: 2.8, windowWidth: 1.8 });
  kit.door(17, 14, 2, 2.4, PALETTE.glassDark);
  for (const [x, z, height] of [[-17, -17, 30], [-11, -17, 26]]) {
    kit.cylinder(x, z, 1.1, 1.5, 8, height - 8, 0xb04a3a, 14);
    kit.cylinder(x, z, 1.15, 1.15, height - 4, 1.4, PALETTE.white, 14);
    kit.cylinder(x, z, 1.2, 1.2, height - 0.6, 0.6, 0x4a4a4a, 14);
  }
  for (const [x, z] of [[16, -16], [16, -9]]) {
    kit.cylinder(x, z, 2.8, 2.8, 0, 11, 0xd4d6d6, 16);
    kit.dome(x, z, 2.8, 11, 0xc0c4c6, 0.5);
  }
  const containerColours = [0xb5432f, 0x2e6a9a, 0x3c8a5a, 0xd49a2a, 0x7a4f9a];
  for (let index = 0; index < 5; index++) {
    kit.box(-18 + index * 3, 13, 2.5, 10, 0, 2.6, containerColours[index]);
    if (index % 2 === 0) kit.box(-18 + index * 3, 13, 2.5, 10, 2.6, 2.6, containerColours[(index + 2) % 5]);
  }
  kit.box(2, 15, 6, 4, 0, 1.2, 0x8a6a46);
  staffCarPark(kit, "factory");
  kit.sign({ text: "FACTORY", x: 17, y: 10.9, z: 14.2, width: 6, height: 1.1, background: "#2b3a46", foreground: "#f2c14e" });
  return kit.finish();
}
