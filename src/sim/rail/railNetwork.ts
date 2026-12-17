import { tileKey } from "../roads/roadTypes";
import { railKey, type RailTile } from "./railTypes";

export type RailChanges = Map<string, RailTile | null>;

export interface RailView {
  get(x: number, z: number): RailTile | undefined;
}

export class RailNetwork implements RailView {
  private readonly tiles = new Map<string, RailTile>();
  version = 0;

  constructor(initial: RailTile[] = []) {
    for (const tile of initial) this.tiles.set(railKey(tile), { ...tile });
  }

  get(x: number, z: number): RailTile | undefined {
    return this.tiles.get(tileKey(x, z));
  }

  get size(): number {
    return this.tiles.size;
  }

  all(): IterableIterator<RailTile> {
    return this.tiles.values();
  }

  apply(changes: RailChanges): RailChanges {
    const before: RailChanges = new Map();
    for (const [key, next] of changes) {
      const previous = this.tiles.get(key);
      before.set(key, previous ? { ...previous } : null);
      if (next) this.tiles.set(key, { ...next });
      else this.tiles.delete(key);
    }
    if (changes.size > 0) this.version++;
    return before;
  }

  serialise(): RailTile[] {
    return [...this.tiles.values()].map((tile) => ({ ...tile })).sort((first, second) => first.z - second.z || first.x - second.x);
  }
}

export class OverlayRailView implements RailView {
  constructor(private readonly base: RailView, private readonly changes: RailChanges) {}

  get(x: number, z: number): RailTile | undefined {
    const key = tileKey(x, z);
    if (this.changes.has(key)) return this.changes.get(key) ?? undefined;
    return this.base.get(x, z);
  }
}
