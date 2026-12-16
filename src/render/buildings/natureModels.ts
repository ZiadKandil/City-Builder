import { ModelKit, PALETTE, type BuildingModel } from "./modelKit";

const FOLIAGE_SHADES = [PALETTE.foliage, PALETTE.foliageDark, PALETTE.foliageLight] as const;

function scatteredTrees(kit: ModelKit, spots: Array<[number, number]>, seed: number, baseScale = 0.8): void {
  spots.forEach(([x, z], index) => kit.tree(x, z, baseScale + ((index * 37 + seed * 11) % 5) * 0.08, FOLIAGE_SHADES[index % 3]));
}

export function playground(): BuildingModel {
  const kit = new ModelKit(1, 1);
  kit.lot(PALETTE.lawn);
  kit.paving(-6.5, 6.5, -6.5, 3.5, 0xc98b5a);
  kit.box(-3.5, -3, 0.2, 0.2, 0, 3, 0xd94f3d);
  kit.box(-0.5, -3, 0.2, 0.2, 0, 3, 0xd94f3d);
  kit.box(-2, -3, 3.4, 0.2, 2.9, 0.2, 0xd94f3d);
  kit.box(-2.8, -3, 0.6, 0.6, 1.2, 0.08, 0x2f3540);
  kit.box(-1.2, -3, 0.6, 0.6, 1.2, 0.08, 0x2f3540);
  kit.box(3, -3, 2.2, 2.2, 0, 2.2, 0x3e8fd1);
  kit.gable(3, -3, 2.6, 2.6, 2.2, 1.2, 0xf2b134);
  kit.tiltedBox(3, 0.2, 1, 4, 1.1, 0.12, -0.5, 0xf2b134);
  kit.cylinder(-3, 1.5, 1.4, 1.4, 0, 0.35, PALETTE.sand, 16);
  kit.box(2.5, 2.4, 2.4, 0.3, 0.6, 0.15, 0x6aa047);
  kit.bench(-5, 5.4);
  kit.bench(1, 5.4);
  kit.tree(5.8, -5.8, 0.7);
  kit.tree(-6, -6, 0.65, PALETTE.foliageDark);
  kit.person(-1.5, 0.5, 0xe76f51);
  kit.person(0.5, -1, 0x2a9d8f);
  return kit.finish();
}

export function communityGarden(): BuildingModel {
  const kit = new ModelKit(2, 1);
  kit.lot(PALETTE.lawnDark);
  kit.paving(-15, 15, -0.6, 0.6, PALETTE.sand);
  const crops = [0x7fae4c, 0xd98e3b, 0x5e8a40, 0xb5c94a, 0x9b5a43, 0x6aa047];
  for (let column = 0; column < 6; column++) {
    for (const row of [-4, 3.2]) {
      const x = -12.5 + column * 5;
      kit.box(x, row, 4, 3.6, 0, 0.35, 0x6a4a2e);
      kit.box(x, row, 3.6, 3.2, 0.35, 0.25, crops[(column + (row > 0 ? 2 : 0)) % crops.length]);
    }
  }
  kit.box(13, -6.5, 2.6, 2, 0, 2.2, 0x8a6a46);
  kit.gable(13, -6.5, 3, 2.4, 2.2, 0.8, 0x6b6d70);
  kit.cylinder(-14, -6.5, 0.6, 0.6, 0, 1.2, 0x3e8fd1, 10);
  kit.hedge(-15.8, 15.8, -7.8, -7.4, 0.7);
  kit.person(-2, 0.2, 0xe5b33b);
  kit.person(7, -1.8, 0x4b9cd3);
  return kit.finish();
}

export function dogPark(): BuildingModel {
  const kit = new ModelKit(2, 2);
  kit.lot(PALETTE.lawn);
  kit.paving(-1, 1, 4, 15.9, PALETTE.sand);
  const fence = 0x5b5f63;
  kit.box(0, -14.5, 28, 0.1, 0, 1.2, fence);
  kit.box(-14, 0, 0.1, 29, 0, 1.2, fence);
  kit.box(14, 0, 0.1, 29, 0, 1.2, fence);
  kit.box(-8, 4, 12, 0.1, 0, 1.2, fence);
  kit.box(8, 4, 12, 0.1, 0, 1.2, fence);
  kit.tiltedBox(-6, -6, 1.2, 3, 0.6, 0.15, 0.35, 0xe5b33b);
  kit.box(4, -8, 0.15, 0.15, 0, 1, 0xd94f3d);
  kit.box(6, -8, 0.15, 0.15, 0, 1, 0xd94f3d);
  kit.box(5, -8, 2.2, 0.15, 0.95, 0.15, 0xd94f3d);
  kit.cylinder(8, -2, 0.7, 0.7, 0, 0.9, 0x9aa1a6, 10);
  scatteredTrees(kit, [[-11, -11], [11, -11], [-11, 10], [11, 10], [0, -11]], 3);
  kit.bench(-6, 8);
  kit.bench(6, 8);
  kit.box(-3, -3, 0.9, 0.4, 0, 0.5, 0x8a6a46);
  kit.box(2, 1, 0.9, 0.4, 0, 0.5, 0xe9e6df);
  kit.person(-4, 1, 0x2a9d8f);
  return kit.finish();
}

