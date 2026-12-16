import type { CityStatistics, ServiceCoverage } from "./worldState";

export type MetricId = "safety" | "health" | "education" | "jobs" | "housing" | "traffic" | "parking" | "fun" | "environment" | "prosperity" | "community";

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
  return clampPercent(Math.min(service.coveredHomesPercent, service.capacityPercent));
}

function percentText(value: number): string {
  return `${Math.round(value)}%`;
}

function coverageLine(label: string, service: ServiceCoverage): string {
  if (service.coveredHomesPercent <= 0) return `No ${label} cover yet.`;
  const capacityNote = service.capacityPercent < 100 ? `, only ${percentText(service.capacityPercent)} of needed capacity` : "";
  return `${label[0].toUpperCase()}${label.slice(1)} covers ${percentText(service.coveredHomesPercent)} of homes${capacityNote}.`;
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

  const trafficScore = 100 - statistics.trafficCongestionPercent;

  const parkingOccupancy = statistics.parkingTotal > 0 ? (statistics.parkingUsed / statistics.parkingTotal) * 100 : 100;
  const supplyRatio = statistics.parkingDemand > 0 ? statistics.parkingTotal / statistics.parkingDemand : 1;
  const occupancyScore = parkingOccupancy <= 85 ? 95 : Math.max(0, 95 - (parkingOccupancy - 85) * 6);
  const supplyScore = Math.min(95, supplyRatio * 95);
  const circlingPenalty = Math.min(40, statistics.circlingDrivers * 2);
  const parkingScore = statistics.parkingTotal === 0 ? 0 : Math.min(occupancyScore, supplyScore) - circlingPenalty;

  const varietyPercent = (statistics.entertainmentVarietyCount / ENTERTAINMENT_KIND_COUNT) * 100;
  const funScore = serviceScore(services.entertainment) * 0.6 + varietyPercent * 0.4;

  const environmentScore = parksScore * 0.6 + (100 - statistics.pollutionPercent) * 0.4;
  const prosperityScore = 100 - statistics.povertyPercent * 1.6 - Math.max(0, unemploymentPercent - 5) * 1.5;

  return [
    metric("safety", "Safety", hasResidents ? safetyScore : null, hasResidents ? serviceSummary(safetyScore, "Streets feel safe.", "Some areas lack police or fire cover.", "Crime and fire risk are high.") : noResidents, [
      coverageLine("police", services.police),
      coverageLine("fire service", services.fire),
    ]),
    metric("health", "Health", hasResidents ? healthScore : null, hasResidents ? serviceSummary(healthScore, "People get care quickly.", "Some people wait long for care.", "Many people are far from a hospital.") : noResidents, [coverageLine("hospital care", services.health)]),
    metric("education", "Education", hasResidents ? educationScore : null, hasResidents ? serviceSummary(educationScore, "Children have school places.", "Some children travel far to school.", "Children lack school places.") : noResidents, [coverageLine("schooling", services.education)]),
    metric("jobs", "Jobs", hasResidents ? jobsScore : null, hasResidents ? `${percentText(unemploymentPercent)} of workers are unemployed.` : noResidents, [`${statistics.jobsFilled.toLocaleString("en-US")} of ${statistics.jobsTotal.toLocaleString("en-US")} jobs filled · ${openJobs.toLocaleString("en-US")} open.`]),
    metric("housing", "Housing", hasResidents ? housingScore : null, hasResidents ? (vacancyPercent < 2 ? "Homes are full; newcomers can't move in." : "Homes are available for newcomers.") : "No homes yet.", [`${vacantHomes.toLocaleString("en-US")} of ${statistics.housingCapacity.toLocaleString("en-US")} homes vacant.`]),
    metric("traffic", "Traffic", hasResidents ? trafficScore : null, hasResidents ? (trafficScore >= 75 ? "Traffic flows well." : "Roads are congested.") : noResidents, [`Congestion ${percentText(statistics.trafficCongestionPercent)}.`, `Commutes: ${statistics.commuteWalkPercent}% walk · ${statistics.commuteCarPercent}% car · ${statistics.commuteBusPercent}% bus.`]),
    metric("parking", "Parking", hasResidents ? parkingScore : null, hasResidents ? (statistics.parkingTotal === 0 ? "No parking: nobody can drive." : parkingScore >= 75 ? "Drivers find spaces easily." : "Drivers circle looking for spaces.") : noResidents, [
      `${statistics.parkingUsed.toLocaleString("en-US")} of ${statistics.parkingTotal.toLocaleString("en-US")} bays in use · about ${statistics.parkingDemand.toLocaleString("en-US")} needed.`,
      statistics.circlingDrivers > 0 ? `${statistics.circlingDrivers} drivers circling for a space.` : "Nobody is circling for a space.",
      ...(statistics.homesWithoutParking > 0 ? [`${statistics.homesWithoutParking} home buildings have no parking nearby.`] : []),
    ]),
    metric("fun", "Fun", hasResidents ? funScore : null, hasResidents ? (funScore >= 75 ? "Plenty to do in the evenings." : "People are bored; add places to go out.") : noResidents, [
      coverageLine("entertainment", services.entertainment),
      `${statistics.entertainmentVarietyCount} of ${ENTERTAINMENT_KIND_COUNT} kinds of venue.`,
    ]),
    metric("environment", "Environment", hasResidents ? environmentScore : null, hasResidents ? (environmentScore >= 75 ? "Clean air and green space." : "Too little green, too much pollution.") : noResidents, [
      coverageLine("parks", services.parks),
      `Pollution ${percentText(statistics.pollutionPercent)}.`,
    ]),
    metric("prosperity", "Prosperity", hasResidents ? prosperityScore : null, hasResidents ? (prosperityScore >= 75 ? "Most households are doing well." : "Many households are struggling.") : noResidents, [`${percentText(statistics.povertyPercent)} of households in poverty.`]),
    metric("community", "Community", hasResidents ? civicScore : null, hasResidents ? serviceSummary(civicScore, "People feel part of the city.", "Some areas lack civic places.", "Residents lack civic places.") : noResidents, [coverageLine("city hall and community centres", services.civic)]),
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
