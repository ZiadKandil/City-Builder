import { BoxGeometry, BufferGeometry, CanvasTexture, CircleGeometry, CylinderGeometry, DoubleSide, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from "three";
import { mergePainted, paintGeometry } from "../geometryKit";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { STREET_LAMP_HEIGHT_METRES } from "../../sim/units";

const POLE_COLOUR = 0x737a82;
const LAMP_HEAD_COLOUR = 0x2f3338;
export const LENS_COLOUR = 0xfff3d6;
const LIGHT_POOL_RADIUS_METRES = 7;
const LAMP_HEAD_REACH_METRES = 1.75;

function lampArm(direction: 1 | -1): BufferGeometry[] {
  const arm = new BoxGeometry(1.7, 0.09, 0.09);
  arm.translate(direction * 0.85, STREET_LAMP_HEIGHT_METRES - 0.15, 0);
  const head = new BoxGeometry(0.7, 0.14, 0.3);
  head.translate(direction * 1.75, STREET_LAMP_HEIGHT_METRES - 0.2, 0);
  const lens = new BoxGeometry(0.55, 0.03, 0.22);
  lens.translate(direction * 1.75, STREET_LAMP_HEIGHT_METRES - 0.285, 0);
  return [paintGeometry(arm, POLE_COLOUR), paintGeometry(head, LAMP_HEAD_COLOUR), paintGeometry(lens, LENS_COLOUR)];
}

export function buildLampGeometry(variant: "single" | "double"): BufferGeometry {
  const pole = new CylinderGeometry(0.07, 0.11, STREET_LAMP_HEIGHT_METRES, 8, 1, true);
  pole.translate(0, STREET_LAMP_HEIGHT_METRES / 2, 0);
  const base = new CylinderGeometry(0.16, 0.18, 0.5, 8);
  base.translate(0, 0.25, 0);
  const parts = [paintGeometry(pole, POLE_COLOUR), paintGeometry(base, POLE_COLOUR), ...lampArm(1)];
  if (variant === "double") parts.push(...lampArm(-1));
  return mergePainted(parts);
}

export function buildLightPoolGeometry(variant: "single" | "double"): BufferGeometry {
  const pools = (variant === "double" ? [1, -1] : [1]).map((direction) => {
    const pool = new CircleGeometry(LIGHT_POOL_RADIUS_METRES, 28);
    pool.rotateX(-Math.PI / 2);
    pool.translate(direction * LAMP_HEAD_REACH_METRES, 0.09, 0);
    return pool;
  });
  return pools.length === 1 ? pools[0] : mergeGeometries(pools, false)!;
}

export function lightPoolTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.45, "rgba(255,255,255,0.55)");
  gradient.addColorStop(1, "rgba(0,0,0,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export function buildSignPoleGeometry(): BufferGeometry {
  const pole = new CylinderGeometry(0.035, 0.035, 2.6, 6, 1, true);
  pole.translate(0, 1.3, 0);
  const back = new BoxGeometry(0.03, 0.62, 0.62);
  back.translate(0, 2.35, 0);
  return mergePainted([paintGeometry(pole, 0x8a9098), paintGeometry(back, 0x9aa0a8)]);
}

function parkingSignTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, 64, 64);
  context.fillStyle = "#1d5fbf";
  context.fillRect(4, 4, 56, 56);
  context.fillStyle = "#ffffff";
  context.font = "bold 46px Arial, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("P", 32, 35);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export function buildSignFaceMesh(): { geometry: BufferGeometry; material: MeshStandardMaterial } {
  const geometry = new PlaneGeometry(0.6, 0.6);
  geometry.rotateY(Math.PI / 2);
  geometry.translate(0.02, 2.35, 0);
  const material = new MeshStandardMaterial({ map: parkingSignTexture(), roughness: 0.6, side: DoubleSide });
  return { geometry, material };
}