export function skatePark(): BuildingModel {
  const kit = new ModelKit(2, 2);
  kit.lot(PALETTE.lawn);
  kit.paving(-13, 13, -13, 10, PALETTE.concrete);
  kit.tiltedBox(-8, -9, 8, 5, 0.9, 0.3, 0.38, PALETTE.concreteDark);
  kit.tiltedBox(8, -9, 8, 5, 0.9, 0.3, 0.38, PALETTE.concreteDark);
  kit.box(0, -11.2, 24, 1.2, 0, 1.9, PALETTE.concreteDark);
  kit.box(0, 0, 6, 2.5, 0, 0.6, PALETTE.concreteDark);
  kit.box(0, 0, 6, 0.1, 0.6, 0.06, 0x3d4247);
  kit.cylinder(-7, 4, 3.2, 3.6, -0.02, 0.1, 0x9b9890, 20);
  kit.tiltedBox(8, 5, 4, 3, 0.5, 0.2, -0.25, PALETTE.concreteDark);
  kit.box(10, 1, 0.1, 3, 0.5, 0.08, 0xd94f3d);
  kit.lamp(-12.5, 9);
  kit.lamp(12.5, 9);
  scatteredTrees(kit, [[-14, 13], [14, 13], [-14.2, -2], [14.2, -2]], 5, 0.75);
  kit.person(-2, 3, 0xe76f51);
  kit.person(5, -4, 0x264653);
  return kit.finish();
}

export function sportsField(): BuildingModel {
  const kit = new ModelKit(3, 2);
  kit.lot(PALETTE.lawn);
  kit.paving(-21, 21, -13, 11, 0x5f9a3e);
  const line = 0xf1efe9;
  kit.box(0, -12.6, 42, 0.25, 0.02, 0.03, line);
  kit.box(0, 10.6, 42, 0.25, 0.02, 0.03, line);
  kit.box(-20.9, -1, 0.25, 23.4, 0.02, 0.03, line);
  kit.box(20.9, -1, 0.25, 23.4, 0.02, 0.03, line);
  kit.box(0, -1, 0.25, 23.4, 0.02, 0.03, line);
  kit.cylinder(0, -1, 3.2, 3.2, 0.02, 0.02, line, 24);
  kit.cylinder(0, -1, 2.95, 2.95, 0.025, 0.02, 0x5f9a3e, 24);
  for (const side of [-1, 1]) {
    const x = side * 20.6;
    kit.box(x, -3, 0.15, 0.15, 0, 2.2, line);
    kit.box(x, 1, 0.15, 0.15, 0, 2.2, line);
    kit.box(x, -1, 0.15, 4.2, 2.1, 0.15, line);
    kit.box(x + side * 0.9, -1, 1.6, 4, 0, 0.06, 0xd9d0bd);
  }
  kit.box(0, -15.2, 30, 1.6, 0, 0.5, PALETTE.concreteDark);
  kit.box(0, -15.6, 30, 0.8, 0.5, 0.5, PALETTE.concreteDark);
  for (const x of [-23, 23]) {
    kit.cylinder(x, -14, 0.15, 0.2, 0, 12, 0x6b6d70, 6);
    kit.box(x, -14, 1.6, 0.4, 12, 0.8, 0xfff1c9);
  }
  kit.person(-8, -3, 0xd94f3d);
  kit.person(-3, 2, 0xd94f3d);
  kit.person(6, -4, 0x3e8fd1);
  kit.person(11, 3, 0x3e8fd1);
  kit.cylinder(1.2, 0.2, 0.18, 0.18, 0, 0.36, line, 8);
  return kit.finish();
}

