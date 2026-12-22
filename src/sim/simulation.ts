import { dateFromElapsedMinutes, GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED, type CalendarDate } from "./calendar";
import { buildRankingTable, type RankingTable } from "./rankings";
import { computeCityMetrics, overallHappiness, type CityMetric } from "./cityMetrics";
import type { GameSpeed, WorldState } from "./worldState";
import { RoadNetwork, type RoadChanges } from "./roads/roadNetwork";
import { computeRoadTotals } from "./roads/roadEditing";
import { UndoHistory } from "./undoHistory";
import { LandMap } from "./land/landMap";
import { growZones, zoneDemand, type ZoneDemand } from "./growth/zoneGrowth";
import { assessTourism, landScenery, type LandScenery } from "./tourism/tourism";
import { emptyTally, hasTimedOut, newIncident, ON_SCENE_MINUTES, planResponse, RESPONDER_FOR, rollNewIncidents, type Incident, type IncidentKind, type IncidentTally, type IncidentWorld } from "./services/incidents";
import type { LandProposal } from "./land/landEditing";
import { TrafficSystem } from "./traffic/trafficSystem";
import { BuildingSet } from "./buildings/buildingSet";
import { constructionMinutes, definitionOf, isComplete, specOf, type Building, type BuildingChanges } from "./buildings/buildingTypes";
import { buildingsOverlappingRectangles, reachesRoad } from "./buildings/buildingPlacement";
import { computeBuildingTotals, serviceCapacities } from "./buildings/serviceCoverage";
import { advanceOccupancy, assessCityLife, CARS_PER_DAILY_VISITOR, entranceOf, type CityLifeAssessment } from "./life/cityLife";
import { hasStaffCarPark, isParkingBuilding, parkingSiteOf, stallCount, type ParkingSite } from "./buildings/parkingStalls";
import type { ServicePlace, TransitHub, TripPlace, TripPlan } from "./traffic/vehicles";
import { BUS_DEPOT_TYPE, METRO_STATION_TYPE, RAIL_STATION_TYPE, transitReachMetres } from "./transit/transitNetwork";
import { RailNetwork } from "./rail/railNetwork";
import { railLayoutOf, type LevelCrossingSite, type RailLineGeometry, type RailStation, type RailTrackPiece } from "./rail/railLines";
import { RAIL_UPKEEP_PER_TILE_USD } from "./rail/railTypes";
import type { RailProposal } from "./rail/railEditing";
import { crossSectionOf, tileKey } from "./roads/roadTypes";
import { roadCentreOf } from "./roads/roadLayout";
import { lotRectangle } from "./buildings/buildingTypes";

export const SIMULATION_STEP_SECONDS = 0.1;
const MAX_STEPS_PER_ADVANCE = 20;
const TRAFFIC_STATISTICS_INTERVAL_SECONDS = 1;
const MAXIMUM_CATCH_UP_HOURS = 24;
const MAXIMUM_AWAY_GAME_MINUTES = 30 * 24 * 60;
const MINIMUM_AWAY_REAL_SECONDS = 5;
const BACKGROUND_METRES_PER_VISITOR_CAR = 450;
const MAXIMUM_BACKGROUND_CARS = 30;
const JOBS_PER_ERRAND_VEHICLE = 40;
const STAFF_DRIVING_SHARE = 0.7;
const STAFF_SHARE_OF_STREET_BAYS = 0.4;
const STAFF_SHARE_OF_FREE_BAYS = 0.7;
const MAXIMUM_STAFF_CARS = 450;
const BUSES_PER_DEPOT = 5;
const MOST_CITY_BUSES = 14;
const DAILY_RIDERS_PER_BUS = 160;
const MINIMUM_BUSES_PER_DEPOT = 2;
const TRIPS_PER_COMMUTER = 2;
const DAILY_VISITORS_PER_ERRAND_VEHICLE = 700;
const MAXIMUM_ERRAND_VEHICLES = 48;
const VISITOR_WEIGHT_FOR_ERRANDS = 0.15;
const VISITOR_CAR_SHARE_ON_STREETS = 0.5;
const MAXIMUM_SCHOOL_BUSES = 4;
const SCHOOL_AGE_SHARE = 0.18;
const CHILDREN_PER_SCHOOL_BUS = 60;
const MAXIMUM_AMBULANCES = 3;
const RESIDENTS_PER_AMBULANCE = 700;
const WALKERS_PER_RESIDENT = 0.065;
const METRES_OF_PAVEMENT_PER_BACKGROUND_WALKER = 150;

