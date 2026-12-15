import type { RoadView } from "./roadLayout";
import { tileKey, type RoadTile } from "./roadTypes";

export type RoadChanges = Map<string, RoadTile | null>;

export class RoadNetwork implements RoadView {
  private readonly tiles = new Map<string, RoadTile>();
  version = 0;

  constructor(initial: RoadTile[] = []) {
    for (const tile of initial) this.tiles.set(tileKey(tile.x, tile.z), { ...tile });
  }

  get(x: number, z: number): RoadTile | undefined {
    return this.tiles.get(tileKey(x, z));
  }

  getByKey(key: string): RoadTile | undefined {
    return this.tiles.get(key);
  }

  get size(): number {
    return this.tiles.size;
  }

  all(): IterableIterator<RoadTile> {
    return this.tiles.values();
  }

  apply(changes: RoadChanges): RoadChanges {
    const before: RoadChanges = new Map();
    for (const [key, next] of changes) {
      const previous = this.tiles.get(key);
      before.set(key, previous ? { ...previous } : null);
      if (next) this.tiles.set(key, { ...next });
      else this.tiles.delete(key);
    }
    if (changes.size > 0) this.version++;
    return before;
  }

  serialise(): RoadTile[] {
    return [...this.tiles.values()].map((tile) => ({ ...tile })).sort((first, second) => first.z - second.z || first.x - second.x);
  }
}

export class OverlayRoadView implements RoadView {
  constructor(private readonly base: RoadView, private readonly changes: RoadChanges) {}

  get(x: number, z: number): RoadTile | undefined {
    const key = tileKey(x, z);
    if (this.changes.has(key)) return this.changes.get(key) ?? undefined;
    return this.base.get(x, z);
  }
}
