import { BoxGeometry, CylinderGeometry, type BufferGeometry } from "three";
import { mergePainted, paintGeometry } from "../geometryKit";

const FRAME = 0x3b4045;
const GLASS = 0x9ec3d1;
const ROOF = 0x2f6db5;
const BENCH = 0x8a6a4a;
const SIGN_BLUE = 0x2f6db5;
const SIGN_WHITE = 0xf4f4f2;
const SHELTER_LENGTH = 3.6;
const SHELTER_DEPTH = 1.3;
const SHELTER_HEIGHT = 2.4;

function part(width: number, height: number, depth: number, x: number, y: number, z: number, colour: number): BufferGeometry {
  const geometry = new BoxGeometry(width, height, depth);
  geometry.translate(x, y + height / 2, z);
  return paintGeometry(geometry, colour);
}

export function buildBusShelterGeometry(): BufferGeometry {
  const back = -SHELTER_DEPTH / 2;
  const parts: BufferGeometry[] = [
    part(SHELTER_LENGTH, SHELTER_HEIGHT - 0.2, 0.06, 0, 0.1, back, GLASS),
    part(0.06, SHELTER_HEIGHT - 0.2, SHELTER_DEPTH * 0.8, -SHELTER_LENGTH / 2, 0.1, back + SHELTER_DEPTH * 0.4, GLASS),
    part(SHELTER_LENGTH + 0.3, 0.14, SHELTER_DEPTH + 0.3, 0, SHELTER_HEIGHT, 0, ROOF),
    part(SHELTER_LENGTH * 0.7, 0.08, 0.45, 0, 0.45, back + 0.35, BENCH),
  ];
  for (const x of [-SHELTER_LENGTH / 2, SHELTER_LENGTH / 2]) {
    for (const z of [back, SHELTER_DEPTH / 2]) parts.push(part(0.08, SHELTER_HEIGHT, 0.08, x, 0, z, FRAME));
  }
  const pole = new CylinderGeometry(0.05, 0.05, 2.9, 6);
  pole.translate(SHELTER_LENGTH / 2 + 0.9, 1.45, SHELTER_DEPTH / 2 - 0.1);
  parts.push(paintGeometry(pole, FRAME));
  parts.push(part(0.08, 0.6, 0.6, SHELTER_LENGTH / 2 + 0.9, 2.4, SHELTER_DEPTH / 2 - 0.1, SIGN_BLUE));
  parts.push(part(0.1, 0.22, 0.36, SHELTER_LENGTH / 2 + 0.9, 2.6, SHELTER_DEPTH / 2 - 0.1, SIGN_WHITE));
  return mergePainted(parts);
}
