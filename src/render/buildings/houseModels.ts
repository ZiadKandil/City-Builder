import { ModelKit, PALETTE, type BuildingModel } from "./modelKit";

const HOUSE_WALLS = [0xf1e7d4, 0xd9c2a0, 0xe8ecef, 0xc7a58a, 0xdfe6d4, 0xf0d9c8];
const HOUSE_ROOFS = [0xa4513a, 0x5d6168, 0x8c4a35, 0x45505a, 0x7a3f30, 0x6b5a4c];
const CAR_COLOURS = [0x2b3a46, 0xb33a2f, 0xe8e6e0, 0x3f5d73, 0x8f9499, 0x2f5f3f];

export function house(variant: number): BuildingModel {
  const kit = new ModelKit(1, 1);
  const wall = HOUSE_WALLS[variant % HOUSE_WALLS.length];
  const roof = HOUSE_ROOFS[(variant * 5) % HOUSE_ROOFS.length];
  kit.lot(PALETTE.lawn);
  kit.paving(2.6, 6.6, -1, 7.9, PALETTE.pavingDark);
  kit.entrancePath(-1.6, 1.4, 2.6);
  kit.hedge(-7.9, -3, 7.4, 7.9, 0.8);
  kit.hedge(-7.9, -7.4, -7.9, 7.4, 1.1);
  kit.hedge(-7.4, 7.9, -7.9, -7.4, 1.1);
  const body = kit.body(-6, 2.2, -4.5, 2.6, 0, 5.4, wall);
  kit.facadeWindows(body, "front", { fromY: 0.6, floors: 2, floorHeight: 2.7, spacing: 2.6, windowWidth: 1.2, windowHeight: 1.3, skip: (column, floor) => floor === 0 && column === 1 });
  kit.facadeWindows(body, "left", { fromY: 0.6, floors: 2, floorHeight: 2.7, spacing: 2.8, windowWidth: 1.1, windowHeight: 1.3 });
  kit.gable(-1.9, -0.95, 9.2, 8, 5.4, 2.6, roof);
  kit.door(-1.6, 2.6, 1.1, 2.2, PALETTE.door);
  kit.box(4.6, 2.8, 2, 4, 0.1, 1.3, CAR_COLOURS[variant % CAR_COLOURS.length]);
  kit.box(-2, -6.2, 3.2, 1.8, 0, 0.05, PALETTE.paving);
  kit.tree(5, -5, 0.75, variant % 2 === 0 ? PALETTE.foliage : PALETTE.foliageLight);
  return kit.finish();
}

export function townhouses(variant: number): BuildingModel {
  const kit = new ModelKit(2, 1);
  kit.lot(PALETTE.lawn);
  kit.paving(-15.9, 15.9, 4.2, 7.9, PALETTE.pavingDark);
  for (let unit = 0; unit < 4; unit++) {
    const centreX = -12 + unit * 8;
    const wall = HOUSE_WALLS[(variant + unit * 2) % HOUSE_WALLS.length];
    const body = kit.body(centreX - 3.9, centreX + 3.9, -5, 3.4, 0, 7.8, wall);
    kit.facadeWindows(body, "front", { fromY: 0.7, floors: 3, floorHeight: 2.6, spacing: 2.6, windowWidth: 1.1, windowHeight: 1.3, skip: (column, floor) => floor === 0 && column === 0 });
    kit.facadeWindows(body, "back", { fromY: 0.7, floors: 3, floorHeight: 2.6, spacing: 2.6, windowWidth: 1.2, windowHeight: 1.4 });
    kit.gable(centreX, -0.8, 7.8, 9.2, 7.8, 2.2, HOUSE_ROOFS[(variant + unit) % HOUSE_ROOFS.length], false);
    kit.door(centreX - 2.2, 3.4, 1.1, 2.2, PALETTE.door);
    kit.box(centreX - 2.2, 3.8, 1.4, 0.8, 0, 0.18, PALETTE.stone);
    if ((unit + variant) % 2 === 0) kit.box(centreX + 1.4, 5.9, 2, 3.6, 0.1, 1.3, CAR_COLOURS[(variant + unit) % CAR_COLOURS.length]);
    kit.hedge(centreX - 4, centreX + 4, -7.9, -7.4, 1);
  }
  kit.tree(-14.5, -6.3, 0.6);
  kit.tree(14.5, -6.3, 0.6, PALETTE.foliageLight);
  return kit.finish();
}
