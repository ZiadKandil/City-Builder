import type { LaneGraph, LaneLink, ParkingBay } from "./laneGraph";
import type { ParkingSite } from "../buildings/parkingStalls";

const FARTHEST_GATE_METRES = 30;
const GATE_CLEARANCE_FROM_LINK_END_METRES = 3;

function gateFor(graph: LaneGraph, site: ParkingSite): { link: LaneLink; along: number } | null {
  let best: { link: LaneLink; along: number; distance: number } | null = null;
  for (const link of graph.links) {
    if (link.junction || link.highway || link.turn !== "straight" || link.laneIndex !== link.laneCount - 1) continue;
    if (link.path.length < GATE_CLEARANCE_FROM_LINK_END_METRES * 2 + 1) continue;
    const closest = link.path.closestDistanceTo({ x: site.entranceX, z: site.entranceZ });
    if (closest.distance > FARTHEST_GATE_METRES || (best && closest.distance >= best.distance)) continue;
    const along = Math.min(link.path.length - GATE_CLEARANCE_FROM_LINK_END_METRES, Math.max(GATE_CLEARANCE_FROM_LINK_END_METRES, closest.along));
    best = { link, along, distance: closest.distance };
  }
  return best ? { link: best.link, along: best.along } : null;
}

export function parkingLotBays(graph: LaneGraph, sites: ParkingSite[], firstId: number): ParkingBay[] {
  const bays: ParkingBay[] = [];
  for (const site of sites) {
    const gate = gateFor(graph, site);
    if (!gate) continue;
    for (const stall of site.stalls) {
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
    }
  }
  return bays;
}
