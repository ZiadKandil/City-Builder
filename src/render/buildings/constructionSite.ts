import { BoxGeometry, BufferGeometry, ConeGeometry, Group, Mesh, MeshStandardMaterial, Plane, Vector3, type Material } from "three";
import { mergePainted, paintGeometry } from "../geometryKit";
import type { BuildingModel } from "./modelKit";

const FENCE_HEIGHT = 2;
const FENCE_INSET = 0.4;
const GATE_WIDTH = 5;
const FOUNDATION_PHASE = 0.12;
const FINISHING_PHASE = 0.9;
const STOREY = 3;
const SCAFFOLD_OFFSET = 0.9;
const SCAFFOLD_SPACING = 2.4;
const CRANE_YELLOW = 0xe8b81f;
const CRANE_DARK = 0x3b3f45;
const HI_VIS = [0xf28c1d, 0xd8e831];

function box(width: number, height: number, depth: number, x: number, y: number, z: number, colour: number): BufferGeometry {
  const geometry = new BoxGeometry(width, height, depth);
  geometry.translate(x, y + height / 2, z);
  return paintGeometry(geometry, colour);
}

export interface SiteFrame {
  lotWidth: number;
  lotDepth: number;
  usesCrane: boolean;
  seed: number;
}

export class ConstructionSite {
  readonly group = new Group();
  private readonly clipPlane = new Plane(new Vector3(0, -1, 0), 0);
  private readonly buildingMesh: Mesh;
  private readonly groundCover: Mesh;
  private readonly slewing: Group | null = null;
  private readonly workers: Mesh[] = [];
  private scaffold: Mesh | null = null;
  private shownLevel = -1;
  private readonly clippedMaterial: MeshStandardMaterial;

