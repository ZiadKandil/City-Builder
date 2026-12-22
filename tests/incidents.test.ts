import { describe, expect, it } from "vitest";
import { livedInCity, placeFinished, simulationWithRoads, addUtilities } from "./support/livedInCity";
import { gridCity } from "./support/testCity";
import { rollNewIncidents, type IncidentWorld } from "../src/sim/services/incidents";

describe("fires, crime and emergencies", () => {
  it("a fire truck drives from the fire station to the burning building and puts the fire out", () => {
    const { simulation } = livedInCity();
    simulation.refreshLife(0);
    const target = [...simulation.buildings.all()].find((building) => building.typeId === "apartment-tower")!;
    const incident = simulation.startIncidentAt("fire", target.id)!;
    expect(incident.stage).toBe("dispatched");
    let sawTruck = false;
    let arrived = false;
    for (let step = 0; step < 6000 && !arrived; step++) {
      simulation.step(0.1);
      sawTruck ||= simulation.traffic.vehicles.vehicles.some((vehicle) => vehicle.kind === "fire-truck" && vehicle.emergency);
      arrived = incident.stage !== "dispatched";
    }
    expect(sawTruck).toBe(true);
    expect(arrived).toBe(true);
    for (let step = 0; step < 6000 && simulation.incidents.length > 0; step++) simulation.step(0.1);
    expect(simulation.incidents.length).toBe(0);
    expect(simulation.incidentTally.answered).toBeGreaterThanOrEqual(1);
    expect(simulation.incidentTally.burnedDown).toBe(0);
  });

  it("with enough stations every emergency settles by itself, even while the game is closed", () => {
    const { simulation } = livedInCity();
    simulation.catchUpTimeAway(2 * 24 * 60 * 60);
    for (let step = 0; step < 3000; step++) simulation.step(0.1);
    simulation.catchUpTimeAway(5 * 24 * 60 * 60);
    const tally = simulation.incidentTally;
    expect(tally.fires + tally.crimes + tally.emergencies).toBeGreaterThan(0);
    expect(tally.unanswered).toBe(0);
    expect(tally.burnedDown).toBe(0);
    expect(simulation.incidents.every((incident) => incident.stage !== "waiting")).toBe(true);
  });

  it("an emergency is settled on time even if the responder never gets there", () => {
    const { simulation } = livedInCity();
    simulation.refreshLife(0);
    const target = [...simulation.buildings.all()].find((building) => building.typeId === "apartment-building")!;
    const incident = simulation.startIncidentAt("medical", target.id)!;
    expect(incident.stage).toBe("dispatched");
    simulation.traffic.vehicles.vehicles = simulation.traffic.vehicles.vehicles.filter((vehicle) => !vehicle.emergency);
    (simulation.traffic.vehicles as unknown as { pendingDispatches: unknown[] }).pendingDispatches = [];
    simulation.world.elapsedGameMinutes = incident.resolveByMinutes! + 1;
    simulation.step(0.1);
    expect(simulation.incidents.length).toBe(0);
    expect(simulation.incidentTally.answered).toBe(1);
  });

  it("with no fire station the fire burns the building down and it is rebuilt", () => {
    const simulation = simulationWithRoads(gridCity(2, 8));
    addUtilities(simulation);
    const id = placeFinished(simulation, "apartment-building", [2, 1])!;
    simulation.refreshLife(0);
    const incident = simulation.startIncidentAt("fire", id)!;
    expect(incident.stage).toBe("waiting");
    simulation.catchUpTimeAway(4 * 60 * 60);
    expect(simulation.incidents.length).toBe(0);
    expect(simulation.incidentTally.burnedDown).toBeGreaterThanOrEqual(1);
    expect(simulation.buildings.get(id)!.constructionStartMinutes).toBeGreaterThan(0);
  });

  it("bigger cities have more incidents, and good police coverage cuts crime", () => {
    const buildings = [...livedInCity().simulation.buildings.all()].map((building) => ({ ...building, occupants: 100 }));
    const world = (population: number, coverage: number): IncidentWorld => ({ buildings, elapsedMinutes: 100000, population, coveragePercent: () => coverage, reachesRoad: () => true, seed: 7 });
    const count = (population: number, coverage: number) => {
      let total = 0;
      let id = 1;
      for (let day = 0; day < 60; day++) total += rollNewIncidents({ ...world(population, coverage), elapsedMinutes: 100000 + day * 1440 }, [], 24, () => id++).length;
      return total;
    };
    expect(count(8000, 0)).toBeGreaterThan(count(500, 0));
    expect(count(3000, 100)).toBeLessThan(count(3000, 0));
  });
});
