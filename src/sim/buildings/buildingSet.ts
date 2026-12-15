import { tileKey } from "../roads/roadTypes";
import { footprintTiles, type Building, type BuildingChanges } from "./buildingTypes";

export interface BuildingView {
  get(id: number): Building | undefined;
  atTile(x: number, z: number): Building | undefined;
  all(): Iterable<Building>;
}

export class BuildingSet implements BuildingView {
  private readonly byId = new Map<number, Building>();
  private readonly tileIndex = new Map<string, number>();
  version = 0;

  constructor(initial: Building[] = []) {
    for (const building of initial) this.insert({ ...building });
  }

  get size(): number {
    return this.byId.size;
  }

  get(id: number): Building | undefined {
    return this.byId.get(id);
  }

  atTile(x: number, z: number): Building | undefined {
    const id = this.tileIndex.get(tileKey(x, z));
    return id === undefined ? undefined : this.byId.get(id);
  }

  all(): IterableIterator<Building> {
    return this.byId.values();
  }

  nextId(): number {
    let highest = 0;
    for (const id of this.byId.keys()) highest = Math.max(highest, id);
    return highest + 1;
  }

  apply(changes: BuildingChanges): BuildingChanges {
    const before: BuildingChanges = new Map();
    for (const [id, next] of changes) {
      const previous = this.byId.get(id);
      before.set(id, previous ? { ...previous } : null);
      if (previous) this.remove(previous);
      if (next) this.insert({ ...next });
    }
    if (changes.size > 0) this.version++;
    return before;
  }

  serialise(): Building[] {
    return [...this.byId.values()].map((building) => ({ ...building })).sort((first, second) => first.id - second.id);
  }

  private insert(building: Building): void {
    this.byId.set(building.id, building);
    for (const tile of footprintTiles(building)) this.tileIndex.set(tileKey(tile.x, tile.z), building.id);
  }

  private remove(building: Building): void {
    this.byId.delete(building.id);
    for (const tile of footprintTiles(building)) {
      const key = tileKey(tile.x, tile.z);
      if (this.tileIndex.get(key) === building.id) this.tileIndex.delete(key);
    }
  }
}

export class OverlayBuildingView implements BuildingView {
  constructor(private readonly base: BuildingView, private readonly changes: BuildingChanges) {}

  get(id: number): Building | undefined {
    if (this.changes.has(id)) return this.changes.get(id) ?? undefined;
    return this.base.get(id);
  }

  atTile(x: number, z: number): Building | undefined {
    for (const [, building] of this.changes) {
      if (building && footprintTiles(building).some((tile) => tile.x === x && tile.z === z)) return building;
    }
    const found = this.base.atTile(x, z);
    return found && !this.changes.has(found.id) ? found : undefined;
  }

  *all(): Iterable<Building> {
    for (const building of this.base.all()) if (!this.changes.has(building.id)) yield building;
    for (const [, building] of this.changes) if (building) yield building;
  }
}
