import type { OpenJobReason, VacantHomeReason } from "./life/cityLife";
import type { CityStatistics, ServiceCoverage } from "./worldState";

export type MetricId = "safety" | "health" | "education" | "jobs" | "housing" | "traffic" | "parking" | "fun" | "environment" | "prosperity" | "community" | "water" | "power";

export type MetricGrade = "good" | "fair" | "poor" | "bad" | "none";

export interface CityMetric {
  id: MetricId;
  name: string;
  score: number | null;
  grade: MetricGrade;
  summary: string;
  details: string[];
}

export const ENTERTAINMENT_KIND_COUNT = 9;


const METRIC_WEIGHTS: Record<MetricId, number> = {
  safety: 1.4,
  health: 1.3,
  education: 1.0,
  jobs: 1.3,
  housing: 1.0,
  traffic: 0.9,
  parking: 0.7,
  fun: 0.8,
  environment: 0.8,
  prosperity: 1.1,
  community: 0.6,
  water: 1.2,
  power: 1.2,
};

export function gradeFor(score: number | null): MetricGrade {
  if (score === null) return "none";
  if (score >= 75) return "good";
  if (score >= 50) return "fair";
  if (score >= 25) return "poor";
  return "bad";
}

export const GRADE_LABELS: Record<MetricGrade, string> = { good: "Good", fair: "Fair", poor: "Poor", bad: "Bad", none: "–" };

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function serviceScore(service: ServiceCoverage): number {
  return clampPercent(service.capacityPercent);
}

function utilityScore(supply: number, demand: number): number {
  if (supply <= 0) return 0;
  if (demand <= 0) return 95;
  const ratio = supply / demand;
  if (ratio >= 1.15) return 95;
  if (ratio >= 1) return 60 + ((ratio - 1) / 0.15) * 35;
  return ratio * 60;
}

function utilitySummary(score: number, name: string, builders: string): string {
  if (score === 0) return `No ${name} at all: nobody can move in. Build ${builders}.`;
  if (score >= 90) return `Plenty of ${name} to grow.`;
  if (score >= 60) return `${name[0].toUpperCase()}${name.slice(1)} is nearly used up; the city will soon stop growing.`;
  return `Short of ${name}: the city can't grow.`;
}

const TRANSIT_TRAFFIC_BONUS = 0.4;
const CIRCLING_SHARE_FLOOR = 20;
const CIRCLING_PENALTY_PER_SHARE = 200;

const VACANT_HOME_EXPLANATIONS: Record<VacantHomeReason, string> = {
  "no-power": "power has run out. Build more power (Utility tab).",
  "no-water": "water has run out. Build more water (Utility tab).",
  "no-jobs": "there are no jobs for more people. Build offices, shops or industry.",
  "no-road": "they have no road at the front door.",
  appeal: "people don't want to live there yet. Schools, hospitals, police, fire, parks and parking nearby attract them; noisy industry and traffic put them off.",
  "moving-in": "people are moving in right now.",
};

const OPEN_JOB_EXPLANATIONS: Record<OpenJobReason, string> = {
  "no-workers": "there aren't enough residents to fill them. Build more homes.",
  "hard-to-reach": "workers can't get there easily. Add parking nearby or a metro, train or bus stop.",
  "no-road": "the workplace has no road at its door.",
  hiring: "they are hiring right now.",
};

function reasonEntries<Reason extends string>(tally: Partial<Record<Reason, number>> | undefined, explanations: Record<Reason, string>, noun: string, most: number): Array<{ reason: Reason; text: string }> {
  return (Object.entries(tally ?? {}) as Array<[Reason, number]>)
    .filter(([, count]) => Math.round(count) > 0)
    .sort((first, second) => second[1] - first[1])
    .slice(0, most)
    .map(([reason, count]) => ({ reason, text: `${Math.round(count).toLocaleString("en-US")} ${noun} because ${explanations[reason]}` }));
}

export function vacantHomeReasons(statistics: Pick<CityStatistics, "vacantHomesBy">, most = 2): Array<{ reason: VacantHomeReason; text: string }> {
  return reasonEntries(statistics.vacantHomesBy, VACANT_HOME_EXPLANATIONS, "empty", most);
}

