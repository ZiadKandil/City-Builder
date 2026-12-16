import { CanvasTexture, SRGBColorSpace } from "three";
import type { SignSpec } from "./modelKit";

const PIXELS_PER_METRE = 96;
const MAX_CANVAS_SIZE = 1024;
const cache = new Map<string, CanvasTexture>();

function drawClock(context: CanvasRenderingContext2D, size: number, background: string, foreground: string): void {
  const centre = size / 2;
  context.fillStyle = foreground;
  context.beginPath();
  context.arc(centre, centre, centre * 0.98, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = background;
  context.beginPath();
  context.arc(centre, centre, centre * 0.88, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = foreground;
  for (let hour = 0; hour < 12; hour++) {
    const angle = (hour / 12) * Math.PI * 2;
    context.lineWidth = size * (hour % 3 === 0 ? 0.035 : 0.018);
    context.beginPath();
    context.moveTo(centre + Math.sin(angle) * centre * 0.7, centre - Math.cos(angle) * centre * 0.7);
    context.lineTo(centre + Math.sin(angle) * centre * 0.82, centre - Math.cos(angle) * centre * 0.82);
    context.stroke();
  }
  context.lineCap = "round";
  context.lineWidth = size * 0.04;
  context.beginPath();
  context.moveTo(centre, centre);
  context.lineTo(centre + centre * 0.32, centre - centre * 0.3);
  context.stroke();
  context.lineWidth = size * 0.025;
  context.beginPath();
  context.moveTo(centre, centre);
  context.lineTo(centre - centre * 0.08, centre - centre * 0.62);
  context.stroke();
}

export function signTexture(sign: SignSpec): CanvasTexture {
  const key = `${sign.text}|${sign.width}|${sign.height}|${sign.background}|${sign.foreground}|${sign.style ?? "plain"}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const scale = Math.min(PIXELS_PER_METRE, MAX_CANVAS_SIZE / Math.max(sign.width, sign.height));
  const width = Math.max(16, Math.round(sign.width * scale));
  const height = Math.max(16, Math.round(sign.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  context.fillStyle = sign.background;
  context.fillRect(0, 0, width, height);
  if (sign.text === "clock") drawClock(context, Math.min(width, height), sign.background, sign.foreground);
  else {
    const vertical = height > width * 1.5;
    const family = sign.style === "serif" ? "Georgia, 'Times New Roman', serif" : "'Helvetica Neue', Arial, sans-serif";
    context.fillStyle = sign.foreground;
    context.textAlign = "center";
    context.textBaseline = "middle";
    if (sign.style === "neon") {
      context.shadowColor = sign.foreground;
      context.shadowBlur = height * 0.18;
    }
    if (vertical) {
      const letters = [...sign.text];
      const letterHeight = height / (letters.length + 0.5);
      context.font = `700 ${Math.floor(Math.min(letterHeight * 0.82, width * 0.8))}px ${family}`;
      letters.forEach((letter, index) => context.fillText(letter, width / 2, letterHeight * (index + 0.75)));
    } else {
      let fontSize = Math.floor(height * 0.66);
      context.font = `700 ${fontSize}px ${family}`;
      while (context.measureText(sign.text).width > width * 0.9 && fontSize > 6) {
        fontSize -= 2;
        context.font = `700 ${fontSize}px ${family}`;
      }
      context.fillText(sign.text, width / 2, height * 0.54);
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  cache.set(key, texture);
  return texture;
}
