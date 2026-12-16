import { ModelKit, PALETTE, type BuildingModel } from "./modelKit";
import { staffCarPark } from "./parkingModels";

export function cityHall(): BuildingModel {
  const kit = new ModelKit(3, 2);
  kit.lot();
  kit.paving(-20, 20, 4, 15.9);
  kit.entrancePath(0, 6, 4);
  const main = kit.body(-18, 18, -13, 2, 0, 12, PALETTE.stone);
  kit.box(0, -5.5, 36.6, 15.6, 0, 1.2, PALETTE.stoneShade);
  kit.floorBands(main, 1.2, 3, PALETTE.stoneShade, 3.6);
  kit.facadeWindows(main, "front", { fromY: 1.2, floors: 3, floorHeight: 3.6, spacing: 3, windowWidth: 1.3, windowHeight: 2.2, skip: (column) => column >= 4 && column <= 7 });
  kit.facadeWindows(main, "back", { fromY: 1.2, floors: 3, floorHeight: 3.6, spacing: 3, windowWidth: 1.3, windowHeight: 2.2 });
  kit.facadeWindows(main, "left", { fromY: 1.2, floors: 3, floorHeight: 3.6, spacing: 3, windowWidth: 1.3, windowHeight: 2.2 });
  kit.facadeWindows(main, "right", { fromY: 1.2, floors: 3, floorHeight: 3.6, spacing: 3, windowWidth: 1.3, windowHeight: 2.2 });
  for (let step = 0; step < 4; step++) kit.box(0, 3 + step * 0.6, 16, 3.2 - step * 0.6, 0, 1.2 - step * 0.3, PALETTE.stoneShade);
  for (let index = 0; index < 8; index++) kit.cylinder(-7 + index * 2, 3.6, 0.45, 0.5, 1.2, 8.4, PALETTE.white, 12);
  kit.box(0, 3.3, 16.4, 2.8, 9.6, 1.2, PALETTE.stone);
  kit.gable(0, 3.3, 16.4, 2.8, 10.8, 2.6, PALETTE.stoneShade);
  kit.door(0, 2, 2.6, 4, 0x5a4630);
  kit.parapet(main, 1, PALETTE.stoneShade);
  kit.cylinder(0, -5.5, 6, 6, 12, 4, PALETTE.stone, 20);
  for (let index = 0; index < 12; index++) {
    const angle = (index / 12) * Math.PI * 2;
    kit.box(Math.sin(angle) * 6.05, -5.5 + Math.cos(angle) * 6.05, 0.9, 0.9, 13, 2.2, PALETTE.window);
  }
  kit.cylinder(0, -5.5, 6.4, 6.4, 16, 0.6, PALETTE.stoneShade, 20);
  kit.dome(0, -5.5, 6, 16.6, 0x6f9c8c, 0.85);
  kit.cylinder(0, -5.5, 0.9, 1.1, 21.6, 1.4, PALETTE.stone, 10);
  kit.cone(0, -5.5, 0.9, 23, 1.2, 0xd1a648, 10);
  const flagColours = [0x1f8a70, 0xf3f1ea, 0xd9a521];
  [-4.5, 0, 4.5].forEach((x, index) => {
    kit.cylinder(x, 12.5, 0.08, 0.1, 0, 9, 0xc9ccd0, 6);
    kit.box(x + 1.1, 12.5, 2.2, 0.06, 7.4, 1.4, flagColours[index]);
  });
  kit.cylinder(-16, 7.4, 2.4, 2.6, 0, 0.6, PALETTE.stoneShade, 18);
  kit.cylinder(-16, 7.4, 2.1, 2.1, 0.3, 0.32, PALETTE.water, 18);
  kit.cylinder(-16, 7.4, 0.3, 0.4, 0.6, 1.6, PALETTE.stone, 8);
  kit.cylinder(16, 7.4, 2.4, 2.6, 0, 0.6, PALETTE.stoneShade, 18);
  kit.cylinder(16, 7.4, 2.1, 2.1, 0.3, 0.32, PALETTE.water, 18);
  kit.cylinder(16, 7.4, 0.3, 0.4, 0.6, 1.6, PALETTE.stone, 8);
  kit.hedge(-23.5, -20.5, -14, 2);
  kit.hedge(20.5, 23.5, -14, 2);
  kit.tree(-21.5, 6, 1);
  kit.tree(21.5, 6, 1);
  staffCarPark(kit, "city-hall");
  kit.sign({ text: "CITY HALL", x: 0, y: 10.15, z: 4.75, width: 9, height: 0.9, background: "#d9d0bd", foreground: "#3d3220", style: "serif" });
  return kit.finish();
}

