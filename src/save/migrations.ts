import { CURRENT_SAVE_VERSION, type SaveFile } from "./saveSchema";
import { createEmptyCityLifeStatistics, createEmptyServiceCoverage, createEmptyUtilityStatistics, SERVICE_KINDS } from "../sim/worldState";
import { isHighwayRow, NORTH_CONNECTION_ROW, SOUTH_CONNECTION_ROW } from "../sim/highway/highwayLayout";
import { NORTH, SOUTH } from "../sim/roads/roadTypes";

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

export const SAVE_MIGRATIONS: Record<number, SaveMigration> = {
  1: addCityAspectStatistics,
  2: addRoadNetwork,
  3: addTrafficControls,
  4: clearHighwayCorridor,
  5: addBuildings,
  6: addCityLife,
  7: addCapacityServicesAndUtilities,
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
