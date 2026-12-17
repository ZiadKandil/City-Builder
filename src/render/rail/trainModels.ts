import { BoxGeometry, type BufferGeometry } from "three";
import { mergePainted, paintGeometry } from "../geometryKit";
import { CAR_LENGTH_METRES } from "../../sim/rail/railLines";

const BODY = 0xf1f1ec;
const STRIPE = 0xc8372d;
const GLASS = 0x22303b;
const DOOR = 0x5d666e;
const ROOF = 0x9aa1a6;
const UNDERFRAME = 0x2b2e33;
const NOSE = 0xf2c230;
const HEADLIGHT = 0xfff6dc;
const PANTOGRAPH = 0x3a3d42;

const WIDTH = 2.9;
const FLOOR = 0.95;
const ROOF_LINE = 3.85;

function box(lengthX: number, height: number, widthZ: number, x: number, bottom: number, z: number, colour: number): BufferGeometry {
  const geometry = new BoxGeometry(lengthX, height, widthZ);
  geometry.translate(x, bottom + height / 2, z);
  return paintGeometry(geometry, colour);
}

export function buildTrainCarGeometry(withCab: boolean, withPantograph: boolean): BufferGeometry {
  const half = CAR_LENGTH_METRES / 2;
  const bodyLength = withCab ? CAR_LENGTH_METRES - 0.6 : CAR_LENGTH_METRES;
  const bodyCentre = withCab ? -0.3 : 0;
  const parts: BufferGeometry[] = [
    box(bodyLength, ROOF_LINE - FLOOR, WIDTH, bodyCentre, FLOOR, 0, BODY),
    box(bodyLength + 0.02, 0.28, WIDTH + 0.02, bodyCentre, 1.25, 0, STRIPE),
    box(bodyLength - 1.6, 0.85, WIDTH + 0.03, bodyCentre, 2.15, 0, GLASS),
    box(bodyLength - 0.4, 0.22, WIDTH - 0.5, bodyCentre, ROOF_LINE, 0, ROOF),
    box(CAR_LENGTH_METRES - 2.4, 0.5, WIDTH - 0.6, 0, 0.45, 0, UNDERFRAME),
  ];
  for (const doorAlong of [-half * 0.5, half * 0.5]) parts.push(box(1.3, 2.3, WIDTH + 0.05, doorAlong, 1.0, 0, DOOR), box(0.9, 1.1, WIDTH + 0.07, doorAlong, 2.0, 0, GLASS));
  for (const bogieAlong of [-half + 2.4, half - 2.4]) parts.push(box(2.6, 0.55, WIDTH - 0.5, bogieAlong, 0.05, 0, UNDERFRAME));
  if (withCab) {
    parts.push(box(0.9, 1.6, WIDTH - 0.2, half - 0.45, FLOOR, 0, NOSE));
    parts.push(box(0.8, 1.0, WIDTH - 0.5, half - 0.75, 2.55, 0, GLASS));
    parts.push(box(0.75, 0.35, WIDTH - 0.4, half - 0.75, 3.55, 0, BODY));
    for (const side of [-1, 1]) parts.push(box(0.08, 0.2, 0.35, half - 0.02, 1.35, side * 0.95, HEADLIGHT));
  }
  if (withPantograph) {
    parts.push(box(1.6, 0.25, 1.2, 1.2, ROOF_LINE + 0.22, 0, PANTOGRAPH));
    parts.push(box(1.7, 0.08, 0.08, 1.2, ROOF_LINE + 1.2, 0, PANTOGRAPH));
    parts.push(box(0.08, 0.08, 1.9, 1.2, ROOF_LINE + 1.45, 0, PANTOGRAPH));
    parts.push(box(0.08, 1.0, 0.08, 1.6, ROOF_LINE + 0.45, 0, PANTOGRAPH));
    parts.push(box(0.08, 1.0, 0.08, 0.8, ROOF_LINE + 0.45, 0, PANTOGRAPH));
  }
  return mergePainted(parts);
}
