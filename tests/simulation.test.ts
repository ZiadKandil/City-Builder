import { describe, expect, it } from "vitest";
import { Simulation } from "../src/sim/simulation";
import { createNewWorld } from "../src/sim/worldState";
import { GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED } from "../src/sim/calendar";

function freshSimulation() {
  return new Simulation(createNewWorld(42, "Testville", "city-test", "2026-12-15T00:00:00.000Z"));
}

describe("simulation clock", () => {
  it("advances game time according to speed", () => {
    const simulation = freshSimulation();
    simulation.advance(0.5);
    simulation.advance(0.5);
    expect(simulation.world.elapsedGameMinutes).toBeCloseTo(GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED, 5);
    simulation.setSpeed(4);
    simulation.advance(0.5);
    simulation.advance(0.5);
    expect(simulation.world.elapsedGameMinutes).toBeCloseTo(GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED * 5, 5);
  });

  it("does not advance while paused", () => {
    const simulation = freshSimulation();
    simulation.setSpeed(0);
    simulation.advance(0.5);
    expect(simulation.world.elapsedGameMinutes).toBe(0);
  });

  it("emits a new-month event when the month changes", () => {
    const simulation = freshSimulation();
    simulation.world.elapsedGameMinutes = 31 * 24 * 60 - 8 * 60 - 0.05;
    const events: string[] = [];
    simulation.onEvent((event) => events.push(event.type));
    simulation.step(0.1);
    expect(events).toContain("new-month");
  });

  it("is deterministic for the same inputs", () => {
    const first = freshSimulation();
    const second = freshSimulation();
    for (let index = 0; index < 50; index++) {
      first.advance(0.13);
      second.advance(0.13);
    }
    expect(first.world).toEqual(second.world);
  });
});
