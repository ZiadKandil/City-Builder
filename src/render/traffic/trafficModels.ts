import { BoxGeometry, BufferAttribute, CylinderGeometry, SphereGeometry, type BufferGeometry } from "three";
import { mergePainted, paintGeometry } from "../geometryKit";
import { VEHICLE_DIMENSIONS } from "../../sim/units";
import type { VehicleKind } from "../../sim/traffic/vehicles";

export const LAMP_ROLE = { brake: 0, leftIndicator: 1, rightIndicator: 2, headlight: 3, beaconRed: 4, beaconBlue: 5, signalRed: 0, signalAmber: 1, signalGreen: 2, walkRed: 3, walkGreen: 4 } as const;

const PAINT = 0xffffff;
const GLASS = 0x26303a;
const TYRE = 0x1c1d20;
const TRIM = 0x3a3d42;
const CARGO = 0xe9e6df;

interface VehicleShape {
  bodyBottom: number;
  bodyTop: number;
  cabinTop: number;
  cabinStart: number;
  cabinEnd: number;
  cabinInset: number;
  wheelRadius: number;
}

const SHAPES: Record<VehicleKind, VehicleShape> = {
  sedan: { bodyBottom: 0.3, bodyTop: 0.95, cabinTop: 1.42, cabinStart: -0.32, cabinEnd: 0.2, cabinInset: 0.1, wheelRadius: 0.32 },
  suv: { bodyBottom: 0.38, bodyTop: 1.12, cabinTop: 1.78, cabinStart: -0.42, cabinEnd: 0.22, cabinInset: 0.08, wheelRadius: 0.38 },
  van: { bodyBottom: 0.34, bodyTop: 1.2, cabinTop: 2.15, cabinStart: -0.48, cabinEnd: 0.3, cabinInset: 0.04, wheelRadius: 0.36 },
  truck: { bodyBottom: 0.55, bodyTop: 1.5, cabinTop: 2.9, cabinStart: 0.22, cabinEnd: 0.5, cabinInset: 0.05, wheelRadius: 0.5 },
  bus: { bodyBottom: 0.4, bodyTop: 1.25, cabinTop: 3.0, cabinStart: -0.5, cabinEnd: 0.5, cabinInset: 0.02, wheelRadius: 0.5 },
  "school-bus": { bodyBottom: 0.45, bodyTop: 1.3, cabinTop: 2.9, cabinStart: -0.5, cabinEnd: 0.38, cabinInset: 0.02, wheelRadius: 0.5 },
  ambulance: { bodyBottom: 0.4, bodyTop: 1.2, cabinTop: 2.7, cabinStart: -0.5, cabinEnd: 0.5, cabinInset: 0.02, wheelRadius: 0.4 },
  "fire-truck": { bodyBottom: 0.5, bodyTop: 1.4, cabinTop: 2.95, cabinStart: -0.5, cabinEnd: 0.5, cabinInset: 0.02, wheelRadius: 0.5 },
  "police-car": { bodyBottom: 0.3, bodyTop: 0.95, cabinTop: 1.45, cabinStart: -0.32, cabinEnd: 0.2, cabinInset: 0.1, wheelRadius: 0.33 },
};

export const FIXED_LIVERY_KINDS: readonly VehicleKind[] = ["bus", "school-bus", "ambulance", "fire-truck", "police-car"];
const FIRE_RED = 0xc8231c;
const FIRE_CHROME = 0xd9dcdf;
const LADDER_GREY = 0xb5b9bd;
const POLICE_BLUE = 0x1d3a6e;
const POLICE_WHITE = 0xf4f5f6;
const BUS_LIVERY = 0x2f6db5;
const SCHOOL_BUS_YELLOW = 0xf2b134;
const AMBULANCE_WHITE = 0xf6f6f3;
const AMBULANCE_STRIPE = 0xd8342c;
const AMBULANCE_BEACON = 0x3c7df0;
const BUS_ROOF = 0xf4f4f2;

