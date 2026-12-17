import { BoxGeometry, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, Scene, type BufferGeometry } from "three";
import { MeshAccumulator, type PlanarPoint } from "../roads/meshAccumulator";
import { ROAD_HEIGHTS } from "../roads/roadGeometryBuilder";
import { mergePainted, paintGeometry } from "../geometryKit";
import { buildTrainCarGeometry } from "./trainModels";
import { PolylinePath, type PathSample } from "../../sim/traffic/pathGeometry";
import { crossSectionOf, EAST, HALF_TILE, NORTH, parseRoadKey, SOUTH, WEST, tileCentre, type RoadTile } from "../../sim/roads/roadTypes";
import { roadCentreOf } from "../../sim/roads/roadLayout";
import { BALLAST_HALF_WIDTH_METRES, LEVEL_CROSSING_HALF_WIDTH_METRES, PLATFORM_HEIGHT_METRES, PLATFORM_INNER_EDGE_METRES, TRACK_GAUGE_METRES, TRACK_OFFSET_METRES } from "../../sim/rail/railTypes";
import { roadAxisOf } from "../../sim/rail/railEditing";
import type { RailLineGeometry } from "../../sim/rail/railLines";
import type { Simulation } from "../../sim/simulation";

const BALLAST_TOP = 0.3;
const SLEEPER_TOP = 0.4;
const RAIL_TOP = 0.55;
const RAIL_HALF_WIDTH = 0.045;
const SLEEPER_SPACING = 0.7;
const SLEEPER_CAPACITY = 24000;
const CAR_CAPACITY = 96;
const PLATFORM_HALF_LENGTH = 30;
const PLATFORM_OUTER_EDGE = 7.5;
const CANOPY_HALF_LENGTH = 20;
const MAST_SPACING = 28;
const CONTACT_WIRE_HEIGHT = 5.4;
const BALLAST_COLOUR = 0x8a8378;
const BALLAST_SIDE = 0x6f695f;
const STEEL = 0xb5b9bd;
const STEEL_SIDE = 0x6a6e72;
const PANEL = 0x56585c;
const PLATFORM_TOP = 0xcfcac0;
const PLATFORM_SIDE = 0x9e998f;
const SAFETY_LINE = 0xf2c230;
const CANOPY = 0x3d4f5c;
const MAST = 0x7d8389;
const WIRE = 0x2b2d30;
const BUFFER = 0xc8372d;
const ARM_RED = 0xd23a2c;
const ARM_WHITE = 0xf4f4f0;
const POST = 0x3a3d42;
const LAMP_ON = 0xff2a1a;
const LAMP_OFF = 0x3a1512;
const ARM_PIVOT_HEIGHT = 1.05;
const FLASHES_PER_SECOND = 1.2;

interface BarrierUnit {
  arm: Group | null;
  lamps: [Mesh, Mesh];
  tileKey: string;
}

function sampleAt(path: PolylinePath, along: number, into: PathSample): PathSample {
  const before = path.sample(Math.max(0, along - 0.05), { x: 0, z: 0, headingX: 1, headingZ: 0 });
  const after = path.sample(Math.min(path.length, along + 0.05), { x: 0, z: 0, headingX: 1, headingZ: 0 });
  path.sample(along, into);
  const headingX = before.headingX + after.headingX;
  const headingZ = before.headingZ + after.headingZ;
  const length = Math.hypot(headingX, headingZ) || 1;
  into.headingX = headingX / length;
  into.headingZ = headingZ / length;
  return into;
}

function offset(sample: PathSample, lateral: number): PlanarPoint {
  return { x: sample.x - sample.headingZ * lateral, z: sample.z + sample.headingX * lateral };
}

function stationsAlong(path: PolylinePath, from: number, to: number): number[] {
  const stops = [from];
  for (let index = 0; index < path.cumulative.length; index++) {
    const along = path.cumulative[index];
    if (along > from + 0.05 && along < to - 0.05) stops.push(along);
  }
  stops.push(to);
  return stops;
}

