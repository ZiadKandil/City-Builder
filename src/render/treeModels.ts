import { BufferGeometry, ConeGeometry, CylinderGeometry, IcosahedronGeometry } from "three";
import type { TreeSpecies } from "../sim/vegetation";
import { jitterVertices, mergePainted, paintGeometry, shadeColour } from "./geometryKit";

export type DetailLevel = "near" | "far";

const BARK_BROWN = 0x5b4332;
const BIRCH_BARK = 0xe6e1d6;

function trunk(radius: number, height: number, colour: number, radialSegments: number): BufferGeometry {
  const geometry = new CylinderGeometry(radius * 0.7, radius, height, radialSegments, 1, true);
  geometry.translate(0, height / 2, 0);
  return paintGeometry(geometry, colour);
}

function canopyBlob(radius: number, x: number, y: number, z: number, colour: number, detail: number, seed: number, squash = 1): BufferGeometry {
  const geometry = new IcosahedronGeometry(radius, detail);
  jitterVertices(geometry, radius * 0.28, seed);
  geometry.scale(1, squash, 1);
  geometry.translate(x, y, z);
  return paintGeometry(geometry, colour);
}

function broadleaf(detail: DetailLevel): BufferGeometry {
  const leaf = 0x3f6e2a;
  if (detail === "far") {
    return mergePainted([trunk(0.35, 3.2, BARK_BROWN, 5), canopyBlob(3.4, 0, 6.2, 0, leaf, 0, 11, 0.9)]);
  }
  return mergePainted([
    trunk(0.35, 3.6, BARK_BROWN, 7),
    canopyBlob(2.9, 0, 6.4, 0, leaf, 1, 1, 0.88),
    canopyBlob(2.1, 1.7, 5.4, 0.6, shadeColour(leaf, 0.04).getHex(), 1, 2),
    canopyBlob(2.2, -1.4, 5.7, -0.9, shadeColour(leaf, -0.03).getHex(), 1, 3),
    canopyBlob(1.9, 0.2, 7.9, -0.4, shadeColour(leaf, 0.07).getHex(), 1, 4),
    canopyBlob(1.8, -0.6, 5.2, 1.6, shadeColour(leaf, 0.02).getHex(), 1, 5),
  ]);
}

function conifer(detail: DetailLevel): BufferGeometry {
  const needle = 0x2b5236;
  const segments = detail === "near" ? 8 : 5;
  const tiers = detail === "near" ? [[3.0, 4.2, 3.6], [2.4, 3.8, 6.0], [1.7, 3.4, 8.2], [1.0, 2.8, 10.2]] : [[2.9, 6.5, 5.0], [1.6, 4.6, 8.6]];
  const parts = [trunk(0.3, 2.6, BARK_BROWN, segments)];
  tiers.forEach(([radius, height, centre], index) => {
    const cone = new ConeGeometry(radius, height, segments, 1);
    jitterVertices(cone, 0.25, 20 + index);
    cone.translate(0, centre, 0);
    parts.push(paintGeometry(cone, shadeColour(needle, index * 0.025)));
  });
  return mergePainted(parts);
}

function columnar(detail: DetailLevel): BufferGeometry {
  const leaf = 0x4a7a2e;
  if (detail === "far") return mergePainted([trunk(0.25, 2, BARK_BROWN, 5), canopyBlob(1.6, 0, 6.8, 0, leaf, 0, 31, 3.2)]);
  return mergePainted([
    trunk(0.25, 2.4, BARK_BROWN, 6),
    canopyBlob(1.7, 0, 5.6, 0, leaf, 1, 32, 2.2),
    canopyBlob(1.35, 0.25, 8.6, 0.1, shadeColour(leaf, 0.05).getHex(), 1, 33, 2.0),
    canopyBlob(0.9, -0.1, 10.9, 0, shadeColour(leaf, 0.08).getHex(), 1, 34, 1.8),
  ]);
}

function birch(detail: DetailLevel): BufferGeometry {
  const leaf = 0x7fa23f;
  if (detail === "far") return mergePainted([trunk(0.18, 4, BIRCH_BARK, 5), canopyBlob(2.4, 0, 6.2, 0, leaf, 0, 41, 1.2)]);
  return mergePainted([
    trunk(0.18, 5.2, BIRCH_BARK, 6),
    canopyBlob(2.0, 0.3, 6.6, 0, leaf, 1, 42, 1.25),
    canopyBlob(1.5, -1.0, 5.4, 0.7, shadeColour(leaf, 0.05).getHex(), 1, 43, 1.2),
    canopyBlob(1.4, 0.6, 8.2, -0.5, shadeColour(leaf, -0.04).getHex(), 1, 44, 1.2),
  ]);
}

function shrub(detail: DetailLevel): BufferGeometry {
  const leaf = 0x456f2c;
  if (detail === "far") return mergePainted([canopyBlob(1.2, 0, 0.7, 0, leaf, 0, 51, 0.75)]);
  return mergePainted([
    canopyBlob(0.95, 0, 0.75, 0, leaf, 1, 52, 0.8),
    canopyBlob(0.75, 0.75, 0.55, 0.3, shadeColour(leaf, 0.05).getHex(), 1, 53, 0.8),
    canopyBlob(0.7, -0.6, 0.55, -0.45, shadeColour(leaf, -0.04).getHex(), 1, 54, 0.8),
  ]);
}

function palm(detail: DetailLevel): BufferGeometry {
  const frond = 0x4f8a2c;
  const trunkHeight = 7;
  const bentTrunk = new CylinderGeometry(0.2, 0.3, trunkHeight, detail === "near" ? 6 : 4, 4, true);
  bentTrunk.translate(0, trunkHeight / 2, 0);
  const positions = bentTrunk.getAttribute("position");
  for (let index = 0; index < positions.count; index++) positions.setX(index, positions.getX(index) + (positions.getY(index) / trunkHeight) ** 2 * 0.9);
  const parts = [paintGeometry(bentTrunk, 0x8a6f4d)];
  const fronds = detail === "near" ? 7 : 4;
  for (let index = 0; index < fronds; index++) {
    const angle = (index / fronds) * Math.PI * 2;
    const leaf = new ConeGeometry(0.55, 3.6, 3, 1);
    leaf.rotateZ(-Math.PI / 2 - 0.35);
    leaf.translate(1.7, 0, 0);
    leaf.rotateY(angle);
    leaf.translate(0.9, trunkHeight, 0);
    parts.push(paintGeometry(leaf, shadeColour(frond, (index % 3) * 0.03)));
  }
  return mergePainted(parts);
}

function cactus(detail: DetailLevel): BufferGeometry {
  const green = 0x5d8a3c;
  const segments = detail === "near" ? 7 : 4;
  const column = (radius: number, height: number, x: number, y: number) => {
    const geometry = new CylinderGeometry(radius * 0.85, radius, height, segments, 1);
    geometry.translate(x, y + height / 2, 0);
    return paintGeometry(geometry, green);
  };
  if (detail === "far") return mergePainted([column(0.45, 3.4, 0, 0)]);
  return mergePainted([column(0.45, 3.6, 0, 0), column(0.28, 1.3, 0.75, 1.6), column(0.28, 0.5, 0.45, 1.5), column(0.26, 1.1, -0.7, 1.1), column(0.26, 0.45, -0.42, 1.0)]);
}

const BUILDERS: Record<TreeSpecies, (detail: DetailLevel) => BufferGeometry> = { broadleaf, conifer, columnar, birch, shrub, palm, cactus };

export function buildTreeGeometry(species: TreeSpecies, detail: DetailLevel): BufferGeometry {
  return BUILDERS[species](detail);
}
