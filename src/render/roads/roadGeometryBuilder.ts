import { cornerCentrelineRadius, layoutTile, type ArmLayout, type RoadView, type TileLayout } from "../../sim/roads/roadLayout";
import {
  DIRECTION_STEP,
  HALF_TILE,
  isStraight,
  KERB_RETURN_RADIUS_METRES,
  oppositeDirection,
  tileCentre,
  type CrossSection,
  type Direction,
  type RoadTile,
} from "../../sim/roads/roadTypes";
import { LANE_WIDTH_METRES, PARKING_BAY_LENGTH_METRES, PARKING_LANE_WIDTH_METRES } from "../../sim/units";
import { MeshAccumulator, type PlanarPoint } from "./meshAccumulator";
import { CROSSING_HALF_WIDTH_METRES, junctionArmGeometry } from "../../sim/traffic/laneGraph";

export const ROAD_COLOURS = {
  asphalt: 0x4a4d52,
  parkingAsphalt: 0x55585d,
  pavement: 0xb9b4aa,
  kerb: 0xd8d4ca,
  marking: 0xf0efe8,
  medianGrass: 0x4f7d33,
};

export const ROAD_HEIGHTS = {
  asphalt: 0.04,
  marking: 0.056,
  kerbTop: 0.17,
};

const MARKING_WIDTH = 0.13;
const DASH_PERIOD = 6;
const DASH_LENGTH = 3;
const ARC_SEGMENTS = 14;
const MEDIAN_NOSE_SETBACK = 1.2;
const ZEBRA_STRIPE_WIDTH = 0.5;
const ZEBRA_STRIPE_PERIOD = 1;
const ZEBRA_KERB_MARGIN = 0.3;
const CROSSING_EDGE_WIDTH = 0.22;
const STOP_LINE_WIDTH = 0.35;
const GIVE_WAY_DASH = 0.6;
const GIVE_WAY_PERIOD = 1;
const ONE_WAY_ARROW_LENGTH = 4.2;
const ONE_WAY_ARROW_HEAD_LENGTH = 1.5;

export interface StreetFurniturePlacement {
  x: number;
  z: number;
  rotationY: number;
  variant: "single" | "double";
}

export interface RoadBuildOutput {
  surface: MeshAccumulator;
  lamps: StreetFurniturePlacement[];
  parkingSigns: StreetFurniturePlacement[];
}

interface ArmFrame {
  centre: PlanarPoint;
  along: PlanarPoint;
  lateral: PlanarPoint;
}

function frameFor(centre: PlanarPoint, direction: Direction): ArmFrame {
  const step = DIRECTION_STEP[direction];
  return { centre, along: { x: step.dx, z: step.dz }, lateral: { x: -step.dz, z: step.dx } };
}

function point(frame: ArmFrame, along: number, lateral: number): PlanarPoint {
  return {
    x: frame.centre.x + frame.along.x * along + frame.lateral.x * lateral,
    z: frame.centre.z + frame.along.z * along + frame.lateral.z * lateral,
  };
}

function frameRect(frame: ArmFrame, alongStart: number, alongEnd: number, lateralStart: number, lateralEnd: number): PlanarPoint[] {
  return [point(frame, alongStart, lateralStart), point(frame, alongEnd, lateralStart), point(frame, alongEnd, lateralEnd), point(frame, alongStart, lateralEnd)];
}

function dashIntervals(worldStart: number, worldEnd: number): Array<[number, number]> {
  const intervals: Array<[number, number]> = [];
  let cycleStart = Math.floor(worldStart / DASH_PERIOD) * DASH_PERIOD;
  while (cycleStart < worldEnd) {
    const from = Math.max(worldStart, cycleStart);
    const to = Math.min(worldEnd, cycleStart + DASH_LENGTH);
    if (to - from > 0.2) intervals.push([from, to]);
    cycleStart += DASH_PERIOD;
  }
  return intervals;
}

class RoadSurfaceWriter {
  readonly surface = new MeshAccumulator();
  readonly lamps: StreetFurniturePlacement[] = [];
  readonly parkingSigns: StreetFurniturePlacement[] = [];

