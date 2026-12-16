import { ModelKit, PALETTE, type BuildingModel } from "./modelKit";

const TANK_BLUE = 0x5a8fb8;
const PANEL_BLUE = 0x23385a;
const TURBINE_WHITE = 0xf2f2ef;

export function waterTower(): BuildingModel {
  const kit = new ModelKit(1, 1);
  kit.lot();
  kit.paving(-5, 5, -6, 3);
  for (const [x, z] of [[-3, -4], [3, -4], [-3, 2], [3, 2]]) kit.cylinder(x, z, 0.3, 0.4, 0, 15, PALETTE.metal, 6);
  kit.box(0, -1, 6.4, 0.3, 7, 0.3, PALETTE.metal);
  kit.box(0, -1, 0.3, 6.4, 7, 0.3, PALETTE.metal);
  kit.cylinder(0, -1, 0.9, 0.9, 0, 15, PALETTE.concreteDark, 10);
  kit.cylinder(0, -1, 5, 4, 14, 5.5, TANK_BLUE, 20);
  kit.cone(0, -1, 5.1, 19.5, 2.4, PALETTE.white, 20);
  kit.box(0, 3, 1.6, 1.2, 0, 2.4, PALETTE.concrete);
  kit.door(0, 3.6, 1, 2, PALETTE.door);
  kit.hedge(-7.5, 7.5, 6.5, 7.2, 1);
  return kit.finish();
}

export function pumpingStation(): BuildingModel {
  const kit = new ModelKit(2, 2);
  kit.lot();
  kit.paving(-15, 15, -15, 4, PALETTE.paving);
  const house = kit.body(-14, 0, -6, 4, 0, 7, PALETTE.brick);
  kit.gable(-7, -1, 14.4, 10.4, 7, 2.4, PALETTE.roofDark);
  kit.facadeWindows(house, "front", { fromY: 1.5, floors: 1, floorHeight: 4.5, spacing: 3, windowWidth: 1.4, windowHeight: 3 });
  kit.door(-7, 4, 2, 3, PALETTE.door);
  kit.cylinder(8, -8, 5.5, 5.5, 0, 0.6, PALETTE.concrete, 24);
  kit.cylinder(8, -8, 5, 5, 0.3, 0.4, PALETTE.water, 24);
  for (const [x, z] of [[4, 1], [9, 1], [12, -2]]) {
    kit.cylinder(x, z, 0.8, 0.8, 0, 1.6, TANK_BLUE, 10);
    kit.cylinder(x, z, 0.3, 0.3, 1.6, 1.2, PALETTE.metal, 6);
  }
  kit.box(4, -3, 0.5, 8, 0.6, 0.5, TANK_BLUE);
  kit.box(1, 1, 6, 0.5, 0.6, 0.5, TANK_BLUE);
  kit.tree(-12, 10, 0.9);
  kit.tree(12, 10, 0.8);
  kit.sign({ text: "WATER", x: -7, y: 5.3, z: 4.12, width: 4, height: 0.8, background: "#2e6a9a", foreground: "#ffffff" });
  return kit.finish();
}

export function waterTreatment(): BuildingModel {
  const kit = new ModelKit(3, 3);
  kit.lot();
  kit.paving(-23, 23, -23, 20, PALETTE.paving);
  for (const [x, z] of [[-13, -12], [0, -12], [13, -12]]) {
    kit.cylinder(x, z, 5.6, 5.6, 0, 1.6, PALETTE.concrete, 28);
    kit.cylinder(x, z, 5.1, 5.1, 0.4, 1.3, PALETTE.water, 28);
    kit.box(x, z, 10.4, 0.4, 1.8, 0.3, PALETTE.metal);
    kit.cylinder(x, z, 0.6, 0.6, 1.6, 0.8, PALETTE.metal, 8);
  }
  for (const z of [3, 9]) {
    kit.box(-10, z, 22, 4.5, 0, 1.4, PALETTE.concrete);
    kit.box(-10, z, 21, 3.6, 0.3, 1.2, 0x5fa7c4);
  }
  const lab = kit.body(6, 22, 0, 14, 0, 8, PALETTE.white);
  kit.allWindows(lab, { fromY: 0.5, floors: 2, floorHeight: 3.6, spacing: 2.6 });
  kit.parapet(lab, 0.6, TANK_BLUE);
  kit.door(14, 14, 2.2, 2.6, PALETTE.glassDark);
  kit.cylinder(-19, 16, 3, 3, 0, 9, TANK_BLUE, 18);
  kit.dome(-19, 16, 3, 9, PALETTE.white, 0.4);
  kit.sign({ text: "WATER WORKS", x: 14, y: 6.4, z: 14.12, width: 9, height: 1.1, background: "#2e6a9a", foreground: "#ffffff" });
  return kit.finish();
}

