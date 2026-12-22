import { BoxGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Scene } from "three";
import { modelPlacement, type Building } from "../sim/buildings/buildingTypes";
import type { LandView } from "../sim/land/landTypes";
import { hashToUnit } from "../sim/random";
import { METRES_PER_TILE } from "../sim/units";
import { nearestWaterTile, poseAlong, routeFromStart, routeLength, waterReach, type RoutePoint, type WaterReach } from "../sim/tourism/waterRoutes";
import { facingRotation } from "./buildings/buildingRenderer";
import { cargoShipGeometry, sailingYachtGeometry } from "./buildings/tourismModels";

const MAXIMUM_PORTS = 2;
const MAXIMUM_MARINAS = 2;
const YACHTS_PER_MARINA = 3;
const BERTH_LOCAL_Z = -58;
const MARINA_EXIT_LOCAL_Z = -30;
const PORT_REACH_TILES = 6000;
const MARINA_REACH_TILES = 2500;
const SMALLEST_SAILING_WATER_TILES = 10;
const SHIP_METRES_PER_GAME_MINUTE = 12;
const YACHT_METRES_PER_GAME_MINUTE = 9;
const MINUTES_PER_WEEK = 7 * 24 * 60;
const SHORTEST_SHIP_CYCLE_MINUTES = 300;
const LONGEST_SHIP_CYCLE_MINUTES = 720;
const DOCKED_SHARE_OF_CYCLE = 0.4;
const DOCKING_BLEND_METRES = 70;
const YACHT_CYCLE_MINUTES = 240;
const YACHT_ANCHORED_MINUTES = 30;
const YACHT_NEAREST_TRIP_STEPS = 5;
const YACHT_FARTHEST_TRIP_STEPS = 20;

interface Berth {
  x: number;
  z: number;
  yaw: number;
}

interface PortRoute {
  signature: string;
  berth: Berth;
  inbound: RoutePoint[] | null;
  length: number;
}

interface MarinaWaters {
  signature: string;
  reach: WaterReach | null;
  destinations: Array<{ x: number; z: number }>;
}

interface YachtTrip {
  cycle: number;
  route: RoutePoint[];
  length: number;
}

function toWorld(building: Building, localX: number, localZ: number): { x: number; z: number } {
  const placement = modelPlacement(building);
  const angle = facingRotation(building.facing);
  return { x: placement.x + localX * Math.cos(angle) + localZ * Math.sin(angle), z: placement.z - localX * Math.sin(angle) + localZ * Math.cos(angle) };
}

function yawOf(headingX: number, headingZ: number): number {
  return Math.atan2(-headingZ, headingX);
}

function blendAngle(from: number, to: number, share: number): number {
  let difference = to - from;
  while (difference > Math.PI) difference -= Math.PI * 2;
  while (difference < -Math.PI) difference += Math.PI * 2;
  return from + difference * share;
}

export class ShippingRenderer {
  private readonly ships: Mesh[] = [];
  private readonly wakes: Mesh[] = [];
  private readonly yachts: Mesh[] = [];
  private readonly portRoutes = new Map<number, PortRoute>();
  private readonly marinaWaters = new Map<number, MarinaWaters>();
  private readonly yachtTrips = new Map<string, YachtTrip>();

