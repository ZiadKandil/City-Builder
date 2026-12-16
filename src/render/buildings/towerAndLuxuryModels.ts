import { ModelKit, PALETTE, type BodyBox, type BuildingModel } from "./modelKit";
import { staffCarPark } from "./parkingModels";

const POOL_WATER = 0x4fb6d6;
const VILLA_WALLS = [0xf3ede1, 0xe9dcc4, 0xf6f3ee, 0xdcd3c3];
const VILLA_ROOFS = [0xb0573b, 0x6b6d70, 0x9c4f36, 0x4f5a63];

function slimWindowBands(kit: ModelKit, body: BodyBox, fromY: number, floors: number, floorHeight: number, colour: number): void {
  for (let floor = 0; floor < floors; floor++) {
    const y = fromY + floor * floorHeight;
    kit.box((body.minX + body.maxX) / 2, (body.minZ + body.maxZ) / 2, body.maxX - body.minX + 0.12, body.maxZ - body.minZ + 0.12, y + floorHeight - 0.45, 0.45, colour);
  }
}

export function residentialSkyscraper(variant: number): BuildingModel {
  const kit = new ModelKit(2, 2);
  const glass = [0x6f8ea6, 0x7c8f86, 0x8a9db0, 0x5f7488][variant % 4];
  const frame = [0xeeeae2, 0xd6d0c4, 0xf2f0ea, 0xc8ccd0][variant % 4];
  const floors = [40, 44, 38, 42][variant % 4];
  const floorHeight = 3.2;
  const lobby = 6;
  kit.lot(PALETTE.paving);
  kit.box(0, 13.5, 31.8, 4.6, 0.04, 0.05, PALETTE.lawn);
  kit.box(0, -2, 28, 24, 0, lobby, PALETTE.glassDark);
  const midTop = lobby + Math.round(floors * 0.65) * floorHeight;
  const top = lobby + floors * floorHeight;
  const tower = kit.body(-10, 10, -11, 7, lobby, midTop, glass);
  const crown = kit.body(-7.5, 7.5, -8.5, 4.5, midTop, top, glass);
  slimWindowBands(kit, tower, lobby, Math.round(floors * 0.65), floorHeight, frame);
  slimWindowBands(kit, crown, midTop, floors - Math.round(floors * 0.65), floorHeight, frame);
  for (const x of [-10, 0, 10]) kit.box(x, 7.05, 0.5, 0.3, lobby, midTop - lobby, frame);
  kit.box(0, -2, 21, 19, midTop, 0.8, frame);
  kit.box(0, -2, 10, 8, top, 4, frame);
  kit.cylinder(0, -2, 0.25, 0.4, top + 4, 12, PALETTE.metal, 6);
  kit.door(0, 10, 4, 3.6, PALETTE.glassLight);
  kit.canopy(0, 10, 9, 3, 4.6, frame);
  for (const x of [-12.5, 12.5]) kit.tree(x, 13.5, 0.9);
  kit.lamp(-6, 14);
  kit.lamp(6, 14);
  return kit.finish();
}

export function officeSkyscraper(variant: number): BuildingModel {
  const kit = new ModelKit(2, 2);
  const glass = [0x3f6f95, 0x2f5a73, 0x4d6a86, 0x35607f][variant % 4];
  const fin = [0xb8c3cc, 0xd6d9dc, 0x9aa7b2, 0xc4ccd2][variant % 4];
  const floors = [46, 50, 44, 48][variant % 4];
  const floorHeight = 3.6;
  const lobby = 8;
  kit.lot(PALETTE.paving);
  kit.box(0, -2, 29, 24, 0, lobby, PALETTE.glassLight);
  const top = lobby + floors * floorHeight;
  const tower = kit.body(-11, 11, -12, 8, lobby, top, glass);
  for (const x of [-11, -7.3, -3.6, 0, 3.6, 7.3, 11]) {
    kit.box(x, 8.05, 0.35, 0.4, lobby, top - lobby, fin);
    kit.box(x, -12.05, 0.35, 0.4, lobby, top - lobby, fin);
  }
  for (const z of [-12, -6, 0, 6]) {
    kit.box(11.05, z + 1, 0.4, 0.35, lobby, top - lobby, fin);
    kit.box(-11.05, z + 1, 0.4, 0.35, lobby, top - lobby, fin);
  }
  for (let floor = 0; floor <= floors; floor += 6) kit.box(0, -2, 22.3, 20.3, lobby + floor * floorHeight - 0.4, 0.8, fin);
  kit.box(0, -2, 18, 16, top, 5, fin);
  kit.tiltedBox(0, -2, 18, 16, top + 6, 0.4, 0.35, glass);
  kit.cylinder(4, -4, 0.3, 0.5, top + 5, 18, PALETTE.metal, 6);
  kit.parapet(tower, 0.8, fin);
  kit.door(0, 10, 5, 4, PALETTE.glassDark);
  kit.canopy(0, 10, 12, 3.5, 5, fin);
  for (const x of [-13, 13]) kit.tree(x, 13.5, 1);
  kit.bench(-7, 13);
  kit.bench(7, 13);
  return kit.finish();
}

