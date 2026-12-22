import { BoxGeometry, Color, Group, type Material, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, type Scene } from "three";
import { constructionProgress, footprintSize, lotRectangle, modelPlacement, solidRectangle, specOf, type Building, type InfluenceKind } from "../../sim/buildings/buildingTypes";
import { EAST, NORTH, WEST, type Direction } from "../../sim/roads/roadTypes";
import { buildingModel, hasModel, modelKey } from "./buildingModels";
import { ConstructionSite } from "./constructionSite";
import { signTexture } from "./signTextures";
import type { BuildingModel } from "./modelKit";

export const INFLUENCE_COLOURS: Record<InfluenceKind, number> = {
  police: 0x2f6fd6,
  fire: 0xd8432f,
  health: 0xe0457b,
  education: 0xe5a23b,
  parks: 0x3f9b4a,
  civic: 0x8a5cc9,
  entertainment: 0xd6449a,
  banking: 0xc9a227,
  transport: 0x3a8fa6,
};

export type BuildingViewMode = "solid" | "see-through" | "low";

export const BUILDING_VIEW_ORDER: BuildingViewMode[] = ["solid", "see-through", "low"];

const SEE_THROUGH_OPACITY = 0.22;
const LOW_VIEW_HEIGHT_SCALE = 0.08;

const GHOST_VALID = new Color(0xffffff);
const GHOST_INVALID = new Color(0xff5a4a);
const OUTLINE_THICKNESS = 0.5;

export function facingRotation(facing: Direction): number {
  if (facing === NORTH) return Math.PI;
  if (facing === EAST) return Math.PI / 2;
  if (facing === WEST) return -Math.PI / 2;
  return 0;
}

function placeModel(holder: Object3D, building: Building, height = 0): void {
  const placement = modelPlacement(building);
  holder.position.set(placement.x, height, placement.z);
  holder.rotation.y = facingRotation(building.facing);
  holder.scale.set(placement.scale, 1, placement.scale);
}

function placementMatrix(building: Building, target: Matrix4): Matrix4 {
  const holder = new Object3D();
  placeModel(holder, building);
  holder.updateMatrix();
  return target.copy(holder.matrix);
}

function signMatrix(sign: BuildingModel["signs"][number]): Matrix4 {
  const holder = new Object3D();
  holder.position.set(sign.x, sign.y, sign.z);
  holder.rotation.y = sign.rotationY;
  holder.updateMatrix();
  return holder.matrix.clone();
}

interface InstancedGroup {
  meshes: InstancedMesh[];
}

const MOST_PLANNED_PREVIEWS = 160;