  constructor(scene: Scene) {
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.05 });
    const wakeMaterial = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, depthWrite: false });
    const wakeGeometry = new BoxGeometry(1, 0.05, 1);
    const shipGeometry = cargoShipGeometry();
    const yachtGeometry = sailingYachtGeometry();
    for (let index = 0; index < MAXIMUM_PORTS; index++) {
      const ship = new Mesh(shipGeometry, material);
      ship.name = "cargo-ship";
      ship.castShadow = true;
      ship.visible = false;
      const wake = new Mesh(wakeGeometry, wakeMaterial);
      wake.visible = false;
      scene.add(ship, wake);
      this.ships.push(ship);
      this.wakes.push(wake);
    }
    for (let index = 0; index < MAXIMUM_MARINAS * YACHTS_PER_MARINA; index++) {
      const yacht = new Mesh(yachtGeometry, material);
      yacht.name = "sailing-yacht";
      yacht.castShadow = true;
      yacht.visible = false;
      scene.add(yacht);
      this.yachts.push(yacht);
    }
  }

  update(ports: readonly Building[], marinas: readonly Building[], land: LandView, shipsPerWeek: number, gameMinutes: number): void {
    const perPort = ports.length > 0 ? shipsPerWeek / ports.length : 0;
    for (let index = 0; index < this.ships.length; index++) this.updateShip(index, ports[index], land, perPort, gameMinutes);
    for (let index = 0; index < this.yachts.length; index++) this.updateYacht(index, marinas[Math.floor(index / YACHTS_PER_MARINA)], land, gameMinutes);
  }

  shipStates(): Array<{ x: number; z: number; visible: boolean }> {
    return this.ships.map((ship) => ({ x: ship.position.x, z: ship.position.z, visible: ship.visible }));
  }

  yachtStates(): Array<{ x: number; z: number; visible: boolean }> {
    return this.yachts.map((yacht) => ({ x: yacht.position.x, z: yacht.position.z, visible: yacht.visible }));
  }

  private portRoute(port: Building, land: LandView): PortRoute {
    const signature = `${land.version}:${port.x}:${port.z}:${port.facing}`;
    const cached = this.portRoutes.get(port.id);
    if (cached?.signature === signature) return cached;
    const berthPoint = toWorld(port, 0, BERTH_LOCAL_Z);
    const berth = { x: berthPoint.x, z: berthPoint.z, yaw: facingRotation(port.facing) };
    const startTile = nearestWaterTile(land, Math.floor(berth.x / METRES_PER_TILE), Math.floor(berth.z / METRES_PER_TILE));
    let inbound: RoutePoint[] | null = null;
    if (startTile) {
      const reach = waterReach(land, startTile, PORT_REACH_TILES);
      if (reach.steps.size >= SMALLEST_SAILING_WATER_TILES) {
        const outward = routeFromStart(reach, reach.farthest);
        inbound = [...outward].reverse();
        inbound[inbound.length - 1] = { x: berth.x, z: berth.z };
      }
    }
    const route = { signature, berth, inbound, length: inbound ? routeLength(inbound) : 0 };
    this.portRoutes.set(port.id, route);
    return route;
  }

  private updateShip(index: number, port: Building | undefined, land: LandView, shipsPerWeek: number, gameMinutes: number): void {
    const ship = this.ships[index];
    const wake = this.wakes[index];
    wake.visible = false;
    if (!port || shipsPerWeek <= 0) {
      ship.visible = false;
      return;
    }
    const route = this.portRoute(port, land);
    ship.visible = true;
    if (!route.inbound || route.length <= 0) {
      ship.position.set(route.berth.x, 0, route.berth.z);
      ship.rotation.set(0, route.berth.yaw, 0);
      return;
    }
    const sailMinutes = route.length / SHIP_METRES_PER_GAME_MINUTE;
    const cycle = Math.max(sailMinutes * 3, Math.min(LONGEST_SHIP_CYCLE_MINUTES, Math.max(SHORTEST_SHIP_CYCLE_MINUTES, MINUTES_PER_WEEK / shipsPerWeek)));
    const time = (gameMinutes + index * 333) % cycle;
    const departAt = sailMinutes + cycle * DOCKED_SHARE_OF_CYCLE;
    let distanceToBerth: number;
    let travelled: number;
    let outbound = false;
    if (time < sailMinutes) {
      travelled = (time / sailMinutes) * route.length;
      distanceToBerth = route.length - travelled;
    } else if (time < departAt) {
      ship.position.set(route.berth.x, 0, route.berth.z);
      ship.rotation.set(0, route.berth.yaw, 0);
      return;
    } else if (time < departAt + sailMinutes) {
      outbound = true;
      distanceToBerth = ((time - departAt) / sailMinutes) * route.length;
      travelled = route.length - distanceToBerth;
    } else {
      ship.visible = false;
      return;
    }
    const pose = poseAlong(route.inbound, travelled);
    let yaw = outbound ? yawOf(-pose.headingX, -pose.headingZ) : yawOf(pose.headingX, pose.headingZ);
    if (distanceToBerth < DOCKING_BLEND_METRES) yaw = blendAngle(yaw, route.berth.yaw, 1 - distanceToBerth / DOCKING_BLEND_METRES);
    ship.position.set(pose.x, 0, pose.z);
    ship.rotation.set(0, yaw, 0);
    wake.visible = distanceToBerth > 20;
    wake.position.set(pose.x - Math.cos(yaw) * 66, 0.08, pose.z + Math.sin(yaw) * 66);
    wake.rotation.set(0, yaw, 0);
    wake.scale.set(30, 1, 14);
  }

  private marinaWater(marina: Building, land: LandView): MarinaWaters {
    const signature = `${land.version}:${marina.x}:${marina.z}:${marina.facing}`;
    const cached = this.marinaWaters.get(marina.id);
    if (cached?.signature === signature) return cached;
    const exit = toWorld(marina, 0, MARINA_EXIT_LOCAL_Z);
    const startTile = nearestWaterTile(land, Math.floor(exit.x / METRES_PER_TILE), Math.floor(exit.z / METRES_PER_TILE));
    const reach = startTile ? waterReach(land, startTile, MARINA_REACH_TILES) : null;
    const destinations = reach ? [...reach.steps.values()].filter((entry) => entry.steps >= YACHT_NEAREST_TRIP_STEPS && entry.steps <= YACHT_FARTHEST_TRIP_STEPS).map((entry) => entry.tile) : [];
    const waters = { signature, reach, destinations };
    this.marinaWaters.set(marina.id, waters);
    for (const tripKey of [...this.yachtTrips.keys()]) if (tripKey.startsWith(`${marina.id}:`)) this.yachtTrips.delete(tripKey);
    return waters;
  }

  private updateYacht(index: number, marina: Building | undefined, land: LandView, gameMinutes: number): void {
    const yacht = this.yachts[index];
    if (!marina) {
      yacht.visible = false;
      return;
    }
    const waters = this.marinaWater(marina, land);
    if (!waters.reach || waters.destinations.length === 0) {
      yacht.visible = false;
      return;
    }
    const slot = index % YACHTS_PER_MARINA;
    const shifted = gameMinutes + slot * (YACHT_CYCLE_MINUTES / YACHTS_PER_MARINA) + marina.id * 17;
    const cycle = Math.floor(shifted / YACHT_CYCLE_MINUTES);
    const time = shifted - cycle * YACHT_CYCLE_MINUTES;
    const tripKey = `${marina.id}:${slot}`;
    let trip = this.yachtTrips.get(tripKey);
    if (!trip || trip.cycle !== cycle) {
      const destination = waters.destinations[Math.floor(hashToUnit(marina.id * 31 + slot, cycle, 7) * waters.destinations.length)];
      const route = routeFromStart(waters.reach, destination);
      trip = { cycle, route, length: routeLength(route) };
      this.yachtTrips.set(tripKey, trip);
    }
    const sailMinutes = trip.length / YACHT_METRES_PER_GAME_MINUTE;
    const bob = Math.sin(gameMinutes * 2.1 + index) * 0.12;
    let pose;
    let reverse = false;
    if (time < sailMinutes) pose = poseAlong(trip.route, (time / sailMinutes) * trip.length);
    else if (time < sailMinutes + YACHT_ANCHORED_MINUTES) pose = poseAlong(trip.route, trip.length);
    else if (time < sailMinutes * 2 + YACHT_ANCHORED_MINUTES) {
      reverse = true;
      pose = poseAlong(trip.route, trip.length - ((time - sailMinutes - YACHT_ANCHORED_MINUTES) / sailMinutes) * trip.length);
    } else {
      yacht.visible = false;
      return;
    }
    yacht.visible = true;
    yacht.position.set(pose.x, bob, pose.z);
    yacht.rotation.set(0, reverse ? yawOf(-pose.headingX, -pose.headingZ) : yawOf(pose.headingX, pose.headingZ), Math.sin(gameMinutes * 1.3 + index) * 0.04);
  }
}
