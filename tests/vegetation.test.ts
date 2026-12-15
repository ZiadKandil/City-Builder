import { describe, expect, it } from "vitest";
import { generateTreesInChunk, TREE_TRUNK_RADIUS_METRES, VEGETATION_CHUNK_METRES } from "../src/sim/vegetation";

describe("vegetation", () => {
  it("is deterministic for a seed", () => {
    expect(generateTreesInChunk(5, 3, -2)).toEqual(generateTreesInChunk(5, 3, -2));
  });

  it("keeps every tree inside its own chunk", () => {
    for (let chunk = -3; chunk <= 3; chunk++) {
      for (const tree of generateTreesInChunk(9, chunk, chunk * 2)) {
        expect(Math.floor(tree.x / VEGETATION_CHUNK_METRES)).toBe(chunk);
        expect(Math.floor(tree.z / VEGETATION_CHUNK_METRES)).toBe(chunk * 2);
      }
    }
  });

  it("never places two trunks overlapping", () => {
    const trees = [];
    for (let chunkX = -4; chunkX <= 4; chunkX++) for (let chunkZ = -4; chunkZ <= 4; chunkZ++) trees.push(...generateTreesInChunk(77, chunkX, chunkZ));
    expect(trees.length).toBeGreaterThan(50);
    for (let first = 0; first < trees.length; first++) {
      for (let second = first + 1; second < trees.length; second++) {
        const a = trees[first];
        const b = trees[second];
        const gap = Math.hypot(a.x - b.x, a.z - b.z);
        expect(gap).toBeGreaterThan(TREE_TRUNK_RADIUS_METRES[a.species] * a.scale + TREE_TRUNK_RADIUS_METRES[b.species] * b.scale);
      }
    }
  });

  it("leaves open land around the starting point", () => {
    const nearStart = generateTreesInChunk(3, 0, 0).length + generateTreesInChunk(3, -1, -1).length;
    expect(nearStart).toBeLessThan(40);
  });
});