export function policeStation(): BuildingModel {
  const kit = new ModelKit(2, 2);
  kit.lot();
  kit.paving(-15.9, 15.9, 6, 15.9);
  const body = kit.body(-13, 13, -12, 6, 0, 10.5, 0xeef0f1);
  kit.box(0, -3, 26.3, 18.3, 9, 0.9, 0x1f4f8f);
  kit.box(0, -3, 26.3, 18.3, 3.6, 0.35, 0x1f4f8f);
  kit.allWindows(body, { fromY: 0.3, floors: 3, floorHeight: 3.4, spacing: 3, windowWidth: 1.8, windowHeight: 1.6 });
  kit.door(0, 6, 3, 2.8, PALETTE.glassDark);
  kit.canopy(0, 6, 6.5, 2.4, 3, 0x1f4f8f);
  kit.box(0, 9.1, 0.6, 0.6, 3.25, 0.5, 0x3d7fe0);
  kit.parapet(body, 0.6, 0xd5d9dc);
  kit.cylinder(8, -8, 0.12, 0.2, 10.5, 9, PALETTE.metal, 6);
  kit.box(8, -8, 1.4, 0.1, 17, 1.2, PALETTE.metal);
  kit.rooftopUnits(body, 2, 21);
  kit.box(-10, 11, 3.6, 2, 0, 0.5, PALETTE.hedge);
  kit.box(10, 11, 3.6, 2, 0, 0.5, PALETTE.hedge);
  kit.lamp(-6, 14);
  kit.lamp(6, 14);
  kit.tree(-14, -14, 0.9);
  kit.sign({ text: "POLICE", x: 0, y: 9.45, z: 6.48, width: 7, height: 0.8, background: "#1f4f8f", foreground: "#ffffff" });
  return kit.finish();
}

export function fireStation(): BuildingModel {
  const kit = new ModelKit(2, 2);
  kit.lot(PALETTE.concrete);
  kit.paving(-12, 12, 6, 15.9, PALETTE.pavingDark);
  const body = kit.body(-13, 9, -12, 6, 0, 8.4, PALETTE.brick);
  for (const x of [-8.5, -1.5, 5.5]) {
    kit.box(x, 6.06, 5.4, 0.12, 0, 4.6, 0xc4372c);
    for (let rib = 1; rib < 5; rib++) kit.box(x, 6.13, 5.4, 0.04, rib * 0.92, 0.06, 0xa82d24);
  }
  kit.box(-2, 6.1, 22.4, 0.3, 4.6, 0.5, PALETTE.white);
  kit.facadeWindows(body, "front", { fromY: 5, floors: 1, floorHeight: 3.4, spacing: 3.2, windowWidth: 1.6 });
  kit.facadeWindows(body, "back", { fromY: 0, floors: 2, floorHeight: 4.2, spacing: 3.2 });
  kit.facadeWindows(body, "left", { fromY: 0, floors: 2, floorHeight: 4.2, spacing: 3.2 });
  kit.parapet(body, 0.7, PALETTE.white);
  const tower = kit.body(10, 14, -12, -7, 0, 15, PALETTE.brick);
  kit.facadeWindows(tower, "front", { fromY: 2, floors: 4, floorHeight: 3.2, spacing: 2, windowWidth: 0.9 });
  kit.box(12, -9.5, 4.6, 5.6, 15, 0.5, PALETTE.white);
  kit.door(11.5, 6, 1.2, 2.2, PALETTE.door);
  kit.box(12, 2, 3.6, 7.6, 0, 3, PALETTE.brick);
  kit.box(12, 2, 4, 8, 3, 0.25, PALETTE.white);
  kit.box(12.6, 10, 0.5, 0.5, 0, 0.8, 0xc4372c);
  kit.tree(-14, -14, 0.8);
  kit.sign({ text: "FIRE STATION", x: -2, y: 7.2, z: 6.1, width: 10, height: 1, background: "#f4f1ea", foreground: "#b3241b" });
  return kit.finish();
}

