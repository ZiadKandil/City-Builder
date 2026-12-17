import type { LaneGraph, LaneLink, ParkingBay } from "./laneGraph";
import type { ParkingSite } from "../buildings/parkingStalls";

const FARTHEST_GATE_METRES = 30;
const GATE_CLEARANCE_FROM_LINK_END_METRES = 3;
const GATE_DISTANCE_SLACK_METRES = 12;

const MOST_GATES_PER_SITE = 4;

type Gate = { link: LaneLink; along: number };

function gatesFor(graph: LaneGraph, site: ParkingSite): Gate[] {
  const candidates: (Gate & { distance: number })[] = [];
  for (const link of graph.links) {
    if (link.junction || link.highway || link.turn !== "straight" || link.laneIndex !== link.laneCount - 1) continue;
    if (link.path.length < GATE_CLEARANCE_FROM_LINK_END_METRES * 2 + 1) continue;
    const closest = link.path.closestDistanceTo({ x: site.entranceX, z: site.entranceZ });
    if (closest.distance > FARTHEST_GATE_METRES) continue;
    const along = Math.min(link.path.length - GATE_CLEARANCE_FROM_LINK_END_METRES, Math.max(GATE_CLEARANCE_FROM_LINK_END_METRES, closest.along));
    candidates.push({ link, along, distance: closest.distance });
  }
  candidates.sort((a, b) => a.distance - b.distance);
  const nearest = candidates[0];
  if (!nearest) return [];
  return candidates.filter((gate) => gate.distance <= nearest.distance + GATE_DISTANCE_SLACK_METRES).slice(0, MOST_GATES_PER_SITE).map(({ link, along }) => ({ link, along }));
}

export function parkingLotBays(graph: LaneGraph, sites: ParkingSite[], firstId: number): ParkingBay[] {
  const bays: ParkingBay[] = [];
  for (const site of sites) {
    const gates = gatesFor(graph, site);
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
