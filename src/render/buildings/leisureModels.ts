import { ModelKit, PALETTE, type BuildingModel } from "./modelKit";

function terraceTables(kit: ModelKit, positions: Array<[number, number]>, umbrella: number): void {
  for (const [x, z] of positions) {
    kit.cylinder(x, z, 0.45, 0.45, 0.72, 0.05, PALETTE.white, 10);
    kit.cylinder(x, z, 0.04, 0.04, 0, 2.3, PALETTE.metal, 4);
    kit.cone(x, z, 1.3, 2.1, 0.5, umbrella, 8);
    kit.box(x - 0.75, z, 0.4, 0.4, 0, 0.45, 0x6b5440);
    kit.box(x + 0.75, z, 0.4, 0.4, 0, 0.45, 0x6b5440);
  }
}

export function cafe(variant: number): BuildingModel {
  const kit = new ModelKit(1, 1);
  kit.lot(PALETTE.paving);
  const wall = [0xf0e6d2, 0x7f9c8c, 0xd9b48f, 0xc7c9cc][variant % 4];
  const body = kit.body(-6.5, 6.5, -6.5, 3, 0, 6.8, wall);
  kit.box(0, 3.06, 11, 0.1, 0.3, 2.9, PALETTE.glassLight);
  kit.awning(0, 3.1, 12, 3.3, [0x2f6f5e, 0xf1efe9], 1.5);
  kit.facadeWindows(body, "front", { fromY: 3.6, floors: 1, spacing: 3, windowWidth: 1.4 });
  kit.facadeWindows(body, "left", { fromY: 0.2, floors: 2, floorHeight: 3.4, spacing: 3 });
  kit.parapet(body, 0.5, 0x5b4636);
  terraceTables(kit, [[-4.5, 5.6], [0, 5.6], [4.5, 5.6]], 0xf1efe9);
  kit.sign({ text: "CAFÉ", x: 0, y: 3.95, z: 3.08, width: 3.4, height: 0.7, background: "#2f6f5e", foreground: "#fdf6e3", style: "serif" });
  return kit.finish();
}

export function bakery(): BuildingModel {
  const kit = new ModelKit(1, 1);
  kit.lot(PALETTE.paving);
  const body = kit.body(-6.5, 6.5, -6.5, 3.4, 0, 7, 0xb8664a);
  kit.box(-2.5, 3.46, 6, 0.1, 0.6, 2.4, PALETTE.glassLight);
  kit.box(-2.5, 3.5, 6, 0.6, 0.5, 0.1, 0xf3e3c3);
  kit.door(3.6, 3.4, 1.6, 2.4, 0x5a3b26);
  kit.awning(0, 3.5, 12.6, 3.2, [0xf3e3c3, 0x8a4f2e], 1.4);
  kit.facadeWindows(body, "front", { fromY: 3.7, floors: 1, spacing: 3, windowWidth: 1.2 });
  kit.parapet(body, 0.5, 0xe9dcc4);
  kit.box(-4.6, 5.3, 1.4, 0.7, 0, 0.8, 0x8a6a46);
  kit.box(-4.6, 5.3, 1.2, 0.5, 0.8, 0.2, 0xe2b26b);
  kit.sign({ text: "BAKERY", x: 0, y: 4.1, z: 3.48, width: 4.6, height: 0.7, background: "#f3e3c3", foreground: "#7a3f1f", style: "serif" });
  return kit.finish();
}

export function restaurant(variant: number): BuildingModel {
  const kit = new ModelKit(2, 1);
  kit.lot(PALETTE.paving);
  const wall = [0xe7d8bd, 0x8f9e8b, 0xc98f6a, 0xd5d7d4][variant % 4];
  const body = kit.body(-14, 14, -6.5, 1.5, 0, 7, wall);
  kit.box(-4, 1.56, 16, 0.1, 0.3, 2.9, PALETTE.glassLight);
  kit.door(8, 1.5, 2, 2.6, 0x4a2f22);
  kit.facadeWindows(body, "front", { fromY: 3.6, floors: 1, spacing: 3.2, windowWidth: 1.6 });
  kit.parapet(body, 0.5, 0x4a2f22);
  for (const x of [-13, -6, 1]) kit.cylinder(x, 6.6, 0.09, 0.09, 0, 2.8, 0x4a2f22, 6);
  kit.box(-6, 4.2, 14.4, 4.8, 2.8, 0.12, 0x4a2f22);
  for (let x = -12.5; x <= 0.5; x += 1.3) kit.box(x, 4.2, 0.12, 4.8, 2.92, 0.12, 0x6b8f3a);
  terraceTables(kit, [[-11, 4.2], [-6, 4.2], [-1, 4.2]], 0xa8322d);
  kit.box(11, 5, 4, 1, 0, 0.7, PALETTE.hedge);
  kit.sign({ text: "RESTAURANT", x: -4, y: 6, z: 1.58, width: 8, height: 0.9, background: "#4a2f22", foreground: "#f4d58d", style: "serif" });
  return kit.finish();
}

