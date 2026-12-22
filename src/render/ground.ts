import { DataTexture, Mesh, MeshStandardMaterial, NearestFilter, PlaneGeometry, RGBAFormat, UnsignedByteType, type Vector3 } from "three";
import { BIOME_SURFACE, LAND_HALF_EXTENT_TILES, SURFACES, ZONE_KINDS, type LandView, type ZoneKind } from "../sim/land/landTypes";

const GROUND_SIZE_METRES = 90000;
const GROUND_RECENTRE_STEP_METRES = 512;

const NOISE_FUNCTIONS = /* glsl */ `
varying vec3 vGroundWorldPosition;
float vWaterAmountFragment = 0.0;
float groundHash(vec2 point) {
  point = fract(point * vec2(123.34, 456.21));
  point += dot(point, point + 45.32);
  return fract(point.x * point.y);
}
float groundNoise(vec2 point) {
  vec2 cell = floor(point);
  vec2 fraction = fract(point);
  vec2 smoothed = fraction * fraction * (3.0 - 2.0 * fraction);
  float a = groundHash(cell);
  float b = groundHash(cell + vec2(1.0, 0.0));
  float c = groundHash(cell + vec2(0.0, 1.0));
  float d = groundHash(cell + vec2(1.0, 1.0));
  return mix(mix(a, b, smoothed.x), mix(c, d, smoothed.x), smoothed.y);
}
float groundFractal(vec2 point) {
  float total = 0.0;
  float amplitude = 0.5;
  for (int octave = 0; octave < 4; octave++) {
    total += groundNoise(point) * amplitude;
    point *= 2.03;
    amplitude *= 0.5;
  }
  return total;
}
`;

export const groundGridOpacity = { value: 0 };
export const groundWaterTime = { value: 0 };

const LAND_TEXTURE_SIDE = LAND_HALF_EXTENT_TILES * 2;
const landTexels = new Uint8Array(LAND_TEXTURE_SIDE * LAND_TEXTURE_SIDE * 4);
const landTexture = new DataTexture(landTexels, LAND_TEXTURE_SIDE, LAND_TEXTURE_SIDE, RGBAFormat, UnsignedByteType);
landTexture.magFilter = NearestFilter;
landTexture.minFilter = NearestFilter;
landTexture.generateMipmaps = false;
landTexture.needsUpdate = true;
const outsideSurface = { value: 0 };
const landHalfExtent = { value: LAND_HALF_EXTENT_TILES };

export function paintGroundFromLand(land: LandView): void {
  const fallback = SURFACES.indexOf(BIOME_SURFACE[land.biome]);
  landTexels.fill(0);
  for (let index = 0; index < LAND_TEXTURE_SIDE * LAND_TEXTURE_SIDE; index++) landTexels[index * 4] = fallback;
  const changed = land as LandView & { all?: () => Iterable<{ x: number; z: number; surface?: string; water?: boolean; sea?: boolean; zone?: ZoneKind }> };
  for (const tile of changed.all?.() ?? []) {
    const column = tile.x + LAND_HALF_EXTENT_TILES;
    const row = tile.z + LAND_HALF_EXTENT_TILES;
    if (column < 0 || row < 0 || column >= LAND_TEXTURE_SIDE || row >= LAND_TEXTURE_SIDE) continue;
    const offset = (row * LAND_TEXTURE_SIDE + column) * 4;
    landTexels[offset] = tile.surface ? SURFACES.indexOf(tile.surface as (typeof SURFACES)[number]) : fallback;
    landTexels[offset + 1] = tile.water ? 255 : 0;
    landTexels[offset + 2] = tile.zone ? ZONE_KINDS.indexOf(tile.zone) + 1 : 0;
    landTexels[offset + 3] = tile.sea ? 255 : 0;
  }
  outsideSurface.value = fallback;
  landTexture.needsUpdate = true;
}

