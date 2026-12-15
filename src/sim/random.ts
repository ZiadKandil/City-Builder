export type RandomSource = () => number;

export function createRandom(seed: number): RandomSource {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashIntegers(seed: number, a: number, b: number): number {
  let hash = (seed ^ 0x9e3779b9) >>> 0;
  hash = Math.imul(hash ^ (a | 0), 0x85ebca6b) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 13) ^ (b | 0), 0xc2b2ae35) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x27d4eb2f) >>> 0;
  return (hash ^ (hash >>> 15)) >>> 0;
}

export function hashToUnit(seed: number, a: number, b: number): number {
  return hashIntegers(seed, a, b) / 4294967296;
}

function smoothStep(t: number): number {
  return t * t * (3 - 2 * t);
}

export function valueNoise(seed: number, x: number, y: number): number {
  const cellX = Math.floor(x);
  const cellY = Math.floor(y);
  const fractionX = smoothStep(x - cellX);
  const fractionY = smoothStep(y - cellY);
  const topLeft = hashToUnit(seed, cellX, cellY);
  const topRight = hashToUnit(seed, cellX + 1, cellY);
  const bottomLeft = hashToUnit(seed, cellX, cellY + 1);
  const bottomRight = hashToUnit(seed, cellX + 1, cellY + 1);
  const top = topLeft + (topRight - topLeft) * fractionX;
  const bottom = bottomLeft + (bottomRight - bottomLeft) * fractionX;
  return top + (bottom - top) * fractionY;
}

export function fractalNoise(seed: number, x: number, y: number, octaves = 3): number {
  let total = 0;
  let amplitude = 1;
  let frequency = 1;
  let amplitudeSum = 0;
  for (let octave = 0; octave < octaves; octave++) {
    total += valueNoise(seed + octave * 1013, x * frequency, y * frequency) * amplitude;
    amplitudeSum += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }
  return total / amplitudeSum;
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 0xffffffff) >>> 0;
}