export function cinema(): BuildingModel {
  const kit = new ModelKit(3, 2);
  kit.lot(PALETTE.paving);
  const body = kit.body(-21, 21, -14, 3, 0, 12, 0x3b3f4a);
  kit.box(0, 3.06, 24, 0.12, 0, 4.6, PALETTE.glassLight);
  kit.box(0, 4.8, 26, 3.6, 4.6, 0.6, 0x8a1f2a);
  for (let x = -12.5; x <= 12.5; x += 1.25) kit.box(x, 6.62, 0.3, 0.1, 4.75, 0.3, 0xfff1b8);
  const posterColours = [0xd9883a, 0x3a7ad9, 0xc9453b, 0x5aa65a];
  [-17.5, -13.5, 13.5, 17.5].forEach((x, index) => {
    kit.box(x, 3.08, 2.6, 0.12, 1, 3.6, 0x1a1a1f);
    kit.box(x, 3.12, 2.2, 0.08, 1.2, 3.2, posterColours[index]);
  });
  kit.box(16, 3.6, 2, 1, 6, 6, 0x8a1f2a);
  kit.parapet(body, 0.6, 0x2a2d35);
  kit.rooftopUnits(body, 4, 31);
  kit.lamp(-20, 13);
  kit.lamp(20, 13);
  kit.sign({ text: "CINEMA", x: 0, y: 6.4, z: 6.62, width: 9, height: 1.4, background: "#8a1f2a", foreground: "#fff4c2", style: "neon" });
  kit.sign({ text: "CINEMA", x: 16, y: 9, z: 4.12, width: 1.8, height: 5.6, background: "#8a1f2a", foreground: "#fff4c2", style: "neon" });
  return kit.finish();
}

export function shoppingMall(): BuildingModel {
  const kit = new ModelKit(5, 4);
  kit.lot(PALETTE.paving);
  const main = kit.body(-37, 37, -29, 18, 0, 13, 0xe4e0d8);
  kit.floorBands(main, 0, 3, 0xc7c2b8, 4.4);
  kit.facadeWindows(main, "left", { fromY: 0, floors: 3, floorHeight: 4.4, spacing: 4, windowWidth: 3, windowHeight: 2.2, colour: PALETTE.glass });
  kit.facadeWindows(main, "right", { fromY: 0, floors: 3, floorHeight: 4.4, spacing: 4, windowWidth: 3, windowHeight: 2.2, colour: PALETTE.glass });
  kit.box(0, 20.2, 30, 4.4, 0, 15, PALETTE.glassLight);
  kit.vault(0, 20.2, 30, 4.4, 15, 2.2, PALETTE.glass);
  kit.box(0, 23, 16, 2, 4, 0.3, 0xc7c2b8);
  for (const x of [-26, 26]) {
    kit.box(x, 18.08, 12, 0.12, 0, 4.4, PALETTE.glassLight);
    kit.canopy(x, 18, 12, 2.6, 4.4, 0x2b4f7a);
  }
  for (const [x, z] of [[-18, -8], [18, -8], [0, -18]]) {
    kit.box(x, z, 10, 10, 13, 1.2, PALETTE.glassLight);
    kit.gable(x, z, 10, 10, 14.2, 1.6, PALETTE.glass);
  }
  kit.parapet(main, 1, 0xc7c2b8);
  kit.rooftopUnits(main, 6, 41);
  for (const x of [-34, -22, 22, 34]) kit.tree(x, 27, 1);
  for (const x of [-12, 12]) {
    kit.box(x, 27, 4, 2, 0, 0.6, PALETTE.hedge);
    kit.bench(x, 29.5);
  }
  kit.sign({ text: "SHOPPING MALL", x: 0, y: 12, z: 22.45, width: 18, height: 2, background: "#2b4f7a", foreground: "#ffffff" });
  return kit.finish();
}