export function openJobReasons(statistics: Pick<CityStatistics, "openJobsBy">, most = 2): Array<{ reason: OpenJobReason; text: string }> {
  return reasonEntries(statistics.openJobsBy, OPEN_JOB_EXPLANATIONS, "open", most);
}

export function vacantHomeLines(statistics: Pick<CityStatistics, "vacantHomesBy">, most = 2): string[] {
  return vacantHomeReasons(statistics, most).map((entry) => entry.text);
}

export function openJobLines(statistics: Pick<CityStatistics, "openJobsBy">, most = 2): string[] {
  return openJobReasons(statistics, most).map((entry) => entry.text);
}

export function commuteText(statistics: Pick<CityStatistics, "commuteWalkPercent" | "commuteCarPercent" | "commuteMetroPercent" | "commuteBusPercent"> & Partial<Pick<CityStatistics, "commuteRailPercent">>): string {
  const parts = [`${statistics.commuteWalkPercent}% walk`, `${statistics.commuteCarPercent}% car`];
  if ((statistics.commuteRailPercent ?? 0) > 0) parts.push(`${statistics.commuteRailPercent}% train`);
  if (statistics.commuteMetroPercent > 0) parts.push(`${statistics.commuteMetroPercent}% metro`);
  if (statistics.commuteBusPercent > 0) parts.push(`${statistics.commuteBusPercent}% bus`);
  return parts.join(" · ");
}

function percentText(value: number): string {
  return `${Math.round(value)}%`;
}

function coverageLine(label: string, service: ServiceCoverage, residents: number): string {
  if (service.capacity <= 0) return `No ${label} yet.`;
  const name = `${label[0].toUpperCase()}${label.slice(1)}`;
  if (residents <= 0) return `${name} can handle ${service.capacity.toLocaleString("en-US")} residents.`;
  return `${name} can handle ${service.capacity.toLocaleString("en-US")} of ${residents.toLocaleString("en-US")} residents (${percentText(service.capacityPercent)}).`;
}

function prosperityAdvice(unemploymentPercent: number, schoolPercent: number, bankingPercent: number): string[] {
  const steps: string[] = [];
  if (unemploymentPercent > 5) steps.push(`${percentText(unemploymentPercent)} of workers have no job: build offices, shops or factories (Work tab).`);
  if (schoolPercent < 100) steps.push(`Schools fit ${percentText(Math.min(100, schoolPercent))} of children: build schools (Services tab).`);
  if (bankingPercent < 100) steps.push(`Banks serve ${percentText(Math.min(100, bankingPercent))} of residents: build a bank (Work tab).`);
  if (steps.length === 0) return ["Jobs, schools and banks are all covered. Keep them growing as the city grows."];
  return ["To raise it:", ...steps];
}

function metric(id: MetricId, name: string, score: number | null, summary: string, details: string[]): CityMetric {
  const rounded = score === null ? null : Math.round(clampPercent(score));
  return { id, name, score: rounded, grade: gradeFor(rounded), summary, details };
}

function serviceSummary(score: number, goodText: string, fairText: string, badText: string): string {
  return score >= 75 ? goodText : score >= 50 ? fairText : badText;
}