export function windTurbine(): BuildingModel {
  const kit = new ModelKit(1, 1);
  kit.lot();
  kit.cylinder(0, -1, 3, 3, 0, 0.5, PALETTE.concrete, 16);
  kit.cylinder(0, -1, 0.9, 1.6, 0.5, 40, TURBINE_WHITE, 14);
  kit.box(0, -1.4, 1.8, 4.6, 40.3, 2.2, TURBINE_WHITE);
  kit.cone(0, 1.5, 0.9, 40.5, 1.2, TURBINE_WHITE, 10);
  const hubY = 41.4;
  const bladeLength = 14;
  for (const angle of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
    const tipX = Math.sin(angle) * bladeLength * 0.5;
    const tipY = Math.cos(angle) * bladeLength * 0.5;
    kit.tiltedBlade(tipX, hubY + tipY, 1.9, angle, bladeLength, TURBINE_WHITE);
  }
  kit.door(0, 0.55, 0.9, 2, PALETTE.metal);
  return kit.finish();
}

export function solarFarm(): BuildingModel {
  const kit = new ModelKit(3, 3);
  kit.lot(PALETTE.lawnDark);
  for (let row = 0; row < 7; row++) {
    const z = -20 + row * 5.6;
    for (const x of [-12, 12]) {
      kit.tiltedBox(x, z, 20, 3, 1.4, 0.15, 0.45, PANEL_BLUE);
      kit.box(x, z + 0.7, 20, 0.2, 0, 1.2, PALETTE.metal);
    }
  }
  const inverter = kit.body(-3, 3, 15, 19, 0, 2.6, PALETTE.white);
  kit.parapet(inverter, 0.2, PALETTE.metal);
  kit.hedge(-23.6, 23.6, 22.6, 23.2, 1.4);
  kit.hedge(-23.6, -23, -23.6, 23.2, 1.4);
  kit.hedge(23, 23.6, -23.6, 23.2, 1.4);
  kit.hedge(-23.6, 23.6, -23.6, -23, 1.4);
  return kit.finish();
}

export function gasPowerPlant(): BuildingModel {
  const kit = new ModelKit(3, 3);
  kit.lot(PALETTE.concrete);
  const hall = kit.body(-22, 2, -10, 8, 0, 16, 0xd8d6d0);
  kit.floorBands(hall, 0, 2, 0xb04a3a, 8);
  kit.facadeWindows(hall, "front", { fromY: 10, floors: 1, floorHeight: 4, spacing: 4, windowWidth: 2.6, windowHeight: 1.4 });
  kit.parapet(hall, 0.8, 0xb04a3a);
  kit.cylinder(12, -14, 6, 7.5, 0, 26, 0xe1ded6, 24);
  kit.cylinder(12, -14, 6.1, 6, 26, 6, 0xd6d3cb, 24);
  kit.cylinder(-12, -18, 1.4, 1.9, 0, 40, 0xb04a3a, 12);
  kit.cylinder(-12, -18, 1.45, 1.45, 34, 1.6, PALETTE.white, 12);
  for (const x of [8, 14, 20]) kit.box(x, 4, 4, 6, 0, 5, 0x6f7a82);
  kit.box(14, 10, 16, 0.4, 0, 3, PALETTE.metal);
  for (const x of [8, 20]) kit.cylinder(x, 15, 2.6, 2.6, 0, 3.4, PALETTE.white, 16);
  kit.door(-10, 8, 4, 5, 0x5f6a70);
  kit.sign({ text: "POWER", x: -10, y: 13, z: 8.12, width: 6, height: 1.2, background: "#b04a3a", foreground: "#ffffff" });
  return kit.finish();
}