export function theatre(): BuildingModel {
  const kit = new ModelKit(3, 3);
  kit.lot(PALETTE.paving);
  const hall = kit.body(-18, 18, -20, 12, 0, 13, 0xd7c8ad);
  kit.body(-12, 12, -20, -2, 13, 19, 0xc4b496);
  kit.floorBands(hall, 0, 3, PALETTE.stoneShade, 4.3);
  kit.facadeWindows(hall, "left", { fromY: 0, floors: 3, floorHeight: 4.3, spacing: 3.4, windowWidth: 1.4, windowHeight: 2.4 });
  kit.facadeWindows(hall, "right", { fromY: 0, floors: 3, floorHeight: 4.3, spacing: 3.4, windowWidth: 1.4, windowHeight: 2.4 });
  for (let step = 0; step < 3; step++) kit.box(0, 13 + step * 0.7, 24, 2.2 - step * 0.7, 0, 0.9 - step * 0.3, PALETTE.stoneShade);
  for (let index = 0; index < 6; index++) kit.cylinder(-10 + index * 4, 13.6, 0.55, 0.6, 0.9, 8.6, PALETTE.stone, 12);
  kit.box(0, 13.3, 24.4, 2.4, 9.5, 1.2, PALETTE.stone);
  kit.gable(0, 13.3, 24.4, 2.4, 10.7, 3, PALETTE.stoneShade);
  for (const x of [-6, 0, 6]) kit.door(x, 12, 2.2, 3.6, 0x6b1f24);
  for (const x of [-15.5, 15.5]) kit.box(x, 12.08, 1.6, 0.1, 4, 6, 0x8a1f2a);
  kit.lamp(-14, 20);
  kit.lamp(14, 20);
  kit.tree(-21, 20, 1);
  kit.tree(21, 20, 1);
  kit.sign({ text: "THEATRE", x: 0, y: 10.1, z: 14.55, width: 10, height: 0.9, background: "#d9cdb4", foreground: "#5b1a1e", style: "serif" });
  return kit.finish();
}

export function gymSports(): BuildingModel {
  const kit = new ModelKit(3, 2);
  kit.lot(PALETTE.lawn);
  kit.body(-22, 4, -14, 6, 0, 5, 0xdedfe0);
  kit.vault(-9, -4, 26, 20, 5, 5.5, 0x8fa4b3);
  kit.box(-9, 6.08, 22, 0.12, 0.3, 4.4, PALETTE.glassLight);
  kit.door(-9, 6, 3, 2.8, PALETTE.glassDark);
  kit.canopy(-9, 6, 7, 2.4, 3.2, 0xe76f51);
  kit.paving(7, 23, -14, 8, 0x3f8a5a);
  kit.box(15, -3, 0.12, 22, 0.09, 0.02, PALETTE.white);
  kit.box(15, -3, 14, 0.12, 0.09, 0.02, PALETTE.white);
  kit.box(15, -13.5, 14, 0.12, 0.09, 0.02, PALETTE.white);
  kit.box(15, 7.5, 14, 0.12, 0.09, 0.02, PALETTE.white);
  kit.box(15, -3, 14.6, 0.1, 0, 1, PALETTE.white);
  for (const [minX, maxX, minZ, maxZ] of [[6.8, 23.2, -14.2, -14], [6.8, 23.2, 8, 8.2], [6.8, 7, -14, 8], [23, 23.2, -14, 8]]) kit.box((minX + maxX) / 2, (minZ + maxZ) / 2, maxX - minX, maxZ - minZ, 0, 3, 0x3a5a44);
  kit.paving(-22, 4, 6, 15.9);
  kit.tree(-19, 12, 0.9);
  kit.tree(1, 12, 0.9);
  kit.sign({ text: "SPORTS CENTRE", x: -9, y: 5.4, z: 6.15, width: 10, height: 0.9, background: "#e76f51", foreground: "#ffffff" });
  return kit.finish();
}

