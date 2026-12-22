import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Vector3, type BufferGeometry, type Scene } from "three";
import { modelPlacement, type Building } from "../sim/buildings/buildingTypes";
import { facingRotation } from "./buildings/buildingRenderer";
import { mergePainted, paintGeometry } from "./geometryKit";

const MAXIMUM_AIRPORTS = 3;
const RUNWAY_LOCAL_Z = -42;
const TOUCHDOWN_X = 70;
const ROLL_OUT_X = -45;
const TAKEOFF_START_X = -82;
const LIFT_OFF_X = 25;
const APPROACH_START_X = 520;
const CLIMB_END_X = 560;
const APPROACH_HEIGHT = 150;
const CLIMB_HEIGHT = 190;
const LONGEST_FLIGHT_MINUTES = 7;
const PLANE_WHITE = 0xf3f4f6;
const PLANE_BELLY = 0xb8bec4;
const TAILS = [0x1f5fa8, 0xc8372d, 0x2b8a5e];

function box(width: number, height: number, depth: number, x: number, y: number, z: number, colour: number): BufferGeometry {
  const geometry = new BoxGeometry(width, height, depth);
  geometry.translate(x, y, z);
  return paintGeometry(geometry, colour);
}

function planeGeometry(tail: number): BufferGeometry {
  const engines = [-7, 7].map((z) => {
    const engine = new CylinderGeometry(1.1, 1.1, 3.2, 8);
    engine.rotateZ(Math.PI / 2);
    engine.translate(1.5, 1.4, z);
    return paintGeometry(engine, 0x9aa1a6);
  });
  return mergePainted([
    box(36, 3.8, 3.8, 0, 3, 0, PLANE_WHITE),
    box(34, 1, 3.4, 0, 1.6, 0, PLANE_BELLY),
    box(5, 0.7, 34, 0, 2.7, 0, PLANE_WHITE),
    box(3, 0.5, 12, -15.5, 4.8, 0, PLANE_WHITE),
    box(5, 6, 0.6, -15.5, 7.6, 0, tail),
    box(1.6, 1, 2.6, 17.4, 4.6, 0, 0x2a3540),
    ...engines,
  ]);
}

interface FlightPose {
  x: number;
  height: number;
  pitch: number;
  heading: 1 | -1;
}

function smooth(value: number): number {
  return value * value * (3 - 2 * value);
}

export function flightPose(phase: number, landing: boolean): FlightPose {
  if (landing) {
    if (phase < 0.62) {
      const progress = phase / 0.62;
      return { x: APPROACH_START_X + (TOUCHDOWN_X - APPROACH_START_X) * progress, height: APPROACH_HEIGHT * (1 - progress), pitch: 0.05, heading: -1 };
    }
    const progress = smooth((phase - 0.62) / 0.38);
    return { x: TOUCHDOWN_X + (ROLL_OUT_X - TOUCHDOWN_X) * progress, height: 0, pitch: 0, heading: -1 };
  }
  if (phase < 0.45) {
    const progress = phase / 0.45;
    return { x: TAKEOFF_START_X + (LIFT_OFF_X - TAKEOFF_START_X) * progress * progress, height: 0, pitch: 0, heading: 1 };
  }
  const progress = (phase - 0.45) / 0.55;
  return { x: LIFT_OFF_X + (CLIMB_END_X - LIFT_OFF_X) * progress, height: CLIMB_HEIGHT * progress * progress, pitch: 0.16, heading: 1 };
}

export class FlightRenderer {
  private readonly holders: Group[] = [];
  private readonly planes: Mesh[] = [];

  constructor(scene: Scene) {
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.1 });
    for (let index = 0; index < MAXIMUM_AIRPORTS; index++) {
      const holder = new Group();
      holder.name = "flights";
      holder.visible = false;
      const plane = new Mesh(planeGeometry(TAILS[index % TAILS.length]), material);
      plane.castShadow = true;
      holder.add(plane);
      scene.add(holder);
      this.holders.push(holder);
      this.planes.push(plane);
    }
  }

  update(airports: readonly Building[], flightsPerDay: number, gameMinutes: number): void {
    const perAirport = airports.length > 0 ? flightsPerDay / airports.length : 0;
    for (let index = 0; index < this.holders.length; index++) {
      const holder = this.holders[index];
      const airport = airports[index];
      if (!airport || perAirport <= 0) {
        holder.visible = false;
        continue;
      }
      const placement = modelPlacement(airport);
      holder.position.set(placement.x, 0, placement.z);
      holder.rotation.y = facingRotation(airport.facing);
      const interval = 1440 / perAirport;
      const duration = Math.min(LONGEST_FLIGHT_MINUTES, interval * 0.9);
      const shifted = gameMinutes + index * 97;
      const flightNumber = Math.floor(shifted / interval);
      const phase = (shifted - flightNumber * interval) / duration;
      holder.visible = phase < 1;
      if (!holder.visible) continue;
      const pose = flightPose(phase, flightNumber % 2 === 0);
      const plane = this.planes[index];
      plane.position.set(pose.x, pose.height + 0.2, RUNWAY_LOCAL_Z);
      plane.rotation.set(0, pose.heading === 1 ? 0 : Math.PI, pose.pitch);
    }
  }

  planePosition(index: number): { x: number; y: number; z: number } | null {
    if (!this.holders[index]?.visible) return null;
    const position = this.planes[index].getWorldPosition(new Vector3());
    return { x: position.x, y: position.y, z: position.z };
  }
}