  constructor(private readonly view: RoadView) {}

  writeTile(tile: RoadTile): void {
    const layout = layoutTile(this.view, tile);
    const centre = { x: tileCentre(tile.x), z: tileCentre(tile.z) };
    if (layout.shape === "arc-corner") {
      this.writeArcCorner(layout, centre);
      return;
    }
    for (const arm of layout.arms) this.writeArm(layout, arm, centre);
    if (layout.shape === "junction") this.writeJunctionCore(layout, centre);
    if (layout.shape === "dead-end") this.writeDeadEndCap(layout, centre);
    if (layout.shape === "straight") this.placeFurniture(layout, centre);
    if (layout.shape === "straight" && tile.crossing) this.writeZebra(layout, centre);
  }

  private writeZebra(layout: TileLayout, centre: PlanarPoint): void {
    const arm = layout.arms[0];
    if (!arm) return;
    const frame = frameFor(centre, arm.direction);
    const section = layout.section;
    const outer = section.carriagewayHalf - ZEBRA_KERB_MARGIN;
    const inner = section.medianHalf > 0 ? section.medianHalf + ZEBRA_KERB_MARGIN : -outer;
    const stripeSpans = section.medianHalf > 0 ? [[inner, outer], [-outer, -inner]] : [[-outer, outer]];
    for (const [from, to] of stripeSpans) {
      for (let lateral = from; lateral + ZEBRA_STRIPE_WIDTH <= to + 0.001; lateral += ZEBRA_STRIPE_PERIOD) {
        this.surface.flatPolygon(frameRect(frame, -CROSSING_HALF_WIDTH_METRES, CROSSING_HALF_WIDTH_METRES, lateral, lateral + ZEBRA_STRIPE_WIDTH), ROAD_HEIGHTS.marking + 0.002, ROAD_COLOURS.marking);
      }
    }
  }

  private writeJunctionArmMarkings(layout: TileLayout, arm: ArmLayout, frame: ArmFrame): void {
    const tile = layout.tile;
    const section = arm.section;
    const geometry = junctionArmGeometry(this.view, tile, arm.direction);
    const approachFrom = -section.carriagewayHalf;
    const approachTo = section.medianHalf > 0 ? -section.medianHalf : 0;
    const bar = (along: number, width: number, lateralFrom: number, lateralTo: number) => {
      this.surface.flatPolygon(frameRect(frame, along - width / 2, along + width / 2, lateralFrom, lateralTo), ROAD_HEIGHTS.marking + 0.002, ROAD_COLOURS.marking);
    };
    if (tile.trafficLights) {
      for (const edge of [-1, 1]) bar(geometry.crossingDistance + edge * CROSSING_HALF_WIDTH_METRES, CROSSING_EDGE_WIDTH, -section.carriagewayHalf, section.carriagewayHalf);
      bar(geometry.stopLineDistance, STOP_LINE_WIDTH, approachFrom, approachTo);
      return;
    }
    const highestRank = Math.max(...layout.arms.map((other) => junctionArmGeometry(this.view, tile, other.direction).rank));
    if (geometry.rank >= highestRank) return;
    for (let lateral = approachFrom; lateral + GIVE_WAY_DASH <= approachTo + 0.001; lateral += GIVE_WAY_PERIOD) {
      bar(geometry.stopLineDistance - 0.4, STOP_LINE_WIDTH, lateral, lateral + GIVE_WAY_DASH);
    }
  }