export function hospital(): BuildingModel {
  const kit = new ModelKit(4, 3);
  kit.lot();
  kit.paving(-31.9, 31.9, 6, 23.9);
  const teal = 0x2f8f8a;
  const tower = kit.body(-14, 14, -18, 4, 0, 21, 0xf2f3f1);
  kit.floorBands(tower, 0, 7, teal, 3);
  kit.allWindows(tower, { fromY: 0, floors: 7, spacing: 2.8, windowWidth: 1.9, windowHeight: 1.5 });
  const leftWing = kit.body(-29, -14, -12, 2, 0, 7, 0xe9ecea);
  const rightWing = kit.body(14, 29, -12, 2, 0, 7, 0xe9ecea);
  for (const wing of [leftWing, rightWing]) {
    kit.floorBands(wing, 0, 2, teal, 3.5);
    kit.facadeWindows(wing, "front", { fromY: 0, floors: 2, floorHeight: 3.5, spacing: 3, windowWidth: 2 });
    kit.facadeWindows(wing, "back", { fromY: 0, floors: 2, floorHeight: 3.5, spacing: 3, windowWidth: 2 });
    kit.parapet(wing, 0.6, teal);
    kit.rooftopUnits(wing, 2, wing.minX);
  }
  kit.door(0, 4, 4, 3, PALETTE.glassLight);
  kit.canopy(0, 4, 10, 3, 3.6, teal);
  kit.box(22, 6.5, 12, 9, 3.6, 0.35, 0xc4372c);
  for (const [x, z] of [[17, 10.5], [27, 10.5]]) kit.cylinder(x, z, 0.15, 0.15, 0, 3.6, PALETTE.metal, 6);
  kit.paving(15, 29, 2, 14, 0xd6c870);
  kit.box(0, -7, 14, 14, 21, 0.3, 0x5c6266);
  kit.box(0, -7, 1, 7, 21.3, 0.05, PALETTE.white);
  kit.box(-2.5, -7, 1, 7, 21.3, 0.05, PALETTE.white);
  kit.box(2.5, -7, 1, 7, 21.3, 0.05, PALETTE.white);
  kit.box(0, -7, 6, 1, 21.3, 0.05, PALETTE.white);
  kit.box(-10, 3.8, 3.4, 1, 22, 3.4, 0xffffff);
  kit.box(-10, 4.35, 2.6, 0.2, 22.4, 0.8, 0xd22b2b);
  kit.box(-10, 4.35, 0.8, 0.2, 21.8, 2.6, 0xd22b2b);
  for (const x of [20, 26]) kit.tree(x, 20, 1);
  kit.tree(-30, -20, 1);
  kit.tree(30, -20, 1);
  kit.bench(-3, 15.5);
  kit.bench(8, 14);
  staffCarPark(kit, "hospital");
  kit.sign({ text: "HOSPITAL", x: 0, y: 19.4, z: 4.08, width: 10, height: 1.4, background: "#ffffff", foreground: "#c62828" });
  kit.sign({ text: "EMERGENCY", x: 22, y: 4.5, z: 11.03, width: 7, height: 0.7, background: "#c4372c", foreground: "#ffffff" });
  return kit.finish();
}

export function school(): BuildingModel {
  const kit = new ModelKit(3, 3);
  kit.lot();
  const brick = 0xb8694a;
  const back = kit.body(-22, 22, -22, -10, 0, 10.2, brick);
  const side = kit.body(-22, -10, -10, 18, 0, 10.2, brick);
  for (const body of [back, side]) {
    kit.floorBands(body, 0, 3, PALETTE.white, 3.4);
    kit.allWindows(body, { fromY: 0, floors: 3, floorHeight: 3.4, spacing: 3, windowWidth: 2.2, windowHeight: 1.7 });
    kit.parapet(body, 0.6, PALETTE.white);
  }
  const panelColours = [0xe5b33b, 0x4b9cd3, 0x6abf69, 0xe76f51];
  panelColours.forEach((colour, index) => kit.box(-9.9, -6 + index * 6, 0.15, 2, 3.4, 6.8, colour));
  kit.door(-16, 18, 3, 2.8, PALETTE.glassDark);
  kit.canopy(-16, 18, 6, 2, 3, 0x4b9cd3);
  kit.paving(-19, -13, 18, 23.9);
  kit.paving(-8, 22, -8, 8, 0x3f7fa6);
  kit.paving(-6, 10, -6, 6, 0xc86f45);
  kit.box(2, 0, 0.12, 12, 0.09, 0.02, PALETTE.white);
  for (const x of [-5.4, 9.4]) {
    kit.cylinder(x, 0, 0.1, 0.1, 0, 3.2, PALETTE.metal, 6);
    kit.box(x + (x < 0 ? 0.4 : -0.4), 0, 0.1, 1.6, 2.8, 1.1, PALETTE.white);
  }
  kit.paving(12, 22, -6, 6, 0x5a9a5a);
  kit.box(17, 0, 0.3, 0.3, 0, 2.6, 0xe5b33b);
  kit.box(17, 0, 6, 0.25, 2.5, 0.25, 0xe5b33b);
  kit.tiltedBox(19.5, 0, 0.9, 4, 1.3, 0.1, 0.7, 0xe76f51);
  kit.box(14.5, 2.5, 1.4, 1.4, 0, 1.2, 0x4b9cd3);
  for (const [minX, maxX, minZ, maxZ] of [[-8.2, 22.2, 8, 8.15], [22, 22.15, -8, 8], [-8.2, -8, -8, 8]]) kit.box((minX + maxX) / 2, (minZ + maxZ) / 2, maxX - minX, maxZ - minZ, 0, 1.6, 0x4a6b4f);
  for (const x of [-4, 6, 16]) kit.tree(x, 15, 1);
  kit.bench(1, 12);
  kit.bench(11, 12);
  kit.sign({ text: "SCHOOL", x: -16, y: 8.6, z: 18.07, width: 7, height: 1, background: "#1f4f7a", foreground: "#ffffff" });
  return kit.finish();
}