export class BuildingRenderer {
  private readonly root = new Group();
  private readonly overlayRoot = new Group();
  private readonly material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.02 });
  private readonly ghostMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.8, transparent: true, opacity: 0.72, depthWrite: true });
  private readonly signMaterials = new Map<string, MeshStandardMaterial>();
  private readonly instanced = new Map<string, InstancedGroup>();
  private readonly sites = new Map<number, { site: ConstructionSite; signature: string }>();
  private completedSignature = "";
  private forecourtSignature = "";
  private forecourts: InstancedMesh | null = null;
  private readonly forecourtGeometry = new BoxGeometry(1, 0.08, 1);
  private readonly forecourtMaterial = new MeshStandardMaterial({ color: 0xbdb6a8, roughness: 0.95 });
  private ghost: Group | null = null;
  private planned: Group | null = null;
  private readonly plannedMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.8, transparent: true, opacity: 0.6, depthWrite: true });
  private selection: Group | null = null;
  private blockers: Group | null = null;

  constructor(scene: Scene) {
    this.root.name = "buildings";
    this.overlayRoot.name = "building-overlays";
    scene.add(this.root);
    scene.add(this.overlayRoot);
  }

  private viewMode: BuildingViewMode = "solid";
  private readonly solidLooks = new Map<Material, { transparent: boolean; opacity: number; depthWrite: boolean }>();

  setViewMode(mode: BuildingViewMode): void {
    this.viewMode = mode;
    this.root.scale.y = mode === "low" ? LOW_VIEW_HEIGHT_SCALE : 1;
    this.applyViewMode();
  }

  private applyViewMode(): void {
    const seeThrough = this.viewMode === "see-through";
    this.root.traverse((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        let solid = this.solidLooks.get(material);
        if (!solid) {
          solid = { transparent: material.transparent, opacity: material.opacity, depthWrite: material.depthWrite };
          this.solidLooks.set(material, solid);
        }
        const transparent = seeThrough || solid.transparent;
        if (material.transparent !== transparent) material.needsUpdate = true;
        material.transparent = transparent;
        material.opacity = seeThrough ? solid.opacity * SEE_THROUGH_OPACITY : solid.opacity;
        material.depthWrite = seeThrough ? false : solid.depthWrite;
      }
      if (mesh.userData.solidCastShadow === undefined) mesh.userData.solidCastShadow = mesh.castShadow;
      mesh.castShadow = !seeThrough && mesh.userData.solidCastShadow === true;
    });
  }

  objectRoot(): Object3D {
    return this.root;
  }

  update(buildings: Iterable<Building>, elapsedMinutes: number, timeSeconds: number, hiddenId: number | null): void {
    const complete: Building[] = [];
    const building: Building[] = [];
    for (const entry of buildings) {
      if (entry.id === hiddenId || !hasModel(entry.typeId)) continue;
      if (constructionProgress(entry, elapsedMinutes) >= 1) complete.push(entry);
      else building.push(entry);
    }
    const signature = complete.map((entry) => `${entry.id}:${entry.typeId}:${entry.x}:${entry.z}:${entry.facing}:${entry.variant}:${entry.fit ? entry.fit.minX + "," + entry.fit.maxX + "," + entry.fit.minZ + "," + entry.fit.maxZ : ""}`).join("|");
    if (signature !== this.completedSignature) {
      this.completedSignature = signature;
      this.rebuildInstances(complete);
    }
    this.updateSites(building, elapsedMinutes, timeSeconds);
    this.updateForecourts([...complete, ...building]);
    if (this.viewMode === "see-through") this.applyViewMode();
  }

  private updateForecourts(buildings: Building[]): void {
    const paved = buildings.filter((entry) => entry.forecourt);
    const signature = paved.map((entry) => `${entry.id}:${JSON.stringify(entry.forecourt)}`).join("|");
    if (signature === this.forecourtSignature) return;
    this.forecourtSignature = signature;
    if (this.forecourts) {
      this.root.remove(this.forecourts);
      this.forecourts.dispose();
      this.forecourts = null;
    }
    if (paved.length === 0) return;
    const mesh = new InstancedMesh(this.forecourtGeometry, this.forecourtMaterial, paved.length);
    const holder = new Object3D();
    paved.forEach((entry, index) => {
      const area = entry.forecourt!;
      holder.position.set((area.minX + area.maxX) / 2, 0.04, (area.minZ + area.maxZ) / 2);
      holder.scale.set(area.maxX - area.minX, 1, area.maxZ - area.minZ);
      holder.updateMatrix();
      mesh.setMatrixAt(index, holder.matrix);
    });
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.name = "forecourts";
    this.forecourts = mesh;
    this.root.add(mesh);
  }

  private signMaterial(sign: BuildingModel["signs"][number]): MeshStandardMaterial {
    const texture = signTexture(sign);
    let material = this.signMaterials.get(texture.uuid);
    if (!material) {
      material = new MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: new Color(0xffffff), emissiveIntensity: sign.style === "neon" ? 0.7 : 0.25, roughness: 0.6 });
      this.signMaterials.set(texture.uuid, material);
    }
    return material;
  }

  private rebuildInstances(complete: Building[]): void {
    for (const group of this.instanced.values()) {
      for (const mesh of group.meshes) {
        this.root.remove(mesh);
        if (mesh.geometry.type === "PlaneGeometry") mesh.geometry.dispose();
        mesh.dispose();
      }
    }
    this.instanced.clear();
    const byKey = new Map<string, Building[]>();
    for (const entry of complete) {
      const key = modelKey(entry.typeId, entry.variant);
      const list = byKey.get(key);
      if (list) list.push(entry);
      else byKey.set(key, [entry]);
    }
    const matrix = new Matrix4();
    for (const [key, entries] of byKey) {
      const model = buildingModel(entries[0].typeId, entries[0].variant);
      const meshes: InstancedMesh[] = [];
      const body = new InstancedMesh(model.geometry, this.material, entries.length);
      entries.forEach((entry, index) => body.setMatrixAt(index, placementMatrix(entry, matrix)));
      meshes.push(body);
      for (const sign of model.signs) {
        const signMesh = new InstancedMesh(new PlaneGeometry(sign.width, sign.height), this.signMaterial(sign), entries.length);
        const local = signMatrix(sign);
        entries.forEach((entry, index) => signMesh.setMatrixAt(index, placementMatrix(entry, matrix).multiply(local)));
        meshes.push(signMesh);
      }
      for (const mesh of meshes) {
        mesh.castShadow = mesh === body;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        mesh.instanceMatrix.needsUpdate = true;
        this.root.add(mesh);
      }
      this.instanced.set(key, { meshes });
    }
  }

  private updateSites(underConstruction: Building[], elapsedMinutes: number, timeSeconds: number): void {
    const active = new Set<number>();
    for (const entry of underConstruction) {
      active.add(entry.id);
      const signature = `${entry.typeId}:${entry.x}:${entry.z}:${entry.facing}:${entry.variant}:${JSON.stringify(entry.fit ?? null)}`;
      let record = this.sites.get(entry.id);
      if (record && record.signature !== signature) {
        this.removeSite(entry.id);
        record = undefined;
      }
      if (!record) {
        const model = buildingModel(entry.typeId, entry.variant);
        const size = footprintSize(entry.typeId, entry.facing);
        const turned = entry.facing === EAST || entry.facing === WEST;
        const site = new ConstructionSite(model, { lotWidth: (turned ? size.tilesZ : size.tilesX) * 16, lotDepth: (turned ? size.tilesX : size.tilesZ) * 16, usesCrane: specOf(entry.typeId).usesCrane, seed: (entry.id * 1.618) % 6.28 }, this.material);
        placeModel(site.group, entry);
        this.root.add(site.group);
        record = { site, signature };
        this.sites.set(entry.id, record);
      }
      record.site.update(constructionProgress(entry, elapsedMinutes), timeSeconds);
    }
    for (const id of [...this.sites.keys()]) if (!active.has(id)) this.removeSite(id);
  }

  private removeSite(id: number): void {
    const record = this.sites.get(id);
    if (!record) return;
    this.root.remove(record.site.group);
    record.site.dispose();
    this.sites.delete(id);
  }

  private clearOverlay(group: Group | null): null {
    if (!group) return null;
    this.overlayRoot.remove(group);
    group.traverse((child) => {
      if (child instanceof Mesh) {
        if (child.userData.ownsGeometry) child.geometry.dispose();
        if (child.userData.ownsMaterial) (child.material as MeshBasicMaterial).dispose();
      }
    });
    return null;
  }

  private outline(building: Building, colour: number, height = 0.12): Group {
    const group = new Group();
    const lot = lotRectangle(building);
    const material = new MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.9, depthWrite: false });
    const fill = new MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.18, depthWrite: false });
    const width = lot.maxX - lot.minX;
    const depth = lot.maxZ - lot.minZ;
    const centreX = (lot.minX + lot.maxX) / 2;
    const centreZ = (lot.minZ + lot.maxZ) / 2;
    const pieces: Array<[number, number, number, number]> = [
      [centreX, lot.minZ + OUTLINE_THICKNESS / 2, width, OUTLINE_THICKNESS],
      [centreX, lot.maxZ - OUTLINE_THICKNESS / 2, width, OUTLINE_THICKNESS],
      [lot.minX + OUTLINE_THICKNESS / 2, centreZ, OUTLINE_THICKNESS, depth],
      [lot.maxX - OUTLINE_THICKNESS / 2, centreZ, OUTLINE_THICKNESS, depth],
    ];
    for (const [x, z, sizeX, sizeZ] of pieces) {
      const mesh = new Mesh(new BoxGeometry(sizeX, 0.1, sizeZ), material);
      mesh.position.set(x, height, z);
      mesh.userData.ownsGeometry = true;
      mesh.renderOrder = 5;
      group.add(mesh);
    }
    const plate = new Mesh(new PlaneGeometry(width, depth), fill);
    plate.rotation.x = -Math.PI / 2;
    plate.position.set(centreX, height - 0.02, centreZ);
    plate.userData.ownsGeometry = true;
    plate.userData.ownsMaterial = true;
    plate.renderOrder = 4;
    group.add(plate);
    group.children[0].userData.ownsMaterial = true;
    return group;
  }

  showGhost(building: Building | null, valid: boolean): void {
    this.ghost = this.clearOverlay(this.ghost);
    if (!building || !hasModel(building.typeId)) return;
    const model = buildingModel(building.typeId, building.variant);
    this.ghostMaterial.color.copy(valid ? GHOST_VALID : GHOST_INVALID);
    const group = this.outline(building, valid ? 0x3fbf6a : 0xe8473a, 0.16);
    const mesh = new Mesh(model.geometry, this.ghostMaterial);
    placeModel(mesh, building, 0.05);
    group.add(mesh);
    this.ghost = group;
    this.overlayRoot.add(group);
  }

  showPlanned(buildings: readonly Building[]): void {
    this.planned = this.clearOverlay(this.planned);
    if (buildings.length === 0) return;
    const group = new Group();
    for (const building of buildings.slice(0, MOST_PLANNED_PREVIEWS)) {
      if (!hasModel(building.typeId)) continue;
      const mesh = new Mesh(buildingModel(building.typeId, building.variant).geometry, this.plannedMaterial);
      placeModel(mesh, building, 0.05);
      group.add(mesh);
    }
    this.planned = group;
    this.overlayRoot.add(group);
  }

  showSelection(building: Building | null): void {
    this.selection = this.clearOverlay(this.selection);
    if (!building) return;
    this.selection = this.outline(building, 0xffffff, 0.14);
    this.overlayRoot.add(this.selection);
  }

  showBlockers(buildings: Building[], colour = 0xff3b2f): void {
    this.blockers = this.clearOverlay(this.blockers);
    if (buildings.length === 0) return;
    const group = new Group();
    const material = new MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.38, depthWrite: false });
    buildings.forEach((entry, index) => {
      const solid = solidRectangle(entry);
      const height = Math.max(3, Math.min(40, buildingModel(entry.typeId, entry.variant).heightMetres)) + 0.6;
      const mesh = new Mesh(new BoxGeometry(solid.maxX - solid.minX + 0.6, height, solid.maxZ - solid.minZ + 0.6), material);
      mesh.position.set((solid.minX + solid.maxX) / 2, height / 2, (solid.minZ + solid.maxZ) / 2);
      mesh.userData.ownsGeometry = true;
      if (index === 0) mesh.userData.ownsMaterial = true;
      group.add(mesh);
    });
    this.blockers = group;
    this.overlayRoot.add(group);
  }

}