  private writeArm(layout: TileLayout, arm: ArmLayout, centre: PlanarPoint): void {
    const start = arm.start;
    const end = arm.end;
    if (end - start < 0.01) return;
    const frame = frameFor(centre, arm.direction);
    const section = arm.section;
    const surface = this.surface;
    surface.flatPolygon(frameRect(frame, start, end, -section.carriagewayHalf, section.carriagewayHalf), ROAD_HEIGHTS.asphalt, ROAD_COLOURS.asphalt);
    if (section.parkingWidth > 0) {
      const inner = section.carriagewayHalf - section.parkingWidth;
      for (const side of [1, -1]) {
        const strip = frameRect(frame, start, end, side * inner, side * section.carriagewayHalf);
        if (arm.parkingBuildOut) surface.slab(strip, 0, ROAD_HEIGHTS.kerbTop, ROAD_COLOURS.pavement, ROAD_COLOURS.kerb);
        else surface.flatPolygon(strip, ROAD_HEIGHTS.asphalt + 0.004, ROAD_COLOURS.parkingAsphalt);
      }
    }
    if (section.pavementWidth > 0) {
      for (const side of [1, -1]) {
        surface.slab(frameRect(frame, start, end, side * section.carriagewayHalf, side * section.corridorHalf), 0, ROAD_HEIGHTS.kerbTop, ROAD_COLOURS.pavement, ROAD_COLOURS.kerb);
      }
    }
    if (section.medianHalf > 0) {
      const noseStart = layout.shape === "junction" ? start + MEDIAN_NOSE_SETBACK : start;
      if (end - noseStart > 0.3) surface.slab(frameRect(frame, noseStart, end, -section.medianHalf, section.medianHalf), 0, ROAD_HEIGHTS.kerbTop, ROAD_COLOURS.medianGrass, ROAD_COLOURS.kerb);
    }
    this.writeArmMarkings(layout, arm, frame);
    if (layout.shape === "junction") this.writeJunctionArmMarkings(layout, arm, frame);
  }

  private writeArmMarkings(layout: TileLayout, arm: ArmLayout, frame: ArmFrame): void {
    const section = arm.section;
    const start = arm.start;
    const end = arm.end;
    const worldOffset = frame.centre.x * frame.along.x + frame.centre.z * frame.along.z;
    const lanes = section.lanesPerDirection;
    const halfMark = MARKING_WIDTH / 2;
    const dashed = (lateral: number) => {
      const worldStart = worldOffset + Math.min(start, end);
      const worldEnd = worldOffset + Math.max(start, end);
      for (const [from, to] of dashIntervals(worldStart, worldEnd)) {
        this.surface.flatPolygon(frameRect(frame, from - worldOffset, to - worldOffset, lateral - halfMark, lateral + halfMark), ROAD_HEIGHTS.marking, ROAD_COLOURS.marking);
      }
    };
    const solid = (lateral: number) => {
      this.surface.flatPolygon(frameRect(frame, start, end, lateral - halfMark, lateral + halfMark), ROAD_HEIGHTS.marking, ROAD_COLOURS.marking);
    };
    if (section.oneWay) {
      for (let divider = 1; divider < lanes * 2; divider++) dashed((divider - lanes) * LANE_WIDTH_METRES);
      if (layout.shape === "straight" && arm.direction === oneWayTravel(layout.tile)) this.writeOneWayArrows(frame, lanes, start, end);
    } else if (section.medianHalf > 0) {
      for (const side of [1, -1]) solid(side * (section.medianHalf + 0.35));
    } else if (lanes >= 2) {
      solid(0.12);
      solid(-0.12);
    } else if (layout.tile.kind !== "small-street") {
      dashed(0);
    }
    for (const side of section.oneWay ? [] : [1, -1]) {
      for (let lane = 1; lane < lanes; lane++) dashed(side * (section.medianHalf + lane * LANE_WIDTH_METRES));
    }
    if (section.parkingWidth > 0 && !arm.parkingBuildOut) {
      const parkingInner = section.medianHalf + lanes * LANE_WIDTH_METRES;
      for (const side of [1, -1]) {
        solid(side * parkingInner);
        for (let tick = 0; tick <= HALF_TILE; tick += PARKING_BAY_LENGTH_METRES) {
          if (tick < start || tick > end || layout.tile.crossing) continue;
          const lateralFrom = side * parkingInner;
          const lateralTo = side * (parkingInner + PARKING_LANE_WIDTH_METRES);
          this.surface.flatPolygon(frameRect(frame, tick - halfMark, tick + halfMark, Math.min(lateralFrom, lateralTo), Math.max(lateralFrom, lateralTo)), ROAD_HEIGHTS.marking, ROAD_COLOURS.marking);
        }
      }
    }
  }

