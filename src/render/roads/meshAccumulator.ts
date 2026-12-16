import { BufferAttribute, BufferGeometry, Color } from "three";

export interface PlanarPoint {
  x: number;
  z: number;
}

const scratchColour = new Color();

export class MeshAccumulator {
  private positions: number[] = [];
  private normals: number[] = [];
  private colours: number[] = [];

  get isEmpty(): boolean {
    return this.positions.length === 0;
  }

  lift: ((x: number, z: number) => number) | null = null;

  private vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, colour: Color): void {
    this.positions.push(x, y + (this.lift ? this.lift(x, z) : 0), z);
    this.normals.push(nx, ny, nz);
    this.colours.push(colour.r, colour.g, colour.b);
  }

  triangle(a: PlanarPoint, b: PlanarPoint, c: PlanarPoint, y: number, colour: number | Color): void {
    const resolved = colour instanceof Color ? colour : scratchColour.setHex(colour);
    const cross = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    if (cross > 0) {
      this.vertex(a.x, y, a.z, 0, 1, 0, resolved);
      this.vertex(c.x, y, c.z, 0, 1, 0, resolved);
      this.vertex(b.x, y, b.z, 0, 1, 0, resolved);
    } else {
      this.vertex(a.x, y, a.z, 0, 1, 0, resolved);
      this.vertex(b.x, y, b.z, 0, 1, 0, resolved);
      this.vertex(c.x, y, c.z, 0, 1, 0, resolved);
    }
  }

  flatPolygon(points: PlanarPoint[], y: number, colour: number | Color): void {
    for (let index = 1; index < points.length - 1; index++) this.triangle(points[0], points[index], points[index + 1], y, colour);
  }

  wall(a: PlanarPoint, b: PlanarPoint, bottom: number, top: number, colour: number | Color, outward: PlanarPoint): void {
    const resolved = colour instanceof Color ? colour : scratchColour.setHex(colour);
    let nx = -(b.z - a.z);
    let nz = b.x - a.x;
    const length = Math.hypot(nx, nz) || 1;
    nx /= length;
    nz /= length;
    const midX = (a.x + b.x) / 2;
    const midZ = (a.z + b.z) / 2;
    let first = a;
    let second = b;
    if ((outward.x - midX) * nx + (outward.z - midZ) * nz < 0) {
      nx = -nx;
      nz = -nz;
      first = b;
      second = a;
    }
    this.vertex(first.x, bottom, first.z, nx, 0, nz, resolved);
    this.vertex(second.x, bottom, second.z, nx, 0, nz, resolved);
    this.vertex(second.x, top, second.z, nx, 0, nz, resolved);
    this.vertex(first.x, bottom, first.z, nx, 0, nz, resolved);
    this.vertex(second.x, top, second.z, nx, 0, nz, resolved);
    this.vertex(first.x, top, first.z, nx, 0, nz, resolved);
  }

  slopedWall(a: PlanarPoint, b: PlanarPoint, bottomA: number, bottomB: number, topA: number, topB: number, colour: number | Color, outward: PlanarPoint): void {
    const resolved = colour instanceof Color ? colour : scratchColour.setHex(colour);
    let nx = -(b.z - a.z);
    let nz = b.x - a.x;
    const length = Math.hypot(nx, nz) || 1;
    nx /= length;
    nz /= length;
    const midX = (a.x + b.x) / 2;
    const midZ = (a.z + b.z) / 2;
    let first = { point: a, bottom: bottomA, top: topA };
    let second = { point: b, bottom: bottomB, top: topB };
    if ((outward.x - midX) * nx + (outward.z - midZ) * nz < 0) {
      nx = -nx;
      nz = -nz;
      [first, second] = [second, first];
    }
    const savedLift = this.lift;
    this.lift = null;
    this.vertex(first.point.x, first.bottom, first.point.z, nx, 0, nz, resolved);
    this.vertex(second.point.x, second.bottom, second.point.z, nx, 0, nz, resolved);
    this.vertex(second.point.x, second.top, second.point.z, nx, 0, nz, resolved);
    this.vertex(first.point.x, first.bottom, first.point.z, nx, 0, nz, resolved);
    this.vertex(second.point.x, second.top, second.point.z, nx, 0, nz, resolved);
    this.vertex(first.point.x, first.top, first.point.z, nx, 0, nz, resolved);
    this.lift = savedLift;
  }

  slab(points: PlanarPoint[], bottom: number, top: number, topColour: number | Color, sideColour: number | Color): void {
    this.flatPolygon(points, top, topColour);
    let centreX = 0;
    let centreZ = 0;
    for (const point of points) {
      centreX += point.x;
      centreZ += point.z;
    }
    centreX /= points.length;
    centreZ /= points.length;
    for (let index = 0; index < points.length; index++) {
      const a = points[index];
      const b = points[(index + 1) % points.length];
      const midX = (a.x + b.x) / 2;
      const midZ = (a.z + b.z) / 2;
      this.wall(a, b, bottom, top, sideColour, { x: midX + (midX - centreX), z: midZ + (midZ - centreZ) });
    }
  }

  ringSector(centre: PlanarPoint, innerRadius: number, outerRadius: number, startAngle: number, endAngle: number, y: number, colour: number | Color, segments: number): void {
    for (let index = 0; index < segments; index++) {
      const a0 = startAngle + ((endAngle - startAngle) * index) / segments;
      const a1 = startAngle + ((endAngle - startAngle) * (index + 1)) / segments;
      const innerA = { x: centre.x + Math.cos(a0) * innerRadius, z: centre.z + Math.sin(a0) * innerRadius };
      const innerB = { x: centre.x + Math.cos(a1) * innerRadius, z: centre.z + Math.sin(a1) * innerRadius };
      const outerA = { x: centre.x + Math.cos(a0) * outerRadius, z: centre.z + Math.sin(a0) * outerRadius };
      const outerB = { x: centre.x + Math.cos(a1) * outerRadius, z: centre.z + Math.sin(a1) * outerRadius };
      this.triangle(innerA, outerA, outerB, y, colour);
      this.triangle(innerA, outerB, innerB, y, colour);
    }
  }

  raisedRingSector(centre: PlanarPoint, innerRadius: number, outerRadius: number, startAngle: number, endAngle: number, bottom: number, top: number, topColour: number | Color, sideColour: number | Color, segments: number): void {
    this.ringSector(centre, innerRadius, outerRadius, startAngle, endAngle, top, topColour, segments);
    for (let index = 0; index < segments; index++) {
      const a0 = startAngle + ((endAngle - startAngle) * index) / segments;
      const a1 = startAngle + ((endAngle - startAngle) * (index + 1)) / segments;
      for (const [radius, outward] of [[innerRadius, -1], [outerRadius, 1]] as const) {
        if (radius <= 0.01) continue;
        const a = { x: centre.x + Math.cos(a0) * radius, z: centre.z + Math.sin(a0) * radius };
        const b = { x: centre.x + Math.cos(a1) * radius, z: centre.z + Math.sin(a1) * radius };
        const mid = (a0 + a1) / 2;
        this.wall(a, b, bottom, top, sideColour, { x: centre.x + Math.cos(mid) * (radius + outward), z: centre.z + Math.sin(mid) * (radius + outward) });
      }
    }
  }

  toGeometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute("normal", new BufferAttribute(new Float32Array(this.normals), 3));
    geometry.setAttribute("color", new BufferAttribute(new Float32Array(this.colours), 3));
    geometry.computeBoundingSphere();
    return geometry;
  }
}