export type SimulationEvent = { type: "incident"; incident: Incident; building: Building; responding: boolean } | { type: "incident-over"; incident: Incident; building: Building } | { type: "buildings-grown"; buildings: Building[] } | { type: "new-month"; date: CalendarDate } | { type: "new-day"; date: CalendarDate } | { type: "building-complete"; building: Building };

export interface UndoResult {
  label: string;
  changedKeys: string[];
  buildingsChanged: boolean;
  railsChanged: boolean;
  landChanged: boolean;
}

const MOST_POLLUTION_ABSORBED = 0.6;
const GREENERY_HALF_ABSORPTION = 6;

export class Simulation {
  private accumulatedSeconds = 0;
  private rankingCache: { month: number; statisticsKey: string; name: string; table: RankingTable } | null = null;
  private listeners: Array<(event: SimulationEvent) => void> = [];

  private secondsSinceTrafficStatistics = 0;

  readonly roads: RoadNetwork;
  readonly buildings: BuildingSet;
  readonly rails: RailNetwork;
  railLines: RailLineGeometry[] = [];
  railTracks: RailTrackPiece[] = [];
  private railSignature = "";
  private servedRailStationIds = new Set<number>();
  readonly traffic: TrafficSystem;
  private nextCompletionMinutes = Infinity;
  private lifeHour: number;
  life!: CityLifeAssessment;
  readonly undoHistory = new UndoHistory();
  readonly land: LandMap;

  constructor(public world: WorldState) {
    world.buildings ??= [];
    this.roads = new RoadNetwork(world.roads);
    this.buildings = new BuildingSet(world.buildings);
    world.rails ??= [];
    this.rails = new RailNetwork(world.rails);
    this.roads.rails = this.rails;
    world.land ??= [];
    world.biome ??= "grassland";
    this.land = new LandMap(world.biome, world.land);
    this.roads.land = this.land;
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
    this.lifeHour = Math.floor(world.elapsedGameMinutes / 60);
    this.refreshInfrastructureStatistics();
  }

