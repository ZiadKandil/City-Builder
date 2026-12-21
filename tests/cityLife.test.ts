import { GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED } from "../src/sim/calendar";
import { describe, expect, it } from "vitest";
import { migrateSave } from "../src/save/migrations";
import { CURRENT_SAVE_VERSION } from "../src/save/saveSchema";
import { overlappingVehiclePairs, pedestriansInsideVehicles } from "./support/trafficChecks";
import { gridCity } from "./support/testCity";
import { addUtilities, livedInCity, placeFinished, simulationWithRoads } from "./support/livedInCity";
import { Simulation } from "../src/sim/simulation";
import { localLivingFactor } from "../src/sim/life/cityLife";

const STEPS_PER_GAME_HOUR = 60 / (0.1 * GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED);

function runHours(simulation: Simulation, hours: number, eachStep: (simulation: Simulation, step: number) => void = () => {}): void {
  for (let step = 0; step < hours * STEPS_PER_GAME_HOUR; step++) {
    simulation.step(0.1);
    eachStep(simulation, step);
  }
}

describe("city life", () => {
  it("starts with nobody living in the city", () => {
    const simulation = simulationWithRoads(gridCity(3, 8));
    runHours(simulation, 6);
    expect(simulation.world.statistics.population).toBe(0);
    expect(simulation.world.statistics.jobsFilled).toBe(0);
  });

  it("keeps homes empty until there are jobs, water and power", () => {
    const simulation = simulationWithRoads(gridCity(3, 8));
    const homeId = placeFinished(simulation, "apartment-building", [2, 1])!;
    runHours(simulation, 12);
    expect(simulation.world.statistics.population).toBe(0);
    expect(simulation.life.byBuilding.get(homeId)?.blocker).toBe("no-jobs");
    placeFinished(simulation, "office-block", [10, 1]);
    runHours(simulation, 12);
    expect(simulation.world.statistics.population).toBe(0);
    expect(simulation.life.byBuilding.get(homeId)?.blocker).toBe("no-water");
    expect(addUtilities(simulation)).toBe(2);
    runHours(simulation, 12);
    expect(simulation.world.statistics.waterSupply).toBeGreaterThan(simulation.world.statistics.waterDemand);
    expect(simulation.world.statistics.powerSupply).toBeGreaterThan(simulation.world.statistics.powerDemand);
    expect(simulation.world.statistics.population).toBeGreaterThan(40);
    expect(simulation.world.statistics.jobsFilled).toBeGreaterThan(0);
  });

  it("staffs power and water before shops and offices, and explains empty homes and open jobs", () => {
    const simulation = simulationWithRoads(gridCity(3, 8));
    expect(addUtilities(simulation)).toBe(2);
    for (const anchor of [[2, 1], [5, 1], [2, 4], [5, 4]] as Array<[number, number]>) placeFinished(simulation, "apartment-building", anchor);
    for (const anchor of [[10, 1], [13, 1], [10, 4], [13, 4], [2, 9], [5, 9], [10, 9], [13, 9]] as Array<[number, number]>) placeFinished(simulation, "office-block", anchor);
    runHours(simulation, 48);
    const statistics = simulation.world.statistics;
    for (const building of simulation.buildings.all()) {
      if (building.typeId !== "solar-farm" && building.typeId !== "pumping-station") continue;
      const life = simulation.life.byBuilding.get(building.id)!;
      expect(building.occupants ?? 0).toBeGreaterThanOrEqual(Math.floor(life.capacity * 0.8));
    }
    const vacant = Object.values(statistics.vacantHomesBy ?? {}).reduce((total, count) => total + count, 0);
    const open = Object.values(statistics.openJobsBy ?? {}).reduce((total, count) => total + count, 0);
    expect(Math.round(vacant)).toBe(statistics.housingCapacity - statistics.population);
    expect(Math.round(open)).toBe(statistics.jobsTotal - statistics.jobsFilled);
    expect(statistics.openJobsBy?.["no-workers"] ?? 0).toBeGreaterThan(0);
  }, 60000);

  it("fills homes and jobs over time without exceeding capacity", () => {
    const { simulation, placed } = livedInCity();
    expect(placed).toBeGreaterThanOrEqual(10);
    runHours(simulation, 24);
    const statistics = simulation.world.statistics;
    expect(statistics.population).toBeGreaterThan(300);
    expect(statistics.population).toBeLessThanOrEqual(statistics.housingCapacity);
    expect(statistics.jobsFilled).toBeLessThanOrEqual(Math.min(statistics.jobsTotal, statistics.workforce));
    expect(statistics.jobsFilled).toBeGreaterThan(statistics.workforce * 0.8);
    expect(statistics.parkingDemand).toBeGreaterThan(0);
    expect(statistics.happinessPercent).not.toBeNull();
    expect(statistics.monthlyIncomeUsd).toBeGreaterThan(0);
    expect(statistics.commuteWalkPercent + statistics.commuteCarPercent).toBe(100);
    for (const building of simulation.buildings.all()) {
      const life = simulation.life.byBuilding.get(building.id)!;
      expect(building.occupants ?? 0).toBeLessThanOrEqual(life.capacity);
    }
  }, 60000);

  it("gives a home without nearby parking a no-parking status and no car trips", () => {
    const { simulation } = livedInCity();
    runHours(simulation, 30);
    const withoutParking = [...simulation.life.byBuilding.values()].filter((life) => life.role === "home" && life.complete && life.nearbyBayIds.length === 0);
    expect(withoutParking.length).toBeGreaterThan(0);
    for (const life of withoutParking) {
      expect(life.blocker).toBe("no-parking");
      expect(life.occupants).toBeLessThan(life.capacity * 0.8);
    }
    const tripPlaces = simulation.traffic.vehicles.tripPlan!.places;
    expect(tripPlaces.some((place) => withoutParking.some((life) => life.buildingId === place.buildingId))).toBe(false);
    expect(simulation.world.statistics.homesWithoutParking).toBe(withoutParking.length);
  }, 60000);

  it("only says homes are full for lack of jobs when the jobs that can be filled are taken", () => {
    const { simulation } = livedInCity();
    runHours(simulation, 40);
    const lives = [...simulation.life.byBuilding.values()];
    const waitingForJobs = lives.filter((life) => life.role === "home" && life.blocker === "jobs-full");
    const workplaces = lives.filter((life) => life.role === "work" && life.complete && life.roadAccess);
    const filled = workplaces.reduce((total, life) => total + life.occupants, 0);
    const fillable = workplaces.reduce((total, life) => total + life.target, 0);
    if (waitingForJobs.length > 0) expect(filled).toBeGreaterThanOrEqual(fillable * 0.9);
    expect(lives.some((life) => life.blocker === "no-jobs")).toBe(false);
  }, 60000);

  it("lets villas use their own driveway instead of street parking", () => {
    const { simulation } = livedInCity();
    const villaId = [[18, 6], [5, 6], [22, 9], [9, 9]].map((anchor) => placeFinished(simulation, "villa", anchor as [number, number])).find((id) => id !== null)!;
    expect(villaId).toBeDefined();
    runHours(simulation, 24);
    const villa = simulation.life.byBuilding.get(villaId)!;
    expect(villa.privateParking).toBe(true);
    expect(villa.parkingSatisfaction).toBe(1);
    expect(villa.blocker).not.toBe("no-parking");
    expect(villa.occupants).toBeGreaterThan(0);
  }, 60000);

  it.each([42, 7, 5])("parks cars in real bays near their destination and keeps everyone apart (seed %i)", (seed) => {
    const { simulation } = livedInCity(seed);
    let overlapSamples = 0;
    let pedestrianHits = 0;
    let longestStop = 0;
    let parkedFarFromDestination = 0;
    let busDwellSamples = 0;
    let walkersToEntrances = 0;
    const servedStops = { "school-bus": new Set<string>(), ambulance: new Set<string>() };
    let serviceStopsFarFromEntrance = 0;
    const errandEntrances = new Set<string>();
    const errandKinds = new Set<string>();
    let mostErrandVehicles = 0;
    runHours(simulation, 48, (current, step) => {
      const vehicles = current.traffic.vehicles.vehicles;
      for (const vehicle of vehicles) {
        longestStop = Math.max(longestStop, vehicle.stoppedSeconds);
        if ((vehicle.kind === "school-bus" || vehicle.kind === "ambulance") && vehicle.dwellUntil > 0) {
          const stop = vehicle.serviceStops[vehicle.serviceStopIndex];
          servedStops[vehicle.kind].add(`${vehicle.id}:${vehicle.serviceStopIndex}:${stop.role}`);
          if (Math.hypot(vehicle.x - stop.entranceX, vehicle.z - stop.entranceZ) > 55) serviceStopsFarFromEntrance++;
        }
        if (vehicle.errand && vehicle.dwellUntil > 0) {
          const stop = vehicle.serviceStops[vehicle.serviceStopIndex];
          errandEntrances.add(`${stop.entranceX.toFixed(1)},${stop.entranceZ.toFixed(1)}`);
          errandKinds.add(`${vehicle.errand}:${vehicle.kind}`);
          if (Math.hypot(vehicle.x - stop.entranceX, vehicle.z - stop.entranceZ) > 55) serviceStopsFarFromEntrance++;
        }
        if (vehicle.dwellUntil > 0) busDwellSamples++;
        if (vehicle.state === "parked" && vehicle.parkedFor) {
          const bay = current.traffic.graph.bays[vehicle.bayId!];
          const allowedWalk = vehicle.parkedFor.role === "home" ? 100 : 250;
          if (Math.hypot(bay.x - vehicle.parkedFor.entranceX, bay.z - vehicle.parkedFor.entranceZ) > allowedWalk) parkedFarFromDestination++;
        }
      }
      for (const pedestrian of current.traffic.pedestrians.pedestrians) if (pedestrian.errand) walkersToEntrances++;
      if (step % 5 === 0) {
        overlapSamples += overlappingVehiclePairs(vehicles).length;
        mostErrandVehicles = Math.max(mostErrandVehicles, current.traffic.vehicles.errandVehicles().length);
        pedestrianHits += pedestriansInsideVehicles(vehicles, current.traffic.pedestrians.pedestrians).length;
      }
    });
    expect(overlapSamples).toBe(0);
    expect(pedestrianHits).toBe(0);
    expect(longestStop).toBeLessThan(180);
    expect(parkedFarFromDestination).toBe(0);
    expect(simulation.world.statistics.parkingUsed).toBeGreaterThan(0);
    expect(simulation.world.statistics.parkingUsed).toBeLessThanOrEqual(simulation.world.statistics.parkingTotal);
    expect(busDwellSamples).toBeGreaterThan(0);
    expect(walkersToEntrances).toBeGreaterThan(0);
    const roles = (kind: "school-bus" | "ambulance") => new Set([...servedStops[kind]].map((key) => key.split(":")[2]));
    expect(roles("school-bus")).toEqual(new Set(["home", "school"]));
    expect(roles("ambulance")).toEqual(new Set(["home", "hospital"]));
    expect(serviceStopsFarFromEntrance).toBe(0);
    expect(errandEntrances.size).toBeGreaterThanOrEqual(4);
    expect([...errandKinds].some((kind) => kind.startsWith("delivery:"))).toBe(true);
    expect([...errandKinds].some((kind) => kind.startsWith("drop-off:"))).toBe(true);
    expect(mostErrandVehicles).toBeLessThanOrEqual(simulation.traffic.vehicles.tripPlan!.errandCount);
  }, 180000);

  it("makes homes beside heavy industry less wanted and homes beside green space more wanted", () => {
    expect(localLivingFactor(0, 0)).toBe(1);
    expect(localLivingFactor(1, 0)).toBeLessThan(0.8);
    expect(localLivingFactor(0, 1)).toBeGreaterThan(1);
    expect(localLivingFactor(10, 0)).toBeGreaterThanOrEqual(0.4);
    const { simulation } = livedInCity();
    runHours(simulation, 2);
    const homes = [...simulation.life.byBuilding.values()].filter((life) => life.role === "home");
    const nearFactory = homes.reduce((best, life) => (life.nearbyNuisance > best.nearbyNuisance ? life : best));
    expect(nearFactory.nearbyNuisance).toBeGreaterThan(0);
    const parkId = [[8, 14], [2, 11], [5, 11], [8, 11], [9, 14], [2, 17], [5, 17]].map((anchor) => placeFinished(simulation, "playground", anchor as [number, number])).find((id) => id !== null) ?? null;
    expect(parkId).not.toBeNull();
    runHours(simulation, 1);
    expect(Math.max(...[...simulation.life.byBuilding.values()].filter((life) => life.role === "home").map((life) => life.nearbyGreenery))).toBeGreaterThan(0);
  }, 60000);

  it("upgrades a version-6 save with empty city-life figures and empty buildings", () => {
    const upgraded = migrateSave({ version: 6, world: { statistics: { population: 0 }, buildings: [{ id: 1, typeId: "cafe", x: 0, z: 0, facing: 4, constructionStartMinutes: 0, variant: 1 }] } }) as unknown as { version: number; world: { statistics: Record<string, number>; buildings: Array<{ occupants: number }> } };
    expect(upgraded.version).toBe(CURRENT_SAVE_VERSION);
    expect(upgraded.world.statistics.parkingDemand).toBe(0);
    expect(upgraded.world.statistics.commuteBusPercent).toBe(0);
    expect(upgraded.world.statistics.commuteMetroPercent).toBe(0);
    expect(upgraded.world.buildings[0].occupants).toBe(0);
  });

  it("is already busy the moment a saved city is reopened", () => {
    const { simulation } = livedInCity();
    runHours(simulation, 24);
    const carsWhileRunning = simulation.traffic.vehicles.carCount();
    const walkersWhileRunning = simulation.traffic.pedestrians.pedestrians.length;
    const reopened = new Simulation(JSON.parse(JSON.stringify(simulation.world)));
    const minutesBefore = reopened.world.elapsedGameMinutes;
    reopened.warmUpTraffic();
    const vehicles = reopened.traffic.vehicles.vehicles;
    expect(reopened.world.elapsedGameMinutes).toBe(minutesBefore);
    expect(reopened.traffic.vehicles.carCount()).toBeGreaterThanOrEqual(carsWhileRunning * 0.8);
    expect(vehicles.some((vehicle) => vehicle.state === "parked")).toBe(true);
    expect(vehicles.some((vehicle) => vehicle.state === "driving" && vehicle.speed > 1)).toBe(true);
    expect(vehicles.every((vehicle) => vehicle.state !== "appearing")).toBe(true);
    expect(reopened.traffic.pedestrians.pedestrians.length).toBeGreaterThanOrEqual(walkersWhileRunning * 0.8);
    expect(overlappingVehiclePairs(vehicles)).toEqual([]);
    expect(pedestriansInsideVehicles(vehicles, reopened.traffic.pedestrians.pedestrians)).toEqual([]);
  });
});