function ribbon(target: MeshAccumulator, path: PolylinePath, from: number, to: number, lateralA: number, lateralB: number, bottom: number, top: number, topColour: number, sideColour: number): void {
  if (to - from < 0.05) return;
  const stops = stationsAlong(path, from, to);
  const sample: PathSample = { x: 0, z: 0, headingX: 1, headingZ: 0 };
  let previous: { a: PlanarPoint; b: PlanarPoint } | null = null;
  for (const along of stops) {
    sampleAt(path, along, sample);
    const current = { a: offset(sample, lateralA), b: offset(sample, lateralB) };
    if (previous) target.slab([previous.a, current.a, current.b, previous.b], bottom, top, topColour, sideColour);
    previous = current;
  }
}

function subtractRanges(from: number, to: number, holes: Array<[number, number]>): Array<[number, number]> {
  let pieces: Array<[number, number]> = [[from, to]];
  for (const [holeFrom, holeTo] of holes) {
    const next: Array<[number, number]> = [];
    for (const [start, end] of pieces) {
      if (holeTo <= start || holeFrom >= end) {
        next.push([start, end]);
        continue;
      }
      if (holeFrom > start) next.push([start, holeFrom]);
      if (holeTo < end) next.push([holeTo, end]);
    }
    pieces = next;
  }
  return pieces;
}

function stripedArm(length: number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const stripe = 0.5;
  for (let start = 0, index = 0; start < length; start += stripe, index++) {
    const piece = Math.min(stripe, length - start);
    const geometry = new BoxGeometry(piece, 0.12, 0.08);
    geometry.translate(start + piece / 2, 0, 0);
    parts.push(paintGeometry(geometry, index % 2 === 0 ? ARM_RED : ARM_WHITE));
  }
  return mergePainted(parts);
}