  private writeJunctionCore(layout: TileLayout, centre: PlanarPoint): void {
    const extent = layout.coreExtent;
    const surface = this.surface;

    const armHalf = (directions: Direction[]) => {
      let half = 0;
      for (const arm of layout.arms) if (directions.includes(arm.direction)) half = Math.max(half, arm.section.carriagewayHalf);
      return half;
    };
    const asphaltRect = (minX: number, maxX: number, minZ: number, maxZ: number) => {
      if (maxX - minX < 0.01 || maxZ - minZ < 0.01) return;
      surface.flatPolygon(
        [
          { x: centre.x + minX, z: centre.z + minZ },
          { x: centre.x + maxX, z: centre.z + minZ },
          { x: centre.x + maxX, z: centre.z + maxZ },
          { x: centre.x + minX, z: centre.z + maxZ },
        ],
        ROAD_HEIGHTS.asphalt,
        ROAD_COLOURS.asphalt,
      );
    };
    const verticalHalf = armHalf([1, 4]);
    const horizontalHalf = armHalf([2, 8]);
    asphaltRect(-verticalHalf, verticalHalf, -extent[1], extent[4]);
    asphaltRect(-extent[8], extent[2], -horizontalHalf, horizontalHalf);
    for (const arm of layout.arms) {
      for (const other of layout.arms) {
        if ((arm.direction === 1 || arm.direction === 4) === (other.direction === 1 || other.direction === 4) || arm.direction === 2 || arm.direction === 8) continue;
        const signX = other.direction === 2 ? 1 : -1;
        const signZ = arm.direction === 4 ? 1 : -1;
        const innerX = arm.section.carriagewayHalf;
        const innerZ = other.section.carriagewayHalf;
        const size = KERB_RETURN_RADIUS_METRES;
        const xs = [signX * innerX, signX * (innerX + size)];
        const zs = [signZ * innerZ, signZ * (innerZ + size)];
        asphaltRect(Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs));
      }
    }
    const armFor = (direction: Direction) => layout.arms.find((arm) => arm.direction === direction);
    const pavementBeside = (missing: Direction) => {
      let width = 0;
      for (const arm of layout.arms) if ((arm.direction === 1 || arm.direction === 4) !== (missing === 1 || missing === 4)) width = Math.max(width, arm.section.pavementWidth);
      return width;
    };
    const toWorld = (signX: number, signZ: number, corners: PlanarPoint[]) => corners.map((corner) => ({ x: centre.x + signX * corner.x, z: centre.z + signZ * corner.z }));
    const slab = (points: PlanarPoint[]) => surface.slab(points, 0, ROAD_HEIGHTS.kerbTop, ROAD_COLOURS.pavement, ROAD_COLOURS.kerb);
    for (const vertical of [1, 4] as Direction[]) {
      for (const horizontal of [2, 8] as Direction[]) {
        const verticalArm = armFor(vertical);
        const horizontalArm = armFor(horizontal);
        const signX = horizontal === 2 ? 1 : -1;
        const signZ = vertical === 4 ? 1 : -1;
        if (verticalArm && horizontalArm) {
          if (verticalArm.section.pavementWidth <= 0 && horizontalArm.section.pavementWidth <= 0) continue;
          const innerX = verticalArm.section.carriagewayHalf;
          const innerZ = horizontalArm.section.carriagewayHalf;
          const outerX = horizontalArm.start;
          const outerZ = verticalArm.start;
          const edgeX = Math.min(Math.max(verticalArm.section.corridorHalf, innerX + 0.5), outerX);
          const edgeZ = Math.min(Math.max(horizontalArm.section.corridorHalf, innerZ + 0.5), outerZ);
          if (edgeX - innerX < 0.05 || outerZ - innerZ < 0.05) continue;
          const radius = Math.min(KERB_RETURN_RADIUS_METRES, edgeX - innerX, edgeZ - innerZ);
          const filleted: PlanarPoint[] = [{ x: innerX, z: outerZ }];
          for (let index = 0; index <= 6; index++) {
            const angle = Math.PI + (Math.PI / 2) * (index / 6);
            filleted.push({ x: innerX + radius + Math.cos(angle) * radius, z: innerZ + radius + Math.sin(angle) * radius });
          }
          filleted.push({ x: edgeX, z: innerZ }, { x: edgeX, z: outerZ });
          slab(toWorld(signX, signZ, filleted));
          if (outerX - edgeX > 0.05 && edgeZ - innerZ > 0.05) {
            slab(toWorld(signX, signZ, [{ x: edgeX, z: innerZ }, { x: outerX, z: innerZ }, { x: outerX, z: edgeZ }, { x: edgeX, z: edgeZ }]));
          }
          continue;
        }
        if (!verticalArm && !horizontalArm) {
          const asphaltEdgeX = extent[horizontal];
          const asphaltEdgeZ = extent[vertical];
          const sideX = pavementBeside(horizontal);
          const sideZ = pavementBeside(vertical);
          if (sideX > 0) slab(toWorld(signX, signZ, [{ x: asphaltEdgeX, z: 0 }, { x: asphaltEdgeX + sideX, z: 0 }, { x: asphaltEdgeX + sideX, z: asphaltEdgeZ + sideZ }, { x: asphaltEdgeX, z: asphaltEdgeZ + sideZ }]));
          if (sideZ > 0) slab(toWorld(signX, signZ, [{ x: 0, z: asphaltEdgeZ }, { x: asphaltEdgeX, z: asphaltEdgeZ }, { x: asphaltEdgeX, z: asphaltEdgeZ + sideZ }, { x: 0, z: asphaltEdgeZ + sideZ }]));
          continue;
        }
        const innerX = verticalArm ? verticalArm.section.carriagewayHalf : 0;
        const innerZ = horizontalArm ? horizontalArm.section.carriagewayHalf : 0;
        const outerX = horizontalArm ? horizontalArm.start : extent[horizontal] + pavementBeside(horizontal);
        const outerZ = verticalArm ? verticalArm.start : extent[vertical] + pavementBeside(vertical);
        const widthX = horizontalArm ? 1 : pavementBeside(horizontal);
        const widthZ = verticalArm ? 1 : pavementBeside(vertical);
        if (widthX <= 0 || widthZ <= 0) continue;
        if (outerX - innerX < 0.05 || outerZ - innerZ < 0.05) continue;
        slab(toWorld(signX, signZ, [{ x: innerX, z: innerZ }, { x: outerX, z: innerZ }, { x: outerX, z: outerZ }, { x: innerX, z: outerZ }]));
      }
    }
  }

  private writeDeadEndCap(layout: TileLayout, centre: PlanarPoint): void {
    const arm = layout.arms[0];
    if (!arm) return;
    const section = arm.section;
    if (section.pavementWidth <= 0) return;
    const frame = frameFor(centre, arm.direction);
    this.surface.slab(frameRect(frame, -section.pavementWidth, 0, -section.corridorHalf, section.corridorHalf), 0, ROAD_HEIGHTS.kerbTop, ROAD_COLOURS.pavement, ROAD_COLOURS.kerb);
  }

  private writeArcCorner(layout: TileLayout, centre: PlanarPoint): void {
    const [first, second] = layout.arms;
    const firstStep = DIRECTION_STEP[first.direction];
    const secondStep = DIRECTION_STEP[second.direction];
    const section: CrossSection = layout.section;
    const radius = cornerCentrelineRadius(section);
    const pivot = { x: centre.x + (firstStep.dx + secondStep.dx) * radius, z: centre.z + (firstStep.dz + secondStep.dz) * radius };
    const towardSecondArmEdge = { x: -firstStep.dx, z: -firstStep.dz };
    const towardFirstArmEdge = { x: -secondStep.dx, z: -secondStep.dz };
    const local = (along: number, across: number): PlanarPoint => ({
      x: pivot.x + towardFirstArmEdge.x * along + towardSecondArmEdge.x * across,
      z: pivot.z + towardFirstArmEdge.z * along + towardSecondArmEdge.z * across,
    });
    const angleA = Math.atan2(towardFirstArmEdge.z, towardFirstArmEdge.x);
    let angleB = Math.atan2(towardSecondArmEdge.z, towardSecondArmEdge.x);
    while (angleB - angleA > Math.PI) angleB -= Math.PI * 2;
    while (angleA - angleB > Math.PI) angleB += Math.PI * 2;
    const startAngle = Math.min(angleA, angleB);
    const endAngle = Math.max(angleA, angleB);
    const surface = this.surface;
    const innerKerb = radius - section.carriagewayHalf;
    const outerKerb = radius + section.carriagewayHalf;
    surface.ringSector(pivot, innerKerb, outerKerb, startAngle, endAngle, ROAD_HEIGHTS.asphalt, ROAD_COLOURS.asphalt, ARC_SEGMENTS);
    if (section.pavementWidth > 0) {
      const top = ROAD_HEIGHTS.kerbTop;
      const pavementWall = (a: PlanarPoint, b: PlanarPoint, outward: PlanarPoint) => surface.wall(a, b, 0, top, ROAD_COLOURS.kerb, outward);
      const innerEdge = Math.max(0, radius - section.corridorHalf);
      surface.raisedRingSector(pivot, innerEdge, innerKerb, startAngle, endAngle, 0, top, ROAD_COLOURS.pavement, ROAD_COLOURS.kerb, ARC_SEGMENTS);
      const outerEdge = radius + section.corridorHalf;
      const apex = local(outerEdge, outerEdge);
      const arcPoints: PlanarPoint[] = [];
      for (let index = 0; index <= ARC_SEGMENTS; index++) {
        const angle = (Math.PI / 2) * (index / ARC_SEGMENTS);
        arcPoints.push(local(Math.cos(angle) * outerKerb, Math.sin(angle) * outerKerb));
      }
      surface.triangle(apex, local(outerEdge, 0), arcPoints[0], top, ROAD_COLOURS.pavement);
      for (let index = 0; index < ARC_SEGMENTS; index++) {
        surface.triangle(apex, arcPoints[index], arcPoints[index + 1], top, ROAD_COLOURS.pavement);
        pavementWall(arcPoints[index], arcPoints[index + 1], pivot);
      }
      surface.triangle(apex, arcPoints[ARC_SEGMENTS], local(0, outerEdge), top, ROAD_COLOURS.pavement);
      pavementWall(local(outerEdge, 0), apex, local(outerEdge + 1, outerEdge / 2));
      pavementWall(local(0, outerEdge), apex, local(outerEdge / 2, outerEdge + 1));
      for (const [from, to] of [[outerKerb, outerEdge], [innerEdge, innerKerb]]) {
        pavementWall(local(from, 0), local(to, 0), local((from + to) / 2, -1));
        pavementWall(local(0, from), local(0, to), local(-1, (from + to) / 2));
      }
    }
    const markingArc = (markingRadius: number, dashedLine: boolean) => {
      const half = MARKING_WIDTH / 2;
      if (!dashedLine) {
        surface.ringSector(pivot, markingRadius - half, markingRadius + half, startAngle, endAngle, ROAD_HEIGHTS.marking, ROAD_COLOURS.marking, ARC_SEGMENTS);
        return;
      }
      const sweep = endAngle - startAngle;
      const dashCount = Math.max(1, Math.round((markingRadius * sweep) / DASH_PERIOD));
      for (let dash = 0; dash < dashCount; dash++) {
        const from = startAngle + (sweep * dash) / dashCount;
        const to = from + (sweep / dashCount) * (DASH_LENGTH / DASH_PERIOD);
        surface.ringSector(pivot, markingRadius - half, markingRadius + half, from, to, ROAD_HEIGHTS.marking, ROAD_COLOURS.marking, 3);
      }
    };
    const lanes = section.lanesPerDirection;
    const median = section.medianHalf;
    if (section.oneWay) {
      for (let divider = 1; divider < lanes * 2; divider++) markingArc(radius + (divider - lanes) * LANE_WIDTH_METRES, true);
      return;
    }
    if (median > 0) {
      surface.raisedRingSector(pivot, radius - median, radius + median, startAngle, endAngle, 0, ROAD_HEIGHTS.kerbTop, ROAD_COLOURS.medianGrass, ROAD_COLOURS.kerb, ARC_SEGMENTS);
      markingArc(radius - median - 0.35, false);
      markingArc(radius + median + 0.35, false);
    } else if (lanes >= 2) {
      markingArc(radius - 0.12, false);
      markingArc(radius + 0.12, false);
    } else if (layout.tile.kind !== "small-street") {
      markingArc(radius, true);
    }
    for (let lane = 1; lane < lanes; lane++) {
      markingArc(radius - median - lane * LANE_WIDTH_METRES, true);
      markingArc(radius + median + lane * LANE_WIDTH_METRES, true);
    }
  }

  private writeOneWayArrows(frame: ArmFrame, lanesPerSide: number, start: number, end: number): void {
    const tail = Math.max(start, 1.2);
    const tip = Math.min(end - 0.4, tail + ONE_WAY_ARROW_LENGTH);
    if (tip - tail < ONE_WAY_ARROW_LENGTH * 0.8) return;
    const headStart = tip - ONE_WAY_ARROW_HEAD_LENGTH;
    for (let lane = 0; lane < lanesPerSide * 2; lane++) {
      const lateral = (lane + 0.5 - lanesPerSide) * LANE_WIDTH_METRES;
      this.surface.flatPolygon(frameRect(frame, tail, headStart, lateral - 0.13, lateral + 0.13), ROAD_HEIGHTS.marking, ROAD_COLOURS.marking);
      this.surface.triangle(point(frame, headStart, lateral - 0.5), point(frame, headStart, lateral + 0.5), point(frame, tip, lateral), ROAD_HEIGHTS.marking, ROAD_COLOURS.marking);
    }
  }

  private placeFurniture(layout: TileLayout, centre: PlanarPoint): void {
    const tile = layout.tile;
    if (!isStraight(tile.connections)) return;
    const direction: Direction = tile.connections & 1 ? 1 : 2;
    const frame = frameFor(centre, direction);
    const section = layout.section;
    const parity = ((tile.x + tile.z) % 2 + 2) % 2;
    const lampSide = parity === 0 ? 1 : -1;
    const facing = (side: number) => {
      const towardRoad = { x: -frame.lateral.x * side, z: -frame.lateral.z * side };
      return Math.atan2(-towardRoad.z, towardRoad.x);
    };
    if (section.medianHalf >= 0.9) {
      const spot = point(frame, 0, 0);
      this.lamps.push({ x: spot.x, z: spot.z, rotationY: facing(1), variant: "double" });
    } else if (section.pavementWidth > 0) {
      const spot = point(frame, 0, lampSide * (section.corridorHalf - 0.5));
      this.lamps.push({ x: spot.x, z: spot.z, rotationY: facing(lampSide), variant: "single" });
    }
    const signRoll = (((tile.x * 7 + tile.z * 13) % 3) + 3) % 3;
    const signArm = layout.arms.find((arm) => arm.direction === (direction === 1 ? 4 : 8));
    if (section.parkingWidth > 0 && section.pavementWidth > 0 && signRoll === 0 && signArm && !signArm.parkingBuildOut && !tile.crossing) {
      const spot = point(frame, -3.5, -lampSide * (section.carriagewayHalf + 0.45));
      this.parkingSigns.push({ x: spot.x, z: spot.z, rotationY: facing(-lampSide), variant: "single" });
    }
  }
}

function oneWayTravel(tile: RoadTile): Direction | null {
  return tile.oneWayFrom === undefined ? null : oppositeDirection(tile.oneWayFrom);
}

export function buildRoadSurface(view: RoadView, tiles: Iterable<RoadTile>): RoadBuildOutput {
  const writer = new RoadSurfaceWriter(view);
  for (const tile of tiles) writer.writeTile(tile);
  return { surface: writer.surface, lamps: writer.lamps, parkingSigns: writer.parkingSigns };
}