function box(width: number, height: number, depth: number, x: number, y: number, z: number, colour: number): BufferGeometry {
  const geometry = new BoxGeometry(width, height, depth);
  geometry.translate(x, y, z);
  return paintGeometry(geometry, colour);
}

function wheels(length: number, width: number, radius: number): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  const axle = length / 2 - Math.max(0.75, length * 0.17);
  for (const along of [axle, -axle]) {
    for (const side of [1, -1]) {
      const wheel = new CylinderGeometry(radius, radius, 0.26, 10);
      wheel.rotateX(Math.PI / 2);
      wheel.translate(along, radius, side * (width / 2 - 0.12));
      parts.push(paintGeometry(wheel, TYRE));
    }
  }
  return parts;
}

export function buildVehicleBodyGeometry(kind: VehicleKind): BufferGeometry {
  const { length, width } = VEHICLE_DIMENSIONS[kind];
  const shape = SHAPES[kind];
  const parts: BufferGeometry[] = [];
  const bodyHeight = shape.bodyTop - shape.bodyBottom;
  if (kind === "bus") {
    parts.push(box(length, shape.cabinTop - shape.bodyBottom, width, 0, (shape.bodyBottom + shape.cabinTop) / 2, 0, BUS_LIVERY));
    parts.push(box(length - 1.6, 0.95, width + 0.02, -0.4, shape.bodyTop + 0.75, 0, GLASS));
    parts.push(box(0.06, 1.2, width - 0.3, length / 2 + 0.005, shape.bodyTop + 0.7, 0, GLASS));
    parts.push(box(length - 0.6, 0.22, width - 0.5, 0, shape.cabinTop + 0.1, 0, BUS_ROOF));
    parts.push(box(length - 0.2, 0.2, width - 0.4, 0, shape.bodyBottom - 0.05, 0, TRIM));
  } else if (kind === "school-bus") {
    const bodyLength = length * (shape.cabinEnd - shape.cabinStart);
    const bodyCentre = length * (shape.cabinStart + shape.cabinEnd) / 2;
    parts.push(box(bodyLength, shape.cabinTop - shape.bodyBottom, width, bodyCentre, (shape.bodyBottom + shape.cabinTop) / 2, 0, SCHOOL_BUS_YELLOW));
    const bonnetLength = length / 2 - (bodyCentre + bodyLength / 2);
    parts.push(box(bonnetLength, shape.bodyTop + 0.3 - shape.bodyBottom, width - 0.2, length / 2 - bonnetLength / 2, (shape.bodyBottom + shape.bodyTop + 0.3) / 2, 0, SCHOOL_BUS_YELLOW));
    parts.push(box(bodyLength - 1.2, 0.8, width + 0.02, bodyCentre - 0.3, shape.bodyTop + 0.75, 0, GLASS));
    parts.push(box(0.06, 1, width - 0.3, bodyCentre + bodyLength / 2 + 0.005, shape.bodyTop + 0.7, 0, GLASS));
    parts.push(box(bodyLength - 0.2, 0.12, width + 0.03, bodyCentre, shape.bodyTop - 0.05, 0, TRIM));
    parts.push(box(length - 0.2, 0.2, width - 0.4, 0, shape.bodyBottom - 0.05, 0, TRIM));
  } else if (kind === "ambulance") {
    const cabLength = 1.6;
    parts.push(box(length - cabLength, shape.cabinTop - shape.bodyBottom, width, -cabLength / 2, (shape.bodyBottom + shape.cabinTop) / 2, 0, AMBULANCE_WHITE));
    parts.push(box(cabLength, shape.bodyTop + 0.95 - shape.bodyBottom, width - 0.1, length / 2 - cabLength / 2, (shape.bodyBottom + shape.bodyTop + 0.95) / 2, 0, AMBULANCE_WHITE));
    parts.push(box(0.5, 0.7, width - 0.2, length / 2 - cabLength + 0.6, shape.bodyTop + 0.4, 0, GLASS));
    parts.push(box(length - cabLength, 0.32, width + 0.03, -cabLength / 2, shape.bodyTop - 0.1, 0, AMBULANCE_STRIPE));
    parts.push(box(1.2, 1.2, 0.04, -cabLength / 2, shape.bodyTop + 0.85, width / 2 + 0.01, AMBULANCE_STRIPE));
    parts.push(box(1.2, 1.2, 0.04, -cabLength / 2, shape.bodyTop + 0.85, -width / 2 - 0.01, AMBULANCE_STRIPE));
    parts.push(box(0.35, 0.22, width - 0.4, length / 2 - cabLength - 0.3, shape.cabinTop + 0.11, 0, AMBULANCE_BEACON));
    parts.push(box(length - 0.2, 0.2, width - 0.4, 0, shape.bodyBottom - 0.05, 0, TRIM));
  } else if (kind === "fire-truck") {
    const cabLength = 2.2;
    parts.push(box(cabLength, shape.cabinTop - shape.bodyBottom, width, length / 2 - cabLength / 2, (shape.bodyBottom + shape.cabinTop) / 2, 0, FIRE_RED));
    parts.push(box(0.06, 0.8, width - 0.3, length / 2 + 0.005, shape.cabinTop - 0.6, 0, GLASS));
    parts.push(box(0.9, 0.7, width + 0.02, length / 2 - 0.8, shape.cabinTop - 0.6, 0, GLASS));
    const bodyLength = length - cabLength - 0.15;
    parts.push(box(bodyLength, shape.cabinTop - 0.1 - shape.bodyBottom, width, -length / 2 + bodyLength / 2, (shape.bodyBottom + shape.cabinTop - 0.1) / 2, 0, FIRE_RED));
    for (const door of [-0.35, 0, 0.35]) {
      for (const side of [1, -1]) parts.push(box(bodyLength * 0.28, 1.1, 0.04, -length / 2 + bodyLength / 2 + door * bodyLength, shape.bodyTop + 0.35, side * (width / 2 + 0.01), FIRE_CHROME));
    }
    parts.push(box(bodyLength + 0.6, 0.12, 0.5, -length / 2 + bodyLength / 2 + 0.3, shape.cabinTop + 0.15, 0.45, LADDER_GREY));
    parts.push(box(bodyLength + 0.6, 0.12, 0.5, -length / 2 + bodyLength / 2 + 0.3, shape.cabinTop + 0.15, -0.45, LADDER_GREY));
    parts.push(box(length - 0.2, 0.12, width + 0.04, 0, shape.bodyBottom + 0.25, 0, FIRE_CHROME));
    parts.push(box(length - 0.2, 0.25, width - 0.4, 0, shape.bodyBottom - 0.05, 0, TRIM));
  } else if (kind === "police-car") {
    parts.push(box(length, bodyHeight, width, 0, (shape.bodyBottom + shape.bodyTop) / 2, 0, POLICE_WHITE));
    parts.push(box(length * 0.5, bodyHeight * 0.55, width + 0.02, -length * 0.02, (shape.bodyBottom + shape.bodyTop) / 2, 0, POLICE_BLUE));
    const cabinLength = length * (shape.cabinEnd - shape.cabinStart);
    const cabinCentre = length * (shape.cabinStart + shape.cabinEnd) / 2;
    const cabinWidth = width - shape.cabinInset * 2;
    const glassHeight = shape.cabinTop - shape.bodyTop - 0.08;
    parts.push(box(cabinLength, glassHeight, cabinWidth, cabinCentre, shape.bodyTop + glassHeight / 2, 0, GLASS));
    parts.push(box(cabinLength - 0.1, 0.08, cabinWidth - 0.04, cabinCentre, shape.cabinTop - 0.04, 0, POLICE_WHITE));
    parts.push(box(0.12, 0.16, width - 0.3, length / 2 - 0.02, shape.bodyBottom + 0.12, 0, TRIM));
    parts.push(box(0.12, 0.16, width - 0.3, -length / 2 + 0.02, shape.bodyBottom + 0.12, 0, TRIM));
  } else if (kind === "truck") {
    const cabLength = length * (shape.cabinEnd - shape.cabinStart) + 0.4;
    const cabCentre = length / 2 - cabLength / 2;
    parts.push(box(cabLength, shape.cabinTop - shape.bodyBottom, width, cabCentre, (shape.bodyBottom + shape.cabinTop) / 2, 0, PAINT));
    parts.push(box(0.06, 0.8, width - 0.3, length / 2 + 0.005, shape.cabinTop - 0.65, 0, GLASS));
    const cargoLength = length - cabLength - 0.2;
    parts.push(box(cargoLength, shape.cabinTop + 0.35 - shape.bodyBottom, width, -length / 2 + cargoLength / 2, (shape.bodyBottom + shape.cabinTop + 0.35) / 2, 0, CARGO));
    parts.push(box(length - 0.2, 0.25, width - 0.4, 0, shape.bodyBottom - 0.05, 0, TRIM));
  } else {
    parts.push(box(length, bodyHeight, width, 0, (shape.bodyBottom + shape.bodyTop) / 2, 0, PAINT));
    const cabinLength = length * (shape.cabinEnd - shape.cabinStart);
    const cabinCentre = length * (shape.cabinStart + shape.cabinEnd) / 2;
    const cabinWidth = width - shape.cabinInset * 2;
    const glassHeight = shape.cabinTop - shape.bodyTop - 0.08;
    parts.push(box(cabinLength, glassHeight, cabinWidth, cabinCentre, shape.bodyTop + glassHeight / 2, 0, GLASS));
    parts.push(box(cabinLength - 0.1, 0.08, cabinWidth - 0.04, cabinCentre, shape.cabinTop - 0.04, 0, PAINT));
    parts.push(box(0.12, 0.16, width - 0.3, length / 2 - 0.02, shape.bodyBottom + 0.12, 0, TRIM));
    parts.push(box(0.12, 0.16, width - 0.3, -length / 2 + 0.02, shape.bodyBottom + 0.12, 0, TRIM));
  }
  parts.push(...wheels(length, width, shape.wheelRadius));
  return mergePainted(parts);
}