export class RailRenderer {
  private readonly root = new Group();
  private readonly staticMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 });
  private readonly paintedMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 });
  private readonly postMaterial = new MeshStandardMaterial({ color: POST, roughness: 0.6 });
  private readonly lampOn = new MeshBasicMaterial({ color: LAMP_ON });
  private readonly lampOff = new MeshBasicMaterial({ color: LAMP_OFF });
  private readonly crossbuckMaterial = new MeshStandardMaterial({ color: ARM_WHITE, roughness: 0.6 });
  private readonly ghostValid = new MeshBasicMaterial({ color: 0x3fc1a5, transparent: true, opacity: 0.45, depthWrite: false });
  private readonly ghostInvalid = new MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.45, depthWrite: false });
  private readonly ghostGroup = new Group();
  private readonly ghostTile = new PlaneGeometry(14, 14).rotateX(-Math.PI / 2);
  private readonly postGeometry = new BoxGeometry(0.16, 2.9, 0.16).translate(0, 1.45, 0);
  private readonly lampGeometry = new BoxGeometry(0.26, 0.26, 0.12);
  private readonly crossbuckGeometry = new BoxGeometry(1.3, 0.18, 0.04);
  private readonly sleepers: InstancedMesh;
  private readonly cabCars: InstancedMesh;
  private readonly middleCars: InstancedMesh;
  private staticMesh: Mesh | null = null;
  private barrierGroup = new Group();
  private barriers: BarrierUnit[] = [];
  private builtFor: RailLineGeometry[] | null = null;
  private builtSimulation: Simulation | null = null;
  private readonly dummy = new Object3D();
  private readonly matrix = new Matrix4();

  constructor(scene: Scene) {
    scene.add(this.root);
    scene.add(this.ghostGroup);
    this.root.add(this.barrierGroup);
    const sleeper = paintGeometry(new BoxGeometry(0.24, SLEEPER_TOP - BALLAST_TOP + 0.04, 2.5).translate(0, (SLEEPER_TOP + BALLAST_TOP - 0.04) / 2, 0), 0x9a958c);
    this.sleepers = this.instanced(sleeper, this.staticMaterial, SLEEPER_CAPACITY, false);
    this.cabCars = this.instanced(buildTrainCarGeometry(true, false), this.paintedMaterial, CAR_CAPACITY, true);
    this.middleCars = this.instanced(buildTrainCarGeometry(false, true), this.paintedMaterial, CAR_CAPACITY, true);
  }

  private instanced(geometry: BufferGeometry, material: MeshStandardMaterial, capacity: number, castShadow: boolean): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, capacity);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = !castShadow;
    mesh.frustumCulled = false;
    this.root.add(mesh);
    return mesh;
  }

  showGhost(tiles: ReadonlyArray<{ x: number; z: number }> | null, valid: boolean): void {
    this.ghostGroup.clear();
    if (!tiles) return;
    for (const tile of tiles) {
      const mesh = new Mesh(this.ghostTile, valid ? this.ghostValid : this.ghostInvalid);
      mesh.position.set(tileCentre(tile.x), 0.75, tileCentre(tile.z));
      mesh.renderOrder = 5;
      this.ghostGroup.add(mesh);
    }
  }

  update(simulation: Simulation, renderTime: number, wallSeconds: number): void {
    if (this.builtFor !== simulation.railLines || this.builtSimulation !== simulation) this.rebuild(simulation);
    this.updateBarriers(simulation, renderTime, wallSeconds);
    this.updateTrains(simulation, renderTime);
  }

  private rebuild(simulation: Simulation): void {
    this.builtFor = simulation.railLines;
    this.builtSimulation = simulation;
    if (this.staticMesh) {
      this.root.remove(this.staticMesh);
      this.staticMesh.geometry.dispose();
      this.staticMesh = null;
    }
    this.root.remove(this.barrierGroup);
    this.barrierGroup = new Group();
    this.root.add(this.barrierGroup);
    this.barriers = [];
    const surface = new MeshAccumulator();
    let sleeperCount = 0;
    const sample: PathSample = { x: 0, z: 0, headingX: 1, headingZ: 0 };
    const placeSleeper = (path: PolylinePath, along: number, lateral: number) => {
      if (sleeperCount >= SLEEPER_CAPACITY) return;
      sampleAt(path, along, sample);
      const point = offset(sample, lateral);
      this.dummy.position.set(point.x, 0, point.z);
      this.dummy.rotation.set(0, Math.atan2(-sample.headingZ, sample.headingX), 0);
      this.dummy.updateMatrix();
      this.sleepers.setMatrixAt(sleeperCount++, this.dummy.matrix);
    };
    const junctionsDrawn = new Set<string>();
    for (const line of simulation.railTracks) {
      const path = line.centreline;
      if (line.junctionTileKey && !junctionsDrawn.has(line.junctionTileKey)) {
        junctionsDrawn.add(line.junctionTileKey);
        const { x, z } = parseRoadKey(line.junctionTileKey);
        const connections = simulation.rails.get(x, z)?.connections ?? 0;
        const reach = (direction: number) => ((connections & direction) !== 0 ? HALF_TILE : BALLAST_HALF_WIDTH_METRES);
        const low = { x: tileCentre(x) - reach(WEST), z: tileCentre(z) - reach(NORTH) };
        const high = { x: tileCentre(x) + reach(EAST), z: tileCentre(z) + reach(SOUTH) };
        surface.slab([low, { x: high.x, z: low.z }, high, { x: low.x, z: high.z }], 0, BALLAST_TOP, BALLAST_COLOUR, BALLAST_SIDE);
      }
      const length = path.length;
      const bands: Array<[number, number]> = line.crossings.map((crossing) => [crossing.along - crossing.roadHalfWidth - 0.2, crossing.along + crossing.roadHalfWidth + 0.2]);
      const open = subtractRanges(0, length, bands);
      for (const [from, to] of open) {
        if (!line.junctionTileKey) ribbon(surface, path, from, to, -BALLAST_HALF_WIDTH_METRES, BALLAST_HALF_WIDTH_METRES, 0, BALLAST_TOP, BALLAST_COLOUR, BALLAST_SIDE);
        for (const track of [-TRACK_OFFSET_METRES, TRACK_OFFSET_METRES]) {
          for (let along = from + SLEEPER_SPACING / 2; along < to; along += SLEEPER_SPACING) placeSleeper(path, along, track);
          for (const rail of [-TRACK_GAUGE_METRES / 2, TRACK_GAUGE_METRES / 2]) ribbon(surface, path, from, to, track + rail - RAIL_HALF_WIDTH, track + rail + RAIL_HALF_WIDTH, SLEEPER_TOP, RAIL_TOP, STEEL, STEEL_SIDE);
        }
      }
      for (const [from, to] of bands) {
        const top = ROAD_HEIGHTS.asphalt + 0.03;
        ribbon(surface, path, Math.max(0, from), Math.min(length, to), -BALLAST_HALF_WIDTH_METRES + 0.4, BALLAST_HALF_WIDTH_METRES - 0.4, 0, top, PANEL, PANEL);
        for (const track of [-TRACK_OFFSET_METRES, TRACK_OFFSET_METRES]) {
          for (const rail of [-TRACK_GAUGE_METRES / 2, TRACK_GAUGE_METRES / 2]) ribbon(surface, path, Math.max(0, from), Math.min(length, to), track + rail - RAIL_HALF_WIDTH, track + rail + RAIL_HALF_WIDTH, top, top + 0.012, STEEL, STEEL);
        }
      }
      for (const wire of [-TRACK_OFFSET_METRES, TRACK_OFFSET_METRES]) ribbon(surface, path, 0, length, wire - 0.03, wire + 0.03, CONTACT_WIRE_HEIGHT, CONTACT_WIRE_HEIGHT + 0.05, WIRE, WIRE);
      const platformRanges: Array<[number, number]> = line.stations.map((station) => [station.along - PLATFORM_HALF_LENGTH, station.along + PLATFORM_HALF_LENGTH]);
      for (const station of line.stations) this.buildStation(surface, path, station.along, bands);
      for (let along = MAST_SPACING / 2; along < length && !line.junctionTileKey; along += MAST_SPACING) {
        if (bands.some(([from, to]) => along > from - 3 && along < to + 3)) continue;
        if (platformRanges.some(([from, to]) => along > from - 2 && along < to + 2)) continue;
        sampleAt(path, along, sample);
        const base = offset(sample, -BALLAST_HALF_WIDTH_METRES - 1.1);
        const across = { x: -sample.headingZ, z: sample.headingX };
        const alongVector = { x: sample.headingX, z: sample.headingZ };
        const square = (centre: PlanarPoint, halfAlong: number, halfAcross: number): PlanarPoint[] => [
          { x: centre.x - alongVector.x * halfAlong - across.x * halfAcross, z: centre.z - alongVector.z * halfAlong - across.z * halfAcross },
          { x: centre.x + alongVector.x * halfAlong - across.x * halfAcross, z: centre.z + alongVector.z * halfAlong - across.z * halfAcross },
          { x: centre.x + alongVector.x * halfAlong + across.x * halfAcross, z: centre.z + alongVector.z * halfAlong + across.z * halfAcross },
          { x: centre.x - alongVector.x * halfAlong + across.x * halfAcross, z: centre.z - alongVector.z * halfAlong + across.z * halfAcross },
        ];
        surface.slab(square(base, 0.18, 0.18), 0, CONTACT_WIRE_HEIGHT + 1.2, MAST, MAST);
        const armCentre = offset(sample, (-BALLAST_HALF_WIDTH_METRES - 1.1 + TRACK_OFFSET_METRES + 0.6) / 2);
        const armHalf = (BALLAST_HALF_WIDTH_METRES + 1.1 + TRACK_OFFSET_METRES + 0.6) / 2;
        surface.slab(square(armCentre, 0.08, armHalf), CONTACT_WIRE_HEIGHT + 0.75, CONTACT_WIRE_HEIGHT + 0.9, MAST, MAST);
        for (const wire of [-TRACK_OFFSET_METRES, TRACK_OFFSET_METRES]) surface.slab(square(offset(sample, wire), 0.03, 0.03), CONTACT_WIRE_HEIGHT, CONTACT_WIRE_HEIGHT + 0.8, WIRE, WIRE);
      }
      {
        for (const along of [...(line.bufferAtStart ? [0.6] : []), ...(line.bufferAtEnd ? [length - 0.6] : [])]) {
          for (const track of [-TRACK_OFFSET_METRES, TRACK_OFFSET_METRES]) ribbon(surface, path, along - 0.4, along + 0.4, track - 1.1, track + 1.1, BALLAST_TOP, 1.3, BUFFER, BUFFER);
        }
      }
      for (const crossing of line.crossings) this.buildCrossing(simulation, crossing.tileKey);
    }
    for (const crossover of simulation.traffic.trains.crossoverTracks()) {
      const crossoverPath = new PolylinePath(crossover.points);
      for (let along = SLEEPER_SPACING; along < crossoverPath.length; along += SLEEPER_SPACING * 2) placeSleeper(crossoverPath, along, 0);
      for (const rail of [-TRACK_GAUGE_METRES / 2, TRACK_GAUGE_METRES / 2]) ribbon(surface, crossoverPath, 0, crossoverPath.length, rail - RAIL_HALF_WIDTH, rail + RAIL_HALF_WIDTH, SLEEPER_TOP, RAIL_TOP, STEEL, STEEL_SIDE);
    }
    this.sleepers.count = sleeperCount;
    this.sleepers.instanceMatrix.needsUpdate = true;
    if (!surface.isEmpty) {
      this.staticMesh = new Mesh(surface.toGeometry(), this.staticMaterial);
      this.staticMesh.receiveShadow = true;
      this.staticMesh.castShadow = true;
      this.root.add(this.staticMesh);
    }
  }

  private buildStation(surface: MeshAccumulator, path: PolylinePath, centre: number, bands: Array<[number, number]>): void {
    const length = path.length;
    const pieces = subtractRanges(Math.max(0, centre - PLATFORM_HALF_LENGTH), Math.min(length, centre + PLATFORM_HALF_LENGTH), bands);
    for (const [from, to] of pieces) {
      for (const side of [-1, 1]) {
        const inner = side * PLATFORM_INNER_EDGE_METRES;
        const outer = side * PLATFORM_OUTER_EDGE;
        ribbon(surface, path, from, to, Math.min(inner, outer), Math.max(inner, outer), 0, PLATFORM_HEIGHT_METRES, PLATFORM_TOP, PLATFORM_SIDE);
        ribbon(surface, path, from, to, Math.min(inner + side * 0.1, inner + side * 0.45), Math.max(inner + side * 0.1, inner + side * 0.45), PLATFORM_HEIGHT_METRES, PLATFORM_HEIGHT_METRES + 0.01, SAFETY_LINE, SAFETY_LINE);
      }
    }
    const canopyFrom = Math.max(0, centre - CANOPY_HALF_LENGTH);
    const canopyTo = Math.min(length, centre + CANOPY_HALF_LENGTH);
    if (bands.some(([from, to]) => to > canopyFrom && from < canopyTo)) return;
    const sample: PathSample = { x: 0, z: 0, headingX: 1, headingZ: 0 };
    for (const side of [-1, 1]) {
      ribbon(surface, path, canopyFrom, canopyTo, Math.min(side * 4.5, side * 7.4), Math.max(side * 4.5, side * 7.4), 3.9, 4.1, CANOPY, CANOPY);
      for (let along = canopyFrom + 3; along <= canopyTo - 2; along += 6) {
        sampleAt(path, along, sample);
        const post = offset(sample, side * 6.6);
        surface.slab([{ x: post.x - 0.12, z: post.z - 0.12 }, { x: post.x + 0.12, z: post.z - 0.12 }, { x: post.x + 0.12, z: post.z + 0.12 }, { x: post.x - 0.12, z: post.z + 0.12 }], PLATFORM_HEIGHT_METRES, 3.9, CANOPY, CANOPY);
      }
    }
    const bridgeAt = Math.min(canopyTo - 2, centre + 14);
    for (const side of [-1, 1]) ribbon(surface, path, bridgeAt - 1.4, bridgeAt + 1.4, Math.min(side * 5.6, side * 7.4), Math.max(side * 5.6, side * 7.4), PLATFORM_HEIGHT_METRES, 6.9, PLATFORM_SIDE, PLATFORM_SIDE);
    ribbon(surface, path, bridgeAt - 1.3, bridgeAt + 1.3, -7.4, 7.4, 6.2, 6.8, 0x6c7780, 0x56606a);
  }

  private buildCrossing(simulation: Simulation, tileKey: string): void {
    const { x, z } = parseRoadKey(tileKey);
    const road: RoadTile | undefined = simulation.roads.get(x, z);
    if (!road) return;
    const axis = roadAxisOf(road) === 1 ? { x: 0, z: -1 } : { x: 1, z: 0 };
    const section = crossSectionOf({ ...road, parking: false });
    const centre = roadCentreOf(simulation.roads, road);
    const footpath = road.kind === "footpath";
    for (const direction of [1, -1]) {
      const travel = { x: axis.x * direction, z: axis.z * direction };
      const right = { x: -travel.z, z: travel.x };
      const sideOffset = footpath ? section.corridorHalf + 0.5 : section.carriagewayHalf + 0.6;
      const postX = centre.x - travel.x * (LEVEL_CROSSING_HALF_WIDTH_METRES - 0.3) + right.x * sideOffset;
      const postZ = centre.z - travel.z * (LEVEL_CROSSING_HALF_WIDTH_METRES - 0.3) + right.z * sideOffset;
      const unit = new Group();
      unit.position.set(postX, 0, postZ);
      unit.rotation.y = Math.atan2(-(-right.z), -right.x);
      unit.add(new Mesh(this.postGeometry, this.postMaterial));
      const facingYaw = Math.atan2(travel.x, travel.z) + Math.PI;
      const lampHead = new Group();
      lampHead.position.set(0, 2.25, 0);
      lampHead.rotation.y = facingYaw - unit.rotation.y;
      const lampA = new Mesh(this.lampGeometry, this.lampOff);
      const lampB = new Mesh(this.lampGeometry, this.lampOff);
      lampA.position.set(-0.32, 0, 0.1);
      lampB.position.set(0.32, 0, 0.1);
      const crossA = new Mesh(this.crossbuckGeometry, this.crossbuckMaterial);
      const crossB = new Mesh(this.crossbuckGeometry, this.crossbuckMaterial);
      crossA.position.set(0, 0.6, 0.1);
      crossB.position.set(0, 0.6, 0.1);
      crossA.rotation.z = Math.PI / 4;
      crossB.rotation.z = -Math.PI / 4;
      lampHead.add(lampA, lampB, crossA, crossB);
      unit.add(lampHead);
      let arm: Group | null = null;
      if (!footpath) {
        arm = new Group();
        arm.position.set(0.1, ARM_PIVOT_HEIGHT, 0);
        const armMesh = new Mesh(stripedArm(section.carriagewayHalf - Math.max(0, section.medianHalf - 0.3) + 0.3), this.paintedMaterial);
        armMesh.castShadow = true;
        arm.add(armMesh);
        arm.rotation.z = Math.PI / 2;
        unit.add(arm);
      }
      this.barrierGroup.add(unit);
      this.barriers.push({ arm, lamps: [lampA, lampB], tileKey });
    }
  }

  private updateBarriers(simulation: Simulation, renderTime: number, wallSeconds: number): void {
    const flash = Math.floor(wallSeconds * FLASHES_PER_SECOND * 2) % 2 === 0;
    for (const barrier of this.barriers) {
      const phase = simulation.traffic.trains.crossingPhase(barrier.tileKey, renderTime);
      if (barrier.arm) barrier.arm.rotation.z = (Math.PI / 2) * (1 - phase.lowered);
      barrier.lamps[0].material = phase.closed && flash ? this.lampOn : this.lampOff;
      barrier.lamps[1].material = phase.closed && !flash ? this.lampOn : this.lampOff;
    }
  }

  private updateTrains(simulation: Simulation, renderTime: number): void {
    let cabCount = 0;
    let middleCount = 0;
    for (const train of simulation.traffic.trains.trains(renderTime)) {
      train.cars.forEach((car, index) => {
        const isEnd = index === 0 || index === train.cars.length - 1;
        const reversed = index === train.cars.length - 1 && index !== 0;
        const headingX = reversed ? -car.headingX : car.headingX;
        const headingZ = reversed ? -car.headingZ : car.headingZ;
        this.dummy.position.set(car.x, RAIL_TOP, car.z);
        this.dummy.rotation.set(0, Math.atan2(-headingZ, headingX), 0);
        this.dummy.updateMatrix();
        this.matrix.copy(this.dummy.matrix);
        if (isEnd && cabCount < CAR_CAPACITY) this.cabCars.setMatrixAt(cabCount++, this.matrix);
        else if (!isEnd && middleCount < CAR_CAPACITY) this.middleCars.setMatrixAt(middleCount++, this.matrix);
      });
    }
    this.cabCars.count = cabCount;
    this.middleCars.count = middleCount;
    this.cabCars.instanceMatrix.needsUpdate = true;
    this.middleCars.instanceMatrix.needsUpdate = true;
  }
}