const SURFACE_COLOURS = /* glsl */ `
vec3 surfaceColour(float surface, float meadow, float patches) {
  if (surface < 0.5) {
    vec3 grass = mix(vec3(0.16, 0.36, 0.075), vec3(0.25, 0.46, 0.1), smoothstep(0.3, 0.75, meadow));
    grass = mix(grass, vec3(0.11, 0.27, 0.06), smoothstep(0.55, 0.85, patches) * 0.55);
    return mix(grass, vec3(0.4, 0.45, 0.16), smoothstep(0.62, 0.9, meadow * 0.6 + patches * 0.5) * 0.35);
  }
  if (surface < 1.5) return mix(vec3(0.09, 0.22, 0.06), vec3(0.2, 0.25, 0.09), smoothstep(0.35, 0.8, patches));
  if (surface < 2.5) return mix(vec3(0.78, 0.62, 0.38), vec3(0.86, 0.72, 0.47), smoothstep(0.25, 0.75, meadow)) * (0.94 + patches * 0.1);
  if (surface < 3.5) return mix(vec3(0.89, 0.81, 0.6), vec3(0.95, 0.89, 0.71), smoothstep(0.3, 0.8, patches));
  if (surface < 4.5) return mix(vec3(0.86, 0.9, 0.95), vec3(0.97, 0.98, 1.0), smoothstep(0.3, 0.8, meadow)) * (0.96 + patches * 0.05);
  return mix(vec3(0.42, 0.4, 0.37), vec3(0.56, 0.53, 0.49), smoothstep(0.3, 0.8, patches));
}
vec3 landSample(ivec2 tile) {
  ivec2 texel = tile + ivec2(int(uLandHalfExtent));
  if (texel.x < 0 || texel.y < 0 || texel.x >= int(uLandHalfExtent) * 2 || texel.y >= int(uLandHalfExtent) * 2) return vec3(uOutsideSurface, 0.0, 0.0);
  vec4 value = texelFetch(uLandTexture, texel, 0);
  return vec3(value.r * 255.0, value.g, value.a);
}
`;

