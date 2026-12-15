import { CURRENT_SAVE_VERSION } from "../src/save/saveSchema";
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { migrateSave, SaveTooNewError, type SaveMigration } from "../src/save/migrations";
import { SaveStorage } from "../src/save/saveStorage";
import { createNewWorld } from "../src/sim/worldState";

let databaseCounter = 0;
function freshStorage() {
  databaseCounter++;
  return new SaveStorage(`test-db-${databaseCounter}`);
}

describe("save migrations", () => {
  it("upgrades an old save through every step in order", () => {
    const migrations: Record<number, SaveMigration> = {
      1: (save) => ({ ...save, addedInTwo: "yes" }),
      2: (save) => ({ ...save, renamedInThree: save.addedInTwo, addedInTwo: undefined }),
    };
    const result = migrateSave({ version: 1, world: {} }, migrations, 3) as unknown as Record<string, unknown>;
    expect(result.version).toBe(3);
    expect(result.renamedInThree).toBe("yes");
  });

  it("refuses saves from a newer game version instead of corrupting them", () => {
    expect(() => migrateSave({ version: 99 })).toThrow(SaveTooNewError);
  });

  it("does not mutate the original object", () => {
    const original = { version: 1, world: { cityName: "A" } };
    migrateSave(original, { 1: (save) => ({ ...save, extra: 1 }) }, 2);
    expect(original).toEqual({ version: 1, world: { cityName: "A" } });
  });
});

describe("save storage", () => {
  it("writes and reads a city back intact", async () => {
    const storage = freshStorage();
    const world = createNewWorld(7, "Maris Bay", "city-1", "2026-12-15T00:00:00.000Z");
    world.elapsedGameMinutes = 5000;
    await storage.write("slot-2", world);
    const loaded = await storage.read("slot-2");
    expect(loaded?.world).toEqual(world);
    expect(loaded?.summary.cityName).toBe("Maris Bay");
  });

  it("finds the most recent save", async () => {
    const storage = freshStorage();
    await storage.write("slot-1", createNewWorld(1, "Older", "a", ""), new Date("2026-01-01"));
    await storage.write("auto", createNewWorld(2, "Newer", "b", ""), new Date("2026-06-01"));
    const newest = await storage.mostRecent(["auto", "slot-1"]);
    expect(newest?.summary.cityName).toBe("Newer");
  });

  it("keeps the previous autosave when copied", async () => {
    const storage = freshStorage();
    await storage.write("auto", createNewWorld(3, "Old Town", "c", ""));
    await storage.copy("auto", "previous-auto");
    expect((await storage.read("previous-auto"))?.summary.cityName).toBe("Old Town");
  });
});

describe("real save upgrades", () => {
  it("upgrades a first-version save to include safety, health and other city aspects", () => {
    const firstVersionSave = {
      version: 1,
      slotId: "slot-1",
      savedAtIso: "2026-12-15T00:00:00.000Z",
      summary: { cityName: "Old City", population: 0, dateLabel: "1 Jan 2027" },
      world: {
        cityId: "c",
        cityName: "Old City",
        seed: 1,
        foundedAtIso: "",
        elapsedGameMinutes: 900,
        speed: 1,
        camera: { targetX: 5, targetZ: 6, viewHeightMetres: 200, rotationQuarterTurns: 1 },
        statistics: { population: 0, housingCapacity: 0, jobsFilled: 0, jobsTotal: 0, parkingUsed: 0, parkingTotal: 0, happinessPercent: null, monthlyBalanceUsd: 0, monthlyIncomeUsd: 0, monthlyUpkeepUsd: 0 },
      },
    };
    const upgraded = migrateSave(firstVersionSave);
    expect(upgraded.version).toBe(CURRENT_SAVE_VERSION);
    expect(upgraded.world.roads).toEqual([]);
    expect(upgraded.world.statistics.services.police).toEqual({ coveredHomesPercent: 0, capacityPercent: 0 });
    expect(upgraded.world.statistics.services.health).toBeDefined();
    expect(upgraded.world.elapsedGameMinutes).toBe(900);
    expect(upgraded.world.camera.rotationQuarterTurns).toBe(1);
  });

  it("keeps roads from a version-3 save and gives every tile traffic-control flags", () => {
    const roadsSave = {
      version: 3,
      slotId: "auto",
      savedAtIso: "2026-12-15T00:00:00.000Z",
      summary: { cityName: "Road Town", population: 0, dateLabel: "1 Jan 2027" },
      world: {
        cityId: "r",
        cityName: "Road Town",
        seed: 2,
        foundedAtIso: "",
        elapsedGameMinutes: 0,
        speed: 1,
        camera: { targetX: 0, targetZ: 0, viewHeightMetres: 200, rotationQuarterTurns: 0 },
        statistics: {},
        roads: [{ x: 1, z: 2, kind: "street", connections: 10, pavement: true, parking: false, lanesPerDirection: 1 }],
      },
    };
    const upgraded = migrateSave(roadsSave);
    expect(upgraded.version).toBe(CURRENT_SAVE_VERSION);
    expect(upgraded.world.roads).toEqual([{ x: 1, z: 2, kind: "street", connections: 10, pavement: true, parking: false, lanesPerDirection: 1, trafficLights: false, crossing: false, cityGate: false }]);
  });

  it("clears roads that sat where the highway now runs when upgrading a version-4 save", () => {
    const tile = (x: number, z: number, connections: number) => ({ x, z, kind: "street", connections, pavement: true, parking: false, lanesPerDirection: 1, trafficLights: false, crossing: false });
    const save = {
      version: 4,
      slotId: "auto",
      savedAtIso: "2026-12-15T00:00:00.000Z",
      summary: { cityName: "Old Town", population: 0, dateLabel: "1 Jan 2027" },
      world: {
        cityId: "o",
        cityName: "Old Town",
        seed: 3,
        foundedAtIso: "",
        elapsedGameMinutes: 0,
        speed: 1,
        camera: { targetX: 0, targetZ: 0, viewHeightMetres: 200, rotationQuarterTurns: 0 },
        statistics: {},
        roads: [tile(0, -13, 5), tile(0, -12, 5), tile(0, -11, 5), tile(0, -10, 1)],
      },
    };
    const upgraded = migrateSave(save);
    expect(upgraded.version).toBe(CURRENT_SAVE_VERSION);
    expect(upgraded.world.roads.map((road) => [road.x, road.z, road.connections])).toEqual([[0, -11, 4], [0, -10, 1]]);
  });
});
