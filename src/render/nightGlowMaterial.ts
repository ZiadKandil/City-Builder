import { Color, type Material } from "three";
import { nightGlow } from "./dayCycle";

export interface NightGlowOptions {
  glowingColours: number[];
  facadeColours?: number[];
  facadeLitShare?: number;
  facadeIntensity?: number;
  glowColour: number;
  intensity: number;
  litShare: number;
  cellSizeMetres: [number, number, number];
}

const COLOUR_MATCH_TOLERANCE = 0.025;
const FACADE_PANE_WIDTH_METRES = 2.2;
const FACADE_FLOOR_HEIGHT_METRES = 3.4;

function facadeGlow(count: number, options: NightGlowOptions): string {
  return `
          float facadeMatch = 0.0;
          for (int index = 0; index < ${count}; index++) facadeMatch = max(facadeMatch, 1.0 - step(${COLOUR_MATCH_TOLERANCE.toFixed(3)}, distance(vColor.rgb, facadeColours[index])));
          vec3 faceNormal = normalize(cross(dFdx(vGlowWorld), dFdy(vGlowWorld)));
          float across = abs(faceNormal.x) > 0.5 ? vGlowWorld.z : vGlowWorld.x;
          vec2 pane = vec2(across / ${FACADE_PANE_WIDTH_METRES.toFixed(2)}, vGlowWorld.y / ${FACADE_FLOOR_HEIGHT_METRES.toFixed(2)});
          vec2 inPane = fract(pane);
          float verticalFace = abs(faceNormal.y) < 0.5 ? 1.0 : 0.0;
          float framed = step(0.14, inPane.x) * step(inPane.x, 0.86) * step(0.22, inPane.y) * step(inPane.y, 0.82) * verticalFace;
          float faceId = floor(dot(faceNormal, vec3(1.0, 2.0, 3.0)) + 0.5) + floor(abs(faceNormal.x) > 0.5 ? vGlowWorld.x : vGlowWorld.z);
          float paneRandom = fract(sin(dot(vec3(floor(pane), faceId), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          float paneLit = step(paneRandom, ${(options.facadeLitShare ?? 0.35).toFixed(2)});
          totalEmissiveRadiance += glowColour * facadeMatch * framed * paneLit * nightGlow * ${(options.facadeIntensity ?? 0.6).toFixed(2)};`;
}

export function addNightGlow(material: Material, options: NightGlowOptions): void {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.uniforms.nightGlow = nightGlow;
    shader.uniforms.glowingColours = { value: options.glowingColours.map((hex) => new Color(hex)) };
    shader.uniforms.glowColour = { value: new Color(options.glowColour) };
    const facadeColours = options.facadeColours ?? [];
    shader.uniforms.facadeColours = { value: facadeColours.map((hex) => new Color(hex)) };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vGlowWorld;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vGlowWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vGlowWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vGlowWorld;
        uniform float nightGlow;
        uniform vec3 glowingColours[${options.glowingColours.length}];
        uniform vec3 glowColour;
        ${facadeColours.length > 0 ? `uniform vec3 facadeColours[${facadeColours.length}];` : ""}`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        if (nightGlow > 0.001) {
          float glowMatch = 0.0;
          for (int index = 0; index < ${options.glowingColours.length}; index++) glowMatch = max(glowMatch, 1.0 - step(${COLOUR_MATCH_TOLERANCE.toFixed(3)}, distance(vColor.rgb, glowingColours[index])));
          vec3 cell = floor(vGlowWorld / vec3(${options.cellSizeMetres.map((value) => value.toFixed(2)).join(", ")}));
          float cellRandom = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          float lit = step(cellRandom, ${options.litShare.toFixed(2)});
          totalEmissiveRadiance += glowColour * glowMatch * lit * nightGlow * ${options.intensity.toFixed(2)};
          ${facadeColours.length > 0 ? facadeGlow(facadeColours.length, options) : ""}
        }`,
      );
  };
  material.customProgramCacheKey = () => `night-glow-${options.glowingColours.join("-")}-${(options.facadeColours ?? []).join("-")}-${options.litShare}`;
  material.needsUpdate = true;
}
