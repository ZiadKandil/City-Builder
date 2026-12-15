import { BoxGeometry, BufferGeometry, CanvasTexture, CylinderGeometry, SRGBColorSpace } from "three";
import { mergePainted, paintGeometry } from "../geometryKit";

export const HIGHWAY_COLOURS = {
  asphalt: 0x45484d,
  shoulder: 0x53565b,
  verge: 0x8b877c,
  marking: 0xf2f1ea,
  barrier: 0xc9c5ba,
  barrierShade: 0xaaa69b,
  guardrail: 0xb8bec5,
  post: 0x7c838b,
  gantry: 0x9aa1a8,
  signBack: 0x6f767d,
};

export const HIGHWAY_LAMP_HEIGHT_METRES = 12;
export const GANTRY_SIGN_BOTTOM_METRES = 5.3;
export const GANTRY_SIGN_HEIGHT_METRES = 2.8;

export function buildHighwayLampGeometry(): BufferGeometry {
  const pole = new CylinderGeometry(0.11, 0.18, HIGHWAY_LAMP_HEIGHT_METRES, 8, 1, true);
  pole.translate(0, HIGHWAY_LAMP_HEIGHT_METRES / 2, 0);
  const parts = [paintGeometry(pole, HIGHWAY_COLOURS.post)];
  for (const side of [-1, 1]) {
    const arm = new BoxGeometry(0.1, 0.1, 2.6);
    arm.translate(0, HIGHWAY_LAMP_HEIGHT_METRES - 0.25, side * 1.3);
    const head = new BoxGeometry(0.4, 0.16, 0.9);
    head.translate(0, HIGHWAY_LAMP_HEIGHT_METRES - 0.32, side * 2.75);
    const lens = new BoxGeometry(0.3, 0.03, 0.7);
    lens.translate(0, HIGHWAY_LAMP_HEIGHT_METRES - 0.41, side * 2.75);
    parts.push(paintGeometry(arm, HIGHWAY_COLOURS.post), paintGeometry(head, 0x2f3338), paintGeometry(lens, 0xfff3d6));
  }
  return mergePainted(parts);
}

export function buildGantryGeometry(span: number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const beamHeight = GANTRY_SIGN_BOTTOM_METRES + GANTRY_SIGN_HEIGHT_METRES / 2;
  for (const lateral of [0, span]) {
    const post = new BoxGeometry(0.45, beamHeight + 0.8, 0.45);
    post.translate(0, (beamHeight + 0.8) / 2, lateral);
    const footing = new BoxGeometry(0.9, 0.5, 0.9);
    footing.translate(0, 0.25, lateral);
    parts.push(paintGeometry(post, HIGHWAY_COLOURS.gantry), paintGeometry(footing, HIGHWAY_COLOURS.barrier));
  }
  for (const height of [beamHeight - 0.45, beamHeight + 0.45]) {
    const chord = new BoxGeometry(0.22, 0.22, span + 0.4);
    chord.translate(0.35, height, span / 2);
    parts.push(paintGeometry(chord, HIGHWAY_COLOURS.gantry));
  }
  return mergePainted(parts);
}

export function buildSignBackGeometry(width: number): BufferGeometry {
  const back = new BoxGeometry(0.12, GANTRY_SIGN_HEIGHT_METRES, width);
  back.translate(0.12, GANTRY_SIGN_BOTTOM_METRES + GANTRY_SIGN_HEIGHT_METRES / 2, 0);
  return mergePainted([paintGeometry(back, HIGHWAY_COLOURS.signBack)]);
}

export function signTexture(lines: Array<{ text: string; size: number }>, widthMetres: number, arrow: "up" | "exit"): CanvasTexture {
  const pixelsPerMetre = 64;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(widthMetres * pixelsPerMetre);
  canvas.height = Math.round(GANTRY_SIGN_HEIGHT_METRES * pixelsPerMetre);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#0d6a3c";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = "#ffffff";
  context.lineWidth = 6;
  context.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
  context.fillStyle = "#ffffff";
  context.textBaseline = "middle";
  const arrowSpace = 90;
  const textLeft = 30;
  let y = canvas.height / 2 - ((lines.length - 1) * 44) / 2;
  for (const line of lines) {
    context.font = `bold ${line.size}px Arial, Helvetica, sans-serif`;
    let text = line.text;
    while (context.measureText(text).width > canvas.width - textLeft - arrowSpace - 20 && text.length > 3) text = `${text.slice(0, -2)}…`;
    context.fillText(text, textLeft, y);
    y += 44;
  }
  const arrowX = canvas.width - 60;
  const arrowY = canvas.height / 2;
  context.save();
  context.translate(arrowX, arrowY);
  if (arrow === "exit") context.rotate(Math.PI / 4);
  context.beginPath();
  context.moveTo(0, -42);
  context.lineTo(26, -12);
  context.lineTo(9, -12);
  context.lineTo(9, 40);
  context.lineTo(-9, 40);
  context.lineTo(-9, -12);
  context.lineTo(-26, -12);
  context.closePath();
  context.fill();
  context.restore();
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
