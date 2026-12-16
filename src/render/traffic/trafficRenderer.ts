import { bridgeElevationAt } from "../../sim/roads/underpass";
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  Scene,
  Vector3,
  type BufferGeometry,
  type Material,
} from "three";
import { DIRECTION_STEP } from "../../sim/roads/roadTypes";
import type { LaneGraph } from "../../sim/traffic/laneGraph";
import { groupOfArm, pedestrianWalkAllowed, signalAspect } from "../../sim/traffic/signals";
import type { TrafficSystem } from "../../sim/traffic/trafficSystem";
import type { Vehicle, VehicleKind } from "../../sim/traffic/vehicles";
import type { Pedestrian } from "../../sim/traffic/pedestrians";
import { ROAD_HEIGHTS } from "../roads/roadGeometryBuilder";
import { nightGlow } from "../dayCycle";
import { buildHeadlightBeamGeometry, buildPedestrianGeometry, buildSignalLampGeometry, buildSignalPoleGeometry, buildVehicleBodyGeometry, buildVehicleLampGeometry, FIXED_LIVERY_KINDS } from "./trafficModels";

const VEHICLE_KINDS: VehicleKind[] = ["sedan", "suv", "van", "truck", "bus", "school-bus", "ambulance"];
const FIXED_LIVERY_COLOUR = new Color(0xffffff);
const VEHICLE_CAPACITY_PER_KIND = 700;
const PEDESTRIAN_CAPACITY = 1200;
const SIGNAL_CAPACITY = 800;
const INDICATOR_BLINKS_PER_SECOND = 1.5;
const HEADLIGHTS_ON_AT_NIGHT_AMOUNT = 0.35;
const HEADLIGHT_BEAM_STRENGTH = 0.32;
const TAIL_LIGHT_SHARE = 0.5;
const TELEPORT_DISTANCE_METRES = 25;
const CULLING_MARGIN_METRES = 12;
const ASPHALT_SURFACE_HEIGHT = ROAD_HEIGHTS.asphalt;

const PAINT_COLOURS = [0xf2f2f0, 0xf2f2f0, 0xb8bcc2, 0x8d9299, 0x2a2c30, 0x1f2f4f, 0x8c1c1c, 0x2f4a36, 0xc9b99a, 0x2f6db5, 0x6d6f73];
const CLOTHING_COLOURS = [0x2f5d8a, 0x9b3d3d, 0x3d7a4f, 0xd8c7a3, 0x4b4b52, 0xe0e0dc, 0x7a4f8c, 0xc98a2e, 0x24334a];

const VEHICLE_LAMP_ON = [0xff2a1a, 0xffa31a, 0xffa31a, 0xfff6dc];
const VEHICLE_LAMP_OFF = [0x5a1410, 0x6a4a1c, 0x6a4a1c, 0xc9c6bd];
const SIGNAL_LAMP_ON = [0xff2d1f, 0xffb020, 0x37e07a, 0xff3d2e, 0xf4f4f0];
const SIGNAL_LAMP_OFF = [0x3a1512, 0x3a2c12, 0x123a22, 0x3a1512, 0x2a2c2e];

function withInstanceOpacity<T extends Material>(material: T): T {
  material.alphaHash = true;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float instanceOpacity;\nvarying float vInstanceOpacity;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvInstanceOpacity = instanceOpacity;")
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
        #ifdef USE_INSTANCING_COLOR
          float paintMask = step(0.97, min(color.r, min(color.g, color.b)));
          vColor.rgb = mix(color.rgb, color.rgb * instanceColor.rgb, paintMask);
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vInstanceOpacity;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= vInstanceOpacity;");
  };
  return material;
}

function lampMaterial(onColours: number[], offColours: number[], roleState: string): MeshBasicMaterial {
  const material = new MeshBasicMaterial({ color: 0xffffff });
  material.alphaHash = true;
  const toVectors = (colours: number[]) => colours.map((hex) => new Color(hex));
  material.onBeforeCompile = (shader) => {
    shader.uniforms.lampOnColours = { value: toVectors(onColours) };
    shader.uniforms.lampOffColours = { value: toVectors(offColours) };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float lampRole;
        attribute vec4 lampState;
        attribute float instanceOpacity;
        uniform vec3 lampOnColours[${onColours.length}];
        uniform vec3 lampOffColours[${offColours.length}];
        varying vec3 vLampColour;
        varying float vInstanceOpacity;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        int role = int(lampRole + 0.5);
        float lit = ${roleState};
        vLampColour = mix(lampOffColours[role], lampOnColours[role], lit);
        vInstanceOpacity = instanceOpacity;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLampColour;\nvarying float vInstanceOpacity;")
      .replace("vec4 diffuseColor = vec4( diffuse, opacity );", "vec4 diffuseColor = vec4( vLampColour, opacity * vInstanceOpacity );");
  };
  return material;
}