export function techPark(): BuildingModel {
  const kit = new ModelKit(3, 2);
  kit.lot();
  kit.paving(-23.9, 23.9, 9, 15.9);
  const wings: Array<[number, number, number, number, number]> = [
    [-22, -4, -14, 6, 15],
    [2, 22, -14, 2, 18],
  ];
  for (const [minX, maxX, minZ, maxZ, top] of wings) {
    const wing = kit.body(minX, maxX, minZ, maxZ, 0, top, 0xdfe5e8);
    kit.allWindows(wing, { fromY: 0.6, floors: Math.floor(top / 3.6), floorHeight: 3.6, spacing: 2.6, windowWidth: 2.2, windowHeight: 2.2, colour: 0x4d7da0 });
    kit.parapet(wing, 0.7, 0x2f6f8a);
    for (const x of [minX + 3, maxX - 3]) for (const z of [minZ + 3, maxZ - 3]) kit.box(x, z, 4, 3, top, 0.25, 0x253945);
  }
  kit.box(-1, 4, 6, 4, 6, 1.2, PALETTE.glassLight);
  kit.box(10, 6, 14, 6, 0.04, 0.05, PALETTE.lawnDark);
  kit.cylinder(10, 6, 2, 2, 0.05, 0.3, POOL_WATER, 16);
  kit.door(-13, 6, 3, 3, PALETTE.glassDark);
  kit.door(12, 2, 3, 3, PALETTE.glassDark);
  kit.tree(-20, 8.2, 0.9, PALETTE.foliageLight);
  kit.tree(20, 5.5, 0.9, PALETTE.foliageLight);
  staffCarPark(kit, "tech-park");
  kit.sign({ text: "TECH PARK", x: -13, y: 12.6, z: 6.15, width: 8, height: 1.3, background: "#1f4f66", foreground: "#e8f6ff" });
  return kit.finish();
}

export function villa(variant: number): BuildingModel {
  const kit = new ModelKit(2, 2);
  const wall = VILLA_WALLS[variant % 4];
  const roof = VILLA_ROOFS[variant % 4];
  kit.lot(PALETTE.lawn);
  kit.paving(4, 12, 4, 15.9, PALETTE.pavingDark);
  kit.entrancePath(-3, 2, 4);
  kit.hedge(-15.8, -4.5, 15, 15.6, 1.2);
  kit.hedge(13, 15.8, 15, 15.6, 1.2);
  kit.hedge(-15.8, -15.2, -15.8, 15.6, 1.4);
  kit.hedge(15.2, 15.8, -15.8, 15.6, 1.4);
  kit.hedge(-15.8, 15.8, -15.8, -15.2, 1.4);
  const ground = kit.body(-12, 4, -8, 4, 0, 3.6, wall);
  const upper = kit.body(-12, -2, -8, 2, 3.6, 7.2, wall);
  kit.facadeWindows(ground, "front", { fromY: 0.5, floors: 1, floorHeight: 3.6, spacing: 3.2, windowWidth: 2.2, windowHeight: 2.4, colour: PALETTE.glassLight });
  kit.facadeWindows(upper, "front", { fromY: 3.6, floors: 1, floorHeight: 3.6, spacing: 3, windowWidth: 1.8, windowHeight: 1.8 });
  kit.facadeWindows(ground, "back", { fromY: 0.5, floors: 1, floorHeight: 3.6, spacing: 3.4, windowWidth: 2.4, windowHeight: 2.6, colour: PALETTE.glassLight });
  if (variant % 2 === 0) {
    kit.gable(-7, -3, 10.4, 10.4, 7.2, 2.4, roof);
    kit.box(-4, -2, 16.4, 12.4, 3.6, 0.3, roof);
  } else {
    kit.box(-7, -3, 10.6, 10.6, 7.2, 0.4, roof);
    kit.box(-4, -2, 16.6, 12.6, 3.6, 0.4, roof);
  }
  kit.door(-3, 4, 1.8, 2.6, PALETTE.door);
  kit.box(8, 1, 7, 6, 0, 3, wall);
  kit.box(8, 4.05, 6, 0.1, 0.1, 2.6, 0x8a8f94);
  kit.box(-2, -12.5, 14, 4.6, 0.02, 0.06, PALETTE.paving);
  kit.box(-2, -12.5, 12, 3.4, 0.05, 0.1, POOL_WATER);
  kit.box(-2 + 5, -12.5 + 1, 1.8, 0.8, 0.1, 0.3, PALETTE.white);
  kit.box(8, 9.5, 2, 4.2, 0.1, 1.3, [0x2b3a46, 0xb33a2f, 0xe8e6e0, 0x3f5d73][variant % 4]);
  kit.tree(12, -11, 1.1);
  kit.tree(-13, 10, 0.9, PALETTE.foliageLight);
  kit.tree(12.5, 10.5, 0.7);
  kit.box(-8, 15.4, 6.5, 0.4, 0, 1.3, PALETTE.stone);
  kit.box(10, 15.4, 3.6, 0.2, 0, 1.6, PALETTE.metal);
  return kit.finish();
}

