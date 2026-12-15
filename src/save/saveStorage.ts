import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { migrateSave } from "./migrations";
import { CURRENT_SAVE_VERSION, type SaveFile, type SlotId } from "./saveSchema";
import type { WorldState } from "../sim/worldState";
import { dateFromElapsedMinutes, formatShortDate } from "../sim/calendar";

const DATABASE_NAME = "city-builder";
const DATABASE_VERSION = 1;

interface CityBuilderDatabase extends DBSchema {
  saves: { key: SlotId; value: SaveFile };
}

export interface SaveListing {
  slotId: SlotId;
  save: SaveFile | null;
  problem: string | null;
}

export class SaveStorage {
  private databasePromise: Promise<IDBPDatabase<CityBuilderDatabase>> | null = null;

  constructor(private readonly databaseName = DATABASE_NAME) {}

  private database(): Promise<IDBPDatabase<CityBuilderDatabase>> {
    if (!this.databasePromise) {
      this.databasePromise = openDB<CityBuilderDatabase>(this.databaseName, DATABASE_VERSION, {
        upgrade(database) {
          if (!database.objectStoreNames.contains("saves")) database.createObjectStore("saves");
        },
      });
    }
    return this.databasePromise;
  }

  async write(slotId: SlotId, world: WorldState, now = new Date()): Promise<SaveFile> {
    const save: SaveFile = {
      version: CURRENT_SAVE_VERSION,
      slotId,
      savedAtIso: now.toISOString(),
      summary: {
        cityName: world.cityName,
        population: world.statistics.population,
        dateLabel: formatShortDate(dateFromElapsedMinutes(world.elapsedGameMinutes)),
      },
      world: structuredClone(world),
    };
    const database = await this.database();
    await database.put("saves", save, slotId);
    return save;
  }

  async read(slotId: SlotId): Promise<SaveFile | null> {
    const database = await this.database();
    const raw = await database.get("saves", slotId);
    if (!raw) return null;
    const migrated = migrateSave(raw);
    if (raw.version !== migrated.version) await database.put("saves", migrated, slotId);
    return migrated;
  }

  async list(slotIds: SlotId[]): Promise<SaveListing[]> {
    const listings: SaveListing[] = [];
    for (const slotId of slotIds) {
      try {
        listings.push({ slotId, save: await this.read(slotId), problem: null });
      } catch (error) {
        listings.push({ slotId, save: null, problem: error instanceof Error ? error.message : "Unreadable save." });
      }
    }
    return listings;
  }

  async mostRecent(slotIds: SlotId[]): Promise<SaveFile | null> {
    const listings = await this.list(slotIds);
    let newest: SaveFile | null = null;
    for (const listing of listings) {
      if (listing.save && (!newest || listing.save.savedAtIso > newest.savedAtIso)) newest = listing.save;
    }
    return newest;
  }

  async copy(fromSlot: SlotId, toSlot: SlotId): Promise<void> {
    const database = await this.database();
    const raw = await database.get("saves", fromSlot);
    if (!raw) return;
    await database.put("saves", { ...raw, slotId: toSlot }, toSlot);
  }

  async remove(slotId: SlotId): Promise<void> {
    const database = await this.database();
    await database.delete("saves", slotId);
  }
}
