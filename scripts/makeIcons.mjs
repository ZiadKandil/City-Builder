import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { mkdirSync } from "node:fs";

const outputDirectory = new URL("../public/icons/", import.meta.url);
mkdirSync(outputDirectory, { recursive: true });

function iconSvg(cornerRadius, inset) {
  const scale = (512 - inset * 2) / 512;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d3346"/><stop offset="1" stop-color="#18505a"/></linearGradient>
    <linearGradient id="lawn" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6fae4a"/><stop offset="1" stop-color="#3f7a2c"/></linearGradient>
  </defs>
  <rect width="512" height="512" rx="${cornerRadius}" fill="url(#sky)"/>
  <g transform="translate(${inset} ${inset}) scale(${scale})">
    <path d="M256 300 L460 400 L256 500 L52 400 Z" fill="url(#lawn)"/>
    <path d="M150 352 L362 456" stroke="#3b4550" stroke-width="34"/>
    <path d="M150 352 L362 456" stroke="#f4f1e6" stroke-width="3" stroke-dasharray="14 12"/>
    <g>
      <path d="M118 238 L188 272 L188 372 L118 338 Z" fill="#c9d3dc"/>
      <path d="M188 272 L248 242 L248 342 L188 372 Z" fill="#8fa0b0"/>
      <path d="M118 238 L178 208 L248 242 L188 272 Z" fill="#eef2f5"/>
    </g>
    <g>
      <path d="M232 128 L300 162 L300 384 L232 350 Z" fill="#e7dcc8"/>
      <path d="M300 162 L358 133 L358 355 L300 384 Z" fill="#b39f80"/>
      <path d="M232 128 L290 99 L358 133 L300 162 Z" fill="#fbf6ec"/>
      <path d="M244 160 L288 182 M244 196 L288 218 M244 232 L288 254 M244 268 L288 290 M244 304 L288 326" stroke="#5f7a8c" stroke-width="10"/>
    </g>
    <g>
      <path d="M330 262 L384 289 L384 404 L330 377 Z" fill="#3fc1a5"/>
      <path d="M384 289 L424 269 L424 384 L384 404 Z" fill="#26957e"/>
      <path d="M330 262 L370 242 L424 269 L384 289 Z" fill="#8ce3cf"/>
    </g>
    <circle cx="420" cy="420" r="26" fill="#2f6b2a"/><circle cx="96" cy="410" r="22" fill="#356f2d"/>
  </g>
</svg>`;
}

const browser = await chromium.launch();
const page = await browser.newPage();
const variants = [
  { file: "icon-512.png", size: 512, corner: 112, inset: 0 },
  { file: "icon-192.png", size: 192, corner: 112, inset: 0 },
  { file: "apple-touch-icon.png", size: 180, corner: 0, inset: 0 },
  { file: "icon-512-maskable.png", size: 512, corner: 0, inset: 60 },
];
for (const variant of variants) {
  await page.setViewportSize({ width: variant.size, height: variant.size });
  await page.setContent(`<html><body style="margin:0;background:transparent"><img style="width:${variant.size}px;height:${variant.size}px;display:block" src="data:image/svg+xml;base64,${Buffer.from(iconSvg(variant.corner, variant.inset)).toString("base64")}"></body></html>`);
  await page.screenshot({ path: new URL(variant.file, outputDirectory).pathname, omitBackground: true });
}
await browser.close();