export function gatedCompound(): BuildingModel {
  const kit = new ModelKit(5, 5);
  kit.lot(PALETTE.lawn);
  const half = kit.halfWidth - 0.4;
  kit.box(0, -half, half * 2, 0.5, 0, 2.4, PALETTE.stone);
  kit.box(-half, 0, 0.5, half * 2, 0, 2.4, PALETTE.stone);
  kit.box(half, 0, 0.5, half * 2, 0, 2.4, PALETTE.stone);
  kit.box(-22, half, half * 2 - 44, 0.5, 0, 2.4, PALETTE.stone);
  kit.box(22, half, half * 2 - 44, 0.5, 0, 2.4, PALETTE.stone);
  kit.box(-4.5, half - 1, 3, 3, 0, 3.4, PALETTE.white);
  kit.box(-4.5, half - 1, 3.6, 3.6, 3.4, 0.4, PALETTE.roofDark);
  kit.box(1.5, half - 1, 7, 0.3, 0.9, 0.15, 0xd8432f);
  kit.paving(-3, 3, -30, half);
  kit.paving(-30, 30, -30, -25);
  kit.paving(-30, -25, -30, 20);
  kit.paving(25, 30, -30, 20);
  kit.paving(-30, 30, 15, 20);
  kit.paving(-25, 25, -4, 1, PALETTE.paving);
  const roofs = [0xb0573b, 0x6b6d70, 0x9c4f36, 0x4f5a63];
  const walls = [0xf3ede1, 0xe9dcc4, 0xf6f3ee, 0xdcd3c3];
  let index = 0;
  for (const z of [-17, 9]) {
    for (const x of [-18, -8, 8, 18]) {
      const facingSouth = z < 0;
      const wall = walls[index % 4];
      const house = kit.body(x - 4, x + 4, z - 4, z + 4, 0, 6.6, wall);
      kit.facadeWindows(house, facingSouth ? "front" : "back", { fromY: 0.6, floors: 2, floorHeight: 3.3, spacing: 2.6, windowWidth: 1.6, windowHeight: 1.6 });
      kit.gable(x, z, 8.6, 8.6, 6.6, 2.2, roofs[index % 4]);
      kit.box(x, z + (facingSouth ? 5.6 : -5.6), 3, 3, 0.04, 0.06, POOL_WATER);
      kit.tree(x + 3.5, z + (facingSouth ? -5.5 : 5.5), 0.7);
      index++;
    }
  }
  for (const x of [-34, 34]) {
    for (let z = -32; z <= 28; z += 12) {
      const apartment = kit.body(x - 3.5, x + 3.5, z - 4, z + 4, 0, 10, walls[(index + z) % 4 === 0 ? 0 : 1]);
      kit.facadeWindows(apartment, x < 0 ? "right" : "left", { fromY: 0.6, floors: 3, floorHeight: 3.2, spacing: 2.6 });
      kit.parapet(apartment, 0.5, PALETTE.stoneShade);
    }
  }
  kit.box(0, 32, 18, 7, 0.04, 0.06, PALETTE.paving);
  kit.box(0, 32, 14, 4.5, 0.07, 0.1, POOL_WATER);
  const club = kit.body(-8, 8, 25, 29, 0, 4.2, PALETTE.white);
  kit.facadeWindows(club, "back", { fromY: 0.5, floors: 1, floorHeight: 4, spacing: 3, windowWidth: 2.4, windowHeight: 2.4, colour: PALETTE.glassLight });
  for (const [x, z] of [[-14, -2], [14, -2], [-14, 22], [14, 22], [0, -34], [-22, 34], [22, 34]]) kit.tree(x, z, 1.1, PALETTE.foliageLight);
  kit.sign({ text: "THE GARDENS", x: -12, y: 1.4, z: half + 0.3, width: 7, height: 0.9, background: "#d9d0bd", foreground: "#3b4a2a", style: "serif" });
  return kit.finish();
}
