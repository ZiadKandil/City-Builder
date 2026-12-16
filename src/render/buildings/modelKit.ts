import { BoxGeometry, BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, IcosahedronGeometry, SphereGeometry, type Color } from "three";
import { mergePainted, paintGeometry } from "../geometryKit";
import { FRONT_SETBACK_METRES, SIDE_SETBACK_METRES } from "../../sim/buildings/buildingTypes";
import { METRES_PER_TILE } from "../../sim/units";

export type FacadeSide = "front" | "back" | "left" | "right";

export interface BodyBox {
  bottom: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  top: number;
}

export interface SignSpec {
  text: string;
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  rotationY: number;
  background: string;
  foreground: string;
  style?: "plain" | "serif" | "neon";
}

export interface BuildingModel {
  geometry: BufferGeometry;
  signs: SignSpec[];
  bodies: BodyBox[];
  heightMetres: number;
}

export const PALETTE = {
  lawn: 0x6f9a4c,
  lawnDark: 0x5e8a40,
  paving: 0xc9c3b6,
  pavingDark: 0xaaa497,
  asphalt: 0x4b4d50,
  concrete: 0xbdb9b0,
  concreteDark: 0x8e8b84,
  glass: 0x5b7a92,
  glassDark: 0x3d5468,
  glassLight: 0x8fb2c8,
  window: 0x34495c,
  frame: 0xe9e6df,
  roof: 0x6b6d70,
  roofDark: 0x55575a,
  metal: 0x9aa1a6,
  white: 0xf1efe9,
  hedge: 0x3f6b33,
  trunk: 0x6a4a2e,
  foliage: 0x4f8a3a,
  foliageLight: 0x6aa047,
  foliageDark: 0x3c6e2e,
  water: 0x4f8fb3,
  door: 0x3b3027,
  brick: 0x9b5a43,
  sand: 0xd8c7a2,
  stone: 0xd9d0bd,
  stoneShade: 0xb9ae98,
} as const;

export const HOME_GLAZING = [PALETTE.glass, 0x4f7a7a, 0x6d7f95, 0x3f5f80] as const;
export const RESIDENTIAL_TOWER_GLAZING = [0x6f8ea6, 0x7c8f86, 0x8a9db0, 0x5f7488] as const;
export const OFFICE_TOWER_GLAZING = [0x3f6f95, 0x2f5a73, 0x4d6a86, 0x35607f] as const;
export const WINDOW_COLOURS: number[] = [PALETTE.window, PALETTE.glass, PALETTE.glassLight, PALETTE.glassDark];
export const FACADE_GLAZING_COLOURS: number[] = [...HOME_GLAZING, ...RESIDENTIAL_TOWER_GLAZING, ...OFFICE_TOWER_GLAZING].filter((colour, index, all) => all.indexOf(colour) === index && !WINDOW_COLOURS.includes(colour));

export class ModelKit {
  readonly parts: BufferGeometry[] = [];
  readonly signs: SignSpec[] = [];
  readonly bodies: BodyBox[] = [];
  readonly lotWidth: number;
  readonly lotDepth: number;
  private highest = 0;

  constructor(widthTiles: number, depthTiles: number) {
    this.lotWidth = widthTiles * METRES_PER_TILE;
    this.lotDepth = depthTiles * METRES_PER_TILE;
  }

  get halfWidth(): number {
    return this.lotWidth / 2;
  }

  get halfDepth(): number {
    return this.lotDepth / 2;
  }

  get solid(): { minX: number; maxX: number; minZ: number; maxZ: number } {
    return { minX: -this.halfWidth + SIDE_SETBACK_METRES, maxX: this.halfWidth - SIDE_SETBACK_METRES, minZ: -this.halfDepth + SIDE_SETBACK_METRES, maxZ: this.halfDepth - FRONT_SETBACK_METRES };
  }

  private track(top: number): void {
    this.highest = Math.max(this.highest, top);
  }

  add(geometry: BufferGeometry, colour: number | Color): void {
    this.parts.push(paintGeometry(geometry, colour));
  }

