import { ModelKit, PALETTE, type BuildingModel } from "./modelKit";

const CONTAINER_COLOURS = [0xb5432f, 0x2e6a9a, 0x3c8a5a, 0xd49a2a, 0x7a4f9a];
const SHED_TRIM = 0x5f6a70;

function rollerDoors(kit: ModelKit, xs: number[], frontZ: number, width = 4, height = 4.5): void {
  for (const x of xs) kit.box(x, frontZ + 0.05, width, 0.15, 0, height, SHED_TRIM);
}

function containers(kit: ModelKit, startX: number, z: number, count: number, stacked = true): void {
  for (let index = 0; index < count; index++) {
    kit.box(startX + index * 3, z, 2.5, 12, 0, 2.6, CONTAINER_COLOURS[index % 5]);
    if (stacked && index % 2 === 0) kit.box(startX + index * 3, z, 2.5, 12, 2.6, 2.6, CONTAINER_COLOURS[(index + 2) % 5]);
  }
}

function truck(kit: ModelKit, x: number, z: number, colour: number): void {
  kit.box(x, z, 2.5, 9, 0.5, 3.2, PALETTE.white);
  kit.box(x, z + 5.6, 2.5, 2.2, 0.5, 2.6, colour);
}

export function workshop(): BuildingModel {
  const kit = new ModelKit(1, 1);
  kit.lot(PALETTE.concrete);
  const shed = kit.body(-6.5, 6.5, -6.5, 2.5, 0, 5, 0xc9b48f);
  kit.gable(0, -2, 13.4, 9.4, 5, 1.6, PALETTE.roof);
  rollerDoors(kit, [-2.5], 2.5, 4, 4);
  kit.door(3.5, 2.5, 1.4, 2.3, PALETTE.door);
  kit.facadeWindows(shed, "left", { fromY: 2, floors: 1, floorHeight: 2, spacing: 3, windowHeight: 1 });
  kit.box(-4.5, 5, 2.2, 2, 0, 1, 0x8a6a46);
  kit.box(4.6, 5.2, 1.4, 1.4, 0, 1.4, 0x3f7fbf);
  kit.sign({ text: "WORKSHOP", x: 0, y: 4.4, z: 2.62, width: 5, height: 0.7, background: "#3a2f26", foreground: "#f2c14e" });
  return kit.finish();
}

export function warehouse(variant: number): BuildingModel {
  const kit = new ModelKit(2, 2);
  kit.lot(PALETTE.concrete);
  const wall = [0xb9bdbf, 0xc6b9a3, 0xa9b4bc, 0xd0cfc8][variant % 4];
  const shed = kit.body(-15, 15, -15, 4, 0, 9, wall);
  kit.vault(0, -5.5, 30.2, 19.2, 9, 2.4, PALETTE.roof);
  rollerDoors(kit, [-9, -3, 3, 9], 4, 4.4, 5);
  kit.facadeWindows(shed, "left", { fromY: 6, floors: 1, floorHeight: 2, spacing: 3.5, windowWidth: 2.5, windowHeight: 0.8 });
  kit.facadeWindows(shed, "right", { fromY: 6, floors: 1, floorHeight: 2, spacing: 3.5, windowWidth: 2.5, windowHeight: 0.8 });
  kit.box(0, 5.4, 30, 2.6, 0, 1.2, PALETTE.concreteDark);
  truck(kit, -9, 10.5, 0x2e6a9a);
  kit.box(9, 9, 3, 3, 0, 1.6, 0x8a6a46);
  kit.box(12.5, 9, 3, 3, 0, 1.6, 0x8a6a46);
  kit.sign({ text: "WAREHOUSE", x: 0, y: 7.4, z: 4.12, width: 9, height: 1.1, background: "#2b3a46", foreground: "#ffffff" });
  return kit.finish();
}

