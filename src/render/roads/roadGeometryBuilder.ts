import { cornerCentrelineRadius, layoutTile, roadCentreOf, roundaboutGeometryOf, shiftSideSign, type ArmLayout, type RoundaboutGeometry, type RoadView, type TileLayout } from "../../sim/roads/roadLayout";
import {
  DIRECTION_STEP,
  DIRECTIONS,
  HALF_TILE,
  crossSectionOf,
  FOOTPATH_HALF_WIDTH_METRES,
  isFootpath,
  isStraight,
  KERB_RETURN_RADIUS_METRES,
  oppositeDirection,
  ROUNDABOUT_OUTER_RADIUS_METRES,
  U_TURN_GAP_HALF_METRES,
  tileCentre,
  type CrossSection,
  type Direction,
  type RoadTile,
} from "../../sim/roads/roadTypes";
import { LANE_WIDTH_METRES, METRES_PER_TILE, PARKING_BAY_LENGTH_METRES, PARKING_LANE_WIDTH_METRES } from "../../sim/units";
import { Color } from "three";
import { MeshAccumulator, type PlanarPoint } from "./meshAccumulator";
import { BRIDGE_LEVEL_HEIGHT_METRES, tileElevationAt, TUNNEL_LEVEL_DEPTH_METRES } from "../../sim/roads/structures";
import { bridgeProfileAt, BRIDGE_DECK_HEIGHT_METRES, isUnderground } from "../../sim/roads/underpass";
import { HIGHWAY_CENTRE_Z, HIGHWAY_FIRST_ROW, HIGHWAY_NORTH_EDGE_Z, HIGHWAY_SOUTH_EDGE_Z } from "../../sim/highway/highwayLayout";
import { LEVEL_CROSSING_HALF_WIDTH_METRES } from "../../sim/rail/railTypes";
import { branchEdges, branchLaneOf, branchSidesOf, facesBranch, lateralFromParent, type BranchLane } from "../../sim/roads/branchLanes";
import { CROSSING_HALF_WIDTH_METRES, isMedianSideRoad, isSideRoadJunction, junctionArmGeometry } from "../../sim/traffic/laneGraph";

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
const FOOTPATH_SURFACE_HEIGHT = 0.12;
const FOOTPATH_COLOUR = 0xc9b99a;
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
const U_TURN_ARROW_BEND_ALONG = 4.6;
const U_TURN_ARROW_STEM_LENGTH = 2.9;
const U_TURN_ARROW_RETURN_LENGTH = 0.7;
const U_TURN_ARROW_BEND_RADIUS = 0.55;
const U_TURN_ARROW_STROKE = 0.24;
const U_TURN_ARROW_HEAD_HALF_WIDTH = 0.42;
const U_TURN_ARROW_HEAD_LENGTH = 1.1;
const U_TURN_GAP_DASH_LENGTH = 1;
const U_TURN_GAP_DASH_PERIOD = 2;
const BRIDGE_DECK_THICKNESS = 1.1;
const BRIDGE_PARAPET_THICKNESS = 0.45;
const BRIDGE_PARAPET_HEIGHT = 1.05;
const TUNNEL_WALL_THICKNESS = 1.4;
const TUNNEL_OPENING_HEIGHT = 5;
const TUNNEL_PORTAL_HEIGHT = 6.4;
const BRIDGE_COLOURS = { deck: 0x9a968d, parapet: 0xc4bfb4, pier: 0xb3ada2, tunnelDark: 0x121416 } as const;
const ONE_WAY_ARROW_HEAD_LENGTH = 1.5;
const ROUNDABOUT_SEGMENTS = 40;
const ROUNDABOUT_LANE_DASHES = 24;
const ROUNDABOUT_PLANTER_HEIGHT = 0.55;
const ROUNDABOUT_PLANTER_COLOUR = 0x3f6b2a;
const STRUCTURE_STRIP_METRES = 2;
const TUNNEL_RAMP_WALL_HEIGHT = 1.1;
const TUNNEL_PORTAL_TOP = 1.8;
const TUNNEL_PORTAL_LINTEL = 0.7;
const TUNNEL_PORTAL_DEPTH = 1.2;
const BRIDGE_ABUTMENT_DEPTH = 0.9;
const BRIDGE_PIER_HALF_DEPTH = 0.6;
const scratchShade = new Color();
const scratchDark = new Color();
const BUS_SHELTER_HALF_LENGTH = 2.2;
const BUS_SHELTER_DEPTH = 1.3;
const BUS_SHELTER_HEIGHT = 2.4;
const BUS_SHELTER_COLOURS = { glass: 0x9ec3d1, frame: 0x3b4045, roof: 0x2f6f8f } as const;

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
    if (isUnderground(tile)) return;
    if (isFootpath(tile)) {
      this.writeFootpath(tile);
      return;
    }
    if (tile.level || tile.ramp) {
      this.writeStructureTile(tile);
      return;
    }
    this.surface.lift = tile.underpass === "bridge" ? (_x: number, z: number) => bridgeProfileAt(z) : null;
    this.writeTileSurface(tile);
    this.surface.lift = null;
    if (tile.underpass === "bridge") this.writeBridgeStructure(tile);
    if (tile.underpass === "tunnel") this.writeTunnelPortal(tile);
  }

  private writeFootpath(tile: RoadTile): void {
    const centre = { x: tileCentre(tile.x), z: tileCentre(tile.z) };
    const half = FOOTPATH_HALF_WIDTH_METRES;
    this.surface.slab([{ x: centre.x - half, z: centre.z - half }, { x: centre.x + half, z: centre.z - half }, { x: centre.x + half, z: centre.z + half }, { x: centre.x - half, z: centre.z + half }], 0, FOOTPATH_SURFACE_HEIGHT, FOOTPATH_COLOUR, ROAD_COLOURS.kerb);
    for (const direction of DIRECTIONS) {
      const frame = frameFor(centre, direction);
      let reach = 0;
      if (tile.connections & direction) reach = HALF_TILE;
      else {
        const step = DIRECTION_STEP[direction];
        const neighbour = this.view.get(tile.x + step.dx, tile.z + step.dz);
        if (neighbour && !isFootpath(neighbour) && !neighbour.ramp) reach = HALF_TILE + Math.max(0, HALF_TILE - crossSectionOf(neighbour).corridorHalf);
      }
      if (reach > half) this.surface.slab(frameRect(frame, half, reach, -half, half), 0, FOOTPATH_SURFACE_HEIGHT, FOOTPATH_COLOUR, ROAD_COLOURS.kerb);
    }
  }

  private writeStructureTile(tile: RoadTile): void {
    if (tile.level === -1) return;
    const layout = layoutTile(this.view, tile);
    const section = layout.section;
    const corridor = section.corridorHalf;
    const centre = { x: tileCentre(tile.x), z: tileCentre(tile.z) };
    const height = (x: number, z: number) => tileElevationAt(tile, x, z);
    const isBridge = tile.level === 1 || tile.ramp?.level === 1;
    if (isBridge) {
      this.surface.lift = height;
      this.writeTileSurface(tile, false);
      this.writeParapets(layout, centre);
      this.surface.lift = null;
      if (tile.ramp) this.writeEmbankment(tile, corridor + BRIDGE_PARAPET_THICKNESS, height);
      else if (!this.view.get(tile.x, tile.z) && layout.shape !== "junction") this.writePier(layout, centre);
      return;
    }
    this.writeTileSurface(tile, false);
    const ramp = tile.ramp!;
    const frame = frameFor(centre, ramp.towards);
    for (let along = -HALF_TILE; along < HALF_TILE - 0.01; along += STRUCTURE_STRIP_METRES) {
      const next = Math.min(HALF_TILE, along + STRUCTURE_STRIP_METRES);
      const middle = point(frame, (along + next) / 2, 0);
      const depth = -height(middle.x, middle.z);
      const shade = scratchShade.setHex(ROAD_COLOURS.asphalt).lerp(scratchDark.setHex(BRIDGE_COLOURS.tunnelDark), Math.min(0.92, depth / TUNNEL_LEVEL_DEPTH_METRES));
      this.surface.flatPolygon(frameRect(frame, along, next, -section.carriagewayHalf, section.carriagewayHalf), (ROAD_HEIGHTS.asphalt + ROAD_HEIGHTS.marking) / 2, shade);
      for (const side of [-1, 1]) {
        const lateral = side * (corridor + TUNNEL_WALL_THICKNESS / 2);
        this.surface.slab(frameRect(frame, along, next, lateral - TUNNEL_WALL_THICKNESS / 2, lateral + TUNNEL_WALL_THICKNESS / 2), 0, TUNNEL_RAMP_WALL_HEIGHT, BRIDGE_COLOURS.parapet, BRIDGE_COLOURS.parapet);
      }
    }
    if (ramp.step !== 1) return;
    const edge = HALF_TILE;
    const outer = corridor + TUNNEL_WALL_THICKNESS;
    this.surface.slab(frameRect(frame, edge - TUNNEL_PORTAL_DEPTH, edge, -outer, outer), TUNNEL_PORTAL_TOP - TUNNEL_PORTAL_LINTEL, TUNNEL_PORTAL_TOP, BRIDGE_COLOURS.parapet, BRIDGE_COLOURS.parapet);
    this.surface.wall(point(frame, edge - 0.02, -corridor), point(frame, edge - 0.02, corridor), -0.5, TUNNEL_PORTAL_TOP - TUNNEL_PORTAL_LINTEL, BRIDGE_COLOURS.tunnelDark, point(frame, edge - 1, 0));
  }

  private writeParapets(layout: TileLayout, centre: PlanarPoint): void {
    const thickness = BRIDGE_PARAPET_THICKNESS;
    if (layout.shape === "arc-corner") {
      const [first, second] = layout.arms;
      const firstStep = DIRECTION_STEP[first.direction];
      const secondStep = DIRECTION_STEP[second.direction];
      const radius = cornerCentrelineRadius(layout.section);
      const pivot = { x: centre.x + (firstStep.dx + secondStep.dx) * radius, z: centre.z + (firstStep.dz + secondStep.dz) * radius };
      const angleA = Math.atan2(-secondStep.dz, -secondStep.dx);
      let angleB = Math.atan2(-firstStep.dz, -firstStep.dx);
      while (angleB - angleA > Math.PI) angleB -= Math.PI * 2;
      while (angleA - angleB > Math.PI) angleB += Math.PI * 2;
      const corridor = layout.section.corridorHalf;
      for (const [inner, outer] of [[Math.max(0, radius - corridor - thickness), Math.max(0, radius - corridor)], [radius + corridor, radius + corridor + thickness]]) {
        if (outer - inner > 0.01) this.surface.raisedRingSector(pivot, inner, outer, Math.min(angleA, angleB), Math.max(angleA, angleB), -BRIDGE_DECK_THICKNESS, BRIDGE_PARAPET_HEIGHT, BRIDGE_COLOURS.parapet, BRIDGE_COLOURS.parapet, ARC_SEGMENTS);
      }
      return;
    }
    for (const arm of layout.arms) {
      const frame = frameFor(centre, arm.direction);
      const from = layout.shape === "junction" ? arm.start : layout.shape === "dead-end" ? -layout.section.corridorHalf : 0;
      for (const side of [-1, 1]) {
        const inner = side * arm.section.corridorHalf;
        const outer = side * (arm.section.corridorHalf + thickness);
        this.surface.slab(frameRect(frame, from, arm.end, Math.min(inner, outer), Math.max(inner, outer)), -BRIDGE_DECK_THICKNESS, BRIDGE_PARAPET_HEIGHT, BRIDGE_COLOURS.parapet, BRIDGE_COLOURS.parapet);
      }
    }
    if (layout.shape === "dead-end") {
      const arm = layout.arms[0];
      const frame = frameFor(centre, arm.direction);
      const half = arm.section.corridorHalf + thickness;
      this.surface.slab(frameRect(frame, -layout.section.corridorHalf - thickness, -layout.section.corridorHalf, -half, half), -BRIDGE_DECK_THICKNESS, BRIDGE_PARAPET_HEIGHT, BRIDGE_COLOURS.parapet, BRIDGE_COLOURS.parapet);
    }
    if (layout.shape !== "junction") return;
    for (const direction of DIRECTIONS) {
      if (layout.arms.some((arm) => arm.direction === direction)) continue;
      const frame = frameFor(centre, direction);
      const extent = layout.coreExtent[direction];
      const half = Math.max(...layout.arms.map((arm) => arm.start), extent);
      this.surface.slab(frameRect(frame, extent, extent + thickness, -half, half), -BRIDGE_DECK_THICKNESS, BRIDGE_PARAPET_HEIGHT, BRIDGE_COLOURS.parapet, BRIDGE_COLOURS.parapet);
    }
  }

  private writeEmbankment(tile: RoadTile, halfWidth: number, height: (x: number, z: number) => number): void {
    const frame = frameFor({ x: tileCentre(tile.x), z: tileCentre(tile.z) }, tile.ramp!.towards);
    for (let along = -HALF_TILE; along < HALF_TILE - 0.01; along += STRUCTURE_STRIP_METRES) {
      const next = Math.min(HALF_TILE, along + STRUCTURE_STRIP_METRES);
      for (const side of [-1, 1]) {
        const a = point(frame, along, side * halfWidth);
        const b = point(frame, next, side * halfWidth);
        this.surface.slopedWall(a, b, 0, 0, height(a.x, a.z) - 0.02, height(b.x, b.z) - 0.02, BRIDGE_COLOURS.parapet, point(frame, (along + next) / 2, side * (halfWidth + 1)));
      }
    }
    if (tile.ramp!.step !== 1) return;
    this.surface.slab(frameRect(frame, HALF_TILE - BRIDGE_ABUTMENT_DEPTH, HALF_TILE, -halfWidth, halfWidth), 0, BRIDGE_LEVEL_HEIGHT_METRES - BRIDGE_DECK_THICKNESS, BRIDGE_COLOURS.pier, BRIDGE_COLOURS.pier);
  }

  private writePier(layout: TileLayout, centre: PlanarPoint): void {
    const direction = layout.arms[0]?.direction ?? 1;
    const frame = frameFor(centre, direction);
    const half = layout.section.corridorHalf * 0.7;
    this.surface.slab(frameRect(frame, -BRIDGE_PIER_HALF_DEPTH, BRIDGE_PIER_HALF_DEPTH, -half, half), 0, BRIDGE_LEVEL_HEIGHT_METRES - BRIDGE_DECK_THICKNESS, BRIDGE_COLOURS.pier, BRIDGE_COLOURS.pier);
  }

  private writeBridgeStructure(tile: RoadTile): void {
    const layout = layoutTile(this.view, tile);
    const section = layout.section;
    const centreX = tileCentre(tile.x);
    const minZ = tile.z * METRES_PER_TILE;
    const maxZ = minZ + METRES_PER_TILE;
    const deckHalf = section.corridorHalf + BRIDGE_PARAPET_THICKNESS;
    const deck = [{ x: centreX - deckHalf, z: minZ }, { x: centreX + deckHalf, z: minZ }, { x: centreX + deckHalf, z: maxZ }, { x: centreX - deckHalf, z: maxZ }];
    this.surface.lift = (_x: number, z: number) => bridgeProfileAt(z);
    for (const side of [-1, 1]) {
      const inner = centreX + side * section.corridorHalf;
      const outer = centreX + side * deckHalf;
      this.surface.slab([{ x: Math.min(inner, outer), z: minZ }, { x: Math.max(inner, outer), z: minZ }, { x: Math.max(inner, outer), z: maxZ }, { x: Math.min(inner, outer), z: maxZ }], -BRIDGE_DECK_THICKNESS, BRIDGE_PARAPET_HEIGHT, BRIDGE_COLOURS.parapet, BRIDGE_COLOURS.parapet);
    }
    for (const [a, b] of [[deck[0], deck[1]], [deck[1], deck[2]], [deck[2], deck[3]], [deck[3], deck[0]]]) this.surface.wall(a, b, -BRIDGE_DECK_THICKNESS, 0, BRIDGE_COLOURS.deck, { x: (a.x + b.x) / 2 * 2 - centreX, z: (a.z + b.z) / 2 * 2 - (minZ + maxZ) / 2 });
    this.surface.lift = null;
    const centreZ = (minZ + maxZ) / 2;
    if (Math.abs(centreZ - HIGHWAY_CENTRE_Z) < METRES_PER_TILE / 2) {
      for (const side of [-1, 1]) {
        const pierX = centreX + side * section.carriagewayHalf * 0.6;
        this.surface.slab([{ x: pierX - 0.7, z: HIGHWAY_CENTRE_Z - 0.4 }, { x: pierX + 0.7, z: HIGHWAY_CENTRE_Z - 0.4 }, { x: pierX + 0.7, z: HIGHWAY_CENTRE_Z + 0.4 }, { x: pierX - 0.7, z: HIGHWAY_CENTRE_Z + 0.4 }], 0, BRIDGE_DECK_HEIGHT_METRES - BRIDGE_DECK_THICKNESS, BRIDGE_COLOURS.pier, BRIDGE_COLOURS.pier);
      }
    }
    for (const abutmentZ of [HIGHWAY_NORTH_EDGE_Z, HIGHWAY_SOUTH_EDGE_Z]) {
      if (abutmentZ < minZ || abutmentZ >= maxZ + 0.01) continue;
      const depth = abutmentZ === HIGHWAY_NORTH_EDGE_Z ? -1.2 : 1.2;
      this.surface.slab([{ x: centreX - deckHalf, z: abutmentZ }, { x: centreX + deckHalf, z: abutmentZ }, { x: centreX + deckHalf, z: abutmentZ + depth }, { x: centreX - deckHalf, z: abutmentZ + depth }], 0, BRIDGE_DECK_HEIGHT_METRES - BRIDGE_DECK_THICKNESS, BRIDGE_COLOURS.pier, BRIDGE_COLOURS.pier);
    }
  }

  private writeTunnelPortal(tile: RoadTile): void {
    const edgeZ = tile.z < HIGHWAY_FIRST_ROW ? HIGHWAY_NORTH_EDGE_Z : HIGHWAY_SOUTH_EDGE_Z;
    const outward = tile.z < HIGHWAY_FIRST_ROW ? -1 : 1;
    const section = layoutTile(this.view, tile).section;
    const centreX = tileCentre(tile.x);
    const openingHalf = section.corridorHalf;
    const wallHalf = openingHalf + TUNNEL_WALL_THICKNESS;
    const face = edgeZ + outward * 0.05;
    const back = edgeZ - outward * 1.2;
    const box = (minX: number, maxX: number, bottom: number, top: number, colour: number) => this.surface.slab([{ x: minX, z: Math.min(face, back) }, { x: maxX, z: Math.min(face, back) }, { x: maxX, z: Math.max(face, back) }, { x: minX, z: Math.max(face, back) }], bottom, top, colour, colour);
    box(centreX - wallHalf, centreX - openingHalf, 0, TUNNEL_PORTAL_HEIGHT, BRIDGE_COLOURS.parapet);
    box(centreX + openingHalf, centreX + wallHalf, 0, TUNNEL_PORTAL_HEIGHT, BRIDGE_COLOURS.parapet);
    box(centreX - wallHalf, centreX + wallHalf, TUNNEL_OPENING_HEIGHT, TUNNEL_PORTAL_HEIGHT, BRIDGE_COLOURS.parapet);
    this.surface.wall({ x: centreX - openingHalf, z: edgeZ }, { x: centreX + openingHalf, z: edgeZ }, 0.02, TUNNEL_OPENING_HEIGHT, BRIDGE_COLOURS.tunnelDark, { x: centreX, z: edgeZ + outward });
    for (const side of [-1, 1]) {
      const x = centreX + side * (openingHalf + TUNNEL_WALL_THICKNESS / 2);
      const near = edgeZ + outward * METRES_PER_TILE * 0.6;
      this.surface.slab([{ x: x - TUNNEL_WALL_THICKNESS / 2, z: Math.min(edgeZ, near) }, { x: x + TUNNEL_WALL_THICKNESS / 2, z: Math.min(edgeZ, near) }, { x: x + TUNNEL_WALL_THICKNESS / 2, z: Math.max(edgeZ, near) }, { x: x - TUNNEL_WALL_THICKNESS / 2, z: Math.max(edgeZ, near) }], 0, 1.2, BRIDGE_COLOURS.parapet, BRIDGE_COLOURS.parapet);
    }
  }

  private writeTileSurface(tile: RoadTile, withFurniture = true): void {
    const branch = tile.slipSide !== undefined ? branchLaneOf(this.view, tile) : null;
    if (branch) {
      this.writeBranchLane(branch);
      return;
    }
    const layout = layoutTile(this.view, tile);
    const centre = roadCentreOf(this.view, tile);
    if (layout.shape === "arc-corner") {
      this.writeArcCorner(layout, centre);
      return;
    }
    for (const arm of layout.arms) this.writeArm(layout, arm, centre);
    if (layout.shape === "junction") this.writeJunctionCore(layout, centre);
    if (layout.shape === "junction" && isSideRoadJunction(tile)) this.writeThroughRoadMarkings(layout, centre);
    if (layout.shape === "junction" && tile.roundabout) this.writeRoundabout(roundaboutGeometryOf(this.view, tile), centre);
    if (layout.shape === "straight" && tile.busBay) this.writeBusShelters(layout, centre);
    if (layout.shape === "dead-end") this.writeDeadEndCap(layout, centre);
    if (layout.shape === "straight" && !tile.underpass && withFurniture && branchSidesOf(this.view, tile).length === 0 && !layout.arms.some((arm) => arm.taper) && this.levelCrossingClearance(layout) === 0) this.placeFurniture(layout, centre);
    if (layout.shape === "straight" && tile.crossing) this.writeZebra(layout, centre);
  }

  private writeRoundabout(ring: RoundaboutGeometry, centre: PlanarPoint): void {
    const fullCircle = Math.PI * 2;
    this.surface.ringSector(centre, 0, ring.outerRadius, 0, fullCircle, ROAD_HEIGHTS.asphalt + 0.003, ROAD_COLOURS.asphalt, ROUNDABOUT_SEGMENTS);
    this.surface.ringSector(centre, ring.islandRadius + 0.35, ring.islandRadius + 0.35 + MARKING_WIDTH, 0, fullCircle, ROAD_HEIGHTS.marking, ROAD_COLOURS.marking, ROUNDABOUT_SEGMENTS);
    for (let lane = 1; lane < ring.ringLanes; lane++) {
      const between = (ring.ringRadii[lane - 1] + ring.ringRadii[lane]) / 2;
      for (let dash = 0; dash < ROUNDABOUT_LANE_DASHES; dash++) {
        const start = (dash / ROUNDABOUT_LANE_DASHES) * fullCircle;
        this.surface.ringSector(centre, between - MARKING_WIDTH / 2, between + MARKING_WIDTH / 2, start, start + fullCircle / ROUNDABOUT_LANE_DASHES / 2, ROAD_HEIGHTS.marking, ROAD_COLOURS.marking, 4);
      }
    }
    this.surface.raisedRingSector(centre, 0, ring.islandRadius, 0, fullCircle, 0, ROAD_HEIGHTS.kerbTop, ROAD_COLOURS.medianGrass, ROAD_COLOURS.kerb, ROUNDABOUT_SEGMENTS);
    this.surface.raisedRingSector(centre, 0, ring.islandRadius * 0.45, 0, fullCircle, ROAD_HEIGHTS.kerbTop, ROUNDABOUT_PLANTER_HEIGHT, ROUNDABOUT_PLANTER_COLOUR, ROAD_COLOURS.kerb, ROUNDABOUT_SEGMENTS);
  }

  private writeBusShelters(layout: TileLayout, centre: PlanarPoint): void {
    const arm = layout.arms[0];
    if (!arm) return;
    const frame = frameFor(centre, arm.direction);
    const section = layout.section;
    for (const side of [1, -1]) {
      const back = side * (section.corridorHalf - 0.35);
      const front = side * (section.corridorHalf - 0.35 - BUS_SHELTER_DEPTH);
      const lateralRange = (from: number, to: number): [number, number] => [Math.min(from, to), Math.max(from, to)];
      const box = (alongFrom: number, alongTo: number, lateralFrom: number, lateralTo: number, bottom: number, top: number, colour: number) => {
        const [low, high] = lateralRange(lateralFrom, lateralTo);
        this.surface.slab(frameRect(frame, alongFrom, alongTo, low, high), bottom, top, colour, colour);
      };
      box(-BUS_SHELTER_HALF_LENGTH, BUS_SHELTER_HALF_LENGTH, back, back - side * 0.08, ROAD_HEIGHTS.kerbTop, BUS_SHELTER_HEIGHT, BUS_SHELTER_COLOURS.glass);
      for (const end of [-1, 1]) box(end * BUS_SHELTER_HALF_LENGTH - 0.06, end * BUS_SHELTER_HALF_LENGTH + 0.06, back, front, ROAD_HEIGHTS.kerbTop, BUS_SHELTER_HEIGHT, BUS_SHELTER_COLOURS.frame);
      box(-BUS_SHELTER_HALF_LENGTH - 0.15, BUS_SHELTER_HALF_LENGTH + 0.15, back + side * 0.1, front - side * 0.15, BUS_SHELTER_HEIGHT, BUS_SHELTER_HEIGHT + 0.12, BUS_SHELTER_COLOURS.roof);
      box(-0.8, 0.8, front + side * 0.2, front + side * 0.55, ROAD_HEIGHTS.kerbTop, ROAD_HEIGHTS.kerbTop + 0.45, BUS_SHELTER_COLOURS.frame);
    }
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

  private writeThroughRoadMarkings(layout: TileLayout, centre: PlanarPoint): void {
    const through = layout.arms.find((arm) => layout.arms.some((other) => other.direction === oppositeDirection(arm.direction)));
    const opposite = through && layout.arms.find((arm) => arm.direction === oppositeDirection(through.direction));
    if (!through || !opposite) return;
    const section = through.section.carriagewayHalf <= opposite.section.carriagewayHalf ? through.section : opposite.section;
    const frame = frameFor(centre, through.direction);
    const from = -opposite.start;
    const to = through.start;
    if (to - from < 0.3) return;
    if (section.medianHalf > 0) {
      if (isMedianSideRoad(this.view, layout.tile)) this.writeContinuousMedian(section, frame, from, to);
      return;
    }
    const worldOffset = frame.centre.x * frame.along.x + frame.centre.z * frame.along.z;
    const halfMark = MARKING_WIDTH / 2;
    const dashed = (lateral: number) => {
      for (const [dashFrom, dashTo] of dashIntervals(worldOffset + from, worldOffset + to)) {
        this.surface.flatPolygon(frameRect(frame, dashFrom - worldOffset, dashTo - worldOffset, lateral - halfMark, lateral + halfMark), ROAD_HEIGHTS.marking, ROAD_COLOURS.marking);
      }
    };
    const lanes = section.lanesPerDirection;
    if (section.oneWay) {
      for (let divider = 1; divider < lanes * 2; divider++) dashed((divider - lanes) * LANE_WIDTH_METRES);
      return;
    }
    if (layout.tile.kind !== "small-street" || lanes >= 2) dashed(0);
    for (const side of [1, -1]) {
      for (let lane = 1; lane < lanes; lane++) dashed(side * lane * LANE_WIDTH_METRES);
    }
  }

  private writeContinuousMedian(section: CrossSection, frame: ArmFrame, from: number, to: number): void {
    const halfMark = MARKING_WIDTH / 2;
    const nose = MEDIAN_NOSE_SETBACK + 0.05;
    this.surface.slab(frameRect(frame, from - nose, to + nose, -section.medianHalf, section.medianHalf), 0, ROAD_HEIGHTS.kerbTop, ROAD_COLOURS.medianGrass, ROAD_COLOURS.kerb);
    for (const side of [1, -1]) {
      const lateral = side * (section.medianHalf + 0.35);
      this.surface.flatPolygon(frameRect(frame, from, to, lateral - halfMark, lateral + halfMark), ROAD_HEIGHTS.marking, ROAD_COLOURS.marking);
    }
    const worldOffset = frame.centre.x * frame.along.x + frame.centre.z * frame.along.z;
    for (const side of [1, -1]) {
      for (let lane = 1; lane < section.lanesPerDirection; lane++) {
        const lateral = side * (section.medianHalf + lane * LANE_WIDTH_METRES);
        for (const [dashFrom, dashTo] of dashIntervals(worldOffset + from, worldOffset + to)) {
          this.surface.flatPolygon(frameRect(frame, dashFrom - worldOffset, dashTo - worldOffset, lateral - halfMark, lateral + halfMark), ROAD_HEIGHTS.marking, ROAD_COLOURS.marking);
        }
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
    if (!tile.roundabout && geometry.rank >= highestRank) return;
    for (let lateral = approachFrom; lateral + GIVE_WAY_DASH <= approachTo + 0.001; lateral += GIVE_WAY_PERIOD) {
      bar(geometry.stopLineDistance - 0.4, STOP_LINE_WIDTH, lateral, lateral + GIVE_WAY_DASH);
    }
  }

  private writeTaperArm(layout: TileLayout, arm: ArmLayout, wider: CrossSection, centre: PlanarPoint): void {
    const start = arm.start;
    const end = arm.end;
    const frame = frameFor(centre, arm.direction);
    const narrow = arm.section;
    const surface = this.surface;
    const endShift = arm.edgeShift * shiftSideSign(layout.tile, arm.direction);
    const startShift = arm.startShift * shiftSideSign(layout.tile, arm.direction);
    const quad = (lateralStartA: number, lateralEndA: number, lateralStartB: number, lateralEndB: number): PlanarPoint[] => [point(frame, start, lateralStartA + startShift), point(frame, end, lateralEndA + endShift), point(frame, end, lateralEndB + endShift), point(frame, start, lateralStartB + startShift)];
    surface.flatPolygon(quad(-narrow.carriagewayHalf, -wider.carriagewayHalf, narrow.carriagewayHalf, wider.carriagewayHalf), ROAD_HEIGHTS.asphalt, ROAD_COLOURS.asphalt);
    if (narrow.pavementWidth > 0 || wider.pavementWidth > 0) {
      for (const side of [1, -1]) {
        surface.slab(quad(side * narrow.carriagewayHalf, side * wider.carriagewayHalf, side * narrow.corridorHalf, side * wider.corridorHalf), 0, ROAD_HEIGHTS.kerbTop, ROAD_COLOURS.pavement, ROAD_COLOURS.kerb);
      }
    }
    if (narrow.medianHalf > 0 || wider.medianHalf > 0) {
      surface.slab(quad(-narrow.medianHalf, -wider.medianHalf, narrow.medianHalf, wider.medianHalf), 0, ROAD_HEIGHTS.kerbTop, ROAD_COLOURS.medianGrass, ROAD_COLOURS.kerb);
    }
    const halfMark = MARKING_WIDTH / 2;
    const slanted = (lateralStart: number, lateralEnd: number) => {
      surface.flatPolygon(quad(lateralStart - halfMark, lateralEnd - halfMark, lateralStart + halfMark, lateralEnd + halfMark), ROAD_HEIGHTS.marking, ROAD_COLOURS.marking);
    };
    const worldOffset = frame.centre.x * frame.along.x + frame.centre.z * frame.along.z;
    const slantedDashes = (lateralStart: number, lateralEnd: number) => {
      const lateralAt = (along: number) => lateralStart + ((along - start) / Math.max(end - start, 0.01)) * (lateralEnd + endShift - lateralStart);
      for (const [from, to] of dashIntervals(worldOffset + start, worldOffset + end)) {
        const a = from - worldOffset;
        const b = to - worldOffset;
        surface.flatPolygon([point(frame, a, lateralAt(a) - halfMark), point(frame, b, lateralAt(b) - halfMark), point(frame, b, lateralAt(b) + halfMark), point(frame, a, lateralAt(a) + halfMark)], ROAD_HEIGHTS.marking, ROAD_COLOURS.marking);
      }
    };
    const divided = narrow.medianHalf > 0 || wider.medianHalf > 0;
    const doubleLine = narrow.lanesPerDirection >= 2 && wider.lanesPerDirection >= 2;
    if (divided) {
      const edge = (section: CrossSection) => (section.medianHalf > 0 ? section.medianHalf + 0.35 : 0.12);
      for (const side of [1, -1]) slanted(side * edge(narrow), side * edge(wider));
    } else if (doubleLine) {
      for (const side of [1, -1]) slanted(side * 0.12, side * 0.12);
    } else if (layout.tile.kind !== "small-street" || wider.lanesPerDirection >= 2) {
      slantedDashes(0, 0);
    }
    const sharedLanes = Math.min(narrow.lanesPerDirection, wider.lanesPerDirection);
    for (const side of [1, -1]) {
      for (let lane = 1; lane < sharedLanes; lane++) slantedDashes(side * (narrow.medianHalf + lane * LANE_WIDTH_METRES), side * (wider.medianHalf + (wider.lanesPerDirection - sharedLanes + lane) * LANE_WIDTH_METRES));
    }
  }

  private writeArm(layout: TileLayout, arm: ArmLayout, centre: PlanarPoint): void {
    const start = arm.start;
    const end = arm.end;
    if (end - start < 0.01) return;
    if (arm.taper && layout.shape === "straight") {
      this.writeTaperArm(layout, arm, arm.taper, centre);
      return;
    }
    const frame = frameFor(centre, arm.direction);
    const section = arm.section;
    const surface = this.surface;
    const branchSide = (side: number) => layout.shape === "straight" && facesBranch(this.view, layout.tile, { x: frame.lateral.x * side, z: frame.lateral.z * side });
    surface.flatPolygon(frameRect(frame, start, end, -section.carriagewayHalf, section.carriagewayHalf), ROAD_HEIGHTS.asphalt, ROAD_COLOURS.asphalt);
    if (section.parkingWidth > 0) {
      const inner = section.carriagewayHalf - section.parkingWidth;
      for (const side of [1, -1]) {
        const strip = frameRect(frame, start, end, side * inner, side * section.carriagewayHalf);
        if (branchSide(side)) continue;
        if (arm.parkingBuildOut) surface.slab(strip, 0, ROAD_HEIGHTS.kerbTop, ROAD_COLOURS.pavement, ROAD_COLOURS.kerb);
        else surface.flatPolygon(strip, ROAD_HEIGHTS.asphalt + 0.004, ROAD_COLOURS.parkingAsphalt);
      }
    }
    if (section.pavementWidth > 0) {
      for (const side of [1, -1]) {
        if (branchSide(side)) continue;
        surface.slab(frameRect(frame, start, end, side * section.carriagewayHalf, side * section.corridorHalf), 0, ROAD_HEIGHTS.kerbTop, ROAD_COLOURS.pavement, ROAD_COLOURS.kerb);
      }
    }
    if (section.medianHalf > 0) {
      const noseStart = this.levelCrossingClearance(layout) > 0 ? Math.max(start, this.levelCrossingClearance(layout) + MEDIAN_NOSE_SETBACK) : layout.shape === "junction" && !isMedianSideRoad(this.view, layout.tile) ? start + MEDIAN_NOSE_SETBACK : layout.shape === "junction" ? start : layout.tile.uTurn ? Math.max(start, U_TURN_GAP_HALF_METRES) : start;
      if (end - noseStart > 0.3) surface.slab(frameRect(frame, noseStart, end, -section.medianHalf, section.medianHalf), 0, ROAD_HEIGHTS.kerbTop, ROAD_COLOURS.medianGrass, ROAD_COLOURS.kerb);
    }
    this.writeArmMarkings(layout, arm, frame);
    if (layout.shape === "straight" && layout.tile.uTurn && !section.oneWay) this.writeUTurnArrow(section, frame, start, end);
    if (layout.shape === "junction") this.writeJunctionArmMarkings(layout, arm, frame);
  }

  private writeBranchLane(branch: BranchLane): void {
    const surface = this.surface;
    const { near, far } = branchEdges(branch);
    for (let index = 0; index + 1 < near.length; index++) {
      surface.flatPolygon([near[index], near[index + 1], far[index + 1], far[index]], ROAD_HEIGHTS.asphalt, ROAD_COLOURS.asphalt);
    }
    const halfMark = MARKING_WIDTH / 2;
    const inset = (edge: PlanarPoint[], toward: PlanarPoint[], amount: number) =>
      edge.map((point, index) => {
        const other = toward[index];
        const length = Math.hypot(other.x - point.x, other.z - point.z) || 1;
        return { x: point.x + ((other.x - point.x) / length) * amount, z: point.z + ((other.z - point.z) / length) * amount };
      });
    const line = (edge: PlanarPoint[], toward: PlanarPoint[], include: (point: PlanarPoint) => boolean) => {
      const inner = inset(edge, toward, 0.3 + halfMark);
      const outer = inset(edge, toward, 0.3 - halfMark);
      for (let index = 0; index + 1 < edge.length; index++) {
        if (!include(edge[index]) || !include(edge[index + 1])) continue;
        surface.flatPolygon([outer[index], outer[index + 1], inner[index + 1], inner[index]], ROAD_HEIGHTS.marking, ROAD_COLOURS.marking);
      }
    };
    const outsideParent = (point: PlanarPoint) => lateralFromParent(branch, point) > branch.parentCarriagewayHalf + 0.2;
    line(far, near, outsideParent);
    line(near, far, outsideParent);
  }

  private levelCrossingClearance(layout: TileLayout): number {
    if (layout.shape !== "straight" || layout.tile.level || !this.view.railView?.()?.get(layout.tile.x, layout.tile.z)) return 0;
    return LEVEL_CROSSING_HALF_WIDTH_METRES;
  }

  private writeArmMarkings(layout: TileLayout, arm: ArmLayout, frame: ArmFrame): void {
    const section = arm.section;
    const start = Math.max(arm.start, this.levelCrossingClearance(layout));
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
    const solid = (lateral: number, from = start) => {
      if (end - from < 0.05) return;
      this.surface.flatPolygon(frameRect(frame, from, end, lateral - halfMark, lateral + halfMark), ROAD_HEIGHTS.marking, ROAD_COLOURS.marking);
    };
    if (section.oneWay) {
      for (let divider = 1; divider < lanes * 2; divider++) dashed((divider - lanes) * LANE_WIDTH_METRES);
      if (layout.shape === "straight" && arm.direction === oneWayTravel(layout.tile)) this.writeOneWayArrows(frame, lanes, start, end);
    } else if (section.medianHalf > 0) {
      for (const side of [1, -1]) solid(side * (section.medianHalf + 0.35), layout.tile.uTurn ? Math.max(start, U_TURN_GAP_HALF_METRES) : start);
    } else if (lanes >= 2 && layout.tile.uTurn) {
      for (const side of [1, -1]) solid(side * 0.12, Math.max(start, U_TURN_GAP_HALF_METRES));
      this.writeUTurnGapDashes(frame, start, Math.min(end, U_TURN_GAP_HALF_METRES));
    } else if (lanes >= 2) {
      solid(0.12);
      solid(-0.12);
    } else if (layout.tile.uTurn) {
      this.writeUTurnGapDashes(frame, start, end);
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
        if (layout.tile.busBay) {
          solid(side * (section.carriagewayHalf - 0.35));
          continue;
        }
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
    const northHalf = armHalf([1]) || armHalf([4]);
    const southHalf = armHalf([4]) || armHalf([1]);
    const eastHalf = armHalf([2]) || armHalf([8]);
    const westHalf = armHalf([8]) || armHalf([2]);
    asphaltRect(-northHalf, northHalf, -extent[1], 0);
    asphaltRect(-southHalf, southHalf, 0, extent[4]);
    asphaltRect(0, extent[2], -eastHalf, eastHalf);
    asphaltRect(-extent[8], 0, -westHalf, westHalf);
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
    if (layout.tile.roundabout) {
      const ring = roundaboutGeometryOf(this.view, layout.tile);
      if (ring.outerRadius > ROUNDABOUT_OUTER_RADIUS_METRES) {
        this.writeLargeRoundaboutSurround(layout, centre, ring);
        return;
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

  private writeLargeRoundaboutSurround(layout: TileLayout, centre: PlanarPoint, ring: RoundaboutGeometry): void {
    const pavementWidth = Math.max(0, ...layout.arms.map((arm) => arm.section.pavementWidth));
    if (pavementWidth <= 0) return;
    const radius = ring.outerRadius;
    const openings = layout.arms
      .map((arm) => {
        const step = DIRECTION_STEP[arm.direction];
        return { angle: Math.atan2(step.dz, step.dx), halfAngle: Math.asin(Math.min(0.95, arm.section.carriagewayHalf / radius)) };
      })
      .sort((first, second) => first.angle - second.angle);
    const fullCircle = Math.PI * 2;
    const sectors = openings.length === 0 ? [{ from: 0, to: fullCircle }] : openings.map((opening, index) => {
      const next = openings[(index + 1) % openings.length];
      const nextAngle = index + 1 < openings.length ? next.angle : next.angle + fullCircle;
      return { from: opening.angle + opening.halfAngle, to: nextAngle - next.halfAngle };
    });
    for (const sector of sectors) {
      if (sector.to - sector.from < 0.01) continue;
      const segments = Math.max(4, Math.ceil((ROUNDABOUT_SEGMENTS * (sector.to - sector.from)) / fullCircle));
      this.surface.raisedRingSector(centre, radius, radius + pavementWidth, sector.from, sector.to, 0, ROAD_HEIGHTS.kerbTop, ROAD_COLOURS.pavement, ROAD_COLOURS.kerb, segments);
    }
    for (const arm of layout.arms) {
      const section = arm.section;
      if (section.pavementWidth <= 0) continue;
      const frame = frameFor(centre, arm.direction);
      const meetsRing = Math.sqrt(Math.max(0, radius * radius - section.carriagewayHalf * section.carriagewayHalf));
      if (arm.start - meetsRing < 0.05) continue;
      for (const side of [1, -1]) {
        const lateral = [side * section.carriagewayHalf, side * section.corridorHalf];
        this.surface.slab(frameRect(frame, meetsRing, arm.start, Math.min(...lateral), Math.max(...lateral)), 0, ROAD_HEIGHTS.kerbTop, ROAD_COLOURS.pavement, ROAD_COLOURS.kerb);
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

  private writeUTurnGapDashes(frame: ArmFrame, start: number, end: number): void {
    for (let dashStart = start; dashStart + U_TURN_GAP_DASH_LENGTH <= end + 0.001; dashStart += U_TURN_GAP_DASH_PERIOD) {
      this.surface.flatPolygon(frameRect(frame, dashStart, dashStart + U_TURN_GAP_DASH_LENGTH, -MARKING_WIDTH / 2, MARKING_WIDTH / 2), ROAD_HEIGHTS.marking, ROAD_COLOURS.marking);
    }
  }

  private writeUTurnArrow(section: CrossSection, frame: ArmFrame, start: number, end: number): void {
    const bendAlong = Math.max(start, U_TURN_ARROW_BEND_ALONG);
    const stemEnd = Math.min(end - 0.3, bendAlong + U_TURN_ARROW_STEM_LENGTH);
    if (stemEnd - bendAlong < U_TURN_ARROW_STEM_LENGTH * 0.8) return;
    const laneCentre = -(section.medianHalf + LANE_WIDTH_METRES / 2);
    const stemLateral = laneCentre - U_TURN_ARROW_BEND_RADIUS;
    const returnLateral = laneCentre + U_TURN_ARROW_BEND_RADIUS;
    const halfStroke = U_TURN_ARROW_STROKE / 2;
    const y = ROAD_HEIGHTS.marking;
    this.surface.flatPolygon(frameRect(frame, bendAlong, stemEnd, stemLateral - halfStroke, stemLateral + halfStroke), y, ROAD_COLOURS.marking);
    const headStart = bendAlong + U_TURN_ARROW_RETURN_LENGTH;
    this.surface.flatPolygon(frameRect(frame, bendAlong, headStart, returnLateral - halfStroke, returnLateral + halfStroke), y, ROAD_COLOURS.marking);
    this.surface.triangle(point(frame, headStart, returnLateral - U_TURN_ARROW_HEAD_HALF_WIDTH), point(frame, headStart, returnLateral + U_TURN_ARROW_HEAD_HALF_WIDTH), point(frame, headStart + U_TURN_ARROW_HEAD_LENGTH, returnLateral), y, ROAD_COLOURS.marking);
    const outward = Math.atan2(frame.along.z, frame.along.x);
    this.surface.ringSector(point(frame, bendAlong, laneCentre), U_TURN_ARROW_BEND_RADIUS - halfStroke, U_TURN_ARROW_BEND_RADIUS + halfStroke, outward + Math.PI / 2, outward + Math.PI * 1.5, y, ROAD_COLOURS.marking, 10);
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
    if (!isStraight(tile.connections) || layout.arms.some((arm) => arm.start > 0.01)) return;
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
      const spot = point(frame, tile.uTurn ? HALF_TILE - 1 : 0, 0);
      this.lamps.push({ x: spot.x, z: spot.z, rotationY: facing(1), variant: "double" });
    } else if (section.pavementWidth > 0) {
      const spot = point(frame, 0, lampSide * (section.corridorHalf - 0.5));
      this.lamps.push({ x: spot.x, z: spot.z, rotationY: facing(lampSide), variant: "single" });
    }
    const signRoll = (((tile.x * 7 + tile.z * 13) % 3) + 3) % 3;
    const signArm = layout.arms.find((arm) => arm.direction === (direction === 1 ? 4 : 8));
    if (section.parkingWidth > 0 && section.pavementWidth > 0 && signRoll === 0 && signArm && !signArm.parkingBuildOut && !tile.crossing && !tile.busBay) {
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
