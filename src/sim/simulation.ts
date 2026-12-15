import { dateFromElapsedMinutes, GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED, type CalendarDate } from "./calendar";
import { buildRankingTable, type RankingTable } from "./rankings";
import type { GameSpeed, WorldState } from "./worldState";

export const SIMULATION_STEP_SECONDS = 0.1;
const MAX_STEPS_PER_ADVANCE = 20;

export type SimulationEvent = { type: "new-month"; date: CalendarDate } | { type: "new-day"; date: CalendarDate };

export class Simulation {
  private accumulatedSeconds = 0;
  private rankingCache: { month: number; population: number; happiness: number | null; name: string; table: RankingTable } | null = null;
  private listeners: Array<(event: SimulationEvent) => void> = [];

  constructor(public world: WorldState) {}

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
  }

  currentDate(): CalendarDate {
    return dateFromElapsedMinutes(this.world.elapsedGameMinutes);
  }

  rankings(): RankingTable {
    const month = this.currentDate().absoluteMonth;
    const statistics = this.world.statistics;
    const cache = this.rankingCache;
    if (cache && cache.month === month && cache.population === statistics.population && cache.happiness === statistics.happinessPercent && cache.name === this.world.cityName) {
      return cache.table;
    }
    const table = buildRankingTable(this.world.cityName, statistics, month);
    this.rankingCache = { month, population: statistics.population, happiness: statistics.happinessPercent, name: this.world.cityName, table };
    return table;
  }

  private emit(event: SimulationEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}