function lampBox(width: number, height: number, depth: number, x: number, y: number, z: number, role: number): BufferGeometry {
  const geometry = new BoxGeometry(width, height, depth).toNonIndexed();
  geometry.translate(x, y, z);
  const count = geometry.getAttribute("position").count;
  geometry.setAttribute("lampRole", new BufferAttribute(new Float32Array(count).fill(role), 1));
  geometry.deleteAttribute("uv");
  return geometry;
}

function mergeLamps(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergePainted(parts.map((part) => {
    const role = part.getAttribute("lampRole");
    const painted = paintGeometry(part, 0xffffff);
    painted.setAttribute("lampRole", role);
    return painted;
  }));
  return merged;
}

export function buildVehicleLampGeometry(kind: VehicleKind): BufferGeometry {
  const { length, width } = VEHICLE_DIMENSIONS[kind];
  const shape = SHAPES[kind];
  const lampHeight = kind === "truck" || kind === "school-bus" ? shape.bodyBottom + 0.2 : shape.bodyTop - 0.18;
  const rear = -length / 2 - 0.02;
  const front = length / 2 + 0.02;
  const sideInset = width / 2 - 0.22;
  const parts: BufferGeometry[] = [];
  for (const side of [1, -1]) {
    parts.push(lampBox(0.06, 0.16, 0.34, rear, lampHeight, side * (sideInset - 0.1), LAMP_ROLE.brake));
    const indicatorRole = side > 0 ? LAMP_ROLE.rightIndicator : LAMP_ROLE.leftIndicator;
    parts.push(lampBox(0.06, 0.12, 0.14, rear, lampHeight + 0.16, side * (sideInset + 0.08), indicatorRole));
    parts.push(lampBox(0.06, 0.1, 0.14, front, lampHeight + 0.02, side * (sideInset + 0.08), indicatorRole));
    parts.push(lampBox(0.06, 0.14, 0.32, front, lampHeight - 0.02, side * (sideInset - 0.14), LAMP_ROLE.headlight));
  }
  if (kind === "police-car" || kind === "fire-truck") {
    const roofY = kind === "police-car" ? shape.cabinTop + 0.1 : shape.cabinTop + 0.12;
    const centre = kind === "police-car" ? length * (shape.cabinStart + shape.cabinEnd) / 2 : length / 2 - 1.1;
    parts.push(lampBox(0.3, 0.16, width * 0.32, centre, roofY, width * 0.2, kind === "police-car" ? LAMP_ROLE.beaconBlue : LAMP_ROLE.beaconRed));
    parts.push(lampBox(0.3, 0.16, width * 0.32, centre, roofY, -width * 0.2, LAMP_ROLE.beaconRed));
  }
  if (kind === "ambulance" || kind === "school-bus") {
    const roofY = shape.cabinTop + (kind === "ambulance" ? 0.3 : 0.05);
    const roofFront = kind === "ambulance" ? length / 2 - 1.6 - 0.3 : length * shape.cabinEnd - 0.4;
    for (const side of [1, -1]) {
      const role = side > 0 ? LAMP_ROLE.rightIndicator : LAMP_ROLE.leftIndicator;
      parts.push(lampBox(0.3, 0.2, 0.3, roofFront, roofY, side * (width / 2 - 0.35), role));
      parts.push(lampBox(0.3, 0.2, 0.3, -length / 2 + 0.3, roofY, side * (width / 2 - 0.35), role));
    }
  }
  return mergeLamps(parts);
}

