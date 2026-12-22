import { describe, expect, it } from "vitest";
import { proposeLandEdit, rectangleTiles, type LandBrush } from "../src/sim/land/landEditing";
import type { Simulation } from "../src/sim/simulation";
import { addUtilities, placeFinished, simulationWithRoads } from "./support/livedInCity";
import { build, gridCity } from "./support/testCity";
import { RoadNetwork } from "../src/sim/roads/roadNetwork";
import { assessTourism, emptyTourism } from "../src/sim/tourism/tourism";
import { flightPose } from "../src/render/flightRenderer";

function paint(simulation: Simulation, brush: LandBrush, from: [number, number], to: [number, number]) {
  const proposal = proposeLandEdit({ land: simulation.land, roads: simulation.roads, rails: simulation.rails, buildingAt: (x: number, z: number) => simulation.buildings.atTile(x, z)?.id }, brush, rectangleTiles({ x: from[0], z: from[1] }, { x: to[0], z: to[1] }));
  if (proposal.valid) simulation.applyLandProposal(proposal);
  return proposal;
}

function tourismCity(): Simulation {
  const network = gridCity(3, 8);
  build(network, [-4, 40], [40, 40]);
  build(network, [-4, 24], [-4, 40]);
  return simulationWithRoads(network);
}

describe("tourism, airport, port and marina", () => {
  it("a cargo port and a yacht marina need water behind them", () => {
    const network = new RoadNetwork();
    build(network, [0, 0], [30, 0]);
    const simulation = simulationWithRoads(network);
    expect(placeFinished(simulation, "port", [10, 3])).toBeNull();
    expect(paint(simulation, { kind: "lake" }, [4, 7], [30, 11]).valid).toBe(true);
    expect(placeFinished(simulation, "port", [10, 3])).not.toBeNull();
    expect(placeFinished(simulation, "yacht-marina", [22, 5])).not.toBeNull();
  });

  it("hotels, sights and an airport bring tourists, flights and spending", () => {
    const simulation = tourismCity();
    addUtilities(simulation);
    for (const [typeId, anchor] of [["museum", [2, 2]], ["theatre", [10, 2]], ["apartment-tower", [18, 2]], ["apartment-building", [2, 10]]] as Array<[string, [number, number]]>) expect(placeFinished(simulation, typeId, anchor)).not.toBeNull();
    simulation.refreshLife(0);
    expect(simulation.world.statistics.tourism!.limitedBy).toBe("no-hotels");
    expect(simulation.world.statistics.tourism!.touristsStaying).toBe(0);
    expect(placeFinished(simulation, "city-hotel", [10, 9])).not.toBeNull();
    simulation.refreshLife(0);
    const withHotel = simulation.world.statistics.tourism!;
    expect(withHotel.touristsStaying).toBeGreaterThan(0);
    expect(withHotel.arrivalsPerDay).toBeLessThanOrEqual(withHotel.gatewayPerDay);
    expect(withHotel.flightsPerDay).toBe(0);
    expect(placeFinished(simulation, "airport", [10, 44])).not.toBeNull();
    simulation.refreshLife(0);
    const withAirport = simulation.world.statistics.tourism!;
    expect(withAirport.airportCount).toBe(1);
    expect(withAirport.flightsPerDay).toBeGreaterThanOrEqual(6);
    expect(withAirport.airportPassengersPerDay).toBeGreaterThan(0);
    expect(withAirport.arrivalsPerDay).toBeGreaterThan(withHotel.arrivalsPerDay);
    expect(withAirport.touristSpendingMonthlyUsd).toBeGreaterThan(withHotel.touristSpendingMonthlyUsd);
  });

  it("full hotels are reported as the limit, and beaches attract visitors", () => {
    const hotel = { id: 1, typeId: "guesthouse", x: 0, z: 0, facing: 1 as const, constructionStartMinutes: 0, variant: 0 };
    const airport = { ...hotel, id: 2, typeId: "airport" };
    const land = { biome: "grassland" as const, version: 1, get: () => undefined, surfaceAt: () => "grass" as const, isWater: () => false, heightAt: () => 0, all: () => [][Symbol.iterator]() };
    const inputs = { buildings: [hotel, airport], isOperating: () => true, land, population: 1000, industryJobs: 0 };
    const plain = assessTourism(inputs, { beachTiles: 0, waterTiles: 0, mountainTiles: 0 });
    expect(plain.limitedBy).toBe("beds");
    expect(plain.hotelOccupancyPercent).toBe(100);
    const sunny = assessTourism({ ...inputs, buildings: [hotel] }, { beachTiles: 200, waterTiles: 0, mountainTiles: 0 });
    expect(sunny.attractionPerDay).toBeGreaterThan(assessTourism({ ...inputs, buildings: [hotel] }, { beachTiles: 0, waterTiles: 0, mountainTiles: 0 }).attractionPerDay);
    expect(emptyTourism().touristsStaying).toBe(0);
  });

  it("planes descend onto the runway when landing and climb away when taking off", () => {
    expect(flightPose(0, true).height).toBeGreaterThan(100);
    expect(flightPose(0.7, true).height).toBe(0);
    expect(flightPose(0.2, false).height).toBe(0);
    expect(flightPose(0.99, false).height).toBeGreaterThan(100);
    expect(flightPose(0.99, false).x).toBeGreaterThan(flightPose(0.5, false).x);
  });
});