  warmUpTraffic(): void {
    const hour = this.currentDate();
    this.traffic.setMinuteOfDay(hour.hour * 60 + hour.minute);
    this.traffic.warmUp();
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

  applyRailProposal(proposal: RailProposal): void {
    const railsBefore = this.rails.apply(proposal.changes);
    const roadsBefore = proposal.roadChanges.size > 0 ? this.roads.apply(proposal.roadChanges) : new Map();
    this.roads.touch();
    this.undoHistory.push({ label: proposal.title, roadsBefore, buildingsBefore: new Map(), railsBefore });
    this.world.rails = this.rails.serialise();
    this.syncRoads();
  }

  allocateBuildingId(): number {
    return this.buildings.nextId();
  }

  applyLandProposal(proposal: LandProposal): void {
    const before = this.land.apply(proposal.changes);
    this.undoHistory.push({ label: proposal.title, roadsBefore: new Map(), buildingsBefore: new Map(), landBefore: before });
    this.syncLand();
  }

  syncLand(): void {
    this.world.land = this.land.serialise();
    this.roads.touch();
  }

  undo(): UndoResult | null {
    const entry = this.undoHistory.pop();
    if (!entry) return null;
    const landBefore = entry.landBefore ?? new Map();
    if (landBefore.size > 0) {
      this.land.apply(landBefore);
      this.syncLand();
    }
    const railsBefore = entry.railsBefore ?? new Map();
    if (railsBefore.size > 0) {
      this.rails.apply(railsBefore);
      this.roads.touch();
      this.world.rails = this.rails.serialise();
    }
    if (entry.roadsBefore.size > 0 || railsBefore.size > 0) {
      this.roads.apply(entry.roadsBefore);
      this.syncRoads();
    }
    if (entry.buildingsBefore.size > 0) {
      this.buildings.apply(entry.buildingsBefore);
      this.syncBuildings();
    }
    return { label: entry.label, changedKeys: [...entry.roadsBefore.keys(), ...railsBefore.keys()], buildingsChanged: entry.buildingsBefore.size > 0, railsChanged: railsBefore.size > 0, landChanged: landBefore.size > 0 };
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
    this.traffic.setParkingSites(this.parkingSites());
    statistics.parkingTotal = totals.parkingBays + this.traffic.parkingLotStallCount;
    statistics.parkingStreetBays = totals.parkingBays;
    statistics.housingCapacity = buildingTotals.housingCapacity;
    statistics.jobsTotal = buildingTotals.jobsTotal;
    statistics.entertainmentVarietyCount = buildingTotals.entertainmentVarietyCount;
    statistics.monthlyUpkeepUsd = totals.upkeepUsd + buildingTotals.upkeepUsd + this.rails.size * RAIL_UPKEEP_PER_TILE_USD;
    statistics.monthlyBalanceUsd = statistics.monthlyIncomeUsd - statistics.monthlyUpkeepUsd;
    this.nextCompletionMinutes = Infinity;
    for (const building of this.buildings.all()) {
      if (!isComplete(building, elapsed)) this.nextCompletionMinutes = Math.min(this.nextCompletionMinutes, building.constructionStartMinutes + constructionMinutes(building.typeId));
    }
    this.refreshRailLines();
    this.refreshLife(0);
  }

  private refreshRailLines(): void {
    const elapsed = this.world.elapsedGameMinutes;
    const stations: RailStation[] = [];
    for (const building of this.buildings.all()) {
      if (building.typeId !== RAIL_STATION_TYPE || !isComplete(building, elapsed) || !reachesRoad(this.roads, building)) continue;
      const entrance = entranceOf(building);
      stations.push({ buildingId: building.id, lot: lotRectangle(building), entranceX: entrance.x, entranceZ: entrance.z });
    }
    stations.sort((first, second) => first.buildingId - second.buildingId);
    const signature = `${this.rails.version}|${this.roads.version}|${JSON.stringify(stations)}`;
    if (signature === this.railSignature) return;
    this.railSignature = signature;
    const crossings: LevelCrossingSite[] = [];
    for (const rail of this.rails.all()) {
      const road = this.roads.get(rail.x, rail.z);
      if (!road) continue;
      const roadCentre = roadCentreOf(this.roads, road);
      crossings.push({ tileKey: tileKey(rail.x, rail.z), x: roadCentre.x, z: roadCentre.z, roadHalfWidth: crossSectionOf(road).corridorHalf });
    }
    const layout = railLayoutOf(this.rails.all(), stations, crossings);
    this.railLines = layout.lines;
    this.railTracks = layout.tracks;
    this.traffic.trains.setLines(this.railLines);
    this.servedRailStationIds = new Set(this.railLines.filter((line) => line.running).flatMap((line) => line.stations.map((station) => station.buildingId)));
  }

  private parkingSites(): ParkingSite[] {
    const sites: ParkingSite[] = [];
    const elapsed = this.world.elapsedGameMinutes;
    for (const building of [...this.buildings.all()].sort((first, second) => first.id - second.id)) {
      if ((!isParkingBuilding(building.typeId) && !hasStaffCarPark(building.typeId)) || !isComplete(building, elapsed) || !reachesRoad(this.roads, building)) continue;
      const site = parkingSiteOf(building, entranceOf(building));
      if (site) sites.push(site);
    }
    return sites;
  }

  zoneDemand: ZoneDemand = { homes: 0, shops: 0, industry: 0 };
  incidents: Incident[] = [];
  private catchingUp = false;
  private nextIncidentId = 1;

  get incidentTally(): IncidentTally {
    this.world.statistics.incidents ??= emptyTally();
    return this.world.statistics.incidents;
  }

  private incidentWorld(): IncidentWorld {
    const services = this.world.statistics.services;
    const coverage: Record<IncidentKind, number> = { fire: services.fire.capacityPercent, crime: services.police.capacityPercent, medical: services.health.capacityPercent };
    return {
      buildings: [...this.buildings.all()],
      elapsedMinutes: this.world.elapsedGameMinutes,
      population: this.world.statistics.population,
      coveragePercent: (kind) => coverage[kind],
      reachesRoad: (building) => reachesRoad(this.roads, building),
      seed: this.world.seed,
    };
  }

  private servicePlaceOf(building: Building, role: ServicePlace["role"]): ServicePlace {
    const entrance = entranceOf(building);
    return { buildingId: building.id, role, weight: 1, entranceX: entrance.x, entranceZ: entrance.z };
  }

  private dispatchFor(incident: Incident, world: IncidentWorld): boolean {
    const scene = this.buildings.get(incident.buildingId);
    if (!scene) return false;
    const plan = planResponse(world, incident);
    if ("problem" in plan) {
      incident.problem = plan.problem;
      return false;
    }
    const station = plan.station;
    incident.stage = "dispatched";
    incident.problem = null;
    incident.stationId = station.id;
    incident.arriveByMinutes = plan.arriveByMinutes;
    incident.resolveByMinutes = plan.resolveByMinutes;
    if (this.catchingUp || plan.resolveByMinutes <= this.world.elapsedGameMinutes) return true;
    this.traffic.vehicles.dispatchResponder({
      incidentId: incident.id,
      kind: RESPONDER_FOR[incident.kind],
      station: this.servicePlaceOf(station, incident.kind === "medical" ? "hospital" : "business"),
      scene: this.servicePlaceOf(scene, incident.kind === "medical" ? "home" : "business"),
      sceneSeconds: ON_SCENE_MINUTES[incident.kind] / (GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED * Math.max(1, this.world.speed)),
    });
    return true;
  }

  startIncidentAt(kind: IncidentKind, buildingId: number): Incident | null {
    const building = this.buildings.get(buildingId);
    if (!building || this.incidents.some((incident) => incident.buildingId === buildingId)) return null;
    const incident = newIncident(this.nextIncidentId++, kind, buildingId, this.world.elapsedGameMinutes);
    this.incidents.push(incident);
    this.countIncident(incident);
    const responding = this.dispatchFor(incident, this.incidentWorld());
    this.emit({ type: "incident", incident, building, responding });
    return incident;
  }

  private countIncident(incident: Incident): void {
    const tally = this.incidentTally;
    if (incident.kind === "fire") tally.fires++;
    else if (incident.kind === "crime") tally.crimes++;
    else tally.emergencies++;
  }

  private startIncidents(hours: number): void {
    if (hours <= 0 || this.world.statistics.population <= 0) return;
    const world = this.incidentWorld();
    for (const incident of this.incidents) if (incident.stage === "waiting") this.dispatchFor(incident, world);
    const created = rollNewIncidents(world, this.incidents, hours, () => this.nextIncidentId++);
    for (const incident of created) {
      const building = this.buildings.get(incident.buildingId);
      if (!building) continue;
      this.incidents.push(incident);
      this.countIncident(incident);
      const responding = this.dispatchFor(incident, world);
      this.emit({ type: "incident", incident, building, responding });
    }
  }

  private updateIncidents(): void {
    if (this.incidents.length === 0) return;
    const now = this.world.elapsedGameMinutes;
    for (const incidentId of this.traffic.vehicles.takeResponderArrivals()) {
      const incident = this.incidents.find((candidate) => candidate.id === incidentId);
      if (incident && incident.stage === "dispatched" && incident.arriveByMinutes !== null && now < incident.arriveByMinutes) {
        incident.arriveByMinutes = now;
        incident.resolveByMinutes = now + ON_SCENE_MINUTES[incident.kind];
      }
    }
    const tally = this.incidentTally;
    for (const incident of this.incidents) {
      if (incident.stage === "dispatched" && incident.arriveByMinutes !== null && now >= incident.arriveByMinutes) {
        incident.stage = "on-scene";
        incident.arrivedMinutes = incident.arriveByMinutes;
      }
      if (incident.stage === "on-scene" && incident.resolveByMinutes !== null && now >= incident.resolveByMinutes) {
        incident.stage = "resolved";
        tally.answered++;
      } else if (hasTimedOut(incident, now)) {
        incident.stage = "failed";
        tally.unanswered++;
        if (incident.kind === "fire") this.burnDown(incident.buildingId);
      } else continue;
      const building = this.buildings.get(incident.buildingId);
      if (building) this.emit({ type: "incident-over", incident, building });
    }
    this.incidents = this.incidents.filter((incident) => incident.stage !== "resolved" && incident.stage !== "failed");
    this.traffic.vehicles.keepDispatchesFor(new Set(this.incidents.map((incident) => incident.id)));
  }

  private burnDown(buildingId: number): void {
    const building = this.buildings.get(buildingId);
    if (!building) return;
    this.incidentTally.burnedDown++;
    this.buildings.apply(new Map([[building.id, { ...building, constructionStartMinutes: this.world.elapsedGameMinutes, occupants: 0 }]]));
    this.syncBuildings();
  }

  private growCity(hours: number): void {
    const elapsed = this.world.elapsedGameMinutes;
    const all = [...this.buildings.all()];
    this.zoneDemand = zoneDemand(this.world.statistics, all, all.filter((building) => !isComplete(building, elapsed)));
    if (hours <= 0) return;
    const zoneTiles = [...this.land.all()].filter((tile) => tile.zone);
    if (zoneTiles.length === 0) return;
    const grown = growZones(
      {
        roads: this.roads,
        buildings: this.buildings,
        rails: this.rails,
        zoneTiles: () => zoneTiles,
        zoneAt: (x, z) => this.land.zoneAt(x, z),
        buildingAt: (x, z) => this.buildings.atTile(x, z),
        allocateId: () => this.buildings.nextId(),
        place: (building) => this.buildings.apply(new Map([[building.id, building]])),
      },
      this.zoneDemand,
      this.world.statistics.population,
      hours,
      elapsed,
      this.world.seed,
    );
    if (grown.length === 0) return;
    this.syncBuildings();
    this.emit({ type: "buildings-grown", buildings: grown });
  }

  refreshLife(hours: number): void {
    this.growCity(hours);
    this.startIncidents(hours);
    const buildings = [...this.buildings.all()];
    const currentResidents = buildings.reduce((total, building) => total + (definitionOf(building.typeId).residents ? building.occupants ?? 0 : 0), 0);
    const services = serviceCapacities(buildings, this.world.elapsedGameMinutes, currentResidents);
    const inputs = {
      buildings,
      services,
      elapsedMinutes: this.world.elapsedGameMinutes,
      reachesRoad: (building: Building) => reachesRoad(this.roads, building),
      bays: this.traffic.graph.bays,
      baysVersion: this.traffic.baysVersion,
      servedRailStationIds: this.servedRailStationIds,
    };
    let life = assessCityLife(inputs);
    if (hours > 0 && advanceOccupancy(buildings, life, hours)) {
      life = assessCityLife(inputs);
      this.world.buildings = this.buildings.serialise();
    }
    this.life = life;
    this.applyLifeStatistics(life);
    this.assessTourism(buildings, life);
    this.traffic.setTripPlan(buildings.length > 0 ? this.tripPlan(life) : null, buildings.length > 0 ? this.pedestrianTarget(life) : null);
  }

  private sceneryCache: { version: number; scenery: LandScenery } | null = null;

  private assessTourism(buildings: Building[], life: CityLifeAssessment): void {
    if (!this.sceneryCache || this.sceneryCache.version !== this.land.version) this.sceneryCache = { version: this.land.version, scenery: landScenery(this.land) };
    const industryJobs = buildings.reduce((total, building) => total + (specOf(building.typeId).industry ? life.byBuilding.get(building.id)?.occupants ?? 0 : 0), 0);
    this.world.statistics.tourism = assessTourism(
      {
        buildings,
        isOperating: (building) => {
          const entry = life.byBuilding.get(building.id);
          return !!entry && entry.complete && entry.roadAccess;
        },
        land: this.land,
        population: life.population,
        industryJobs,
      },
      this.sceneryCache.scenery,
    );
  }

  private applyLifeStatistics(life: CityLifeAssessment): void {
    const statistics = this.world.statistics;
    statistics.services = serviceCapacities(this.buildings.all(), this.world.elapsedGameMinutes, life.population);
    statistics.waterSupply = life.water.supply;
    statistics.waterDemand = life.water.demand;
    statistics.powerSupply = life.power.supply;
    statistics.powerDemand = life.power.demand;
    statistics.population = life.population;
    statistics.workforce = life.workforce;
    statistics.jobsFilled = life.employed;
    statistics.parkingDemand = life.parkingDemand;
    statistics.homesWithoutParking = life.homesWithoutParking;
    statistics.vacantHomesBy = life.vacantHomesBy;
    statistics.openJobsBy = life.openJobsBy;
    statistics.commuteWalkPercent = life.commute.walkPercent;
    statistics.commuteCarPercent = life.commute.carPercent;
    statistics.commuteMetroPercent = life.commute.metroPercent;
    statistics.commuteRailPercent = life.commute.railPercent;
    statistics.commuteBusPercent = life.commute.busPercent;
    statistics.monthlyIncomeUsd = life.monthlyIncomeUsd;
    statistics.monthlyBalanceUsd = statistics.monthlyIncomeUsd - statistics.monthlyUpkeepUsd;
    const unemploymentPercent = life.workforce > 0 ? Math.max(0, ((life.workforce - life.employed) / life.workforce) * 100) : 0;
    const schoolGapPercent = 100 - Math.min(100, statistics.services.education.capacityPercent);
    statistics.povertyPercent = life.population > 0 ? Math.round(Math.min(100, unemploymentPercent * 0.9 + schoolGapPercent * 0.12)) : 0;
    this.refreshPollution();
    this.refreshHappiness();
  }

  private refreshPollution(): void {
    const statistics = this.world.statistics;
    const industryShare = this.life && statistics.population > 0 ? this.life.industrialPollutionWorkers / statistics.population : 0;
    const greenery = this.life?.greenery ?? 0;
    const absorbedShare = Math.min(MOST_POLLUTION_ABSORBED, greenery / (greenery + GREENERY_HALF_ABSORPTION + statistics.population / 1500));
    statistics.pollutionPercent = Math.round(Math.min(100, (industryShare * 60 + statistics.trafficCongestionPercent * 0.3) * (1 - absorbedShare)));
  }

  private tripPlan(life: CityLifeAssessment): TripPlan {
    const places: TripPlace[] = [];
    const servicePlaces: ServicePlace[] = [];
    let pupils = 0;
    const visitorShare = Math.min(1, life.population / 400);
    let visitorCars = 0;
    let jobsFilled = 0;
    let staffCars = 0;
    let dailyVisitors = 0;
    for (const building of this.buildings.all()) {
      const entry = life.byBuilding.get(building.id);
      if (!entry || !entry.complete || !entry.roadAccess) continue;
      const influence = specOf(building.typeId).influence;
      const serviceEntrance = { buildingId: building.id, entranceX: entry.entranceX, entranceZ: entry.entranceZ };
      if (entry.role === "home" && entry.occupants > 0) servicePlaces.push({ ...serviceEntrance, role: "home", weight: entry.occupants });
      if (influence === "education") {
        servicePlaces.push({ ...serviceEntrance, role: "school", weight: specOf(building.typeId).servesResidents });
        pupils += specOf(building.typeId).servesResidents;
      }
      if (influence === "health") servicePlaces.push({ ...serviceEntrance, role: "hospital", weight: specOf(building.typeId).servesResidents });
      const workers = entry.role === "work" ? entry.occupants : 0;
      const errandWeight = workers + entry.visitorsPerDay * VISITOR_WEIGHT_FOR_ERRANDS;
      if (entry.role !== "home" && influence !== "parks" && errandWeight > 0) {
        servicePlaces.push({ ...serviceEntrance, role: "business", weight: errandWeight, freight: specOf(building.typeId).industry !== null });
        jobsFilled += workers;
        dailyVisitors += entry.visitorsPerDay;
      }
      const bayIds = entry.nearbyBayIds.length > 0 ? entry.nearbyBayIds : entry.commuterBayIds;
      if (bayIds.length === 0) continue;
      const base = { buildingId: building.id, bayIds, entranceX: entry.entranceX, entranceZ: entry.entranceZ, eveningVenue: specOf(building.typeId).entertainmentVenue };
      if (entry.role === "home" && entry.occupants > 0) places.push({ ...base, role: "home", weight: entry.occupants });
      if (entry.role === "work" && entry.occupants > 0) {
        places.push({ ...base, role: "work", weight: entry.occupants });
        const ownStalls = stallCount(building.typeId);
        staffCars += Math.min(Math.ceil(entry.occupants * STAFF_DRIVING_SHARE * (1 - entry.transitShare)), ownStalls + Math.floor(Math.max(0, bayIds.length - ownStalls) * STAFF_SHARE_OF_STREET_BAYS));
      }
      if (entry.visitorsPerDay > 0 && visitorShare > 0) {
        places.push({ ...base, role: "visit", weight: entry.visitorsPerDay });
        visitorCars += Math.min(entry.parkingSupply, entry.visitorsPerDay * CARS_PER_DAILY_VISITOR) * visitorShare;
      }
    }
    const background = life.population > 0 ? Math.min(MAXIMUM_BACKGROUND_CARS, Math.round(this.traffic.graph.totalLaneLength / BACKGROUND_METRES_PER_VISITOR_CAR)) : 0;
    const hasRole = (role: ServicePlace["role"]) => servicePlaces.some((place) => place.role === role);
    const homesServed = hasRole("home");
    const schoolBusCount = homesServed && hasRole("school") ? Math.min(MAXIMUM_SCHOOL_BUSES, Math.ceil(Math.min(pupils, life.population) * SCHOOL_AGE_SHARE / CHILDREN_PER_SCHOOL_BUS)) : 0;
    const ambulanceCount = homesServed && hasRole("hospital") ? Math.min(MAXIMUM_AMBULANCES, Math.ceil(life.population / RESIDENTS_PER_AMBULANCE)) : 0;
    const errandCount = life.population > 0 ? Math.min(MAXIMUM_ERRAND_VEHICLES, Math.round(jobsFilled / JOBS_PER_ERRAND_VEHICLE + (dailyVisitors * visitorShare) / DAILY_VISITORS_PER_ERRAND_VEHICLE)) : 0;
    const fleetTarget = Math.round(life.residentCarsWithParking + visitorCars * VISITOR_CAR_SHARE_ON_STREETS + background);
    const baysLeftForStaff = Math.max(0, Math.floor((this.traffic.graph.bays.length - fleetTarget) * STAFF_SHARE_OF_FREE_BAYS));
    const transit = life.transit;
    const metroStations: TransitHub[] = transit.metroRunning
      ? transit.metroStations.map((station) => ({ x: station.x, z: station.z, reachMetres: transitReachMetres(METRO_STATION_TYPE), ridersPerDay: (life.commute.metroRiders * TRIPS_PER_COMMUTER) / transit.metroStations.length }))
      : [];
    const railStations: TransitHub[] = transit.railStations.map((station) => ({ x: station.x, z: station.z, reachMetres: transitReachMetres(RAIL_STATION_TYPE), ridersPerDay: (life.commute.railRiders * TRIPS_PER_COMMUTER) / transit.railStations.length }));
    const busDepots: TransitHub[] = transit.busDepots.map((depot) => ({ x: depot.x, z: depot.z, reachMetres: transitReachMetres(BUS_DEPOT_TYPE), ridersPerDay: (life.commute.busRiders * TRIPS_PER_COMMUTER) / transit.busDepots.length }));
    const busCount = transit.busRunning && life.population > 0 ? Math.min(MOST_CITY_BUSES, BUSES_PER_DEPOT * busDepots.length, Math.max(MINIMUM_BUSES_PER_DEPOT * busDepots.length, Math.ceil((life.commute.busRiders * TRIPS_PER_COMMUTER) / DAILY_RIDERS_PER_BUS))) : 0;
    return { places, fleetTarget, busCount, busDepots, metroStations: [...metroStations, ...railStations], servicePlaces, schoolBusCount, ambulanceCount, errandCount, staffCars: Math.min(MAXIMUM_STAFF_CARS, staffCars, baysLeftForStaff) };
  }

  private pedestrianTarget(life: CityLifeAssessment): number {
    return Math.round(this.traffic.walk.totalLength / METRES_OF_PAVEMENT_PER_BACKGROUND_WALKER + life.population * WALKERS_PER_RESIDENT);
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

  catchUpTimeAway(realSeconds: number): number {
    if (this.world.speed === 0 || !(realSeconds >= MINIMUM_AWAY_REAL_SECONDS)) return 0;
    const awayMinutes = Math.min(realSeconds * GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED * this.world.speed, MAXIMUM_AWAY_GAME_MINUTES);
    const target = this.world.elapsedGameMinutes + awayMinutes;
    this.catchingUp = true;
    while (this.world.elapsedGameMinutes < target) {
      const previousMinutes = this.world.elapsedGameMinutes;
      this.world.elapsedGameMinutes = Math.min(target, previousMinutes + MAXIMUM_CATCH_UP_HOURS * 60);
      this.announceCompletions(previousMinutes);
      const hour = Math.floor(this.world.elapsedGameMinutes / 60);
      if (hour !== this.lifeHour) {
        const hours = Math.min(MAXIMUM_CATCH_UP_HOURS, hour - this.lifeHour);
        this.lifeHour = hour;
        this.refreshLife(hours);
        this.updateIncidents();
      }
    }
    this.catchingUp = false;
    this.accumulatedSeconds = 0;
    this.warmUpTraffic();
    return awayMinutes;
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
    if (after.absoluteMonth !== before.absoluteMonth) {
      this.world.statistics.incidents = emptyTally();
      this.emit({ type: "new-month", date: after });
    }
    const hour = Math.floor(this.world.elapsedGameMinutes / 60);
    if (hour !== this.lifeHour) {
      const hours = Math.min(MAXIMUM_CATCH_UP_HOURS, hour - this.lifeHour);
      this.lifeHour = hour;
      this.refreshLife(hours);
    }
    this.traffic.setMinuteOfDay(after.hour * 60 + after.minute);
    this.traffic.tick(stepSeconds, this.world.speed);
    this.updateIncidents();
    this.secondsSinceTrafficStatistics += stepSeconds;
    if (this.secondsSinceTrafficStatistics >= TRAFFIC_STATISTICS_INTERVAL_SECONDS) {
      this.secondsSinceTrafficStatistics = 0;
      const summary = this.traffic.summary();
      this.world.statistics.trafficCongestionPercent = summary.congestionPercent;
      this.world.statistics.parkingUsed = summary.parkedVehicles;
      this.world.statistics.circlingDrivers = this.traffic.vehicles.circlingVehicles;
      this.refreshPollution();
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