  box(cx: number, cz: number, width: number, depth: number, bottom: number, height: number, colour: number | Color): void {
    const geometry = new BoxGeometry(width, height, depth);
    geometry.translate(cx, bottom + height / 2, cz);
    this.add(geometry, colour);
    this.track(bottom + height);
  }

  body(minX: number, maxX: number, minZ: number, maxZ: number, bottom: number, top: number, colour: number | Color): BodyBox {
    this.box((minX + maxX) / 2, (minZ + maxZ) / 2, maxX - minX, maxZ - minZ, bottom, top - bottom, colour);
    const box = { bottom, minX, maxX, minZ, maxZ, top };
    this.bodies.push(box);
    return box;
  }

  tiltedBox(cx: number, cz: number, width: number, depth: number, y: number, thickness: number, tiltRadians: number, colour: number | Color): void {
    const geometry = new BoxGeometry(width, thickness, depth);
    geometry.rotateX(tiltRadians);
    geometry.translate(cx, y, cz);
    this.add(geometry, colour);
    this.track(y + depth / 2);
  }

  tiltedBlade(cx: number, cy: number, cz: number, angleRadians: number, length: number, colour: number | Color): void {
    const geometry = new BoxGeometry(0.9, length, 0.3);
    geometry.rotateZ(-angleRadians);
    geometry.translate(cx, cy, cz);
    this.add(geometry, colour);
    this.track(cy + length / 2);
  }

  cylinder(cx: number, cz: number, radiusTop: number, radiusBottom: number, bottom: number, height: number, colour: number | Color, segments = 12): void {
    const geometry = new CylinderGeometry(radiusTop, radiusBottom, height, segments);
    geometry.translate(cx, bottom + height / 2, cz);
    this.add(geometry, colour);
    this.track(bottom + height);
  }

  cone(cx: number, cz: number, radius: number, bottom: number, height: number, colour: number | Color, segments = 12): void {
    const geometry = new ConeGeometry(radius, height, segments);
    geometry.translate(cx, bottom + height / 2, cz);
    this.add(geometry, colour);
    this.track(bottom + height);
  }

