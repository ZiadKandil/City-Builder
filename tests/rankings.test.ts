import { describe, expect, it } from "vitest";
import { buildRankingTable } from "../src/sim/rankings";
import { createEmptyStatistics, SERVICE_KINDS } from "../src/sim/worldState";

describe("world rankings", () => {
  it("places an empty city last", () => {
    const table = buildRankingTable("Testville", createEmptyStatistics(), 0);
    expect(table.playerOverallRank).toBe(table.totalCities);
  });

  it("raises the player when the city is happy", () => {
    const statistics = { ...createEmptyStatistics(), population: 5000, housingCapacity: 5500, jobsTotal: 3000, jobsFilled: 2700, parkingTotal: 2000, parkingUsed: 1200, entertainmentVarietyCount: 9 };
    for (const kind of SERVICE_KINDS) statistics.services[kind] = { coveredHomesPercent: 98, capacityPercent: 120 };
    const table = buildRankingTable("Testville", statistics, 0);
    expect(table.playerOverallRank).toBeLessThan(5);
  });

  it("is stable for the same month", () => {
    const first = buildRankingTable("A", createEmptyStatistics(), 7);
    const second = buildRankingTable("A", createEmptyStatistics(), 7);
    expect(first.overall.map((city) => city.name)).toEqual(second.overall.map((city) => city.name));
  });
});

describe("safest city ranking", () => {
  it("drops when police and fire cover few homes", () => {
    const statistics = { ...createEmptyStatistics(), population: 5000, housingCapacity: 5500 };
    for (const kind of SERVICE_KINDS) statistics.services[kind] = { coveredHomesPercent: 98, capacityPercent: 120 };
    const safe = buildRankingTable("A", statistics, 0).playerSafetyRank;
    statistics.services.police = { coveredHomesPercent: 10, capacityPercent: 100 };
    statistics.services.fire = { coveredHomesPercent: 10, capacityPercent: 100 };
    expect(buildRankingTable("A", statistics, 0).playerSafetyRank).toBeGreaterThan(safe);
  });
});
