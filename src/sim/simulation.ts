import { dateFromElapsedMinutes, GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED, type CalendarDate } from "./calendar";
import { buildRankingTable, type RankingTable } from "./rankings";
import { computeCityMetrics, overallHappiness, type CityMetric } from "./cityMetrics";
import type { GameSpeed, WorldState } from "./worldState";
import { RoadNetwork, type RoadChanges } from "./roads/roadNetwork";
import { computeRoadTotals } from "./roads/roadEditing";
import { UndoHistory } from "./undoHistory";
import { TrafficSystem } from "./traffic/trafficSystem";

export const SIMULATION_STEP_SECONDS = 0.1;
const MAX_STEPS_PER_ADVANCE = 20;
const TRAFFIC_STATISTICS_INTERVAL_SECONDS = 1;

export type SimulationEvent = { type: "new-month"; date: CalendarDate } | { type: "new-day"; date: CalendarDate };

export class Simulation {
  private accumulatedSeconds = 0;
  private rankingCache: { month: number; statisticsKey: string; name: string; table: RankingTable } | null = null;
  private listeners: Array<(event: SimulationEvent) => void> = [];

  private secondsSinceTrafficStatistics = 0;

  readonly roads: RoadNetwork;
  readonly traffic: TrafficSystem;
  readonly undoHistory = new UndoHistory();

  constructor(public world: WorldState) {
    this.roads = new RoadNetwork(world.roads);
    this.traffic = new TrafficSystem(world.seed);
    this.traffic.sync(this.roads);
    this.refreshInfrastructureStatistics();
  }

  get stepFraction(): number {
    if (this.world.speed === 0) return 1;
    return Math.min(1, this.accumulatedSeconds / SIMULATION_STEP_SECONDS);
  }

  applyRoadChanges(changes: RoadChanges, label: string): RoadChanges {
    const before = this.roads.apply(changes);
    this.undoHistory.push({ label, roadsBefore: before });
    this.syncRoads();
    return before;
  }

  undo(): { label: string; changedKeys: string[] } | null {
    const entry = this.undoHistory.pop();
    if (!entry) return null;
    this.roads.apply(entry.roadsBefore);
    this.syncRoads();
    return { label: entry.label, changedKeys: [...entry.roadsBefore.keys()] };
  }

  syncRoads(): void {
    this.world.roads = this.roads.serialise();
    this.traffic.sync(this.roads);
    this.refreshInfrastructureStatistics();
  }

  refreshInfrastructureStatistics(): void {
    const totals = computeRoadTotals(this.roads, this.roads.all());
    const statistics = this.world.statistics;
    statistics.parkingTotal = totals.parkingBays;
    statistics.monthlyUpkeepUsd = totals.upkeepUsd;
    statistics.monthlyBalanceUsd = statistics.monthlyIncomeUsd - statistics.monthlyUpkeepUsd;
  }

  onEvent(listener: (event: SimulationEvent) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((existing) => existing !== listener);
    };
  }

  setSpeed(speed: GameSpeed): void {
    this.world.speed = speed;
  }

  advance(realSeconds: number): number {
    this.accumulatedSeconds += Math.min(realSeconds, 0.5);
    let stepsTaken = 0;
    while (this.accumulatedSeconds >= SIMULATION_STEP_SECONDS && stepsTaken < MAX_STEPS_PER_ADVANCE) {
      this.accumulatedSeconds -= SIMULATION_STEP_SECONDS;
      this.step(SIMULATION_STEP_SECONDS);
      stepsTaken++;
    }
    if (stepsTaken === MAX_STEPS_PER_ADVANCE) this.accumulatedSeconds = 0;
    return stepsTaken;
  }

  step(stepSeconds: number): void {
    if (this.world.speed === 0) return;
    const before = dateFromElapsedMinutes(this.world.elapsedGameMinutes);
    this.world.elapsedGameMinutes += stepSeconds * GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED * this.world.speed;
    const after = dateFromElapsedMinutes(this.world.elapsedGameMinutes);
    if (after.absoluteDay !== before.absoluteDay) this.emit({ type: "new-day", date: after });
    if (after.absoluteMonth !== before.absoluteMonth) this.emit({ type: "new-month", date: after });
    this.traffic.tick(stepSeconds, this.world.speed);
    this.secondsSinceTrafficStatistics += stepSeconds;
    if (this.secondsSinceTrafficStatistics >= TRAFFIC_STATISTICS_INTERVAL_SECONDS) {
      this.secondsSinceTrafficStatistics = 0;
      this.world.statistics.trafficCongestionPercent = this.traffic.summary().congestionPercent;
    }
  }

  metrics(): CityMetric[] {
    return computeCityMetrics(this.world.statistics);
  }

  refreshHappiness(): void {
    this.world.statistics.happinessPercent = overallHappiness(this.metrics());
  }

  currentDate(): CalendarDate {
    return dateFromElapsedMinutes(this.world.elapsedGameMinutes);
  }

  rankings(): RankingTable {
    const month = this.currentDate().absoluteMonth;
    const statistics = this.world.statistics;
    const cache = this.rankingCache;
    const statisticsKey = JSON.stringify(statistics);
    if (cache && cache.month === month && cache.statisticsKey === statisticsKey && cache.name === this.world.cityName) {
      return cache.table;
    }
    const table = buildRankingTable(this.world.cityName, statistics, month);
    this.rankingCache = { month, statisticsKey, name: this.world.cityName, table };
    return table;
  }

  private emit(event: SimulationEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}
