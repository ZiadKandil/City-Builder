import { CURRENT_SAVE_VERSION, type SaveFile } from "./saveSchema";
import { createEmptyCityLifeStatistics, createEmptyServiceCoverage, createEmptyUtilityStatistics, SERVICE_KINDS } from "../sim/worldState";
import { isHighwayRow, NORTH_CONNECTION_ROW, SOUTH_CONNECTION_ROW } from "../sim/highway/highwayLayout";
import { EAST, NORTH, SOUTH, WEST, type RoadTile } from "../sim/roads/roadTypes";
import { structureIdFor } from "../sim/roads/structures";

export type SaveMigration = (olderSave: Record<string, unknown>) => Record<string, unknown>;

function addCityAspectStatistics(save: Record<string, unknown>): Record<string, unknown> {
  const world = save.world as { statistics: Record<string, unknown> };
  world.statistics = {
    services: createEmptyServiceCoverage(),
    entertainmentVarietyCount: 0,
    trafficCongestionPercent: 0,
    pollutionPercent: 0,
    povertyPercent: 0,
    ...world.statistics,
  };
  return save;
}

function addRoadNetwork(save: Record<string, unknown>): Record<string, unknown> {
  const world = save.world as Record<string, unknown>;
  if (!Array.isArray(world.roads)) world.roads = [];
  return save;
}

function addTrafficControls(save: Record<string, unknown>): Record<string, unknown> {
  const world = save.world as { roads?: Array<Record<string, unknown>> };
  for (const tile of world.roads ?? []) {
    tile.trafficLights = tile.trafficLights === true;
    tile.crossing = tile.crossing === true;
  }
  return save;
}

function clearHighwayCorridor(save: Record<string, unknown>): Record<string, unknown> {
  const world = save.world as { roads?: Array<{ x: number; z: number; connections: number; cityGate?: boolean }> };
  const roads = (world.roads ?? []).filter((tile) => !isHighwayRow(tile.z));
  for (const tile of roads) {
    if (tile.z === SOUTH_CONNECTION_ROW) tile.connections &= ~NORTH;
    if (tile.z === NORTH_CONNECTION_ROW) tile.connections &= ~SOUTH;
    tile.cityGate = false;
  }
  world.roads = roads;
  return save;
}

function addBuildings(save: Record<string, unknown>): Record<string, unknown> {
  const world = save.world as Record<string, unknown>;
  if (!Array.isArray(world.buildings)) world.buildings = [];
  return save;
}

function addCityLife(save: Record<string, unknown>): Record<string, unknown> {
  const world = save.world as { statistics: Record<string, unknown>; buildings?: Array<Record<string, unknown>> };
  world.statistics = { ...createEmptyCityLifeStatistics(), ...world.statistics };
  for (const building of world.buildings ?? []) building.occupants = typeof building.occupants === "number" ? building.occupants : 0;
  return save;
}

function addCapacityServicesAndUtilities(save: Record<string, unknown>): Record<string, unknown> {
  const world = save.world as { statistics: Record<string, unknown> };
  const services = createEmptyServiceCoverage();
  const older = (world.statistics.services ?? {}) as Record<string, { capacityPercent?: number }>;
  for (const kind of SERVICE_KINDS) services[kind].capacityPercent = older[kind]?.capacityPercent ?? 0;
  world.statistics = { ...createEmptyUtilityStatistics(), ...world.statistics, services };
  return save;
}

interface OldSeparation {
  kind: "flyover" | "underpass";
  axis: "north-south" | "east-west";
  junctionX: number;
  junctionZ: number;
}