export function buildPedestrianGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const torso = new CylinderGeometry(0.17, 0.2, 0.62, 7);
  torso.translate(0, 1.18, 0);
  parts.push(paintGeometry(torso, PAINT));
  for (const side of [1, -1]) {
    const leg = new CylinderGeometry(0.075, 0.07, 0.86, 5);
    leg.translate(0, 0.43, side * 0.1);
    parts.push(paintGeometry(leg, 0x3b4250));
    const arm = new CylinderGeometry(0.05, 0.045, 0.58, 5);
    arm.translate(0, 1.16, side * 0.24);
    parts.push(paintGeometry(arm, PAINT));
  }
  const head = new SphereGeometry(0.13, 8, 6);
  head.translate(0, 1.62, 0);
  parts.push(paintGeometry(head, 0xd9b08c));
  return mergePainted(parts);
}

export function buildSignalPoleGeometry(): BufferGeometry {
  const pole = new CylinderGeometry(0.07, 0.09, 3.4, 8, 1, true);
  pole.translate(0, 1.7, 0);
  const housing = new BoxGeometry(0.34, 1.0, 0.36);
  housing.translate(0.05, 2.95, 0);
  const walkHousing = new BoxGeometry(0.28, 0.6, 0.28);
  walkHousing.translate(0, 2.0, 0.1);
  return mergePainted([paintGeometry(pole, 0x4a4f55), paintGeometry(housing, 0x23262a), paintGeometry(walkHousing, 0x23262a)]);
}

export function buildSignalLampGeometry(): BufferGeometry {
  const parts = [
    lampBox(0.05, 0.22, 0.22, 0.24, 3.25, 0, LAMP_ROLE.signalRed),
    lampBox(0.05, 0.22, 0.22, 0.24, 2.95, 0, LAMP_ROLE.signalAmber),
    lampBox(0.05, 0.22, 0.22, 0.24, 2.65, 0, LAMP_ROLE.signalGreen),
    lampBox(0.18, 0.2, 0.05, 0, 2.14, 0.25, LAMP_ROLE.walkRed),
    lampBox(0.18, 0.2, 0.05, 0, 1.88, 0.25, LAMP_ROLE.walkGreen),
  ];
  return mergeLamps(parts);
}
