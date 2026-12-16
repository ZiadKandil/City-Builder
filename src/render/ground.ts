import { Mesh, MeshStandardMaterial, PlaneGeometry, type Vector3 } from "three";

const GROUND_SIZE_METRES = 90000;
const GROUND_RECENTRE_STEP_METRES = 512;

const NOISE_FUNCTIONS = /* glsl */ `
varying vec3 vGroundWorldPosition;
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

export function createGround(): Mesh {
  const geometry = new PlaneGeometry(GROUND_SIZE_METRES, GROUND_SIZE_METRES, 1, 1);
  geometry.rotateX(-Math.PI / 2);
  const material = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGridOpacity = groundGridOpacity;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vGroundWorldPosition;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvGroundWorldPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uGridOpacity;\n${NOISE_FUNCTIONS}`)
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        vec2 groundPoint = vGroundWorldPosition.xz;
        float meadow = groundFractal(groundPoint / 180.0);
        float patches = groundFractal(groundPoint / 38.0 + 17.0);
        float grain = groundNoise(groundPoint / 2.2);
        vec3 lushGreen = vec3(0.16, 0.36, 0.075);
        vec3 freshGreen = vec3(0.25, 0.46, 0.1);
        vec3 deepGreen = vec3(0.11, 0.27, 0.06);
        vec3 dryGreen = vec3(0.4, 0.45, 0.16);
        vec3 grassColour = mix(lushGreen, freshGreen, smoothstep(0.3, 0.75, meadow));
        grassColour = mix(grassColour, deepGreen, smoothstep(0.55, 0.85, patches) * 0.55);
        grassColour = mix(grassColour, dryGreen, smoothstep(0.62, 0.9, meadow * 0.6 + patches * 0.5) * 0.35);
        float grainFade = clamp(1.0 - length(fwidth(groundPoint)) * 0.6, 0.0, 1.0);
        grassColour *= 1.0 + (grain - 0.5) * 0.14 * grainFade;
        vec2 gridDistance = abs(fract(groundPoint / 16.0 + 0.5) - 0.5) * 16.0;
        vec2 gridPixel = fwidth(groundPoint);
        vec2 gridLine = 1.0 - smoothstep(vec2(0.0), gridPixel * 1.3, gridDistance);
        float gridAmount = max(gridLine.x, gridLine.y) * uGridOpacity;
        diffuseColor.rgb = mix(grassColour, vec3(0.92, 0.98, 0.9), gridAmount * 0.45);`,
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