const VEHICLE_ROLE_STATE = "role == 0 ? lampState.x : role == 1 ? lampState.y : role == 2 ? lampState.z : lampState.w";
const SIGNAL_ROLE_STATE = "role == 0 ? lampState.x : role == 1 ? lampState.y : role == 2 ? lampState.z : role == 3 ? 1.0 - lampState.w : lampState.w";

interface InstancedLayer {
  mesh: InstancedMesh;
  opacity: InstancedBufferAttribute;
  lampState: InstancedBufferAttribute | null;
}

function createLayer(scene: Scene, geometry: BufferGeometry, material: Material, capacity: number, withLampState: boolean, castShadow: boolean): InstancedLayer {
  const opacity = new InstancedBufferAttribute(new Float32Array(capacity).fill(1), 1);
  opacity.setUsage(DynamicDrawUsage);
  geometry.setAttribute("instanceOpacity", opacity);
  let lampState: InstancedBufferAttribute | null = null;
  if (withLampState) {
    lampState = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    lampState.setUsage(DynamicDrawUsage);
    geometry.setAttribute("lampState", lampState);
  }
  const mesh = new InstancedMesh(geometry, material, capacity);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.count = 0;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return { mesh, opacity, lampState };
}

function paletteColour(palette: number[], seed: number, into: Color): Color {
  return into.setHex(palette[Math.floor(seed * palette.length) % palette.length]);
}

export interface VisibleBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

type RenderableVehicle = Pick<Vehicle, "kind" | "colourSeed" | "opacity" | "braking" | "indicator" | "x" | "z" | "headingX" | "headingZ" | "previousX" | "previousZ" | "previousHeadingX" | "previousHeadingZ"> & { state: string; elevation?: number; previousElevation?: number };

export class TrafficRenderer {
  private readonly bodies = new Map<VehicleKind, InstancedLayer>();
  private readonly lamps = new Map<VehicleKind, InstancedLayer>();
  private readonly beams = new Map<VehicleKind, InstancedMesh>();
  private readonly beamMaterial = new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
  private readonly pedestrians: InstancedLayer;
  private readonly signalPoles: InstancedLayer;
  private readonly signalLamps: InstancedLayer;
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly scale = new Vector3(1, 1, 1);
  private readonly upAxis = new Vector3(0, 1, 0);
  private readonly colour = new Color();
  private signalGraph: LaneGraph | null = null;
  private signalPlacements: Array<{ junctionKey: string; armDirection: 1 | 2 | 4 | 8 }> = [];

