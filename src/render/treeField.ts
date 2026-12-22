import { Color, DynamicDrawUsage, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Scene, Vector3 } from "three";
import { generateTreesInChunk, TREE_SPECIES, VEGETATION_CHUNK_METRES, type TreeInstance, type TreeSpecies } from "../sim/vegetation";
import { buildTreeGeometry, type DetailLevel } from "./treeModels";
import type { CameraRig } from "./cameraRig";
import type { LandView } from "../sim/land/landTypes";

const CAPACITY_PER_SPECIES = 9000;
const FAR_DETAIL_VIEW_HEIGHT_METRES = 420;
const CHUNK_CACHE_LIMIT = 900;

interface SpeciesMeshes {
  near: InstancedMesh;
  far: InstancedMesh;
}

export class TreeField {
  private readonly meshes = new Map<TreeSpecies, SpeciesMeshes>();
  private readonly chunkCache = new Map<string, TreeInstance[]>();
  private visibleRangeKey = "";
  private detail: DetailLevel = "near";
  private readonly material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
  private hiddenTreeFilter: ((tree: TreeInstance) => boolean) | null = null;

  private land: LandView | null = null;
  private landVersion = -1;

  constructor(scene: Scene, private seed: number) {
    for (const species of TREE_SPECIES) {
      const near = this.createMesh(species, "near");
      const far = this.createMesh(species, "far");
      far.visible = false;
      scene.add(near, far);
      this.meshes.set(species, { near, far });
    }
  }

  reset(seed: number): void {
    this.seed = seed;
    this.chunkCache.clear();
    this.visibleRangeKey = "";
  }

  setHiddenTreeFilter(filter: ((tree: TreeInstance) => boolean) | null): void {
    this.hiddenTreeFilter = filter;
    this.visibleRangeKey = "";
  }

  setLand(land: LandView): void {
    if (this.land === land && this.landVersion === land.version) return;
    this.land = land;
    this.landVersion = land.version;
    this.chunkCache.clear();
    this.visibleRangeKey = "";
  }

  update(cameraRig: CameraRig): void {
    const desiredDetail: DetailLevel = cameraRig.viewHeightMetres > FAR_DETAIL_VIEW_HEIGHT_METRES ? "far" : "near";
    const bounds = cameraRig.visibleGroundBounds(24);
    const minChunkX = Math.floor(bounds.minX / VEGETATION_CHUNK_METRES);
    const maxChunkX = Math.floor(bounds.maxX / VEGETATION_CHUNK_METRES);
    const minChunkZ = Math.floor(bounds.minZ / VEGETATION_CHUNK_METRES);
    const maxChunkZ = Math.floor(bounds.maxZ / VEGETATION_CHUNK_METRES);
    const rangeKey = `${minChunkX},${maxChunkX},${minChunkZ},${maxChunkZ},${desiredDetail},${Math.round(cameraRig.viewHeightMetres / 150)}`;
    if (rangeKey === this.visibleRangeKey) return;
    this.visibleRangeKey = rangeKey;
    this.detail = desiredDetail;
    const keepFraction = desiredDetail === "far" ? Math.max(0.35, FAR_DETAIL_VIEW_HEIGHT_METRES / cameraRig.viewHeightMetres) : 1;
    const perSpecies = new Map<TreeSpecies, TreeInstance[]>(TREE_SPECIES.map((species) => [species, []]));
    for (let chunkX = minChunkX; chunkX <= maxChunkX; chunkX++) {
      for (let chunkZ = minChunkZ; chunkZ <= maxChunkZ; chunkZ++) {
        for (const tree of this.chunk(chunkX, chunkZ)) {
          if (tree.tint > keepFraction) continue;
          if (this.hiddenTreeFilter?.(tree)) continue;
          perSpecies.get(tree.species)!.push(tree);
        }
      }
    }
    this.trimCache();
    for (const species of TREE_SPECIES) this.fill(species, perSpecies.get(species)!);
  }

  private chunk(chunkX: number, chunkZ: number): TreeInstance[] {
    const key = `${chunkX},${chunkZ}`;
    let trees = this.chunkCache.get(key);
    if (!trees) {
      trees = generateTreesInChunk(this.seed, chunkX, chunkZ, this.land ?? undefined);
      this.chunkCache.set(key, trees);
    }
    return trees;
  }

  private trimCache(): void {
    if (this.chunkCache.size <= CHUNK_CACHE_LIMIT) return;
    const excess = this.chunkCache.size - CHUNK_CACHE_LIMIT;
    let removed = 0;
    for (const key of this.chunkCache.keys()) {
      this.chunkCache.delete(key);
      if (++removed >= excess) break;
    }
  }

  private fill(species: TreeSpecies, trees: TreeInstance[]): void {
    const { near, far } = this.meshes.get(species)!;
    const active = this.detail === "near" ? near : far;
    const inactive = this.detail === "near" ? far : near;
    inactive.visible = false;
    inactive.count = 0;
    active.visible = true;
    const matrix = new Matrix4();
    const rotation = new Quaternion();
    const scale = new Vector3();
    const position = new Vector3();
    const up = new Vector3(0, 1, 0);
    const tint = new Color();
    const count = Math.min(trees.length, CAPACITY_PER_SPECIES);
    for (let index = 0; index < count; index++) {
      const tree = trees[index];
      rotation.setFromAxisAngle(up, tree.yawRadians);
      scale.setScalar(tree.scale);
      position.set(tree.x, tree.y ?? 0, tree.z);
      matrix.compose(position, rotation, scale);
      active.setMatrixAt(index, matrix);
      tint.setHSL(0.24 + (tree.tint - 0.5) * 0.06, 0.25, 0.92 + (tree.tint - 0.5) * 0.16);
      active.setColorAt(index, tint);
    }
    active.count = count;
    active.instanceMatrix.needsUpdate = true;
    if (active.instanceColor) active.instanceColor.needsUpdate = true;
    active.computeBoundingSphere();
  }

  private createMesh(species: TreeSpecies, detail: DetailLevel): InstancedMesh {
    const mesh = new InstancedMesh(buildTreeGeometry(species, detail), this.material, CAPACITY_PER_SPECIES);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.setColorAt(0, new Color(1, 1, 1));
    mesh.count = 0;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.name = `trees-${species}-${detail}`;
    return mesh;
  }
}