export function communityCentre(): BuildingModel {
  const kit = new ModelKit(2, 2);
  kit.lot();
  kit.paving(-12, 12, 5, 15.9);
  const timber = 0xa8794e;
  const body = kit.body(-12, 12, -11, 5, 0, 7.2, timber);
  for (let x = -11.5; x <= 11.5; x += 1.2) kit.box(x, 5.05, 0.12, 0.1, 0, 7.2, 0x8c6240);
  kit.box(-4, 5.1, 12, 0.12, 0.2, 6.2, PALETTE.glassLight);
  kit.facadeWindows(body, "back", { fromY: 0, floors: 2, floorHeight: 3.6, spacing: 3, windowWidth: 2.2 });
  kit.facadeWindows(body, "left", { fromY: 0, floors: 2, floorHeight: 3.6, spacing: 3, windowWidth: 2.2 });
  kit.facadeWindows(body, "right", { fromY: 0, floors: 2, floorHeight: 3.6, spacing: 3, windowWidth: 2.2 });
  kit.gable(0, -3, 25, 17, 7.2, 4, 0x4f5559, true);
  kit.door(6, 5, 2.4, 2.6, PALETTE.glassDark);
  kit.canopy(6, 5, 5, 2.4, 3, 0x4f5559);
  for (const x of [-9, -3, 3, 9]) kit.box(x, 11, 1.6, 1.6, 0, 0.7, PALETTE.hedge);
  kit.bench(-6, 13.5);
  kit.bench(0, 13.5);
  kit.bench(6, 13.5);
  kit.tree(-14, -13, 0.9);
  kit.tree(14, -13, 0.9);
  kit.tree(-14, 9, 0.8);
  kit.sign({ text: "COMMUNITY CENTRE", x: -4, y: 6.6, z: 5.25, width: 9, height: 0.7, background: "#f3ead9", foreground: "#5a3d22" });
  return kit.finish();
}

export function park(variant: number): BuildingModel {
  const kit = new ModelKit(2, 2);
  kit.lot(PALETTE.lawn);
  kit.paving(-1.5, 1.5, -15.9, 15.9, PALETTE.sand);
  kit.paving(-15.9, 15.9, -1.5, 1.5, PALETTE.sand);
  kit.cylinder(0, 0, 4.2, 4.2, 0.04, 0.06, PALETTE.sand, 20);
  kit.cylinder(-8, -8, 4, 4, 0.04, 0.3, PALETTE.stoneShade, 20);
  kit.cylinder(-8, -8, 3.6, 3.6, 0.05, 0.3, PALETTE.water, 20);
  kit.cylinder(0, 0, 1.6, 1.8, 0.1, 0.5, PALETTE.lawnDark, 14);
  kit.cone(0, 0, 0.8, 0.6, 1.2, 0xd96b8a, 8);
  kit.paving(5, 13, -13, -5, 0xc9a26b);
  kit.box(9, -9, 3, 0.2, 2.2, 0.15, 0xe5b33b);
  kit.box(7.6, -9, 0.15, 0.15, 0, 2.3, 0xe5b33b);
  kit.box(10.4, -9, 0.15, 0.15, 0, 2.3, 0xe5b33b);
  kit.tiltedBox(8, -11, 0.8, 3, 1, 0.1, 0.6, 0x4b9cd3);
  kit.box(11.5, -7, 1.6, 1.6, 0, 1, 0xe76f51);
  const treeSpots = [[-12, 6], [-6, 12], [-12, 12], [6, 6], [12, 12], [7, 12.5], [12, 4], [-13, -2.5], [-3.5, -12], [13, -14], [-14, -14]];
  treeSpots.forEach(([x, z], index) => kit.tree(x, z, 0.8 + ((index * 37 + variant * 11) % 5) * 0.08, [PALETTE.foliage, PALETTE.foliageDark, PALETTE.foliageLight][index % 3]));
  kit.bench(-4, 3.2);
  kit.bench(4, 3.2);
  kit.bench(3.2, -4.5, false);
  kit.bench(-3.2, 5, false);
  kit.lamp(2.6, 9);
  kit.lamp(-2.6, -9);
  kit.lamp(9, 2.6);
  kit.hedge(-15.8, 15.8, -15.8, -15.2, 0.7);
  return kit.finish();
}