  constructor(private readonly model: BuildingModel, private readonly frame: SiteFrame, private readonly sharedMaterial: Material) {
    this.clippedMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, clippingPlanes: [this.clipPlane], clipShadows: true });
    this.buildingMesh = new Mesh(model.geometry, this.clippedMaterial);
    this.buildingMesh.castShadow = true;
    this.buildingMesh.receiveShadow = true;
    this.group.add(this.buildingMesh);
    const halfWidth = frame.lotWidth / 2;
    const halfDepth = frame.lotDepth / 2;
    this.groundCover = new Mesh(box(frame.lotWidth - 0.3, 0.06, frame.lotDepth - 0.3, 0, 0.02, 0, 0x8a7356), sharedMaterial);
    this.groundCover.receiveShadow = true;
    this.group.add(this.groundCover);
    const staticParts: BufferGeometry[] = [];
    const fenceColour = 0xe9edf0;
    const fenceStripe = 0x2b6cb0;
    const innerHalfWidth = halfWidth - FENCE_INSET;
    const innerHalfDepth = halfDepth - FENCE_INSET;
    const gateHalf = GATE_WIDTH / 2;
    const frontSegments = [[-innerHalfWidth, -gateHalf], [gateHalf, innerHalfWidth]];
    for (const [from, to] of frontSegments) {
      staticParts.push(box(to - from, FENCE_HEIGHT, 0.12, (from + to) / 2, 0, innerHalfDepth, fenceColour));
      staticParts.push(box(to - from, 0.3, 0.14, (from + to) / 2, 1.3, innerHalfDepth, fenceStripe));
    }
    staticParts.push(box(innerHalfWidth * 2, FENCE_HEIGHT, 0.12, 0, 0, -innerHalfDepth, fenceColour));
    staticParts.push(box(0.12, FENCE_HEIGHT, innerHalfDepth * 2, -innerHalfWidth, 0, 0, fenceColour));
    staticParts.push(box(0.12, FENCE_HEIGHT, innerHalfDepth * 2, innerHalfWidth, 0, 0, fenceColour));
    staticParts.push(box(innerHalfWidth * 2, 0.3, 0.14, 0, 1.3, -innerHalfDepth, fenceStripe));
    staticParts.push(box(0.14, 0.3, innerHalfDepth * 2, -innerHalfWidth, 1.3, 0, fenceStripe));
    staticParts.push(box(0.14, 0.3, innerHalfDepth * 2, innerHalfWidth, 1.3, 0, fenceStripe));
    const pileX = -innerHalfWidth + 2.2;
    const pileZ = innerHalfDepth - 2.2;
    staticParts.push(box(1.4, 0.15, 1.2, pileX, 0, pileZ, 0x8a6a46));
    staticParts.push(box(1.2, 0.8, 1, pileX, 0.15, pileZ, 0xa8553c));
    staticParts.push(box(1.4, 0.15, 1.2, pileX + 1.8, 0, pileZ, 0x8a6a46));
    staticParts.push(box(1.2, 0.6, 1, pileX + 1.8, 0.15, pileZ, 0xb9b4aa));
    for (let pipe = 0; pipe < 4; pipe++) staticParts.push(box(3.2, 0.22, 0.22, innerHalfWidth - 2.6, 0.11 + (pipe % 2) * 0.22, -innerHalfDepth + 1.5 + pipe * 0.25, 0x7c8388));
    const sand = new ConeGeometry(1.3, 1, 10);
    sand.translate(innerHalfWidth - 2, 0.5, innerHalfDepth - 2.2);
    staticParts.push(paintGeometry(sand, 0xcfb27a));
    staticParts.push(box(2.4, 2.5, 5.5, -innerHalfWidth + 1.6, 0, -innerHalfDepth + 4, 0xd9dde0));
    staticParts.push(box(2.5, 0.12, 5.6, -innerHalfWidth + 1.6, 2.5, -innerHalfDepth + 4, 0x8e949a));
    const statics = new Mesh(mergePainted(staticParts), sharedMaterial);
    statics.castShadow = true;
    statics.receiveShadow = true;
    this.group.add(statics);
    if (frame.usesCrane) {
      const crane = this.buildCrane(halfWidth, halfDepth);
      this.group.add(crane.mast);
      this.slewing = crane.slewing;
      this.group.add(crane.slewing);
    }
    for (let index = 0; index < 4; index++) {
      const worker = new Mesh(this.workerGeometry(HI_VIS[index % 2]), sharedMaterial);
      worker.castShadow = true;
      this.workers.push(worker);
      this.group.add(worker);
    }
  }

  private workerGeometry(vest: number): BufferGeometry {
    return mergePainted([
      box(0.36, 0.85, 0.26, 0, 0, 0, 0x2f3540),
      box(0.44, 0.6, 0.3, 0, 0.85, 0, vest),
      box(0.22, 0.22, 0.22, 0, 1.45, 0, 0xd9a882),
      box(0.3, 0.12, 0.3, 0, 1.64, 0, 0xffffff),
    ]);
  }

  private buildCrane(halfWidth: number, halfDepth: number): { mast: Mesh; slewing: Group } {
    const mastHeight = Math.max(this.model.heightMetres + 10, 18);
    const mastX = halfWidth - 2.2;
    const mastZ = -halfDepth + 2.2;
    const mastParts: BufferGeometry[] = [box(3, 0.6, 3, mastX, 0, mastZ, 0x8e949a)];
    for (const [dx, dz] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) mastParts.push(box(0.18, mastHeight, 0.18, mastX + dx, 0.6, mastZ + dz, CRANE_YELLOW));
    for (let y = 2; y < mastHeight; y += 2.5) {
      mastParts.push(box(1.6, 0.12, 0.12, mastX, y, mastZ - 0.7, CRANE_YELLOW));
      mastParts.push(box(1.6, 0.12, 0.12, mastX, y, mastZ + 0.7, CRANE_YELLOW));
      mastParts.push(box(0.12, 0.12, 1.6, mastX - 0.7, y, mastZ, CRANE_YELLOW));
      mastParts.push(box(0.12, 0.12, 1.6, mastX + 0.7, y, mastZ, CRANE_YELLOW));
    }
    const mast = new Mesh(mergePainted(mastParts), this.sharedMaterial);
    mast.castShadow = true;
    const jibLength = Math.max(this.frame.lotWidth, this.frame.lotDepth) * 0.85;
    const slewingParts: BufferGeometry[] = [
      box(2, 2, 2, 0, 0, 0, CRANE_DARK),
      box(1.2, 1.4, 1.2, 0.6, 2, 0.9, 0xd9dde0),
      box(jibLength, 0.9, 0.9, -jibLength / 2, 2.2, 0, CRANE_YELLOW),
      box(8, 0.7, 0.8, 4, 2.3, 0, CRANE_YELLOW),
      box(2.2, 1.6, 1.4, 7, 1.2, 0, 0x7c8388),
      box(0.4, 4, 0.4, 0, 2, 0, CRANE_YELLOW),
      box(0.8, 0.4, 1, -jibLength * 0.55, 1.8, 0, CRANE_DARK),
      box(0.05, mastHeight * 0.55, 0.05, -jibLength * 0.55, 1.8 - mastHeight * 0.55, 0, 0x222222),
      box(0.5, 0.5, 0.5, -jibLength * 0.55, 1.3 - mastHeight * 0.55, 0, CRANE_DARK),
    ];
    const slewingMesh = new Mesh(mergePainted(slewingParts), this.sharedMaterial);
    slewingMesh.castShadow = true;
    const slewing = new Group();
    slewing.position.set(mastX, mastHeight + 0.6, mastZ);
    slewing.add(slewingMesh);
    return { mast, slewing };
  }

  private buildScaffold(level: number): Mesh | null {
    const parts: BufferGeometry[] = [];
    for (const body of this.model.bodies) {
      if (body.top - body.bottom < 4 || level <= body.bottom + 0.5) continue;
      const top = Math.min(level + 1.2, body.top + 1);
      const minX = body.minX - SCAFFOLD_OFFSET;
      const maxX = body.maxX + SCAFFOLD_OFFSET;
      const minZ = body.minZ - SCAFFOLD_OFFSET;
      const maxZ = body.maxZ + SCAFFOLD_OFFSET;
      const height = top - body.bottom;
      const postsAlong = (from: number, to: number) => {
        const count = Math.max(1, Math.round((to - from) / SCAFFOLD_SPACING));
        return Array.from({ length: count + 1 }, (_, index) => from + ((to - from) * index) / count);
      };
      for (const x of postsAlong(minX, maxX)) {
        parts.push(box(0.08, height, 0.08, x, body.bottom, minZ, 0x9aa1a6));
        parts.push(box(0.08, height, 0.08, x, body.bottom, maxZ, 0x9aa1a6));
      }
      for (const z of postsAlong(minZ, maxZ)) {
        parts.push(box(0.08, height, 0.08, minX, body.bottom, z, 0x9aa1a6));
        parts.push(box(0.08, height, 0.08, maxX, body.bottom, z, 0x9aa1a6));
      }
      for (let y = body.bottom + 2; y <= top; y += 2) {
        const plank = y >= top - 2.1 ? 0xb88a4a : 0x9aa1a6;
        const thickness = plank === 0x9aa1a6 ? 0.07 : 0.12;
        parts.push(box(maxX - minX, thickness, 0.5, (minX + maxX) / 2, y, minZ, plank));
        parts.push(box(maxX - minX, thickness, 0.5, (minX + maxX) / 2, y, maxZ, plank));
        parts.push(box(0.5, thickness, maxZ - minZ, minX, y, (minZ + maxZ) / 2, plank));
        parts.push(box(0.5, thickness, maxZ - minZ, maxX, y, (minZ + maxZ) / 2, plank));
      }
      if (level < body.top - 0.3) parts.push(box(body.maxX - body.minX - 0.1, 0.3, body.maxZ - body.minZ - 0.1, (body.minX + body.maxX) / 2, level - 0.3, (body.minZ + body.maxZ) / 2, 0xa9a59c));
    }
    if (parts.length === 0) return null;
    const mesh = new Mesh(mergePainted(parts), this.sharedMaterial);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  update(progress: number, timeSeconds: number): void {
    const height = this.model.heightMetres;
    let level: number;
    if (progress < FOUNDATION_PHASE) level = 0.02;
    else if (progress >= FINISHING_PHASE) level = 10_000;
    else {
      const rise = (progress - FOUNDATION_PHASE) / (FINISHING_PHASE - FOUNDATION_PHASE);
      level = Math.max(0.6, Math.floor((rise * height) / STOREY + 1) * STOREY);
      level = Math.min(level, height + 0.5);
    }
    this.clipPlane.constant = this.group.position.y + level;
    this.groundCover.visible = progress < FINISHING_PHASE;
    if (level !== this.shownLevel) {
      this.shownLevel = level;
      if (this.scaffold) {
        this.group.remove(this.scaffold);
        this.scaffold.geometry.dispose();
        this.scaffold = null;
      }
      if (progress >= FOUNDATION_PHASE && progress < FINISHING_PHASE) {
        this.scaffold = this.buildScaffold(level);
        if (this.scaffold) this.group.add(this.scaffold);
      }
    }
    if (this.slewing) {
      this.slewing.visible = progress < FINISHING_PHASE;
      this.slewing.rotation.y = Math.sin(timeSeconds * 0.15 + this.frame.seed) * 1.3 + this.frame.seed;
    }
    const halfWidth = this.frame.lotWidth / 2 - 2;
    const halfDepth = this.frame.lotDepth / 2 - 1.6;
    this.workers.forEach((worker, index) => {
      const phase = timeSeconds * 0.35 + index * 1.7 + this.frame.seed;
      const along = Math.sin(phase);
      if (index % 2 === 0) worker.position.set(along * halfWidth * 0.7, 0, halfDepth - 0.4 - index * 0.3);
      else worker.position.set(index === 1 ? -halfWidth + 0.6 : halfWidth - 0.6, 0, along * halfDepth * 0.6);
      worker.rotation.y = Math.cos(phase) > 0 ? (index % 2 === 0 ? Math.PI / 2 : 0) : (index % 2 === 0 ? -Math.PI / 2 : Math.PI);
    });
  }

  dispose(): void {
    this.clippedMaterial.dispose();
    this.scaffold?.geometry.dispose();
    this.group.traverse((child) => {
      if (child instanceof Mesh && child !== this.buildingMesh) child.geometry.dispose();
    });
  }
}
