import { describe, expect, it } from "vitest";
import { buildRankingTable } from "../src/sim/rankings";
import { createEmptyStatistics } from "../src/sim/worldState";

describe("world rankings", () => {
  it("places an empty city last", () => {
    const table = buildRankingTable("Testville", createEmptyStatistics(), 0);
    expect(table.playerOverallRank).toBe(table.totalCities);
  });

  it("raises the player when the city is happy", () => {
    const statistics = { ...createEmptyStatistics(), population: 5000, happinessPercent: 95 };
    const table = buildRankingTable("Testville", statistics, 0);
    expect(table.playerOverallRank).toBeLessThan(5);
  });

  it("is stable for the same month", () => {
    const first = buildRankingTable("A", createEmptyStatistics(), 7);
    const second = buildRankingTable("A", createEmptyStatistics(), 7);
    expect(first.overall.map((city) => city.name)).toEqual(second.overall.map((city) => city.name));
  });
});