export function createGround(): Mesh {
  const geometry = new PlaneGeometry(GROUND_SIZE_METRES, GROUND_SIZE_METRES, 1, 1);
  geometry.rotateX(-Math.PI / 2);
  const material = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGridOpacity = groundGridOpacity;
    shader.uniforms.uLandTexture = { value: landTexture };
    shader.uniforms.uOutsideSurface = outsideSurface;
    shader.uniforms.uLandHalfExtent = landHalfExtent;
    shader.uniforms.uWaterTime = groundWaterTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vGroundWorldPosition;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvGroundWorldPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uGridOpacity;\nuniform sampler2D uLandTexture;\nuniform float uOutsideSurface;\nuniform float uLandHalfExtent;\nuniform float uWaterTime;\n${NOISE_FUNCTIONS}\n${SURFACE_COLOURS}`)
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        vec2 groundPoint = vGroundWorldPosition.xz;
        float meadow = groundFractal(groundPoint / 180.0);
        float patches = groundFractal(groundPoint / 38.0 + 17.0);
        float grain = groundNoise(groundPoint / 2.2);
        vec2 tilePoint = groundPoint / 16.0 - 0.5;
        ivec2 baseTile = ivec2(floor(tilePoint));
        vec2 blend = smoothstep(0.3, 0.7, fract(tilePoint));
        vec3 s00 = landSample(baseTile);
        vec3 s10 = landSample(baseTile + ivec2(1, 0));
        vec3 s01 = landSample(baseTile + ivec2(0, 1));
        vec3 s11 = landSample(baseTile + ivec2(1, 1));
        float seaAmount = mix(mix(s00.z, s10.z, blend.x), mix(s01.z, s11.z, blend.x), blend.y);
        vec3 grassColour = mix(
          mix(surfaceColour(s00.x, meadow, patches), surfaceColour(s10.x, meadow, patches), blend.x),
          mix(surfaceColour(s01.x, meadow, patches), surfaceColour(s11.x, meadow, patches), blend.x),
          blend.y);
        float waterAmount = mix(mix(s00.y, s10.y, blend.x), mix(s01.y, s11.y, blend.x), blend.y);
        vWaterAmountFragment = waterAmount;
        float grainFade = clamp(1.0 - length(fwidth(groundPoint)) * 0.6, 0.0, 1.0);
        grassColour *= 1.0 + (grain - 0.5) * 0.14 * grainFade;
        vec2 gridDistance = abs(fract(groundPoint / 16.0 + 0.5) - 0.5) * 16.0;
        vec2 gridPixel = fwidth(groundPoint);
        vec2 gridLine = 1.0 - smoothstep(vec2(0.0), gridPixel * 1.3, gridDistance);
        float gridAmount = max(gridLine.x, gridLine.y) * uGridOpacity;
        ivec2 ownTile = ivec2(floor(groundPoint / 16.0));
        ivec2 ownTexel = ownTile + ivec2(int(uLandHalfExtent));
        if (ownTexel.x >= 0 && ownTexel.y >= 0 && ownTexel.x < int(uLandHalfExtent) * 2 && ownTexel.y < int(uLandHalfExtent) * 2) {
          float zone = texelFetch(uLandTexture, ownTexel, 0).b * 255.0;
          if (zone > 0.5) {
            vec3 zoneColour = zone < 1.5 ? vec3(0.36, 0.82, 0.42) : zone < 2.5 ? vec3(0.3, 0.62, 0.98) : vec3(0.98, 0.72, 0.22);
            vec2 inside = abs(fract(groundPoint / 16.0) - 0.5) * 16.0;
            float edge = smoothstep(6.6, 7.4, max(inside.x, inside.y));
            float stripes = step(0.5, fract((groundPoint.x + groundPoint.y) / 4.0));
            grassColour = mix(grassColour, zoneColour, 0.22 + stripes * 0.08 + edge * 0.45);
          }
        }
        if (waterAmount > 0.001) {
          float ripple = groundNoise(groundPoint / 5.0 + vec2(uWaterTime * 0.35, uWaterTime * 0.2)) * 0.5 + groundNoise(groundPoint / 11.0 - vec2(uWaterTime * 0.15, -uWaterTime * 0.25)) * 0.5;
          float depth = smoothstep(0.5, 1.0, waterAmount);
          vec3 water = mix(vec3(0.16, 0.42, 0.5), vec3(0.06, 0.24, 0.38), depth) * (0.9 + ripple * 0.22);
          float swell = groundNoise(groundPoint / 26.0 + vec2(uWaterTime * 0.09, uWaterTime * 0.05));
          vec3 seaWater = mix(vec3(0.1, 0.5, 0.58), vec3(0.02, 0.17, 0.36), smoothstep(0.55, 1.0, seaAmount)) * (0.88 + ripple * 0.16 + swell * 0.12);
          float foam = smoothstep(0.5, 0.62, waterAmount) * (1.0 - smoothstep(0.62, 0.8, waterAmount)) * smoothstep(0.55, 0.85, ripple) * seaAmount;
          water = mix(water, seaWater, smoothstep(0.2, 0.6, seaAmount));
          water = mix(water, vec3(0.93, 0.96, 0.97), foam * 0.7);
          vec3 shore = vec3(0.82, 0.74, 0.55);
          grassColour = mix(grassColour, shore, smoothstep(0.08, 0.35, waterAmount) * (1.0 - smoothstep(0.4, 0.55, waterAmount)));
          grassColour = mix(grassColour, water, smoothstep(0.42, 0.56, waterAmount));
        }
        diffuseColor.rgb = mix(grassColour, vec3(0.92, 0.98, 0.9), gridAmount * 0.45);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.18, smoothstep(0.42, 0.56, vWaterAmountFragment));`,
      );
  };
  const ground = new Mesh(geometry, material);
  ground.receiveShadow = true;
  ground.name = "ground";
  return ground;
}

export function followTarget(ground: Mesh, target: Vector3): void {
  ground.position.x = Math.round(target.x / GROUND_RECENTRE_STEP_METRES) * GROUND_RECENTRE_STEP_METRES;
  ground.position.z = Math.round(target.z / GROUND_RECENTRE_STEP_METRES) * GROUND_RECENTRE_STEP_METRES;
}
