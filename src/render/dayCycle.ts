import { Color, Vector3 } from "three";

export interface DaylightState {
  sunDirection: Vector3;
  sunColour: Color;
  sunIntensity: number;
  skyColour: Color;
  groundColour: Color;
  skyIntensity: number;
  background: Color;
  nightAmount: number;
}

const SUNRISE_MINUTE = 6 * 60;
const SUNSET_MINUTE = 19 * 60 + 30;
const LOWEST_SHADOW_ELEVATION = 0.32;
const MIDDAY_SUN_INTENSITY = 2.9;
const MOON_INTENSITY = 0.6;
const DAY_SKY_INTENSITY = 1.05;
const NIGHT_SKY_INTENSITY = 0.55;

const DAY_SUN = new Color(0xfff1dc);
const LOW_SUN = new Color(0xffad6b);
const MOON = new Color(0x9db4e0);
const DAY_SKY = new Color(0xdcecff);
const NIGHT_SKY = new Color(0x3a4f7a);
const DAY_GROUND = new Color(0x4b6a35);
const NIGHT_GROUND = new Color(0x1c2618);
const DAY_BACKGROUND = new Color(0xc9dde6);
const DUSK_BACKGROUND = new Color(0xe9a77f);
const NIGHT_BACKGROUND = new Color(0x101a2c);
const MOON_DIRECTION = new Vector3(0.35, 0.85, 0.4).normalize();

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function sunElevation(minuteOfDay: number): number {
  const dayLength = SUNSET_MINUTE - SUNRISE_MINUTE;
  const progress = (minuteOfDay - SUNRISE_MINUTE) / dayLength;
  if (progress >= 0 && progress <= 1) return Math.sin(Math.PI * progress);
  const nightLength = 24 * 60 - dayLength;
  const sinceSunset = (((minuteOfDay - SUNSET_MINUTE) % (24 * 60)) + 24 * 60) % (24 * 60);
  return -Math.sin(Math.PI * Math.min(1, sinceSunset / nightLength));
}

export function nightAmountAt(minuteOfDay: number): number {
  return 1 - smoothstep(-0.06, 0.28, sunElevation(minuteOfDay));
}

export function daylightAt(minuteOfDay: number, target: DaylightState): DaylightState {
  const elevation = sunElevation(minuteOfDay);
  const daylight = smoothstep(-0.1, 0.3, elevation);
  const dusk = Math.max(0, 1 - Math.abs(elevation) / 0.3);
  const progress = Math.min(1, Math.max(0, (minuteOfDay - SUNRISE_MINUTE) / (SUNSET_MINUTE - SUNRISE_MINUTE)));
  const azimuth = Math.PI * progress;
  const sunDirection = new Vector3(0.9 * Math.cos(azimuth), Math.max(elevation, LOWEST_SHADOW_ELEVATION) * 1.4, 0.35).normalize();
  target.sunDirection.copy(MOON_DIRECTION).lerp(sunDirection, daylight).normalize();
  target.sunColour.copy(MOON).lerp(LOW_SUN.clone().lerp(DAY_SUN, smoothstep(0.05, 0.5, elevation)), daylight);
  target.sunIntensity = MOON_INTENSITY + (MIDDAY_SUN_INTENSITY - MOON_INTENSITY) * daylight;
  target.skyColour.copy(NIGHT_SKY).lerp(DAY_SKY, daylight);
  target.groundColour.copy(NIGHT_GROUND).lerp(DAY_GROUND, daylight);
  target.skyIntensity = NIGHT_SKY_INTENSITY + (DAY_SKY_INTENSITY - NIGHT_SKY_INTENSITY) * daylight;
  target.background.copy(NIGHT_BACKGROUND).lerp(DAY_BACKGROUND, daylight).lerp(DUSK_BACKGROUND, dusk * 0.45);
  target.nightAmount = nightAmountAt(minuteOfDay);
  return target;
}

export function createDaylightState(): DaylightState {
  return { sunDirection: new Vector3(), sunColour: new Color(), sunIntensity: 0, skyColour: new Color(), groundColour: new Color(), skyIntensity: 0, background: new Color(), nightAmount: 0 };
}

export const nightGlow = { value: 0 };