export function logisticsDepot(): BuildingModel {
  const kit = new ModelKit(3, 2);
  kit.lot(PALETTE.asphalt);
  kit.body(-22, 12, -15, 1, 0, 10, 0xd6d8d8);
  kit.box(-5, -7, 34.3, 16.3, 10, 0.6, PALETTE.roofDark);
  rollerDoors(kit, [-19, -14, -9, -4, 1, 6], 1, 3.6, 4.4);
  kit.box(-5, 1.6, 34, 1.2, 0, 1.2, PALETTE.concreteDark);
  kit.box(-5, 3, 34, 0.5, 5, 0.3, 0xe0a030);
  const office = kit.body(14, 22, -10, 4, 0, 7, PALETTE.white);
  kit.allWindows(office, { fromY: 0.5, floors: 2, floorHeight: 3.3, spacing: 2.6 });
  for (const x of [-19, -9, 1]) truck(kit, x, 8, [0xb5432f, 0x2e6a9a, 0x3c8a5a][Math.abs(x) % 3]);
  containers(kit, 12, 11, 3, false);
  kit.sign({ text: "LOGISTICS", x: -5, y: 8.4, z: 1.12, width: 10, height: 1.4, background: "#e0a030", foreground: "#1d2a33" });
  return kit.finish();
}

export function foodProcessing(): BuildingModel {
  const kit = new ModelKit(3, 3);
  kit.lot(PALETTE.concrete);
  const hall = kit.body(-22, 8, -22, 8, 0, 11, 0xe9e7e2);
  kit.floorBands(hall, 0, 2, 0x3c8a5a, 5.5);
  kit.parapet(hall, 0.8, 0x3c8a5a);
  kit.rooftopUnits(hall, 6, 5);
  rollerDoors(kit, [-16, -8, 0], 8, 4.4, 5);
  for (const [x, z] of [[14, -18], [19, -18], [14, -12], [19, -12]]) {
    kit.cylinder(x, z, 2.2, 2.2, 3, 12, PALETTE.metal, 16);
    kit.cone(x, z, 2.2, 0, 3, PALETTE.metal, 16);
    kit.cone(x, z, 2.3, 15, 1.6, 0xb8bec2, 16);
  }
  const office = kit.body(11, 22, 0, 12, 0, 7, PALETTE.white);
  kit.allWindows(office, { fromY: 0.5, floors: 2, floorHeight: 3.3, spacing: 2.6 });
  truck(kit, -12, 14, 0x3c8a5a);
  truck(kit, -4, 14, 0x3c8a5a);
  kit.tree(20, 18, 0.9);
  kit.sign({ text: "FRESH FOODS", x: -7, y: 9, z: 8.12, width: 10, height: 1.4, background: "#3c8a5a", foreground: "#ffffff" });
  return kit.finish();
}

export function recyclingCentre(): BuildingModel {
  const kit = new ModelKit(2, 2);
  kit.lot(PALETTE.concrete);
  kit.body(-15, 3, -15, -2, 0, 9, 0x6f8f5a);
  kit.vault(-6, -8.5, 18.2, 13.2, 9, 2, PALETTE.roofDark);
  rollerDoors(kit, [-11, -5], -2, 4.4, 6);
  for (const [x, z, colour] of [[8, -12, 0x7a8a96], [12, -12, 0x9b7a4a], [8, -6, 0x5a7f3c], [12, -6, 0xb5432f]] as const) kit.cone(x, z, 2.4, 0, 3, colour, 8);
  for (const [index, colour] of [0x2e6a9a, 0x3c8a5a, 0xd49a2a, 0x8a8f94].entries()) kit.box(-12 + index * 4, 6, 3, 2.2, 0, 1.8, colour);
  kit.box(9, 6, 10, 3, 0, 1.2, PALETTE.concreteDark);
  kit.sign({ text: "RECYCLING", x: -6, y: 7.6, z: -1.88, width: 8, height: 1.1, background: "#3c8a5a", foreground: "#ffffff" });
  return kit.finish();
}

export function chemicalPlant(): BuildingModel {
  const kit = new ModelKit(3, 3);
  kit.lot(PALETTE.concrete);
  for (const [x, z, radius, height] of [[-16, -16, 4.5, 9], [-6, -16, 4.5, 9], [-16, -6, 4.5, 9]]) {
    kit.cylinder(x, z, radius, radius, 0, height, 0xe7e7e2, 20);
    kit.dome(x, z, radius, height, 0xd5d5cf, 0.3);
  }
  for (const [x, z, height] of [[4, -18, 24], [8, -18, 20], [4, -12, 26]]) {
    kit.cylinder(x, z, 1.2, 1.2, 0, height, PALETTE.metal, 12);
    for (let y = 4; y < height; y += 5) kit.cylinder(x, z, 1.5, 1.5, y, 0.4, 0xd8432f, 12);
  }
  kit.box(6, -15, 0.6, 7, 10, 0.6, PALETTE.metal);
  kit.box(-6, -11, 22, 0.6, 7, 0.6, PALETTE.metal);
  kit.box(-11, -11, 0.6, 12, 4, 0.6, PALETTE.metal);
  const lab = kit.body(-20, 2, 2, 12, 0, 8, PALETTE.white);
  kit.allWindows(lab, { fromY: 0.5, floors: 2, floorHeight: 3.6, spacing: 2.8 });
  kit.parapet(lab, 0.6, 0xd8a330);
  kit.cylinder(16, -2, 1, 1.4, 0, 26, 0xb04a3a, 12);
  kit.cylinder(16, -2, 1.05, 1.05, 22, 1.4, PALETTE.white, 12);
  for (const x of [8, 13, 18]) kit.cylinder(x, 12, 2, 2, 0, 4, 0xd8a330, 14);
  kit.sign({ text: "CHEMICALS", x: -9, y: 9.2, z: 12.12, width: 9, height: 1.2, background: "#d8a330", foreground: "#1d2a33" });
  return kit.finish();
}

