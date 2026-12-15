import { hashToUnit, valueNoise } from "./random";
import type { CityStatistics } from "./worldState";
import { computeCityMetrics, metricById, overallHappiness } from "./cityMetrics";

export interface CityScores {
  liveability: number;
  safety: number;
  overall: number;
}

export interface RankedCity {
  name: string;
  scores: CityScores;
  isPlayer: boolean;
}

export interface RankingTable {
  overall: RankedCity[];
  playerOverallRank: number;
  playerLiveabilityRank: number;
  playerSafetyRank: number;
  totalCities: number;
}

const RIVAL_CITY_NAMES = [
  "Aurelia", "Belmora", "Caskwell", "Dunmere", "Elarra", "Fenwick Bay", "Galvaston", "Harrowgate",
  "Isolde", "Juniper Falls", "Korrin", "Lindqvist", "Marlow Heights", "Nerissa", "Oakhollow", "Pellucid",
  "Quarry Point", "Rosmund", "Saltmere", "Tavira Nova", "Umberland", "Valoria", "Wexford Reach", "Xanthe",
  "Yarrowdale", "Zephyr Coast", "Arden Cross", "Brisa Mar", "Cobalt Harbour", "Dovecliff", "Emberlyn", "Fjordhavn",
  "Glenmorrow", "Halcyon", "Ivory Strand", "Jadeport", "Kingsreach", "Lunaria", "Meridian", "Northcairn",
];

const SCORE_DRIFT_SEED = 7331;

function rivalScores(index: number, absoluteMonth: number): CityScores {
  const baseLiveability = 38 + hashToUnit(SCORE_DRIFT_SEED, index, 1) * 52;
  const baseSafety = 35 + hashToUnit(SCORE_DRIFT_SEED, index, 2) * 58;
  const liveabilityDrift = (valueNoise(SCORE_DRIFT_SEED + index, absoluteMonth / 6, 0.5) - 0.5) * 8;
  const safetyDrift = (valueNoise(SCORE_DRIFT_SEED + index * 3, absoluteMonth / 6, 1.5) - 0.5) * 8;
  const liveability = clampScore(baseLiveability + liveabilityDrift);
  const safety = clampScore(baseSafety + safetyDrift);
  return { liveability, safety, overall: combineScores(liveability, safety) };
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10));
}

function combineScores(liveability: number, safety: number): number {
  return clampScore(liveability * 0.6 + safety * 0.4);
}

export function computePlayerScores(statistics: CityStatistics): CityScores {
  if (statistics.population <= 0) return { liveability: 0, safety: 0, overall: 0 };
  const metrics = computeCityMetrics(statistics);
  const liveability = clampScore(overallHappiness(metrics) ?? 0);
  const safety = clampScore(metricById(metrics, "safety").score ?? 0);
  return { liveability, safety, overall: combineScores(liveability, safety) };
}

function rankOf(cities: RankedCity[], pick: (scores: CityScores) => number): number {
  const sorted = [...cities].sort((first, second) => pick(second.scores) - pick(first.scores) || Number(first.isPlayer) - Number(second.isPlayer));
  return sorted.findIndex((city) => city.isPlayer) + 1;
}

export function buildRankingTable(playerName: string, statistics: CityStatistics, absoluteMonth: number): RankingTable {
  const cities: RankedCity[] = RIVAL_CITY_NAMES.map((name, index) => ({ name, scores: rivalScores(index, absoluteMonth), isPlayer: false }));
  cities.push({ name: playerName, scores: computePlayerScores(statistics), isPlayer: true });
  const overall = [...cities].sort((first, second) => second.scores.overall - first.scores.overall || Number(first.isPlayer) - Number(second.isPlayer));
  return {
    overall,
    playerOverallRank: rankOf(cities, (scores) => scores.overall),
    playerLiveabilityRank: rankOf(cities, (scores) => scores.liveability),
    playerSafetyRank: rankOf(cities, (scores) => scores.safety),
    totalCities: cities.length,
  };
}