  dome(cx: number, cz: number, radius: number, bottom: number, colour: number | Color, heightScale = 1): void {
    const geometry = new SphereGeometry(radius, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    geometry.scale(1, heightScale, 1);
    geometry.translate(cx, bottom, cz);
    this.add(geometry, colour);
    this.track(bottom + radius * heightScale);
  }

  vault(cx: number, cz: number, length: number, depth: number, bottom: number, height: number, colour: number | Color): void {
    const geometry = new CylinderGeometry(1, 1, length, 18, 1, false, 0, Math.PI);
    geometry.rotateZ(Math.PI / 2);
    geometry.scale(1, height, depth / 2);
    geometry.translate(cx, bottom, cz);
    this.add(geometry, colour);
    this.track(bottom + height);
  }

  gable(cx: number, cz: number, width: number, depth: number, bottom: number, height: number, colour: number | Color, ridgeAlongX = true): void {
    const halfW = width / 2;
    const halfD = depth / 2;
    const ridge = ridgeAlongX
      ? [[-halfW, height, 0], [halfW, height, 0]]
      : [[0, height, -halfD], [0, height, halfD]];
    const corners = [[-halfW, 0, -halfD], [halfW, 0, -halfD], [halfW, 0, halfD], [-halfW, 0, halfD]];
    const [r0, r1] = ridge;
    const triangles = ridgeAlongX
      ? [corners[3], corners[2], r1, corners[3], r1, r0, corners[1], corners[0], r0, corners[1], r0, r1, corners[0], corners[3], r0, corners[2], corners[1], r1]
      : [corners[0], corners[3], r1, corners[0], r1, r0, corners[2], corners[1], r0, corners[2], r0, r1, corners[1], corners[0], r0, corners[3], corners[2], r1];
    const positions = new Float32Array(triangles.length * 3);
    triangles.forEach((point, index) => {
      positions[index * 3] = point[0] + cx;
      positions[index * 3 + 1] = point[1] + bottom;
      positions[index * 3 + 2] = point[2] + cz;
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    this.add(geometry, colour);
    this.track(bottom + height);
  }

  lot(groundColour: number = PALETTE.lawn): void {
    this.box(0, 0, this.lotWidth - 0.2, this.lotDepth - 0.2, 0, 0.04, groundColour);
  }

  paving(minX: number, maxX: number, minZ: number, maxZ: number, colour: number = PALETTE.paving): void {
    this.box((minX + maxX) / 2, (minZ + maxZ) / 2, maxX - minX, maxZ - minZ, 0.04, 0.04, colour);
  }

  entrancePath(centreX: number, width: number, fromZ: number, colour: number = PALETTE.paving): void {
    this.paving(centreX - width / 2, centreX + width / 2, fromZ, this.halfDepth - 0.1, colour);
  }

  facadeWindows(body: BodyBox, side: FacadeSide, options: { fromY: number; floors: number; floorHeight?: number; spacing?: number; windowWidth?: number; windowHeight?: number; colour?: number; margin?: number; skip?: (column: number, floor: number) => boolean }): void {
    const floorHeight = options.floorHeight ?? 3;
    const windowWidth = options.windowWidth ?? 1.4;
    const windowHeight = options.windowHeight ?? 1.6;
    const spacing = options.spacing ?? 3.2;
    const margin = options.margin ?? 1.2;
    const colour = options.colour ?? PALETTE.window;
    const alongX = side === "front" || side === "back";
    const start = alongX ? body.minX : body.minZ;
    const end = alongX ? body.maxX : body.maxZ;
    const usable = end - start - margin * 2;
    const columns = Math.max(1, Math.floor(usable / spacing) + 1);
    const step = columns > 1 ? usable / (columns - 1) : 0;
    const offset = 0.06;
    for (let floor = 0; floor < options.floors; floor++) {
      const centreY = options.fromY + floor * floorHeight + floorHeight * 0.55;
      if (centreY + windowHeight / 2 > body.top - 0.2) break;
      for (let column = 0; column < columns; column++) {
        if (options.skip?.(column, floor)) continue;
        const along = columns > 1 ? start + margin + column * step : (start + end) / 2;
        if (side === "front") this.box(along, body.maxZ + offset / 2, windowWidth, offset, centreY - windowHeight / 2, windowHeight, colour);
        else if (side === "back") this.box(along, body.minZ - offset / 2, windowWidth, offset, centreY - windowHeight / 2, windowHeight, colour);
        else if (side === "right") this.box(body.maxX + offset / 2, along, offset, windowWidth, centreY - windowHeight / 2, windowHeight, colour);
        else this.box(body.minX - offset / 2, along, offset, windowWidth, centreY - windowHeight / 2, windowHeight, colour);
      }
    }
  }

  allWindows(body: BodyBox, options: Parameters<ModelKit["facadeWindows"]>[2]): void {
    for (const side of ["front", "back", "left", "right"] as FacadeSide[]) this.facadeWindows(body, side, options);
  }

  floorBands(body: BodyBox, fromY: number, floors: number, colour: number, floorHeight = 3): void {
    for (let floor = 1; floor < floors; floor++) {
      const y = fromY + floor * floorHeight - 0.15;
      this.box((body.minX + body.maxX) / 2, (body.minZ + body.maxZ) / 2, body.maxX - body.minX + 0.16, body.maxZ - body.minZ + 0.16, y, 0.22, colour);
    }
  }

  parapet(body: BodyBox, height: number, colour: number, thickness = 0.3): void {
    const width = body.maxX - body.minX;
    const depth = body.maxZ - body.minZ;
    const centreX = (body.minX + body.maxX) / 2;
    const centreZ = (body.minZ + body.maxZ) / 2;
    this.box(centreX, body.minZ + thickness / 2, width, thickness, body.top, height, colour);
    this.box(centreX, body.maxZ - thickness / 2, width, thickness, body.top, height, colour);
    this.box(body.minX + thickness / 2, centreZ, thickness, depth, body.top, height, colour);
    this.box(body.maxX - thickness / 2, centreZ, thickness, depth, body.top, height, colour);
  }

  rooftopUnits(body: BodyBox, count: number, seed: number): void {
    const width = body.maxX - body.minX;
    const depth = body.maxZ - body.minZ;
    for (let index = 0; index < count; index++) {
      const fx = ((Math.sin(seed * 12.9898 + index * 78.233) * 43758.5453) % 1 + 1) % 1;
      const fz = ((Math.sin(seed * 39.3468 + index * 11.135) * 24634.6345) % 1 + 1) % 1;
      const x = body.minX + 1.5 + fx * Math.max(0.1, width - 3);
      const z = body.minZ + 1.5 + fz * Math.max(0.1, depth - 3);
      this.box(x, z, 1.6, 1.2, body.top, 1, PALETTE.metal);
      this.box(x, z, 0.9, 0.9, body.top + 1, 0.12, PALETTE.roofDark);
    }
  }

  door(x: number, z: number, width = 1.8, height = 2.4, colour: number = PALETTE.door, side: FacadeSide = "front"): void {
    if (side === "front") this.box(x, z + 0.05, width, 0.12, 0, height, colour);
    else if (side === "right") this.box(x + 0.05, z, 0.12, width, 0, height, colour);
    else if (side === "left") this.box(x - 0.05, z, 0.12, width, 0, height, colour);
    else this.box(x, z - 0.05, width, 0.12, 0, height, colour);
  }

  canopy(x: number, z: number, width: number, depth: number, y: number, colour: number): void {
    this.box(x, z + depth / 2, width, depth, y, 0.25, colour);
  }

  awning(x: number, frontZ: number, width: number, y: number, colours: number[], depth = 1.6): void {
    const stripes = Math.max(colours.length, Math.round(width / 0.9));
    const stripeWidth = width / stripes;
    for (let index = 0; index < stripes; index++) {
      const stripeX = x - width / 2 + stripeWidth * (index + 0.5);
      this.tiltedBox(stripeX, frontZ + depth / 2, stripeWidth + 0.01, depth, y, 0.08, 0.35, colours[index % colours.length]);
    }
  }

  tree(x: number, z: number, scale = 1, colour: number = PALETTE.foliage): void {
    this.cylinder(x, z, 0.16 * scale, 0.22 * scale, 0, 2.2 * scale, PALETTE.trunk, 6);
    const crown = new IcosahedronGeometry(1.8 * scale, 0);
    crown.translate(x, 3.6 * scale, z);
    this.add(crown, colour);
    const top = new IcosahedronGeometry(1.2 * scale, 0);
    top.translate(x + 0.4 * scale, 4.7 * scale, z - 0.2 * scale);
    this.add(top, colour === PALETTE.foliage ? PALETTE.foliageLight : colour);
    this.track(6 * scale);
  }

  hedge(minX: number, maxX: number, minZ: number, maxZ: number, height = 0.9): void {
    this.box((minX + maxX) / 2, (minZ + maxZ) / 2, maxX - minX, maxZ - minZ, 0.04, height, PALETTE.hedge);
  }

  bench(x: number, z: number, alongX = true): void {
    const width = alongX ? 1.8 : 0.5;
    const depth = alongX ? 0.5 : 1.8;
    this.box(x, z, width, depth, 0.42, 0.06, 0x8a6a46);
    this.box(x, z, alongX ? 1.6 : 0.4, alongX ? 0.4 : 1.6, 0, 0.42, 0x4c4f53);
  }

  lamp(x: number, z: number, height = 4.5): void {
    this.cylinder(x, z, 0.07, 0.09, 0, height, 0x3d4247, 6);
    this.box(x, z, 0.35, 0.35, height, 0.3, 0xfff1c9);
  }

  person(x: number, z: number, shirt: number): void {
    this.box(x, z, 0.4, 0.28, 0, 0.85, 0x2f3540);
    this.box(x, z, 0.46, 0.3, 0.85, 0.6, shirt);
    this.box(x, z, 0.24, 0.24, 1.45, 0.25, 0xd9a882);
  }

  sign(spec: Omit<SignSpec, "rotationY"> & { rotationY?: number }): void {
    this.signs.push({ rotationY: 0, ...spec });
  }

  finish(): BuildingModel {
    const geometry = mergePainted(this.parts);
    for (const part of this.parts) part.dispose();
    return { geometry, signs: this.signs, bodies: this.bodies, heightMetres: this.highest };
  }
}
