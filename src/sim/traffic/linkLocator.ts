import type { LaneGraph } from "./laneGraph";

interface LocatorEntry {
  linkId: number;
  along: number;
  x: number;
  z: number;
  headingX: number;
  headingZ: number;
}

const CELL_METRES = 6;
const SAMPLE_SPACING_METRES = 1;

export interface LocatedLink {
  linkId: number;
  along: number;
  distance: number;
}

export class LinkLocator {
  private readonly cells = new Map<string, LocatorEntry[]>();

  constructor(graph: LaneGraph) {
    const sample = { x: 0, z: 0, headingX: 0, headingZ: 0 };
    for (const link of graph.links) {
      for (let along = 0; along <= link.path.length; along += SAMPLE_SPACING_METRES) {
        link.path.sample(along, sample);
        this.insert({ linkId: link.id, along, x: sample.x, z: sample.z, headingX: sample.headingX, headingZ: sample.headingZ });
      }
    }
  }

  private insert(entry: LocatorEntry): void {
    const key = `${Math.floor(entry.x / CELL_METRES)},${Math.floor(entry.z / CELL_METRES)}`;
    const bucket = this.cells.get(key);
    if (bucket) bucket.push(entry);
    else this.cells.set(key, [entry]);
  }

  locate(x: number, z: number, headingX: number, headingZ: number, maximumDistance: number, minimumHeadingDot = 0.7): LocatedLink | null {
    const cellX = Math.floor(x / CELL_METRES);
    const cellZ = Math.floor(z / CELL_METRES);
    let best: LocatedLink | null = null;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const entry of this.cells.get(`${cellX + dx},${cellZ + dz}`) ?? []) {
          if (entry.headingX * headingX + entry.headingZ * headingZ < minimumHeadingDot) continue;
          const distance = Math.hypot(entry.x - x, entry.z - z);
          if (distance > maximumDistance) continue;
          if (!best || distance < best.distance) best = { linkId: entry.linkId, along: entry.along, distance };
        }
      }
    }
    return best;
  }
}
