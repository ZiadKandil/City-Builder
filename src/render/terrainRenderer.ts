import { BufferAttribute, BufferGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, type Scene } from "three";
import { terrainElevationAt } from "../sim/land/terrainShape";
import { METRES_PER_TILE } from "../sim/units";
import { latticeElevation, TERRAIN_LATTICE_METRES } from "../sim/land/terrainShape";
import { BIOME_SURFACE, LAND_HALF_EXTENT_TILES, METRES_PER_LAND_LEVEL, type LandTile, type LandView, type Surface } from "../sim/land/landTypes";
import { hashToUnit } from "../sim/random";
import { paintGroundFromLand } from "./ground";

const CHUNK_TILES = 16;
const LATTICE_PER_CHUNK = CHUNK_TILES * 2;
const SNOW_LINE_METRES = METRES_PER_LAND_LEVEL * 4;
const LIFT_METRES = 0.03;
const BRUSH_CAPACITY = 2400;

const SLOPE_COLOURS: Record<Surface, number> = { grass: 0x4d6b2c, forest: 0x34502a, desert: 0xb98d5a, beach: 0xcdb487, snow: 0xe9eef3, rock: 0x777068 };
const CLIFF_COLOUR: Record<Surface, number> = { grass: 0x6f665a, forest: 0x5e584e, desert: 0xa06f45, beach: 0xa88e68, snow: 0x8d8f95, rock: 0x625c55 };
const PEAK_SNOW = 0xf2f5f8;

export class TerrainRenderer {
  private readonly group = new Group();
  private readonly chunks = new Map<string, Mesh>();
  private readonly material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0, flatShading: true });
  private landVersion = -1;
  private builtFor: LandView | null = null;
  private raisedSnapshot = new Map<string, number>();

  private readonly brush: InstancedMesh;

  constructor(scene: Scene) {
    this.group.name = "terrain";
    scene.add(this.group);
    const brushGeometry = new PlaneGeometry(METRES_PER_TILE - 1.2, METRES_PER_TILE - 1.2);
    brushGeometry.rotateX(-Math.PI / 2);
    this.brush = new InstancedMesh(brushGeometry, new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, depthWrite: false }), BRUSH_CAPACITY);
    this.brush.count = 0;
    this.brush.frustumCulled = false;
    this.brush.renderOrder = 5;
    this.brush.name = "land-brush";
    scene.add(this.brush);
  }

  showBrush(land: LandView | null, tiles: Array<{ x: number; z: number }>, colour: number): void {
    const matrix = new Matrix4();
    const count = Math.min(tiles.length, BRUSH_CAPACITY);
    for (let index = 0; index < count; index++) {
      const tile = tiles[index];
      const centreX = (tile.x + 0.5) * METRES_PER_TILE;
      const centreZ = (tile.z + 0.5) * METRES_PER_TILE;
      matrix.makeTranslation(centreX, (land ? terrainElevationAt(land, centreX, centreZ) : 0) + 0.35, centreZ);
      this.brush.setMatrixAt(index, matrix);
    }
    (this.brush.material as MeshBasicMaterial).color.setHex(colour);
    this.brush.count = count;
    this.brush.instanceMatrix.needsUpdate = true;
  }

  sync(land: LandView & { all(): Iterable<LandTile> }): void {
    if (this.builtFor === land && this.landVersion === land.version) return;
    const fullRebuild = this.builtFor !== land;
    this.builtFor = land;
    this.landVersion = land.version;
    paintGroundFromLand(land);
    const raised = new Map<string, number>();
    for (const tile of land.all()) if (tile.height) raised.set(`${tile.x},${tile.z}`, tile.height);
    const dirtyChunks = new Set<string>();
    const markAround = (x: number, z: number) => {
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) dirtyChunks.add(`${Math.floor((x + dx) / CHUNK_TILES)},${Math.floor((z + dz) / CHUNK_TILES)}`);
    };
    if (fullRebuild) {
      for (const key of this.chunks.keys()) dirtyChunks.add(key);
      for (const key of raised.keys()) markAround(...(key.split(",").map(Number) as [number, number]));
    } else {
      for (const [key, height] of raised) if (this.raisedSnapshot.get(key) !== height) markAround(...(key.split(",").map(Number) as [number, number]));
      for (const key of this.raisedSnapshot.keys()) if (!raised.has(key)) markAround(...(key.split(",").map(Number) as [number, number]));
      const surfaceTouched = this.surfacesNearRaised(land, raised);
      for (const key of surfaceTouched) dirtyChunks.add(key);
    }
    this.raisedSnapshot = raised;
    for (const key of dirtyChunks) this.rebuildChunk(land, key);
  }

  private surfaceSignature = new Map<string, string>();

  private surfacesNearRaised(land: LandView & { all(): Iterable<LandTile> }, raised: Map<string, number>): string[] {
    const signatures = new Map<string, string>();
    for (const tile of land.all()) {
      if (!tile.surface || !raised.size) continue;
      const chunkKey = `${Math.floor(tile.x / CHUNK_TILES)},${Math.floor(tile.z / CHUNK_TILES)}`;
      if (!this.chunks.has(chunkKey)) continue;
      signatures.set(chunkKey, (signatures.get(chunkKey) ?? "") + `${tile.x},${tile.z}${tile.surface};`);
    }
    const changed: string[] = [];
    for (const key of this.chunks.keys()) {
      if ((signatures.get(key) ?? "") !== (this.surfaceSignature.get(key) ?? "")) changed.push(key);
    }
    this.surfaceSignature = signatures;
    return changed;
  }

  private rebuildChunk(land: LandView, key: string): void {
    const existing = this.chunks.get(key);
    if (existing) {
      existing.geometry.dispose();
      this.group.remove(existing);
      this.chunks.delete(key);
    }
    const [chunkX, chunkZ] = key.split(",").map(Number);
    if (Math.abs(chunkX * CHUNK_TILES) > LAND_HALF_EXTENT_TILES + CHUNK_TILES || Math.abs(chunkZ * CHUNK_TILES) > LAND_HALF_EXTENT_TILES + CHUNK_TILES) return;
    const geometry = buildChunkGeometry(land, chunkX, chunkZ);
    if (!geometry) return;
    const mesh = new Mesh(geometry, this.material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = `terrain-${key}`;
    this.group.add(mesh);
    this.chunks.set(key, mesh);
  }

  get chunkCount(): number {
    return this.chunks.size;
  }
}