export function pond(): BuildingModel {
  const kit = new ModelKit(2, 2);
  kit.lot(PALETTE.lawn);
  kit.cylinder(-1, -2, 10.5, 10.8, 0.01, 0.05, PALETTE.sand, 28);
  kit.cylinder(-1, -2, 9.8, 9.8, 0.02, 0.06, PALETTE.water, 28);
  kit.cylinder(6, 3, 4.6, 4.8, 0.01, 0.05, PALETTE.sand, 20);
  kit.cylinder(6, 3, 4, 4, 0.02, 0.07, PALETTE.water, 20);
  kit.box(1.8, 6.5, 1.6, 6, 0.3, 0.2, 0x8a6a46);
  kit.box(1.8, 9.5, 2.4, 2, 0.3, 0.2, 0x8a6a46);
  for (const [x, z] of [[-5, -4], [-2, 1], [3, -6], [7, 1.5]]) kit.cylinder(x, z, 0.7, 0.7, 0.08, 0.04, 0x6aa047, 8);
  kit.box(-4, -1, 0.6, 0.3, 0.1, 0.3, PALETTE.white);
  kit.box(-3.7, -1, 0.15, 0.15, 0.4, 0.3, PALETTE.white);
  for (let index = 0; index < 8; index++) {
    const angle = (index / 8) * Math.PI * 2;
    kit.cylinder(-1 + Math.cos(angle) * 10.4, -2 + Math.sin(angle) * 10.4, 0.15, 0.15, 0, 1.4, 0x5e8a40, 5);
  }
  scatteredTrees(kit, [[-13, 11], [-13, -13], [12, -12], [13, 12], [-6, 13], [8, 12.5]], 7, 0.85);
  kit.bench(-8, 10.5);
  kit.bench(12.5, -4, false);
  kit.lamp(-2, 12);
  return kit.finish();
}

export function urbanForest(): BuildingModel {
  const kit = new ModelKit(3, 3);
  kit.lot(PALETTE.lawnDark);
  kit.paving(-1.2, 1.2, -4, 23.9, 0xb39a72);
  kit.paving(-20, 20, -5.2, -2.8, 0xb39a72);
  const spots: Array<[number, number]> = [];
  for (let row = 0; row < 7; row++) {
    for (let column = 0; column < 7; column++) {
      const x = -19 + column * 6.3 + ((row * 13 + column * 7) % 5) * 0.5 - 1;
      const z = -20 + row * 6.3 + ((row * 5 + column * 11) % 5) * 0.5 - 1;
      if (Math.abs(x) < 2.8 || Math.abs(z + 4) < 2.6) continue;
      spots.push([x, z]);
    }
  }
  spots.forEach(([x, z], index) => {
    if (index % 4 === 0) {
      kit.cylinder(x, z, 0.18, 0.22, 0, 1.6, PALETTE.trunk, 6);
      kit.cone(x, z, 2, 1.4, 5.5, PALETTE.foliageDark, 7);
    } else kit.tree(x, z, 1 + ((index * 29) % 5) * 0.12, FOLIAGE_SHADES[index % 3]);
  });
  kit.bench(3, -1.5);
  kit.bench(-6, -1.5);
  kit.box(2.4, 18, 1.8, 1.2, 0, 1.4, 0x8a6a46);
  kit.sign({ text: "CITY FOREST", x: 0, y: 1.4, z: 21.5, width: 4.5, height: 0.7, background: "#5a3d22", foreground: "#f3ead9" });
  return kit.finish();
}

export function botanicalGarden(): BuildingModel {
  const kit = new ModelKit(3, 3);
  kit.lot(PALETTE.lawn);
  kit.paving(-1.5, 1.5, 4, 23.9, PALETTE.stone);
  kit.cylinder(0, 4, 5, 5, 0.01, 0.06, PALETTE.stone, 24);
  kit.cylinder(0, 4, 1.6, 1.9, 0.06, 0.6, PALETTE.stoneShade, 14);
  kit.cylinder(0, 4, 0.3, 0.3, 0.6, 1.4, PALETTE.water, 8);
  kit.box(0, -11, 26, 14, 0, 0.5, PALETTE.stoneShade);
  kit.box(0, -11, 25, 13, 0.5, 4.5, 0xbfe0e6);
  kit.vault(0, -11, 25, 13, 5, 4, 0xd6eef2);
  kit.dome(0, -11, 4.5, 8, 0xe4f4f6, 0.8);
  for (let index = -3; index <= 3; index++) kit.box(index * 3.6, -4.45, 0.12, 0.12, 0.5, 4.5, PALETTE.white);
  const beds = [0xd96b8a, 0xe5b33b, 0x9b6bd9, 0xe76f51, 0x6aa047, 0xf1efe9];
  beds.forEach((colour, index) => {
    const x = index < 3 ? -14 + index * 4.5 : 5 + (index - 3) * 4.5;
    kit.box(x, 12, 3.2, 6, 0, 0.3, PALETTE.lawnDark);
    kit.box(x, 12, 2.8, 5.6, 0.3, 0.25, colour);
  });
  scatteredTrees(kit, [[-21, 20], [21, 20], [-21, 3], [21, 3], [-21, -21], [21, -21], [-12, 20], [12, 20]], 2, 0.9);
  kit.hedge(-23.8, -2, 23.2, 23.8, 0.8);
  kit.hedge(2, 23.8, 23.2, 23.8, 0.8);
  kit.bench(-4, 8);
  kit.bench(4, 8);
  kit.lamp(-2.6, 16);
  kit.lamp(2.6, 16);
  kit.sign({ text: "BOTANICAL GARDEN", x: 0, y: 6.2, z: -4.3, width: 9, height: 0.8, background: "#f3ead9", foreground: "#2f5d2a" });
  return kit.finish();
}
