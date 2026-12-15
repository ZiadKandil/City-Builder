import { dateFromElapsedMinutes, GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED, type CalendarDate } from "./calendar";
import { buildRankingTable, type RankingTable } from "./rankings";
import { computeCityMetrics, overallHappiness, type CityMetric } from "./cityMetrics";
import type { GameSpeed, WorldState } from "./worldState";
import { RoadNetwork, type RoadChanges } from "./roads/roadNetwork";
import { computeRoadTotals } from "./roads/roadEditing";
import { UndoHistory } from "./undoHistory";
import { TrafficSystem } from "./traffic/trafficSystem";
import { BuildingSet } from "./buildings/buildingSet";
import { constructionMinutes, isComplete, type Building, type BuildingChanges } from "./buildings/buildingTypes";
import { buildingsOverlappingRectangles } from "./buildings/buildingPlacement";
import { computeBuildingTotals } from "./buildings/serviceCoverage";

export const SIMULATION_STEP_SECONDS = 0.1;
const MAX_STEPS_PER_ADVANCE = 20;
const TRAFFIC_STATISTICS_INTERVAL_SECONDS = 1;

export type SimulationEvent = { type: "new-month"; date: CalendarDate } | { type: "new-day"; date: CalendarDate } | { type: "building-complete"; building: Building };

export interface UndoResult {
  label: string;
  changedKeys: string[];
  buildingsChanged: boolean;
}

export class Simulation {
  private accumulatedSeconds = 0;
  private rankingCache: { month: number; statisticsKey: string; name: string; table: RankingTable } | null = null;
  private listeners: Array<(event: SimulationEvent) => void> = [];

  private secondsSinceTrafficStatistics = 0;

  readonly roads: RoadNetwork;
  readonly buildings: BuildingSet;
  readonly traffic: TrafficSystem;
  private nextCompletionMinutes = Infinity;
  readonly undoHistory = new UndoHistory();

  constructor(public world: WorldState) {
    world.buildings ??= [];
    this.roads = new RoadNetwork(world.roads);
    this.buildings = new BuildingSet(world.buildings);
    this.roads.buildingLookup = (rectangles, tiles) => {
      const ids = new Set(buildingsOverlappingRectangles(this.buildings, rectangles).map((building) => building.id));
      for (const tile of tiles) {
        const building = this.buildings.atTile(tile.x, tile.z);
        if (building) ids.add(building.id);
      }
      return [...ids];
    };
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
    this.undoHistory.push({ label, roadsBefore: before, buildingsBefore: new Map() });
    this.syncRoads();
    return before;
  }

  applyBuildingChanges(changes: BuildingChanges, label: string): BuildingChanges {
    const before = this.buildings.apply(changes);
    this.undoHistory.push({ label, roadsBefore: new Map(), buildingsBefore: before });
    this.syncBuildings();
    return before;
  }

  allocateBuildingId(): number {
    return this.buildings.nextId();
  }

  undo(): UndoResult | null {
    const entry = this.undoHistory.pop();
    if (!entry) return null;
    if (entry.roadsBefore.size > 0) {
      this.roads.apply(entry.roadsBefore);
      this.syncRoads();
    }
    if (entry.buildingsBefore.size > 0) {
      this.buildings.apply(entry.buildingsBefore);
      this.syncBuildings();
    }
    return { label: entry.label, changedKeys: [...entry.roadsBefore.keys()], buildingsChanged: entry.buildingsBefore.size > 0 };
  }

  syncBuildings(): void {
    this.world.buildings = this.buildings.serialise();
    this.refreshInfrastructureStatistics();
  }

  syncRoads(): void {
    this.world.roads = this.roads.serialise();
    this.traffic.sync(this.roads);
    this.refreshInfrastructureStatistics();
  }

  refreshInfrastructureStatistics(): void {
    const totals = computeRoadTotals(this.roads, this.roads.all());
    const elapsed = this.world.elapsedGameMinutes;
    const buildingTotals = computeBuildingTotals(this.buildings.all(), elapsed);
    const statistics = this.world.statistics;
    statistics.parkingTotal = totals.parkingBays;
    statistics.housingCapacity = buildingTotals.housingCapacity;
    statistics.jobsTotal = buildingTotals.jobsTotal;
    statistics.services = buildingTotals.services;
    statistics.entertainmentVarietyCount = buildingTotals.entertainmentVarietyCount;
    statistics.monthlyUpkeepUsd = totals.upkeepUsd + buildingTotals.upkeepUsd;
    statistics.monthlyBalanceUsd = statistics.monthlyIncomeUsd - statistics.monthlyUpkeepUsd;
    this.nextCompletionMinutes = Infinity;
    for (const building of this.buildings.all()) {
      if (!isComplete(building, elapsed)) this.nextCompletionMinutes = Math.min(this.nextCompletionMinutes, building.constructionStartMinutes + constructionMinutes(building.typeId));
    }
  }

  private announceCompletions(previousMinutes: number): void {
    if (this.world.elapsedGameMinutes < this.nextCompletionMinutes) return;
    const elapsed = this.world.elapsedGameMinutes;
    const finished = [...this.buildings.all()].filter((building) => isComplete(building, elapsed) && !isComplete(building, previousMinutes));
    this.refreshInfrastructureStatistics();
    for (const building of finished) this.emit({ type: "building-complete", building });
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
    const previousMinutes = this.world.elapsedGameMinutes;
    const before = dateFromElapsedMinutes(previousMinutes);
    this.world.elapsedGameMinutes += stepSeconds * GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED * this.world.speed;
    this.announceCompletions(previousMinutes);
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