  constructor(scene: Scene) {
    const bodyMaterial = withInstanceOpacity(new MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 }));
    const vehicleLampMaterial = lampMaterial(VEHICLE_LAMP_ON, VEHICLE_LAMP_OFF, VEHICLE_ROLE_STATE);
    for (const kind of VEHICLE_KINDS) {
      this.bodies.set(kind, createLayer(scene, buildVehicleBodyGeometry(kind), bodyMaterial, VEHICLE_CAPACITY_PER_KIND, false, true));
      this.lamps.set(kind, createLayer(scene, buildVehicleLampGeometry(kind), vehicleLampMaterial, VEHICLE_CAPACITY_PER_KIND, true, false));
      const beam = new InstancedMesh(buildHeadlightBeamGeometry(kind), this.beamMaterial, VEHICLE_CAPACITY_PER_KIND);
      beam.instanceMatrix.setUsage(DynamicDrawUsage);
      beam.count = 0;
      beam.frustumCulled = false;
      beam.renderOrder = 3;
      scene.add(beam);
      this.beams.set(kind, beam);
    }
    const pedestrianMaterial = withInstanceOpacity(new MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 }));
    this.pedestrians = createLayer(scene, buildPedestrianGeometry(), pedestrianMaterial, PEDESTRIAN_CAPACITY, false, true);
    const poleMaterial = withInstanceOpacity(new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3 }));
    this.signalPoles = createLayer(scene, buildSignalPoleGeometry(), poleMaterial, SIGNAL_CAPACITY, false, true);
    this.signalLamps = createLayer(scene, buildSignalLampGeometry(), lampMaterial(SIGNAL_LAMP_ON, SIGNAL_LAMP_OFF, SIGNAL_ROLE_STATE), SIGNAL_CAPACITY, true, false);
  }

  update(traffic: TrafficSystem, interpolation: number, realTimeSeconds: number, visible: VisibleBounds): void {
    const underpasses = traffic.vehicles.underpasses;
    const liftOnBridges = (x: number, z: number) => bridgeElevationAt(underpasses, x, z);
    this.updateVehicles([traffic.vehicles.vehicles, traffic.highway.vehicles], [liftOnBridges, null], interpolation, realTimeSeconds, visible);
    this.updatePedestrians(traffic.pedestrians.pedestrians, liftOnBridges, interpolation);
    this.updateSignals(traffic);
  }

  private interpolatedPose(subject: { x: number; z: number; headingX: number; headingZ: number; previousX: number; previousZ: number; previousHeadingX: number; previousHeadingZ: number }, interpolation: number): { x: number; z: number; yaw: number } {
    const jumped = Math.hypot(subject.x - subject.previousX, subject.z - subject.previousZ) > TELEPORT_DISTANCE_METRES;
    const blend = jumped ? 1 : interpolation;
    const headingX = subject.previousHeadingX + (subject.headingX - subject.previousHeadingX) * blend;
    const headingZ = subject.previousHeadingZ + (subject.headingZ - subject.previousHeadingZ) * blend;
    return {
      x: subject.previousX + (subject.x - subject.previousX) * blend,
      z: subject.previousZ + (subject.z - subject.previousZ) * blend,
      yaw: Math.atan2(-headingZ, headingX),
    };
  }

  private updateVehicles(groups: ReadonlyArray<readonly RenderableVehicle[]>, lifts: ReadonlyArray<((x: number, z: number) => number) | null>, interpolation: number, realTimeSeconds: number, visible: VisibleBounds): void {
    const counts = new Map<VehicleKind, number>(VEHICLE_KINDS.map((kind) => [kind, 0]));
    const blinkOn = (realTimeSeconds * INDICATOR_BLINKS_PER_SECOND) % 1 < 0.5 ? 1 : 0;
    const lightsOn = nightGlow.value > HEADLIGHTS_ON_AT_NIGHT_AMOUNT;
    this.beamMaterial.opacity = nightGlow.value * HEADLIGHT_BEAM_STRENGTH;
    const beamCounts = new Map<VehicleKind, number>(VEHICLE_KINDS.map((kind) => [kind, 0]));
    for (const [groupIndex, vehicles] of groups.entries()) for (const vehicle of vehicles) {
      const lift = lifts[groupIndex];
      if (vehicle.x < visible.minX - CULLING_MARGIN_METRES || vehicle.x > visible.maxX + CULLING_MARGIN_METRES || vehicle.z < visible.minZ - CULLING_MARGIN_METRES || vehicle.z > visible.maxZ + CULLING_MARGIN_METRES) continue;
      const body = this.bodies.get(vehicle.kind)!;
      const lamp = this.lamps.get(vehicle.kind)!;
      const index = counts.get(vehicle.kind)!;
      if (index >= VEHICLE_CAPACITY_PER_KIND) continue;
      counts.set(vehicle.kind, index + 1);
      const pose = this.interpolatedPose(vehicle, interpolation);
      const elevation = Math.max(0, interpolatedElevation(vehicle, interpolation));
      this.position.set(pose.x, ASPHALT_SURFACE_HEIGHT + elevation + (lift ? lift(pose.x, pose.z) : 0), pose.z);
      this.rotation.setFromAxisAngle(this.upAxis, pose.yaw);
      this.matrix.compose(this.position, this.rotation, this.scale);
      body.mesh.setMatrixAt(index, this.matrix);
      lamp.mesh.setMatrixAt(index, this.matrix);
      body.mesh.setColorAt(index, FIXED_LIVERY_KINDS.includes(vehicle.kind) ? FIXED_LIVERY_COLOUR : paletteColour(PAINT_COLOURS, vehicle.colourSeed, this.colour));
      body.opacity.setX(index, vehicle.opacity);
      lamp.opacity.setX(index, vehicle.opacity);
      const running = vehicle.state !== "parked" && vehicle.opacity > 0.5;
      const headlights = lightsOn && running ? 1 : 0;
      const braking = vehicle.braking && vehicle.state !== "parked" ? 1 : headlights * TAIL_LIGHT_SHARE;
      lamp.lampState!.setXYZW(index, braking, vehicle.indicator === -1 || vehicle.indicator === 2 ? blinkOn : 0, vehicle.indicator === 1 || vehicle.indicator === 2 ? blinkOn : 0, headlights);
      if (headlights && elevation > -0.5) {
        const beamIndex = beamCounts.get(vehicle.kind)!;
        beamCounts.set(vehicle.kind, beamIndex + 1);
        this.beams.get(vehicle.kind)!.setMatrixAt(beamIndex, this.matrix);
      }
    }
    for (const kind of VEHICLE_KINDS) {
      const beam = this.beams.get(kind)!;
      beam.count = beamCounts.get(kind)!;
      beam.visible = beam.count > 0;
      beam.instanceMatrix.needsUpdate = true;
      const count = counts.get(kind)!;
      for (const layer of [this.bodies.get(kind)!, this.lamps.get(kind)!]) this.commit(layer, count);
    }
  }

  private updatePedestrians(pedestrians: Pedestrian[], lift: (x: number, z: number) => number, interpolation: number): void {
    const layer = this.pedestrians;
    let index = 0;
    for (const pedestrian of pedestrians) {
      if (index >= PEDESTRIAN_CAPACITY) break;
      const pose = this.interpolatedPose(pedestrian, interpolation);
      const bob = pedestrian.state === "walking" ? Math.abs(Math.sin(pedestrian.walkPhase)) * 0.05 : 0;
      this.position.set(pose.x, (pedestrian.onAsphalt ? ASPHALT_SURFACE_HEIGHT : ROAD_HEIGHTS.kerbTop) + bob + interpolatedElevation(pedestrian, interpolation) + lift(pose.x, pose.z), pose.z);
      this.rotation.setFromAxisAngle(this.upAxis, pose.yaw);
      this.scale.setScalar(pedestrian.heightScale);
      this.matrix.compose(this.position, this.rotation, this.scale);
      layer.mesh.setMatrixAt(index, this.matrix);
      layer.mesh.setColorAt(index, paletteColour(CLOTHING_COLOURS, pedestrian.colourSeed, this.colour));
      layer.opacity.setX(index, pedestrian.opacity);
      index++;
    }
    this.scale.setScalar(1);
    this.commit(layer, index);
  }

  private updateSignals(traffic: TrafficSystem): void {
    if (this.signalGraph !== traffic.graph) this.placeSignals(traffic.graph);
    const lamps = this.signalLamps;
    this.signalPlacements.forEach((placement, index) => {
      const offset = traffic.signalOffset(placement.junctionKey);
      const aspect = signalAspect(groupOfArm(placement.armDirection), traffic.time, offset);
      const walk = pedestrianWalkAllowed(placement.armDirection, traffic.time, offset) ? 1 : 0;
      lamps.lampState!.setXYZW(index, aspect === "red" ? 1 : 0, aspect === "amber" ? 1 : 0, aspect === "green" ? 1 : 0, walk);
    });
    lamps.lampState!.needsUpdate = true;
  }

  private placeSignals(graph: LaneGraph): void {
    this.signalGraph = graph;
    this.signalPlacements = [];
    let index = 0;
    for (const crossing of graph.crossings) {
      if (crossing.kind !== "signal" || !crossing.junctionKey || index >= SIGNAL_CAPACITY) continue;
      const outward = DIRECTION_STEP[crossing.armDirection];
      const rightOfOutward = { x: -outward.dz, z: outward.dx };
      const along = crossing.halfWidth + 0.9;
      const side = -(crossing.halfLength + 0.7);
      this.position.set(crossing.centre.x + outward.dx * along + rightOfOutward.x * side, ROAD_HEIGHTS.kerbTop, crossing.centre.z + outward.dz * along + rightOfOutward.z * side);
      this.rotation.setFromAxisAngle(this.upAxis, Math.atan2(-outward.dz, outward.dx));
      this.matrix.compose(this.position, this.rotation, this.scale);
      this.signalPoles.mesh.setMatrixAt(index, this.matrix);
      this.signalLamps.mesh.setMatrixAt(index, this.matrix);
      this.signalPlacements.push({ junctionKey: crossing.junctionKey, armDirection: crossing.armDirection });
      index++;
    }
    this.commit(this.signalPoles, index);
    this.commit(this.signalLamps, index);
  }

  private commit(layer: InstancedLayer, count: number): void {
    layer.mesh.count = count;
    layer.mesh.instanceMatrix.needsUpdate = true;
    if (layer.mesh.instanceColor) layer.mesh.instanceColor.needsUpdate = true;
    layer.opacity.needsUpdate = true;
    if (layer.lampState) layer.lampState.needsUpdate = true;
  }
}

function interpolatedElevation(body: { elevation?: number; previousElevation?: number }, interpolation: number): number {
  if (body.elevation === undefined) return 0;
  const previous = body.previousElevation ?? body.elevation;
  return previous + (body.elevation - previous) * interpolation;
}
