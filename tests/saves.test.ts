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
