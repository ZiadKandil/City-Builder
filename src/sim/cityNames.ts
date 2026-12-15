import type { RandomSource } from "./random";

const PREFIXES = ["North", "New", "Port", "East", "West", "Lake", "Fair", "Green", "Silver", "Stone", "Bright", "High"];
const ROOTS = ["haven", "field", "ridge", "brook", "wood", "vale", "crest", "mont", "ford", "bury", "shore", "gate"];
const STANDALONE = ["Alderhaven", "Corvella", "Maris Bay", "Rivenport", "Solmere", "Kestrel Point", "Velmont", "Ashbourne", "Lumen City", "Calderra", "Westmarch", "Brightwater"];

export const MAX_CITY_NAME_LENGTH = 18;

export function generateCityName(random: RandomSource): string {
  if (random() < 0.4) {
    return STANDALONE[Math.floor(random() * STANDALONE.length)];
  }
  const prefix = PREFIXES[Math.floor(random() * PREFIXES.length)];
  const root = ROOTS[Math.floor(random() * ROOTS.length)];
  return `${prefix}${root}`;
}

export function sanitiseCityName(input: string): string {
  const trimmed = input.replace(/\s+/g, " ").trim().slice(0, MAX_CITY_NAME_LENGTH);
  return trimmed.length > 0 ? trimmed : "New City";
}
