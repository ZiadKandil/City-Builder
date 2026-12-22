import { definitionOf, isComplete, specOf, type Building } from "../buildings/buildingTypes";
import { hashToUnit } from "../random";

export type IncidentKind = "fire" | "crime" | "medical";
export type ResponderKind = "fire-truck" | "police-car" | "ambulance";
export type IncidentStage = "waiting" | "dispatched" | "on-scene" | "resolved" | "failed";
export type IncidentProblem = "no-station" | "overloaded";

export interface Incident {
  id: number;
  kind: IncidentKind;
  buildingId: number;
  startedMinutes: number;
  stage: IncidentStage;
  stationId: number | null;
  arrivedMinutes: number | null;
  arriveByMinutes: number | null;
  resolveByMinutes: number | null;
  problem: IncidentProblem | null;
}

export function newIncident(id: number, kind: IncidentKind, buildingId: number, startedMinutes: number): Incident {
  return { id, kind, buildingId, startedMinutes, stage: "waiting", stationId: null, arrivedMinutes: null, arriveByMinutes: null, resolveByMinutes: null, problem: null };
}

export const RESPONDER_FOR: Record<IncidentKind, ResponderKind> = { fire: "fire-truck", crime: "police-car", medical: "ambulance" };
export const STATION_FOR: Record<IncidentKind, string[]> = { fire: ["fire-station"], crime: ["police-station"], medical: ["hospital"] };
export const INCIDENT_NOUNS: Record<IncidentKind, string> = { fire: "Fire", crime: "Break-in", medical: "Medical emergency" };

const DAILY_RATE_PER_THOUSAND_PEOPLE: Record<IncidentKind, number> = { fire: 0.35, crime: 0.9, medical: 0.8 };
const MINIMUM_DAILY_RATE: Record<IncidentKind, number> = { fire: 0.15, crime: 0.2, medical: 0.15 };
const COVERAGE_REDUCTION: Record<IncidentKind, number> = { fire: 0.55, crime: 0.65, medical: 0.2 };
const GIVE_UP_MINUTES: Record<IncidentKind, number> = { fire: 150, crime: 75, medical: 100 };
export const ON_SCENE_MINUTES: Record<IncidentKind, number> = { fire: 35, crime: 20, medical: 25 };
const MAXIMUM_ACTIVE_INCIDENTS = 5;
const STATION_REACH_METRES = 2600;

export interface IncidentWorld {
  buildings: Building[];
  elapsedMinutes: number;
  population: number;
  coveragePercent: (kind: IncidentKind) => number;
  reachesRoad: (building: Building) => boolean;
  seed: number;
}

export interface IncidentTally {
  fires: number;
  crimes: number;
  emergencies: number;
  answered: number;
  unanswered: number;
  burnedDown: number;
}

export function emptyTally(): IncidentTally {
  return { fires: 0, crimes: 0, emergencies: 0, answered: 0, unanswered: 0, burnedDown: 0 };
}

function weightFor(kind: IncidentKind, building: Building): number {
  const definition = definitionOf(building.typeId);
  const spec = specOf(building.typeId);
  const people = (definition.residents ? building.occupants ?? 0 : 0) + (definition.jobs ?? 0) * 0.5 + (definition.visitors ?? 0) * 0.2;
  if (people <= 0) return 0;
  if (kind === "fire") return people * (spec.industry === "heavy" ? 3 : spec.industry === "light" ? 1.8 : 1);
  if (kind === "crime") return people * (spec.luxury ? 1.6 : 1) * (definition.visitors ? 1.3 : 1);
  return people;
}

export function rollNewIncidents(world: IncidentWorld, active: Incident[], hours: number, nextId: () => number): Incident[] {
  const created: Incident[] = [];
  const candidates = world.buildings.filter((building) => isComplete(building, world.elapsedMinutes) && !active.some((incident) => incident.buildingId === building.id && incident.stage !== "resolved" && incident.stage !== "failed"));
  if (candidates.length === 0) return created;
  const hour = Math.floor(world.elapsedMinutes / 60);
  for (const kind of ["fire", "crime", "medical"] as IncidentKind[]) {
    const coverage = Math.min(100, world.coveragePercent(kind)) / 100;
    const daily = Math.max(MINIMUM_DAILY_RATE[kind], (world.population / 1000) * DAILY_RATE_PER_THOUSAND_PEOPLE[kind]) * (1 - COVERAGE_REDUCTION[kind] * coverage);
    const expected = (daily / 24) * Math.min(hours, 24);
    let count = Math.floor(expected);
    if (hashToUnit(world.seed + 131 + kind.length, hour, created.length) < expected - count) count++;
    for (let index = 0; index < count && active.length + created.length < MAXIMUM_ACTIVE_INCIDENTS; index++) {
      const weights = candidates.map((building) => weightFor(kind, building));
      const total = weights.reduce((sum, value) => sum + value, 0);
      if (total <= 0) break;
      let roll = hashToUnit(world.seed + 977 + index, hour, kind.length * 31 + index) * total;
      const chosen = candidates.find((_, candidateIndex) => (roll -= weights[candidateIndex]) < 0) ?? candidates[candidates.length - 1];
      if (created.some((incident) => incident.buildingId === chosen.id)) continue;
      created.push(newIncident(nextId(), kind, chosen.id, world.elapsedMinutes - hashToUnit(world.seed + 5, hour, index) * Math.min(59, hours * 60)));
    }
  }
  return created;
}

const TURNOUT_MINUTES = 2;
const RESPONSE_METRES_PER_MINUTE = 650;

export type ResponsePlan = { station: Building; arriveByMinutes: number; resolveByMinutes: number } | { problem: IncidentProblem };

export function planResponse(world: IncidentWorld, incident: Incident): ResponsePlan {
  const found = nearestStationWithDistance(world, incident);
  if (!found) return { problem: "no-station" };
  const share = Math.min(1, world.coveragePercent(incident.kind) / 100);
  const attempt = Math.floor(world.elapsedMinutes / 60);
  if (share < 1 && hashToUnit(world.seed + 71, incident.id, attempt) > share) return { problem: "overloaded" };
  const arriveByMinutes = (incident.problem ? world.elapsedMinutes : incident.startedMinutes) + TURNOUT_MINUTES + found.distance / RESPONSE_METRES_PER_MINUTE;
  return { station: found.building, arriveByMinutes, resolveByMinutes: arriveByMinutes + ON_SCENE_MINUTES[incident.kind] };
}

export function nearestStation(world: IncidentWorld, incident: Incident): Building | null {
  return nearestStationWithDistance(world, incident)?.building ?? null;
}

function nearestStationWithDistance(world: IncidentWorld, incident: Incident): { building: Building; distance: number } | null {
  const target = world.buildings.find((building) => building.id === incident.buildingId);
  if (!target) return null;
  let best: { building: Building; distance: number } | null = null;
  for (const building of world.buildings) {
    if (!STATION_FOR[incident.kind].includes(building.typeId) || !isComplete(building, world.elapsedMinutes) || !world.reachesRoad(building)) continue;
    const distance = Math.hypot(building.x - target.x, building.z - target.z) * 16;
    if (distance > STATION_REACH_METRES) continue;
    if (!best || distance < best.distance) best = { building, distance };
  }
  return best;
}

export function hasTimedOut(incident: Incident, elapsedMinutes: number): boolean {
  return incident.stage === "waiting" && elapsedMinutes - incident.startedMinutes > GIVE_UP_MINUTES[incident.kind];
}
