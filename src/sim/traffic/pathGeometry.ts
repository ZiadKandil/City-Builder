export interface PathPoint {
  x: number;
  z: number;
}

export interface PathSample {
  x: number;
  z: number;
  headingX: number;
  headingZ: number;
}

export class PolylinePath {
  readonly cumulative: number[];
  readonly length: number;

  constructor(readonly points: PathPoint[]) {
    this.cumulative = [0];
    for (let index = 1; index < points.length; index++) {
      const previous = points[index - 1];
      const current = points[index];
      this.cumulative.push(this.cumulative[index - 1] + Math.hypot(current.x - previous.x, current.z - previous.z));
    }
    this.length = this.cumulative[this.cumulative.length - 1];
  }

  get start(): PathPoint {
    return this.points[0];
  }

  get end(): PathPoint {
    return this.points[this.points.length - 1];
  }

  sample(distance: number, into: PathSample = { x: 0, z: 0, headingX: 1, headingZ: 0 }): PathSample {
    const clamped = Math.max(0, Math.min(this.length, distance));
    let low = 0;
    let high = this.cumulative.length - 1;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (this.cumulative[middle] <= clamped) low = middle;
      else high = middle;
    }
    const segmentStart = this.points[low];
    const segmentEnd = this.points[high];
    const segmentLength = this.cumulative[high] - this.cumulative[low] || 1;
    const fraction = (clamped - this.cumulative[low]) / segmentLength;
    into.x = segmentStart.x + (segmentEnd.x - segmentStart.x) * fraction;
    into.z = segmentStart.z + (segmentEnd.z - segmentStart.z) * fraction;
    into.headingX = (segmentEnd.x - segmentStart.x) / segmentLength;
    into.headingZ = (segmentEnd.z - segmentStart.z) / segmentLength;
    return into;
  }

  startHeading(): PathPoint {
    return unitVector(this.points[0], this.points[1]);
  }

  endHeading(): PathPoint {
    return unitVector(this.points[this.points.length - 2], this.points[this.points.length - 1]);
  }

  totalTurnRadians(): number {
    let total = 0;
    for (let index = 1; index < this.points.length - 1; index++) {
      const first = unitVector(this.points[index - 1], this.points[index]);
      const second = unitVector(this.points[index], this.points[index + 1]);
      total += Math.abs(Math.atan2(first.x * second.z - first.z * second.x, first.x * second.x + first.z * second.z));
    }
    return total;
  }

  closestDistanceTo(point: PathPoint): { distance: number; along: number } {
    let best = { distance: Infinity, along: 0 };
    for (let index = 1; index < this.points.length; index++) {
      const a = this.points[index - 1];
      const b = this.points[index];
      const segmentX = b.x - a.x;
      const segmentZ = b.z - a.z;
      const lengthSquared = segmentX * segmentX + segmentZ * segmentZ || 1;
      const t = Math.max(0, Math.min(1, ((point.x - a.x) * segmentX + (point.z - a.z) * segmentZ) / lengthSquared));
      const distance = Math.hypot(a.x + segmentX * t - point.x, a.z + segmentZ * t - point.z);
      if (distance < best.distance) best = { distance, along: this.cumulative[index - 1] + Math.sqrt(lengthSquared) * t };
    }
    return best;
  }
}

export function unitVector(from: PathPoint, to: PathPoint): PathPoint {
  const length = Math.hypot(to.x - from.x, to.z - from.z) || 1;
  return { x: (to.x - from.x) / length, z: (to.z - from.z) / length };
}

export function rightOf(heading: PathPoint): PathPoint {
  return { x: -heading.z, z: heading.x };
}

export function offsetPoint(origin: PathPoint, along: PathPoint, alongDistance: number, lateral: PathPoint, lateralDistance: number): PathPoint {
  return { x: origin.x + along.x * alongDistance + lateral.x * lateralDistance, z: origin.z + along.z * alongDistance + lateral.z * lateralDistance };
}

export function cubicBezierPoints(p0: PathPoint, p1: PathPoint, p2: PathPoint, p3: PathPoint, segments: number): PathPoint[] {
  const points: PathPoint[] = [];
  for (let index = 0; index <= segments; index++) {
    const t = index / segments;
    const u = 1 - t;
    points.push({
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      z: u * u * u * p0.z + 3 * u * u * t * p1.z + 3 * u * t * t * p2.z + t * t * t * p3.z,
    });
  }
  return points;
}

export function arcPoints(centre: PathPoint, from: PathPoint, to: PathPoint, segments: number): PathPoint[] {
  const startAngle = Math.atan2(from.z - centre.z, from.x - centre.x);
  let endAngle = Math.atan2(to.z - centre.z, to.x - centre.x);
  while (endAngle - startAngle > Math.PI) endAngle -= Math.PI * 2;
  while (startAngle - endAngle > Math.PI) endAngle += Math.PI * 2;
  const startRadius = Math.hypot(from.x - centre.x, from.z - centre.z);
  const endRadius = Math.hypot(to.x - centre.x, to.z - centre.z);
  const points: PathPoint[] = [];
  for (let index = 0; index <= segments; index++) {
    const t = index / segments;
    const angle = startAngle + (endAngle - startAngle) * t;
    const radius = startRadius + (endRadius - startRadius) * t;
    points.push({ x: centre.x + Math.cos(angle) * radius, z: centre.z + Math.sin(angle) * radius });
  }
  return points;
}

export function appendPoints(target: PathPoint[], addition: PathPoint[]): PathPoint[] {
  for (const point of addition) {
    const last = target[target.length - 1];
    if (last && Math.hypot(last.x - point.x, last.z - point.z) < 0.01) continue;
    target.push(point);
  }
  return target;
}

export function minimumDistanceBetween(first: PolylinePath, second: PolylinePath, step = 1): { distance: number; firstAlong: number; secondAlong: number } {
  let best = { distance: Infinity, firstAlong: 0, secondAlong: 0 };
  const sample: PathSample = { x: 0, z: 0, headingX: 0, headingZ: 0 };
  for (let along = 0; along <= first.length; along += step) {
    first.sample(along, sample);
    const closest = second.closestDistanceTo(sample);
    if (closest.distance < best.distance) best = { distance: closest.distance, firstAlong: along, secondAlong: closest.along };
  }
  return best;
}
