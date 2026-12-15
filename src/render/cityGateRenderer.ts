import { BoxGeometry, BufferGeometry, CanvasTexture, DoubleSide, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, type Scene } from "three";
import { mergePainted, paintGeometry } from "./geometryKit";
import { crossSectionOf, EAST, tileCentre, type RoadTile } from "../sim/roads/roadTypes";

const STONE = 0xdcd2bd;
const STONE_SHADE = 0xb8ad97;
const BRONZE = 0x6e5a3a;
const LANTERN_GLASS = 0xffd98a;
const FLAG_COLOURS = [0x1f8a70, 0xf3f1ea, 0xd9a521];
const PILLAR_WIDTH = 1.6;
const PILLAR_HEIGHT = 10;
const BEAM_BOTTOM = 8;
const BEAM_TOP = 9.9;
const BEAM_DEPTH = 1.2;
const ARCH_LOWEST = 7.2;
const PILLAR_CLEARANCE_METRES = 1.5;

export interface GatePillar {
  x: number;
  z: number;
}

function runsEastWest(tile: RoadTile): boolean {
  return (tile.connections & EAST) !== 0;
}

export function cityGateHalfSpan(tile: RoadTile): number {
  return crossSectionOf(tile).corridorHalf + PILLAR_CLEARANCE_METRES + PILLAR_WIDTH / 2;
}

export function cityGatePillars(tile: RoadTile): GatePillar[] {
  const halfSpan = cityGateHalfSpan(tile);
  const centreX = tileCentre(tile.x);
  const centreZ = tileCentre(tile.z);
  if (runsEastWest(tile)) return [{ x: centreX, z: centreZ - halfSpan }, { x: centreX, z: centreZ + halfSpan }];
  return [{ x: centreX - halfSpan, z: centreZ }, { x: centreX + halfSpan, z: centreZ }];
}

function box(width: number, height: number, depth: number, x: number, y: number, z: number, colour: number): BufferGeometry {
  const geometry = new BoxGeometry(width, height, depth);
  geometry.translate(x, y, z);
  return paintGeometry(geometry, colour);
}

function buildStructure(halfSpan: number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const x = side * halfSpan;
    parts.push(box(PILLAR_WIDTH + 0.6, 1.2, PILLAR_WIDTH + 0.6, x, 0.6, 0, STONE_SHADE));
    parts.push(box(PILLAR_WIDTH, PILLAR_HEIGHT - 1.2, PILLAR_WIDTH, x, 1.2 + (PILLAR_HEIGHT - 1.2) / 2, 0, STONE));
    parts.push(box(PILLAR_WIDTH + 0.4, 0.5, PILLAR_WIDTH + 0.4, x, PILLAR_HEIGHT + 0.25, 0, STONE_SHADE));
    for (const face of [-1, 1]) {
      parts.push(box(0.12, 0.9, 0.12, x, 4.2, face * (PILLAR_WIDTH / 2 + 0.25), BRONZE));
      parts.push(box(0.4, 0.6, 0.4, x, 3.6, face * (PILLAR_WIDTH / 2 + 0.3), LANTERN_GLASS));
    }
  }
  const beamWidth = halfSpan * 2;
  parts.push(box(beamWidth, BEAM_TOP - BEAM_BOTTOM, BEAM_DEPTH, 0, (BEAM_TOP + BEAM_BOTTOM) / 2, 0, STONE));
  parts.push(box(beamWidth + PILLAR_WIDTH + 0.6, 0.35, BEAM_DEPTH + 0.4, 0, BEAM_TOP + 0.17, 0, STONE_SHADE));
  const archSegments = 16;
  const innerHalf = halfSpan - PILLAR_WIDTH / 2;
  for (let index = 0; index < archSegments; index++) {
    const t0 = index / archSegments;
    const t1 = (index + 1) / archSegments;
    const x0 = -innerHalf + t0 * innerHalf * 2;
    const x1 = -innerHalf + t1 * innerHalf * 2;
    const middle = (x0 + x1) / 2;
    const curve = 1 - Math.pow(middle / innerHalf, 2);
    const bottom = BEAM_BOTTOM - (BEAM_BOTTOM - ARCH_LOWEST) * (1 - curve);
    const height = BEAM_BOTTOM - bottom;
    if (height > 0.05) parts.push(box(x1 - x0 + 0.02, height, BEAM_DEPTH * 0.8, middle, bottom + height / 2, 0, STONE_SHADE));
  }
  for (const side of [-1, 1]) {
    const x = side * (innerHalf - 1.2);
    parts.push(box(0.06, 0.7, 0.06, x, BEAM_BOTTOM - 0.35, 0, BRONZE));
    parts.push(box(0.5, 0.75, 0.5, x, BEAM_BOTTOM - 1.05, 0, LANTERN_GLASS));
    parts.push(box(0.62, 0.12, 0.62, x, BEAM_BOTTOM - 0.62, 0, BRONZE));
  }
  [-halfSpan, 0, halfSpan].forEach((x, index) => {
    parts.push(box(0.12, 4, 0.12, x, BEAM_TOP + 0.35 + 2, 0, 0xc9ccd0));
    parts.push(box(0.04, 1.1, 1.9, x, BEAM_TOP + 0.35 + 3.35, 1.0, FLAG_COLOURS[index % FLAG_COLOURS.length]));
  });
  return mergePainted(parts);
}

