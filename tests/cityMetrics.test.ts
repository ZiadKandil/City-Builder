import { describe, expect, it } from "vitest";
import { computeCityMetrics, gradeFor, metricById, overallHappiness, weakestMetric } from "../src/sim/cityMetrics";
import { createEmptyStatistics, SERVICE_KINDS, type CityStatistics } from "../src/sim/worldState";

function wellRunCity(): CityStatistics {
  const statistics = createEmptyStatistics();
  statistics.population = 10000;
  statistics.housingCapacity = 11000;
  statistics.jobsTotal = 6000;
  statistics.jobsFilled = 5400;
  statistics.parkingTotal = 4000;
  statistics.parkingUsed = 2800;
  statistics.entertainmentVarietyCount = 8;
  statistics.trafficCongestionPercent = 10;
  statistics.pollutionPercent = 12;
  statistics.povertyPercent = 5;
  for (const kind of SERVICE_KINDS) statistics.services[kind] = { coveredHomesPercent: 95, capacityPercent: 110 };
  return statistics;
}

describe("city metrics", () => {
  it("reports every aspect without scores when nobody lives in the city", () => {
    const metrics = computeCityMetrics(createEmptyStatistics());
    expect(metrics).toHaveLength(11);
    expect(metrics.every((entry) => entry.score === null && entry.grade === "none")).toBe(true);
    expect(overallHappiness(metrics)).toBeNull();
  });

  it("safety mirrors police and fire coverage", () => {
    const statistics = wellRunCity();
    const goodSafety = metricById(computeCityMetrics(statistics), "safety").score!;
    statistics.services.police = { coveredHomesPercent: 20, capacityPercent: 100 };
    const noPolice = metricById(computeCityMetrics(statistics), "safety").score!;
    statistics.services.fire = { coveredHomesPercent: 0, capacityPercent: 0 };
    const noPoliceOrFire = metricById(computeCityMetrics(statistics), "safety").score!;
    expect(goodSafety).toBeGreaterThanOrEqual(90);
    expect(noPolice).toBeLessThan(goodSafety);
    expect(noPoliceOrFire).toBeLessThan(noPolice);
  });

  it("health mirrors hospital coverage and capacity", () => {
    const statistics = wellRunCity();
    statistics.services.health = { coveredHomesPercent: 90, capacityPercent: 40 };
    const health = metricById(computeCityMetrics(statistics), "health");
    expect(health.score).toBe(40);
    expect(health.grade).toBe("poor");
    expect(health.details[0]).toContain("40% of needed capacity");
  });

  it("a well-run city is happy, and its weakest aspect is found", () => {
    const statistics = wellRunCity();
    statistics.services.education = { coveredHomesPercent: 10, capacityPercent: 100 };
    const metrics = computeCityMetrics(statistics);
    expect(overallHappiness(metrics)!).toBeGreaterThan(70);
    expect(weakestMetric(metrics)!.id).toBe("education");
  });

  it("no parking at all scores zero", () => {
    const statistics = wellRunCity();
    statistics.parkingTotal = 0;
    statistics.parkingUsed = 0;
    expect(metricById(computeCityMetrics(statistics), "parking").score).toBe(0);
  });

  it("grades follow fixed thresholds", () => {
    expect([gradeFor(80), gradeFor(60), gradeFor(30), gradeFor(10), gradeFor(null)]).toEqual(["good", "fair", "poor", "bad", "none"]);
  });
});