function convertJunctionSeparationsToStructures(save: Record<string, unknown>): Record<string, unknown> {
  const world = save.world as { roads?: Array<RoadTile & { separation?: OldSeparation }> };
  const roads = world.roads ?? [];
  const spans: RoadTile[] = [];
  const separated = roads.filter((tile) => tile.separation);
  const separations = new Map(separated.map((tile) => [tile, tile.separation!]));
  for (const tile of roads) {
    const separation = separations.get(tile);
    delete tile.separation;
    if (!separation) continue;
    const level = separation.kind === "flyover" ? 1 : -1;
    const structureId = structureIdFor(separation.junctionX, separation.junctionZ, level);
    const axisMask = separation.axis === "north-south" ? NORTH | SOUTH : EAST | WEST;
    const offset = separation.axis === "north-south" ? tile.z - separation.junctionZ : tile.x - separation.junctionX;
    if (offset === 0) {
      const rampNeighbour = separated.find((other) => other !== tile && Math.abs(other.x - tile.x) + Math.abs(other.z - tile.z) === 1);
      const profile = rampNeighbour ?? tile;
      spans.push({ x: tile.x, z: tile.z, level, structureId, connections: axisMask, kind: profile.kind, lanesPerDirection: profile.lanesPerDirection, pavement: level === 1 ? profile.pavement : false, parking: false });
      tile.connections &= ~axisMask;
      const crossNeighbour = roads.find((other) => !separations.has(other) && Math.abs(other.x - tile.x) + Math.abs(other.z - tile.z) === 1);
      if (crossNeighbour) Object.assign(tile, { kind: crossNeighbour.kind, lanesPerDirection: crossNeighbour.lanesPerDirection, pavement: crossNeighbour.pavement, parking: crossNeighbour.parking });
      delete tile.trafficLights;
      delete tile.roundabout;
      continue;
    }
    const towardsJunction = separation.axis === "north-south" ? (offset > 0 ? NORTH : SOUTH) : offset > 0 ? WEST : EAST;
    tile.ramp = { towards: towardsJunction, level, step: Math.abs(offset) === 1 ? 1 : 2 };
    tile.structureId = structureId;
    tile.parking = false;
    if (level === -1) tile.pavement = false;
  }
  world.roads = [...roads.filter((tile) => tile.connections !== 0 || tile.ramp), ...spans];
  return save;
}

function removeCityBuses(save: Record<string, unknown>): Record<string, unknown> {
  const world = save.world as { roads?: Array<{ busBay?: boolean }>; statistics?: Record<string, unknown> };
  for (const tile of world.roads ?? []) delete tile.busBay;
  if (world.statistics) delete world.statistics.commuteBusPercent;
  return save;
}

function addPublicTransport(save: Record<string, unknown>): Record<string, unknown> {
  const world = save.world as { statistics?: Record<string, unknown> };
  if (world.statistics) {
    world.statistics.commuteMetroPercent = 0;
    world.statistics.commuteBusPercent = 0;
  }
  return save;
}

function addRailways(save: Record<string, unknown>): Record<string, unknown> {
  const world = save.world as { statistics?: Record<string, unknown>; rails?: unknown };
  if (!Array.isArray(world.rails)) world.rails = [];
  if (world.statistics) world.statistics.commuteRailPercent = 0;
  return save;
}

function addLand(save: Record<string, unknown>): Record<string, unknown> {
  const world = save.world as { land?: unknown; biome?: unknown };
  if (!Array.isArray(world.land)) world.land = [];
  if (typeof world.biome !== "string") world.biome = "grassland";
  return save;
}

export const SAVE_MIGRATIONS: Record<number, SaveMigration> = {
  1: addCityAspectStatistics,
  2: addRoadNetwork,
  3: addTrafficControls,
  4: clearHighwayCorridor,
  5: addBuildings,
  6: addCityLife,
  7: addCapacityServicesAndUtilities,
  8: convertJunctionSeparationsToStructures,
  9: removeCityBuses,
  10: addPublicTransport,
  11: addRailways,
  12: addLand,
};

export class SaveTooNewError extends Error {
  constructor(public readonly foundVersion: number) {
    super(`This save was made by a newer version of the game (save version ${foundVersion}).`);
  }
}

export function migrateSave(rawSave: unknown, migrations: Record<number, SaveMigration> = SAVE_MIGRATIONS, targetVersion = CURRENT_SAVE_VERSION): SaveFile {
  if (typeof rawSave !== "object" || rawSave === null) throw new Error("Save data is unreadable.");
  let save = structuredClone(rawSave) as Record<string, unknown>;
  let version = typeof save.version === "number" ? save.version : 0;
  if (version > targetVersion) throw new SaveTooNewError(version);
  while (version < targetVersion) {
    const migrate = migrations[version];
    if (!migrate) throw new Error(`No upgrade path from save version ${version}.`);
    save = migrate(save);
    version += 1;
    save.version = version;
  }
  return save as unknown as SaveFile;
}