function vertexColour(land: LandView, u: number, v: number, elevation: number, steepness: number, output: Color): void {
  const tileX = Math.floor(u / 2);
  const tileZ = Math.floor(v / 2);
  const surface = land.get(tileX, tileZ)?.surface ?? BIOME_SURFACE[land.biome];
  const variation = (hashToUnit(311, u, v) - 0.5) * 0.08;
  output.setHex(SLOPE_COLOURS[surface]);
  const cliff = new Color(CLIFF_COLOUR[surface]);
  output.lerp(cliff, Math.min(1, Math.max(0, (steepness - 0.55) * 1.6)));
  if (elevation > SNOW_LINE_METRES && surface !== "desert" && surface !== "beach") output.lerp(new Color(PEAK_SNOW), Math.min(1, (elevation - SNOW_LINE_METRES) / 10));
  output.offsetHSL(0, 0, variation);
}

export function buildChunkGeometry(land: LandView, chunkX: number, chunkZ: number): BufferGeometry | null {
  const side = LATTICE_PER_CHUNK + 1;
  const firstU = chunkX * LATTICE_PER_CHUNK;
  const firstV = chunkZ * LATTICE_PER_CHUNK;
  const heights = new Float32Array(side * side);
  let anyRaised = false;
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      const elevation = latticeElevation(land, firstU + column, firstV + row);
      heights[row * side + column] = elevation;
      if (elevation > 0) anyRaised = true;
    }
  }
  if (!anyRaised) return null;
  const positions: number[] = [];
  const colours: number[] = [];
  const colour = new Color();
  const pushTriangle = (corners: Array<[number, number]>) => {
    const elevations = corners.map(([column, row]) => heights[row * side + column]);
    if (elevations.every((elevation) => elevation <= 0)) return;
    const steepness = (Math.max(...elevations) - Math.min(...elevations)) / TERRAIN_LATTICE_METRES;
    const centreColumn = Math.min(...corners.map(([column]) => column));
    const centreRow = Math.min(...corners.map(([, row]) => row));
    vertexColour(land, firstU + centreColumn, firstV + centreRow, Math.max(...elevations), steepness, colour);
    corners.forEach(([column, row], index) => {
      positions.push((firstU + column) * TERRAIN_LATTICE_METRES, elevations[index] + LIFT_METRES, (firstV + row) * TERRAIN_LATTICE_METRES);
      colours.push(colour.r, colour.g, colour.b);
    });
  };
  for (let row = 0; row < LATTICE_PER_CHUNK; row++) {
    for (let column = 0; column < LATTICE_PER_CHUNK; column++) {
      pushTriangle([[column, row], [column, row + 1], [column + 1, row]]);
      pushTriangle([[column + 1, row], [column, row + 1], [column + 1, row + 1]]);
    }
  }
  if (positions.length === 0) return null;
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute("color", new BufferAttribute(new Float32Array(colours), 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
