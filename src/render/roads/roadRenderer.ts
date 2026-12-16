import { tileElevationAt } from "../../sim/roads/structures";
import { AdditiveBlending, BoxGeometry, Color, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, Quaternion, Scene, Vector3, type BufferGeometry } from "three";
import { roadFootprint } from "../../sim/roads/roadFootprint";
import type { RoadView } from "../../sim/roads/roadLayout";
import { OverlayRoadView, type RoadChanges } from "../../sim/roads/roadNetwork";
import { DIRECTION_STEP, DIRECTIONS, parseRoadKey, roadKey, tileCentre, type RoadTile } from "../../sim/roads/roadTypes";
import { buildRoadSurface, type StreetFurniturePlacement } from "./roadGeometryBuilder";
import { buildLampGeometry, buildLightPoolGeometry, buildSignFaceMesh, buildSignPoleGeometry, LENS_COLOUR, lightPoolTexture } from "./streetFurnitureModels";
import { addNightGlow } from "../nightGlowMaterial";

const CHUNK_TILES = 8;
const LAMP_CAPACITY = 6000;
const LIGHT_POOL_STRENGTH = 0.38;
const SIGN_CAPACITY = 2000;

function chunkKeyFor(tileX: number, tileZ: number): string {
  return `${Math.floor(tileX / CHUNK_TILES)},${Math.floor(tileZ / CHUNK_TILES)}`;
}