export function computeCityMetrics(statistics: CityStatistics): CityMetric[] {
  const hasResidents = statistics.population > 0;
  const services = statistics.services;
  const noResidents = "Nobody lives here yet.";

  const policeScore = serviceScore(services.police);
  const fireScore = serviceScore(services.fire);
  const safetyScore = policeScore * 0.6 + fireScore * 0.4;
  const healthScore = serviceScore(services.health);
  const educationScore = serviceScore(services.education);
  const civicScore = serviceScore(services.civic);
  const parksScore = serviceScore(services.parks);

  const workforce = statistics.workforce;
  const unemploymentPercent = workforce > 0 ? clampPercent(((workforce - statistics.jobsFilled) / workforce) * 100) : 0;
  const openJobs = Math.max(0, statistics.jobsTotal - statistics.jobsFilled);
  const jobsScore = 100 - Math.max(0, unemploymentPercent - 3) * 4;

  const vacantHomes = Math.max(0, statistics.housingCapacity - statistics.population);
  const vacancyPercent = statistics.housingCapacity > 0 ? (vacantHomes / statistics.housingCapacity) * 100 : 0;
  const housingScore = vacancyPercent < 2 ? 55 : vacancyPercent <= 20 ? 92 : Math.max(40, 92 - (vacancyPercent - 20) * 1.2);

  const transitPercent = (statistics.commuteMetroPercent ?? 0) + (statistics.commuteRailPercent ?? 0) + (statistics.commuteBusPercent ?? 0);
  const trafficScore = Math.min(100, 100 - statistics.trafficCongestionPercent + transitPercent * TRANSIT_TRAFFIC_BONUS);

  const parkingOccupancy = statistics.parkingTotal > 0 ? (statistics.parkingUsed / statistics.parkingTotal) * 100 : 100;
  const supplyRatio = statistics.parkingDemand > 0 ? statistics.parkingTotal / statistics.parkingDemand : 1;
  const occupancyScore = parkingOccupancy <= 85 ? 95 : Math.max(0, 95 - (parkingOccupancy - 85) * 6);
  const supplyScore = Math.min(95, supplyRatio * 95);
  const circlingShare = statistics.circlingDrivers / Math.max(CIRCLING_SHARE_FLOOR, statistics.parkingUsed + statistics.circlingDrivers);
  const circlingPenalty = Math.min(40, circlingShare * CIRCLING_PENALTY_PER_SHARE);
  const parkingScore = statistics.parkingTotal === 0 ? 0 : Math.min(occupancyScore, supplyScore) - circlingPenalty;

  const varietyPercent = (statistics.entertainmentVarietyCount / ENTERTAINMENT_KIND_COUNT) * 100;
  const funScore = serviceScore(services.entertainment) * 0.6 + varietyPercent * 0.4;

  const environmentScore = parksScore * 0.6 + (100 - statistics.pollutionPercent) * 0.4;
  const bankingScore = serviceScore(services.banking);
  const prosperityScore = 100 - statistics.povertyPercent * 1.6 - Math.max(0, unemploymentPercent - 5) * 1.5 - (100 - bankingScore) * 0.15;
  const waterScore = utilityScore(statistics.waterSupply, statistics.waterDemand);
  const powerScore = utilityScore(statistics.powerSupply, statistics.powerDemand);
  const hasHomes = statistics.housingCapacity > 0;

  return [
    metric("safety", "Safety", hasResidents ? safetyScore : null, hasResidents ? serviceSummary(safetyScore, "Streets feel safe.", "Police or firefighters are stretched.", "Crime and fire risk are high.") : noResidents, [
      coverageLine("the police", services.police, statistics.population),
      coverageLine("the fire service", services.fire, statistics.population),
    ]),
    metric("health", "Health", hasResidents ? healthScore : null, hasResidents ? serviceSummary(healthScore, "People get care quickly.", "Hospitals are crowded; some people wait long.", "Hospitals can't treat everyone.") : noResidents, [coverageLine("hospital care", services.health, statistics.population)]),
    metric("education", "Education", hasResidents ? educationScore : null, hasResidents ? serviceSummary(educationScore, "Children have school places.", "Schools are crowded.", "Children lack school places.") : noResidents, [coverageLine("schooling", services.education, statistics.population)]),
    metric("jobs", "Jobs", hasResidents ? jobsScore : null, hasResidents ? `${percentText(unemploymentPercent)} of workers are unemployed.` : noResidents, [`${statistics.jobsFilled.toLocaleString("en-US")} of ${statistics.jobsTotal.toLocaleString("en-US")} jobs filled · ${openJobs.toLocaleString("en-US")} open.`, ...openJobLines(statistics, 3)]),
    metric("housing", "Housing", hasResidents ? housingScore : null, hasResidents ? (vacancyPercent < 2 ? "Homes are full; newcomers can't move in." : vacancyPercent <= 20 ? "Homes are available for newcomers." : "Too many homes stand empty.") : "No homes yet.", [`${vacantHomes.toLocaleString("en-US")} of ${statistics.housingCapacity.toLocaleString("en-US")} homes vacant.`, ...vacantHomeLines(statistics, 3)]),
    metric("traffic", "Traffic", hasResidents ? trafficScore : null, hasResidents ? (trafficScore >= 75 ? "Traffic flows well." : "Roads are congested.") : noResidents, [`Congestion ${percentText(statistics.trafficCongestionPercent)}.`, `Commutes: ${commuteText(statistics)}.`, ...(transitPercent === 0 ? ["A Bus Depot, Metro Stations or Train Stations on a railway (Utility tab) take cars off the road."] : [])]),
    metric("parking", "Parking", hasResidents ? parkingScore : null, hasResidents ? (statistics.parkingTotal === 0 ? "No parking: nobody can drive." : parkingScore >= 75 ? "Drivers find spaces easily." : "Drivers circle looking for spaces.") : noResidents, [
      `${statistics.parkingUsed.toLocaleString("en-US")} of ${statistics.parkingTotal.toLocaleString("en-US")} bays in use · about ${statistics.parkingDemand.toLocaleString("en-US")} needed.`,
      statistics.circlingDrivers > 0 ? `${statistics.circlingDrivers} drivers circling for a space.` : "Nobody is circling for a space.",
      ...(statistics.homesWithoutParking > 0 ? [`${statistics.homesWithoutParking} home buildings have no parking nearby.`] : []),
    ]),
    metric("fun", "Fun", hasResidents ? funScore : null, hasResidents ? (funScore >= 75 ? "Plenty to do in the evenings." : "People are bored; add places to go out.") : noResidents, [
      coverageLine("entertainment", services.entertainment, statistics.population),
      `${statistics.entertainmentVarietyCount} of ${ENTERTAINMENT_KIND_COUNT} kinds of venue.`,
    ]),
    metric("environment", "Environment", hasResidents ? environmentScore : null, hasResidents ? (environmentScore >= 75 ? "Clean air and green space." : "Too little green, too much pollution.") : noResidents, [
      coverageLine("parks", services.parks, statistics.population),
      `Pollution ${percentText(statistics.pollutionPercent)}.`,
    ]),
    metric("prosperity", "Prosperity", hasResidents ? prosperityScore : null, hasResidents ? (prosperityScore >= 75 ? "Most households are doing well." : "Many households are struggling.") : noResidents, [`${percentText(statistics.povertyPercent)} of households in poverty.`, coverageLine("banking", services.banking, statistics.population), ...prosperityAdvice(unemploymentPercent, services.education.capacityPercent, services.banking.capacityPercent)]),
    metric("community", "Community", hasResidents ? civicScore : null, hasResidents ? serviceSummary(civicScore, "People feel part of the city.", "Civic places are crowded.", "Residents lack civic places.") : noResidents, [coverageLine("city hall and community centres", services.civic, statistics.population)]),
    metric("water", "Water", hasHomes ? waterScore : null, hasHomes ? utilitySummary(waterScore, "water", "a water tower or pumping station") : "No homes yet.", [
      `Supply ${Math.round(statistics.waterSupply).toLocaleString("en-US")} m³/day · use ${Math.round(statistics.waterDemand).toLocaleString("en-US")} m³/day.`,
    ]),
    metric("power", "Power", hasHomes ? powerScore : null, hasHomes ? utilitySummary(powerScore, "power", "wind turbines, a solar farm or a power plant") : "No homes yet.", [
      `Supply ${statistics.powerSupply.toLocaleString("en-US")} MW · use ${statistics.powerDemand.toLocaleString("en-US")} MW.`,
    ]),
  ];
}

export function overallHappiness(metrics: CityMetric[]): number | null {
  let weightedTotal = 0;
  let weightSum = 0;
  for (const entry of metrics) {
    if (entry.score === null) continue;
    weightedTotal += entry.score * METRIC_WEIGHTS[entry.id];
    weightSum += METRIC_WEIGHTS[entry.id];
  }
  return weightSum > 0 ? Math.round(weightedTotal / weightSum) : null;
}

export function weakestMetric(metrics: CityMetric[]): CityMetric | null {
  let weakest: CityMetric | null = null;
  for (const entry of metrics) {
    if (entry.score !== null && (!weakest || entry.score < weakest.score!)) weakest = entry;
  }
  return weakest;
}

export function metricById(metrics: CityMetric[], id: MetricId): CityMetric {
  return metrics.find((entry) => entry.id === id)!;
}