export function bowlingArcade(): BuildingModel {
  const kit = new ModelKit(2, 2);
  kit.lot(PALETTE.paving);
  const body = kit.body(-13, 13, -12, 6, 0, 7.5, 0x2f3a5f);
  kit.box(0, 6.06, 16, 0.12, 0, 3.6, PALETTE.glassLight);
  kit.box(0, 6.1, 26.3, 0.3, 3.6, 0.4, 0xe24fa0);
  kit.box(0, 6.1, 26.3, 0.3, 7.1, 0.4, 0x4fd3e2);
  kit.parapet(body, 0.6, 0x232c48);
  kit.cylinder(7, -2, 0.9, 1.2, 7.5, 3.4, PALETTE.white, 14);
  kit.cylinder(7, -2, 0.7, 0.9, 10.9, 1.4, PALETTE.white, 14);
  kit.cylinder(7, -2, 0.72, 0.72, 10.6, 0.4, 0xd22b2b, 14);
  kit.dome(7, -2, 0.75, 12.3, PALETTE.white);
  kit.dome(-6, -2, 1.6, 7.5, 0x1d1d22);
  kit.tree(-14, 12, 0.8);
  kit.tree(14, 12, 0.8);
  kit.sign({ text: "BOWLING", x: 0, y: 5.4, z: 6.15, width: 10, height: 1.5, background: "#2f3a5f", foreground: "#ff6fc1", style: "neon" });
  return kit.finish();
}

export function museum(): BuildingModel {
  const kit = new ModelKit(3, 3);
  kit.lot();
  kit.paving(-20, 20, 10, 23.9);
  const main = kit.body(-20, 10, -20, 8, 0, 13, PALETTE.stone);
  kit.facadeWindows(main, "left", { fromY: 1, floors: 2, floorHeight: 5, spacing: 4, windowWidth: 1.6, windowHeight: 3 });
  kit.facadeWindows(main, "back", { fromY: 1, floors: 2, floorHeight: 5, spacing: 4, windowWidth: 1.6, windowHeight: 3 });
  for (let step = 0; step < 4; step++) kit.box(-5, 9 + step * 0.6, 22, 2.6 - step * 0.6, 0, 1.2 - step * 0.3, PALETTE.stoneShade);
  for (let index = 0; index < 6; index++) kit.cylinder(-14 + index * 3.6, 9.6, 0.5, 0.55, 1.2, 8.4, PALETTE.white, 12);
  kit.box(-5, 9.4, 22.4, 2.6, 9.6, 1.2, PALETTE.stone);
  kit.gable(-5, 9.4, 22.4, 2.6, 10.8, 2.8, PALETTE.stoneShade);
  kit.door(-5, 8, 2.6, 4, 0x4a3b2a);
  kit.parapet(main, 0.8, PALETTE.stoneShade);
  kit.body(11, 21, -6, 6, 0, 9, PALETTE.glassLight);
  kit.box(16, 0, 10.4, 12.4, 9, 0.4, PALETTE.metal);
  kit.box(16, 0, 10.4, 12.4, 0, 0.4, PALETTE.metal);
  kit.box(10, 17, 2, 2, 0, 1.2, PALETTE.stoneShade);
  kit.dome(10, 17, 1.2, 1.2, 0xb87333);
  kit.tree(-21, 19, 1);
  kit.tree(18, 19, 1);
  kit.tree(18, -18, 1);
  kit.sign({ text: "MUSEUM", x: -5, y: 10.2, z: 10.72, width: 8, height: 0.9, background: "#d9d0bd", foreground: "#2f2a20", style: "serif" });
  return kit.finish();
}