function nameTexture(name: string): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 128;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#1c2f4a";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = "#d9b45a";
  context.lineWidth = 6;
  context.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);
  context.fillStyle = "#e9c86a";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = "600 26px Georgia, 'Times New Roman', serif";
  context.fillText("WELCOME TO", canvas.width / 2, 34);
  let size = 64;
  context.font = `bold ${size}px Georgia, 'Times New Roman', serif`;
  while (context.measureText(name).width > canvas.width - 60 && size > 24) {
    size -= 4;
    context.font = `bold ${size}px Georgia, 'Times New Roman', serif`;
  }
  context.fillText(name, canvas.width / 2, 84);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export class CityGateRenderer {
  private readonly root = new Group();
  private readonly material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.05 });
  private signature = "";

  constructor(scene: Scene) {
    scene.add(this.root);
  }

  update(gateTile: RoadTile | null, cityName: string): void {
    const signature = gateTile ? `${gateTile.x},${gateTile.z},${gateTile.connections},${cityGateHalfSpan(gateTile)},${cityName}` : "";
    if (signature === this.signature) return;
    this.signature = signature;
    this.clear();
    if (!gateTile) return;
    const halfSpan = cityGateHalfSpan(gateTile);
    const structure = new Mesh(buildStructure(halfSpan), this.material);
    structure.castShadow = true;
    structure.receiveShadow = true;
    const plateWidth = Math.min(halfSpan * 2 - PILLAR_WIDTH - 0.8, 15);
    const plateMaterial = new MeshStandardMaterial({ map: nameTexture(cityName), roughness: 0.5, side: DoubleSide });
    const group = new Group();
    group.add(structure);
    for (const face of [-1, 1]) {
      const plate = new PlaneGeometry(plateWidth, plateWidth / 8);
      if (face < 0) plate.rotateY(Math.PI);
      plate.translate(0, (BEAM_TOP + BEAM_BOTTOM) / 2, face * (BEAM_DEPTH / 2 + 0.02));
      group.add(new Mesh(plate, plateMaterial));
    }
    if (runsEastWest(gateTile)) group.rotation.y = Math.PI / 2;
    group.position.set(tileCentre(gateTile.x), 0, tileCentre(gateTile.z));
    this.root.add(group);
  }

  private clear(): void {
    for (const child of [...this.root.children]) {
      this.root.remove(child);
      child.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        object.geometry.dispose();
        if (object.material !== this.material) {
          const material = object.material as MeshStandardMaterial;
          material.map?.dispose();
          material.dispose();
        }
      });
    }
  }
}
