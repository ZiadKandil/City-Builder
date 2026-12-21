import type { LaneGraph, LaneLink, ParkingBay } from "./laneGraph";
import type { ParkingSite } from "../buildings/parkingStalls";

const FARTHEST_GATE_METRES = 30;
const GATE_CLEARANCE_FROM_LINK_END_METRES = 3;
const GATE_DISTANCE_SLACK_METRES = 12;

const MOST_GATES_PER_SITE = 4;

type Gate = { link: LaneLink; along: number };

const GATE_CELL_METRES = 32;

type GateLinkGrid = Map<string, LaneLink[]>;

function gateCellKey(cellX: number, cellZ: number): string {
  return `${cellX},${cellZ}`;
}

function gateLinkGrid(graph: LaneGraph): GateLinkGrid {
  const grid: GateLinkGrid = new Map();
  for (const link of graph.links) {
    if (link.junction || link.highway || link.turn !== "straight" || link.laneIndex !== link.laneCount - 1) continue;
    if (link.path.length < GATE_CLEARANCE_FROM_LINK_END_METRES * 2 + 1) continue;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const point of link.path.points) {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minZ = Math.min(minZ, point.z);
      maxZ = Math.max(maxZ, point.z);
    }
    const lastCellX = Math.floor((maxX + FARTHEST_GATE_METRES) / GATE_CELL_METRES);
    const lastCellZ = Math.floor((maxZ + FARTHEST_GATE_METRES) / GATE_CELL_METRES);
    for (let cellX = Math.floor((minX - FARTHEST_GATE_METRES) / GATE_CELL_METRES); cellX <= lastCellX; cellX++) {
      for (let cellZ = Math.floor((minZ - FARTHEST_GATE_METRES) / GATE_CELL_METRES); cellZ <= lastCellZ; cellZ++) {
        const key = gateCellKey(cellX, cellZ);
        const cell = grid.get(key);
        if (cell) cell.push(link);
        else grid.set(key, [link]);
      }
    }
  }
  return grid;
}

function gatesFor(grid: GateLinkGrid, site: ParkingSite): Gate[] {
  const candidates: (Gate & { distance: number })[] = [];
  const nearbyLinks = grid.get(gateCellKey(Math.floor(site.entranceX / GATE_CELL_METRES), Math.floor(site.entranceZ / GATE_CELL_METRES))) ?? [];
  for (const link of nearbyLinks) {
    const closest = link.path.closestDistanceTo({ x: site.entranceX, z: site.entranceZ });
    if (closest.distance > FARTHEST_GATE_METRES) continue;
    const along = Math.min(link.path.length - GATE_CLEARANCE_FROM_LINK_END_METRES, Math.max(GATE_CLEARANCE_FROM_LINK_END_METRES, closest.along));
    candidates.push({ link, along, distance: closest.distance });
  }
  candidates.sort((a, b) => a.distance - b.distance || a.link.id - b.link.id);
  const nearest = candidates[0];
  if (!nearest) return [];
  return candidates.filter((gate) => gate.distance <= nearest.distance + GATE_DISTANCE_SLACK_METRES).slice(0, MOST_GATES_PER_SITE).map(({ link, along }) => ({ link, along }));
}

export function parkingLotBays(graph: LaneGraph, sites: ParkingSite[], firstId: number): ParkingBay[] {
  const bays: ParkingBay[] = [];
  const grid = gateLinkGrid(graph);
  for (const site of sites) {
    const gates = gatesFor(grid, site);
    if (gates.length === 0) continue;
    site.stalls.forEach((stall, stallIndex) => {
      const gate = gates[stallIndex % gates.length];
      bays.push({
        id: firstId + bays.length,
        x: stall.x,
        z: stall.z,
        headingX: stall.headingX,
        headingZ: stall.headingZ,
        linkId: gate.link.id,
        alongLink: gate.along,
        sideOffset: 0,
        lotBuildingId: site.buildingId,
        hiddenInside: site.hiddenInside,
      });
    });
  }
  return bays;
}
