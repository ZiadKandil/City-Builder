import type { Vehicle } from "../../src/sim/traffic/vehicles";
import type { Pedestrian } from "../../src/sim/traffic/pedestrians";

interface SolidBody {
  x: number;
  z: number;
  headingX: number;
  headingZ: number;
  length: number;
  width: number;
  opacity: number;
  elevation?: number;
}

const SEPARATE_LEVELS_METRES = 2;

function onDifferentLevels(first: { elevation?: number }, second: { elevation?: number }): boolean {
  return Math.abs((first.elevation ?? 0) - (second.elevation ?? 0)) > SEPARATE_LEVELS_METRES;
}

function corners(vehicle: SolidBody, shrink: number): Array<{ x: number; z: number }> {
  const halfLength = vehicle.length / 2 - shrink;
  const halfWidth = vehicle.width / 2 - shrink;
  const rightX = -vehicle.headingZ;
  const rightZ = vehicle.headingX;
  return [
    [halfLength, halfWidth],
    [halfLength, -halfWidth],
    [-halfLength, -halfWidth],
    [-halfLength, halfWidth],
  ].map(([along, across]) => ({ x: vehicle.x + vehicle.headingX * along + rightX * across, z: vehicle.z + vehicle.headingZ * along + rightZ * across }));
}

function separated(first: Array<{ x: number; z: number }>, second: Array<{ x: number; z: number }>): boolean {
  for (const shape of [first, second]) {
    for (let index = 0; index < shape.length; index++) {
      const a = shape[index];
      const b = shape[(index + 1) % shape.length];
      const axisX = -(b.z - a.z);
      const axisZ = b.x - a.x;
      const project = (points: Array<{ x: number; z: number }>) => points.map((point) => point.x * axisX + point.z * axisZ);
      const firstProjection = project(first);
      const secondProjection = project(second);
      if (Math.max(...firstProjection) < Math.min(...secondProjection) || Math.max(...secondProjection) < Math.min(...firstProjection)) return true;
    }
  }
  return false;
}

export function overlappingVehiclePairs<Body extends SolidBody>(vehicles: Body[], shrink = 0.15): Array<[Body, Body]> {
  const pairs: Array<[Body, Body]> = [];
  const solid = vehicles.filter((vehicle) => vehicle.opacity > 0.99);
  for (let first = 0; first < solid.length; first++) {
    for (let second = first + 1; second < solid.length; second++) {
      const a = solid[first];
      const b = solid[second];
      if (Math.hypot(a.x - b.x, a.z - b.z) > 9 || onDifferentLevels(a, b)) continue;
      if (!separated(corners(a, shrink), corners(b, shrink))) pairs.push([a, b]);
    }
  }
  return pairs;
}

export function pedestriansInsideVehicles(vehicles: Vehicle[], pedestrians: Pedestrian[]): Array<[Vehicle, Pedestrian]> {
  const hits: Array<[Vehicle, Pedestrian]> = [];
  for (const pedestrian of pedestrians) {
    if (pedestrian.opacity < 0.99) continue;
    for (const vehicle of vehicles) {
      if (vehicle.opacity < 0.99 || Math.abs(vehicle.elevation) > SEPARATE_LEVELS_METRES) continue;
      const offsetX = pedestrian.x - vehicle.x;
      const offsetZ = pedestrian.z - vehicle.z;
      const along = Math.abs(offsetX * vehicle.headingX + offsetZ * vehicle.headingZ);
      const across = Math.abs(-offsetX * vehicle.headingZ + offsetZ * vehicle.headingX);
      if (along < vehicle.length / 2 && across < vehicle.width / 2) hits.push([vehicle, pedestrian]);
    }
  }
  return hits;
}
