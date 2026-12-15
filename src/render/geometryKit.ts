import { BufferAttribute, BufferGeometry, Color } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { createRandom } from "../sim/random";

export function paintGeometry(geometry: BufferGeometry, colour: Color | number): BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const resolved = colour instanceof Color ? colour : new Color(colour);
  const vertexCount = flat.getAttribute("position").count;
  const colours = new Float32Array(vertexCount * 3);
  for (let index = 0; index < vertexCount; index++) {
    colours[index * 3] = resolved.r;
    colours[index * 3 + 1] = resolved.g;
    colours[index * 3 + 2] = resolved.b;
  }
  flat.setAttribute("color", new BufferAttribute(colours, 3));
  for (const name of Object.keys(flat.attributes)) {
    if (name !== "position" && name !== "normal" && name !== "color") flat.deleteAttribute(name);
  }
  return flat;
}

export function jitterVertices(geometry: BufferGeometry, amount: number, seed: number): BufferGeometry {
  const random = createRandom(seed);
  const positions = geometry.getAttribute("position");
  const offsets = new Map<string, [number, number, number]>();
  for (let index = 0; index < positions.count; index++) {
    const key = `${positions.getX(index).toFixed(3)},${positions.getY(index).toFixed(3)},${positions.getZ(index).toFixed(3)}`;
    let offset = offsets.get(key);
    if (!offset) {
      offset = [(random() - 0.5) * amount, (random() - 0.5) * amount, (random() - 0.5) * amount];
      offsets.set(key, offset);
    }
    positions.setXYZ(index, positions.getX(index) + offset[0], positions.getY(index) + offset[1], positions.getZ(index) + offset[2]);
  }
  positions.needsUpdate = true;
  return geometry;
}

export function mergePainted(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error("Could not merge model parts.");
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

export function shadeColour(hex: number, lightnessShift: number, saturationShift = 0): Color {
  const colour = new Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  colour.getHSL(hsl);
  return colour.setHSL(hsl.h, Math.min(1, Math.max(0, hsl.s + saturationShift)), Math.min(1, Math.max(0, hsl.l + lightnessShift)));
}