function createSurfaceMaterial(): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRoadWorldPosition;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvRoadWorldPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vRoadWorldPosition;
        float roadGrain(vec2 point) {
          point = fract(point * vec2(233.34, 851.73));
          point += dot(point, point + 23.45);
          return fract(point.x * point.y);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 faceNormal = abs(normalize(cross(dFdx(vRoadWorldPosition), dFdy(vRoadWorldPosition))));
        vec2 grainPlane = faceNormal.y > 0.7 ? vRoadWorldPosition.xz : (faceNormal.x > faceNormal.z ? vRoadWorldPosition.zy : vRoadWorldPosition.xy);
        float grainFade = clamp(1.0 - length(fwidth(grainPlane)) * 2.0, 0.0, 1.0);
        float grain = roadGrain(floor(grainPlane * 6.0));
        float surfacePatch = roadGrain(floor(grainPlane * 0.35));
        diffuseColor.rgb *= 1.0 + ((grain - 0.5) * 0.09 * grainFade) + (surfacePatch - 0.5) * 0.05;`,
      );
  };
  return material;
}

export class RoadRenderer {
  private readonly root = new Group();
  private readonly chunkMeshes = new Map<string, Mesh>();
  private readonly chunkFurniture = new Map<string, { lamps: StreetFurniturePlacement[]; signs: StreetFurniturePlacement[] }>();
  private readonly surfaceMaterial = createSurfaceMaterial();
  private readonly ghostMaterial: MeshStandardMaterial;
  private readonly lampMeshes: Record<"single" | "double", InstancedMesh>;
  private readonly lightPools: Record<"single" | "double", InstancedMesh>;
  private readonly lightPoolMaterial = new MeshBasicMaterial({ color: 0xffc778, map: lightPoolTexture(), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false });
  private readonly signPoles: InstancedMesh;
  private readonly signFaces: InstancedMesh;
  private ghostMesh: Mesh | null = null;
  private hiddenTiles = new Set<string>();
  private readonly highlightGroup = new Group();
  private readonly blockerMaterial = new MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.42, depthWrite: false });
  private readonly selectionMaterial = new MeshBasicMaterial({ color: 0x3fc1a5, transparent: true, opacity: 0.35, depthWrite: false });
  private readonly highlightBox = new BoxGeometry(1, 1, 1);

  constructor(scene: Scene) {
    scene.add(this.root);
    scene.add(this.highlightGroup);
    this.ghostMaterial = createSurfaceMaterial();
    this.ghostMaterial.transparent = true;
    this.ghostMaterial.opacity = 0.82;
    this.ghostMaterial.depthWrite = false;
    const furnitureMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 });
    addNightGlow(furnitureMaterial, { glowingColours: [LENS_COLOUR], glowColour: 0xffe0a0, intensity: 3.2, litShare: 1, cellSizeMetres: [1, 1, 1] });
    this.lampMeshes = {
      single: this.createInstanced(buildLampGeometry("single"), furnitureMaterial, LAMP_CAPACITY),
      double: this.createInstanced(buildLampGeometry("double"), furnitureMaterial, LAMP_CAPACITY / 4),
    };
    this.lightPools = {
      single: this.createInstanced(buildLightPoolGeometry("single"), this.lightPoolMaterial, LAMP_CAPACITY),
      double: this.createInstanced(buildLightPoolGeometry("double"), this.lightPoolMaterial, LAMP_CAPACITY / 4),
    };
    for (const pool of Object.values(this.lightPools)) {
      pool.castShadow = false;
      pool.renderOrder = 2;
      pool.visible = false;
    }
    this.signPoles = this.createInstanced(buildSignPoleGeometry(), furnitureMaterial, SIGN_CAPACITY);
    const face = buildSignFaceMesh();
    this.signFaces = this.createInstanced(face.geometry, face.material, SIGN_CAPACITY);
  }

  setNightAmount(amount: number): void {
    this.lightPoolMaterial.opacity = amount * LIGHT_POOL_STRENGTH;
    for (const pool of Object.values(this.lightPools)) pool.visible = amount > 0.02;
  }

  private createInstanced(geometry: BufferGeometry, material: MeshStandardMaterial | MeshBasicMaterial, capacity: number): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, capacity);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    this.root.add(mesh);
    return mesh;
  }

  rebuildAll(view: RoadView, tiles: Iterable<RoadTile>): void {
    for (const mesh of this.chunkMeshes.values()) this.disposeMesh(mesh);
    this.chunkMeshes.clear();
    this.chunkFurniture.clear();
    const byChunk = new Map<string, RoadTile[]>();
    for (const tile of tiles) {
      const key = chunkKeyFor(tile.x, tile.z);
      let list = byChunk.get(key);
      if (!list) byChunk.set(key, (list = []));
      list.push(tile);
    }
    for (const [key, chunkTiles] of byChunk) this.buildChunk(view, key, chunkTiles);
    this.refreshFurniture();
  }

  rebuildAround(view: RoadView & { all(): Iterable<RoadTile> }, changedKeys: Iterable<string>): void {
    const dirtyChunks = new Set<string>();
    for (const key of changedKeys) {
      const [x, z] = key.split(",").map(Number);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) dirtyChunks.add(chunkKeyFor(x + dx, z + dz));
    }
    this.rebuildChunks(view, dirtyChunks);
  }

  private rebuildChunks(view: RoadView & { all(): Iterable<RoadTile> }, dirtyChunks: Set<string>): void {
    const tilesByChunk = new Map<string, RoadTile[]>();
    for (const key of dirtyChunks) tilesByChunk.set(key, []);
    for (const tile of view.all()) {
      const key = chunkKeyFor(tile.x, tile.z);
      tilesByChunk.get(key)?.push(tile);
    }
    for (const [key, chunkTiles] of tilesByChunk) {
      const existing = this.chunkMeshes.get(key);
      if (existing) this.disposeMesh(existing);
      this.chunkMeshes.delete(key);
      this.chunkFurniture.delete(key);
      this.buildChunk(view, key, chunkTiles.filter((tile) => !this.hiddenTiles.has(roadKey(tile))));
    }
    this.refreshFurniture();
  }

  private buildChunk(view: RoadView, key: string, tiles: RoadTile[]): void {
    if (tiles.length === 0) return;
    const output = buildRoadSurface(view, tiles);
    if (output.surface.isEmpty) return;
    const mesh = new Mesh(output.surface.toGeometry(), this.surfaceMaterial);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.name = `roads-${key}`;
    this.root.add(mesh);
    this.chunkMeshes.set(key, mesh);
    this.chunkFurniture.set(key, { lamps: output.lamps, signs: output.parkingSigns });
  }

  private disposeMesh(mesh: Mesh): void {
    this.root.remove(mesh);
    mesh.geometry.dispose();
  }

  private refreshFurniture(): void {
    const matrix = new Matrix4();
    const rotation = new Quaternion();
    const up = new Vector3(0, 1, 0);
    const scale = new Vector3(1, 1, 1);
    const position = new Vector3();
    const counts = { single: 0, double: 0, signs: 0 };
    for (const furniture of this.chunkFurniture.values()) {
      for (const lamp of furniture.lamps) {
        const mesh = this.lampMeshes[lamp.variant];
        const index = counts[lamp.variant]++;
        if (index >= mesh.instanceMatrix.count) continue;
        matrix.compose(position.set(lamp.x, 0, lamp.z), rotation.setFromAxisAngle(up, lamp.rotationY), scale);
        mesh.setMatrixAt(index, matrix);
        this.lightPools[lamp.variant].setMatrixAt(index, matrix);
      }
      for (const sign of furniture.signs) {
        const index = counts.signs++;
        if (index >= SIGN_CAPACITY) continue;
        matrix.compose(position.set(sign.x, 0, sign.z), rotation.setFromAxisAngle(up, sign.rotationY), scale);
        this.signPoles.setMatrixAt(index, matrix);
        this.signFaces.setMatrixAt(index, matrix);
      }
    }
    this.lampMeshes.single.count = Math.min(counts.single, LAMP_CAPACITY);
    this.lampMeshes.double.count = Math.min(counts.double, LAMP_CAPACITY / 4);
    this.lightPools.single.count = this.lampMeshes.single.count;
    this.lightPools.double.count = this.lampMeshes.double.count;
    this.signPoles.count = this.signFaces.count = Math.min(counts.signs, SIGN_CAPACITY);
    for (const mesh of [this.lampMeshes.single, this.lampMeshes.double, this.lightPools.single, this.lightPools.double, this.signPoles, this.signFaces]) mesh.instanceMatrix.needsUpdate = true;
  }

  showGhost(network: RoadView & { all(): Iterable<RoadTile> }, changes: RoadChanges | null, valid: boolean): void {
    const previouslyHidden = this.hiddenTiles;
    const nowHidden = new Set<string>();
    if (changes) {
      for (const key of changes.keys()) {
        const [x, z] = key.split(",").map(Number);
        nowHidden.add(key);
        for (const direction of DIRECTIONS) {
          const step = DIRECTION_STEP[direction];
          for (const neighbour of [network.get(x + step.dx, z + step.dz), network.getAt?.(x + step.dx, z + step.dz, 1), network.getAt?.(x + step.dx, z + step.dz, -1)]) {
            if (neighbour) nowHidden.add(roadKey(neighbour));
          }
        }
      }
    }
    this.hiddenTiles = nowHidden;
    const dirtyChunks = new Set<string>();
    for (const key of new Set([...previouslyHidden, ...nowHidden])) {
      if (previouslyHidden.has(key) === nowHidden.has(key)) continue;
      const [x, z] = key.split(",").map(Number);
      dirtyChunks.add(chunkKeyFor(x, z));
    }
    if (dirtyChunks.size > 0) this.rebuildChunks(network, dirtyChunks);
    if (this.ghostMesh) {
      this.root.remove(this.ghostMesh);
      this.ghostMesh.geometry.dispose();
      this.ghostMesh = null;
    }
    if (!changes || nowHidden.size === 0) return;
    const proposed = new OverlayRoadView(network, changes);
    const ghostTiles: RoadTile[] = [];
    for (const key of nowHidden) {
      const { x, z, level } = parseRoadKey(key);
      const tile = proposed.getAt(x, z, level);
      if (tile) ghostTiles.push(tile);
    }
    const output = buildRoadSurface(proposed, ghostTiles);
    if (output.surface.isEmpty) return;
    this.ghostMaterial.color = valid ? new Color(1, 1, 1) : new Color(1, 0.32, 0.28);
    this.ghostMesh = new Mesh(output.surface.toGeometry(), this.ghostMaterial);
    this.ghostMesh.position.y = 0.03;
    this.ghostMesh.renderOrder = 2;
    this.root.add(this.ghostMesh);
  }

  showHighlights(view: RoadView, blockers: RoadTile[], selection: RoadTile[]): void {
    for (const child of [...this.highlightGroup.children]) this.highlightGroup.remove(child);
    const add = (tile: RoadTile, material: MeshBasicMaterial) => {
      for (const rectangle of roadFootprint(view, tile)) {
        const box = new Mesh(this.highlightBox, material);
        box.scale.set(rectangle.maxX - rectangle.minX + 0.3, 0.5, rectangle.maxZ - rectangle.minZ + 0.3);
        box.position.set((rectangle.minX + rectangle.maxX) / 2, 0.25 + Math.max(0, tileElevationAt(tile, tileCentre(tile.x), tileCentre(tile.z))), (rectangle.minZ + rectangle.maxZ) / 2);
        box.renderOrder = 3;
        this.highlightGroup.add(box);
      }
    };
    for (const tile of blockers) add(tile, this.blockerMaterial);
    for (const tile of selection) add(tile, this.selectionMaterial);
  }

  objectRoot(): Object3D {
    return this.root;
  }
}