export function fountainPlaza(): BuildingModel {
  const kit = new ModelKit(2, 2);
  kit.lot(PALETTE.paving);
  kit.paving(-15.9, 15.9, -15.9, 15.9, PALETTE.stone);
  kit.cylinder(0, 0, 6, 6.2, 0, 0.7, PALETTE.stoneShade, 28);
  kit.cylinder(0, 0, 5.5, 5.5, 0.3, 0.42, PALETTE.water, 28);
  kit.cylinder(0, 0, 0.6, 0.8, 0.7, 1.6, PALETTE.stone, 12);
  kit.cylinder(0, 0, 2.4, 1.6, 2.3, 0.5, PALETTE.stone, 18);
  kit.cylinder(0, 0, 2.1, 2.1, 2.5, 0.32, PALETTE.water, 18);
  kit.cylinder(0, 0, 0.35, 0.45, 2.8, 1.4, PALETTE.stone, 10);
  kit.cylinder(0, 0, 1.1, 0.8, 4.2, 0.35, PALETTE.stone, 14);
  kit.cone(0, 0, 0.5, 4.5, 1.6, 0xbfe3f2, 10);
  for (const [x, z] of [[-11, -11], [11, -11], [-11, 11], [11, 11]]) {
    kit.box(x, z, 3.2, 3.2, 0, 0.7, PALETTE.stoneShade);
    kit.box(x, z, 2.8, 2.8, 0.7, 0.05, PALETTE.lawnDark);
    kit.tree(x, z, 0.85);
  }
  for (const [x, z, alongX] of [[0, 8.5, true], [0, -8.5, true], [8.5, 0, false], [-8.5, 0, false]] as Array<[number, number, boolean]>) kit.bench(x, z, alongX);
  kit.lamp(-6, 9);
  kit.lamp(6, -9);
  kit.lamp(9, 6);
  kit.lamp(-9, -6);
  return kit.finish();
}

export function clockTower(): BuildingModel {
  const kit = new ModelKit(1, 1);
  kit.lot(PALETTE.paving);
  kit.box(0, 0, 7, 7, 0, 1, PALETTE.stoneShade);
  kit.body(-2.8, 2.8, -2.8, 2.8, 1, 19, PALETTE.stone);
  kit.box(0, 0, 6.2, 6.2, 19, 0.5, PALETTE.stoneShade);
  kit.box(0, 0, 5.4, 5.4, 19.5, 3, PALETTE.stone);
  kit.box(0, 0, 6, 6, 22.5, 0.4, PALETTE.stoneShade);
  kit.cone(0, 0, 4.1, 22.9, 4.2, 0x4f6f6a, 4);
  kit.cylinder(0, 0, 0.05, 0.05, 27, 1.2, 0xd1a648, 4);
  for (const side of [-1, 1]) {
    kit.box(side * 2.85, 0, 0.1, 1.2, 4, 2.4, PALETTE.window);
    kit.box(0, side * 2.85, 1.2, 0.1, 4, 2.4, PALETTE.window);
  }
  kit.door(0, 2.8, 1.4, 2.4, 0x4a3b2a);
  for (const [x, z, rotationY] of [[0, 2.82, 0], [0, -2.82, Math.PI], [2.82, 0, Math.PI / 2], [-2.82, 0, -Math.PI / 2]]) {
    kit.sign({ text: "clock", x, y: 21, z, width: 2.4, height: 2.4, rotationY, background: "#f4efe0", foreground: "#2a2620", style: "plain" });
  }
  kit.bench(-5, 5.5);
  kit.bench(5, 5.5);
  return kit.finish();
}

export function observationTower(): BuildingModel {
  const kit = new ModelKit(2, 2);
  kit.lot(PALETTE.paving);
  kit.cylinder(0, -2, 7, 7.5, 0, 4, PALETTE.glassLight, 20);
  kit.cylinder(0, -2, 7.6, 7.6, 4, 0.4, PALETTE.concrete, 20);
  kit.cylinder(0, -2, 2.2, 3.2, 4, 44, PALETTE.concrete, 16);
  kit.cylinder(0, -2, 6.5, 3, 46, 3, PALETTE.concreteDark, 20);
  kit.cylinder(0, -2, 7, 7, 49, 3.4, PALETTE.glass, 24);
  kit.cylinder(0, -2, 7.3, 7.3, 52.4, 0.5, PALETTE.white, 24);
  kit.cylinder(0, -2, 5.5, 6.8, 52.9, 2, PALETTE.concrete, 20);
  kit.cylinder(0, -2, 0.4, 0.8, 54.9, 9, PALETTE.metal, 8);
  kit.box(0, -2, 0.5, 0.5, 63.6, 0.5, 0xd22b2b);
  kit.door(0, 5.4, 3, 2.8, PALETTE.glassDark);
  for (const x of [-12, 12]) {
    kit.tree(x, 11, 0.9);
    kit.tree(x, -12, 0.9);
  }
  kit.bench(-6, 11.5);
  kit.bench(6, 11.5);
  return kit.finish();
}
