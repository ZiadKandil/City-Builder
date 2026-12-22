import { BIOME_SURFACE, landKey, type Biome, type LandTile, type LandView, type Surface, type ZoneKind } from "./landTypes";

export type LandChanges = Map<string, LandTile | null>;

export class LandMap implements LandView {
  private readonly tiles = new Map<string, LandTile>();
  version = 0;

  constructor(public biome: Biome = "grassland", initial: LandTile[] = []) {
    for (const tile of initial) this.tiles.set(landKey(tile.x, tile.z), { ...tile });
  }

  get(x: number, z: number): LandTile | undefined {
    return this.tiles.get(landKey(x, z));
  }

  surfaceAt(x: number, z: number): Surface {
    return this.tiles.get(landKey(x, z))?.surface ?? BIOME_SURFACE[this.biome];
  }

  isWater(x: number, z: number): boolean {
    return !!this.tiles.get(landKey(x, z))?.water;
  }

  zoneAt(x: number, z: number): ZoneKind | undefined {
    return this.tiles.get(landKey(x, z))?.zone;
  }

  heightAt(x: number, z: number): number {
    return this.tiles.get(landKey(x, z))?.height ?? 0;
  }

  all(): IterableIterator<LandTile> {
    return this.tiles.values();
  }

  apply(changes: LandChanges): LandChanges {
    const before: LandChanges = new Map();
    for (const [key, next] of changes) {
      const previous = this.tiles.get(key);
      before.set(key, previous ? { ...previous } : null);
      if (next && (next.surface !== undefined || next.water || next.height || next.zone)) this.tiles.set(key, { ...next });
      else this.tiles.delete(key);
    }
    if (changes.size > 0) this.version++;
    return before;
  }

  serialise(): LandTile[] {
    return [...this.tiles.values()].map((tile) => ({ ...tile })).sort((first, second) => first.z - second.z || first.x - second.x);
  }
}