export function steelMill(): BuildingModel {
  const kit = new ModelKit(4, 3);
  kit.lot(0x8e8b84);
  const hall = kit.body(-30, 6, -22, 4, 0, 18, 0x7d6a5a);
  kit.gable(-12, -9, 36.4, 26.4, 18, 4, PALETTE.roofDark);
  kit.facadeWindows(hall, "front", { fromY: 12, floors: 1, floorHeight: 4, spacing: 4, windowWidth: 2.6, windowHeight: 1.6 });
  rollerDoors(kit, [-22, -12, -2], 4, 6, 9);
  for (const [x, z] of [[14, -16], [22, -16]]) {
    kit.cylinder(x, z, 4, 5, 0, 22, 0x5a4b40, 16);
    kit.cylinder(x, z, 3, 4, 22, 6, 0x4a3d33, 16);
  }
  kit.box(18, -8, 14, 4, 16, 1.2, PALETTE.metal);
  for (const [x, height] of [[10, 34], [26, 30]]) {
    kit.cylinder(x, -2, 1.3, 1.8, 0, height, 0x9a4a3a, 12);
    kit.cylinder(x, -2, 1.35, 1.35, height - 4, 1.4, PALETTE.white, 12);
  }
  for (let index = 0; index < 6; index++) kit.box(-26 + index * 4, 12, 2.4, 10, 0, 1.2, 0x4f5358);
  kit.box(16, 12, 20, 8, 0, 2.2, 0x3a3a3a);
  kit.sign({ text: "STEELWORKS", x: -12, y: 15, z: 4.12, width: 12, height: 1.6, background: "#2b2b2b", foreground: "#f08a30" });
  return kit.finish();
}

export function carPlant(): BuildingModel {
  const kit = new ModelKit(4, 4);
  kit.lot(PALETTE.concrete);
  const hall = kit.body(-30, 18, -30, 4, 0, 13, 0xe4e6e7);
  for (let index = 0; index < 8; index++) {
    const z = -30 + index * 4.25 + 2.1;
    kit.tiltedBox(-6, z, 48, 4.4, 14, 0.2, -0.45, PALETTE.roof);
    kit.box(-6, z - 2, 48, 0.2, 13, 2, PALETTE.glassLight);
  }
  kit.floorBands(hall, 0, 1, 0x2b4f7a, 6);
  rollerDoors(kit, [-24, -14, -4, 6], 4, 5, 6);
  const office = kit.body(20, 30, -16, 4, 0, 13.5, PALETTE.glass);
  kit.allWindows(office, { fromY: 0.5, floors: 4, floorHeight: 3.3, spacing: 2.4, colour: PALETTE.glassLight });
  kit.box(0, 18, 60, 16, 0.03, 0.05, PALETTE.asphalt);
  const carColours = [0xb5432f, 0x2e6a9a, 0xe8e6e0, 0x2b2b2b, 0x8a8f94, 0x3c8a5a];
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 12; column++) kit.box(-27 + column * 4.6, 12.5 + row * 5, 1.8, 4.2, 0.1, 1.3, carColours[(row * 5 + column) % 6]);
  }
  kit.cylinder(25, -24, 3, 3, 0, 16, PALETTE.metal, 16);
  kit.sign({ text: "AUTO WORKS", x: -6, y: 10.4, z: 4.12, width: 14, height: 1.8, background: "#2b4f7a", foreground: "#ffffff" });
  return kit.finish();
}
