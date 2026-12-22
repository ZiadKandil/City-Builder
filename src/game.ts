import { METRES_PER_TILE } from "./sim/units";
import { BUILDING_VIEW_ORDER, type BuildingViewMode } from "./render/buildings/buildingRenderer";
import { formatClock, GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED, formatMonthYear, formatShortDate } from "./sim/calendar";
import { generateCityName, sanitiseCityName } from "./sim/cityNames";
import { createRandom, randomSeed } from "./sim/random";
import { Simulation, SIMULATION_STEP_SECONDS } from "./sim/simulation";
import { createNewWorld, type GameSpeed, type WorldState } from "./sim/worldState";
import { findTool, type ToolDefinition } from "./sim/catalog";
import { connectedRoadTiles, planPath, proposeCityGate, proposeSlipRoads, proposeRoad, proposeTrafficControl, proposeStructure, proposeStructureRemoval, proposeUpgrade, type RoadBuildSpec, type TrafficControl, proposeStructureOverRoad, pathFollowsRoad, proposeBranchLane, planBranchLanePath } from "./sim/roads/roadEditing";
import { topmostTileAt, type StructureKind } from "./sim/roads/structures";
import { Vector3 } from "three";
import { proposeRail } from "./sim/rail/railEditing";
import { SaveStorage } from "./save/saveStorage";
import { NAMED_SLOT_IDS, slotLabel, type SlotId } from "./save/saveSchema";
import { GameView } from "./render/gameView";
import { MapGestures } from "./input/mapGestures";
import { Hud } from "./ui/hud";
import { Dock } from "./ui/dock";
import { MenuScreen } from "./ui/menuScreen";
import { RenameCard } from "./ui/renameCard";
import { Toaster } from "./ui/toaster";
import { CityReport } from "./ui/cityReport";
import { metricById, weakestMetric } from "./sim/cityMetrics";
import { createElement, onPress } from "./ui/dom";
import { icon } from "./ui/icons";
import { PlacementCard } from "./ui/placementCard";
import { RoadCard } from "./ui/roadCard";
import { ActiveToolBar } from "./ui/activeToolBar";
import { isRoadTool, RoadTools } from "./tools/roadTools";
import { isLandTool, LandTools, landProposalFor } from "./tools/landTools";
import type { Biome } from "./sim/land/landTypes";
import { INCIDENT_NOUNS, type Incident } from "./sim/services/incidents";
import { BuildingTools } from "./tools/buildingTools";
import { isBuildingTool } from "./sim/buildings/buildingTypes";
import { groundGridOpacity } from "./render/ground";
import { pointInsideRoad } from "./sim/roads/roadFootprint";
import { findHighwayConnections, HIGHWAY_NORTH_EDGE_Z, HIGHWAY_SOUTH_EDGE_Z } from "./sim/highway/highwayLayout";
import { cityGatePillars } from "./sim/roads/cityGateLayout";
import type { Direction, RoadTile } from "./sim/roads/roadTypes";
import { proposeBuilding } from "./sim/buildings/buildingPlacement";
import { buildingCentre, constructionMinutes, constructionProgress, definitionOf, lotRectangle, type Building } from "./sim/buildings/buildingTypes";
import { PROBLEM_NOUNS, problemBuildingIds, type ProblemKind } from "./sim/life/cityLife";

const SERVICE_WARNING_GAP_MINUTES = 6 * 60;

const AUTOSAVE_INTERVAL_MS = 45_000;
const HUD_REFRESH_INTERVAL_MS = 250;
const SPEED_CYCLE: GameSpeed[] = [1, 2, 4, 0];
const MENU_BACKDROP_DRIFT_METRES_PER_SECOND = 6;
const PROBLEM_HIGHLIGHT_COLOUR = 0xffb020;
const PROBLEM_VIEW_HEIGHT_METRES = 130;

function createCityId(): string {
  return `city-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

const BUILDING_VIEW_MESSAGES: Record<BuildingViewMode, string> = {
  solid: "Buildings shown normally.",
  "see-through": "Buildings see-through: streets and cars show behind them.",
  low: "Buildings lowered: the whole street plan is visible.",
};

function describeTimeAway(gameMinutes: number): string {
  const hours = Math.round(gameMinutes / 60);
  if (hours < 1) return `${Math.max(1, Math.round(gameMinutes))} game minutes`;
  if (hours < 48) return `${hours} game hour${hours === 1 ? "" : "s"}`;
  return `${Math.round(hours / 24)} game days`;
}

export class Game {
  private simulation: Simulation;
  private readonly view: GameView;
  private readonly storage = new SaveStorage();
  private readonly hud: Hud;
  private readonly dock: Dock;
  private readonly menu: MenuScreen;
  private readonly renameCard: RenameCard;
  private readonly toaster: Toaster;
  private readonly cityReport: CityReport;
  private readonly reportButton: HTMLButtonElement;
  private readonly roadTools: RoadTools;
  private readonly landTools: LandTools;
  private readonly buildingTools: BuildingTools;
  private readonly overlay: HTMLElement;
  private readonly gestures: MapGestures;
  private lastFrameTime = performance.now();
  private hiddenSince: number | null = null;
  private lastHudRefresh = 0;
  private lastAutosave = performance.now();
  private playing = false;
  private framesRendered = 0;

  constructor(root: HTMLElement) {
    const canvas = document.createElement("canvas");
    canvas.className = "game-canvas";
    canvas.dataset.testid = "game-canvas";
    root.appendChild(canvas);
    const placeholderWorld = createNewWorld(20270101, "", "menu", new Date().toISOString());
    this.simulation = new Simulation(placeholderWorld);
    this.view = new GameView(canvas, placeholderWorld.seed);
    this.view.cameraRig.restore({ targetX: 300, targetZ: 120, viewHeightMetres: 260, rotationQuarterTurns: 0 });
    const overlay = document.createElement("div");
    overlay.className = "ui-layer";
    root.appendChild(overlay);
    this.overlay = overlay;
    this.hud = new Hud(overlay, {
      onOpenMenu: () => void this.openCityMenu(),
      onRenameCity: () => this.renameCard.open(this.simulation.world.cityName, (name) => this.renameCity(name)),
      onCycleSpeed: () => this.cycleSpeed(),
      onShowProblem: (kind) => this.showProblemBuildings(kind),
    });
    this.dock = new Dock(overlay, {
      onToolChosen: (tool) => this.chooseTool(tool),
      onUndo: () => this.undo(),
      onRotate: () => this.view.cameraRig.rotateQuarterTurn(1),
      onCycleBuildingView: () => this.cycleBuildingView(),
      onCategoryOpened: () => {
        this.closeReport();
        this.roadTools.closeInspector();
        this.buildingTools.closeInspector();
      },
    });
    this.reportButton = createElement("button", "report-button", icon("report"));
    this.reportButton.setAttribute("aria-label", "City report");
    this.reportButton.dataset.testid = "report-button";
    onPress(this.reportButton, () => this.toggleReport());
    overlay.appendChild(this.reportButton);
    this.cityReport = new CityReport(overlay, () => this.closeReport());
    this.renameCard = new RenameCard(overlay);
    const placementCard = new PlacementCard(overlay);
    const roadCard = new RoadCard(overlay);
    const activeToolBar = new ActiveToolBar(overlay, () => this.deselectTools());
    const buildingCard = new RoadCard(overlay, "building");
    this.toaster = new Toaster(overlay);
    this.roadTools = new RoadTools({
      simulation: () => this.simulation,
      cameraRig: this.view.cameraRig,
      roadRenderer: this.view.roads,
      railRenderer: this.view.rail,
      placementCard,
      roadCard,
      activeToolBar,
      toaster: this.toaster,
      mapBounds: () => this.mapBounds(),
      onRoadsChanged: (keys) => this.handleRoadsChanged(keys),
      showBlockingBuildings: (buildingIds) => this.view.buildings.showBlockers(buildingIds.map((id) => this.simulation.buildings.get(id)).filter((building) => building !== undefined)),
      onToolChanged: (tool) => {
        this.gestures.setToolMode(tool !== null);
        groundGridOpacity.value = tool ? 1 : 0;
        this.dock.markSelectedTool(tool?.id ?? null);
      },
    });
    this.landTools = new LandTools({
      simulation: () => this.simulation,
      cameraRig: this.view.cameraRig,
      terrain: this.view.terrain,
      roadRenderer: this.view.roads,
      activeToolBar,
      toaster: this.toaster,
      showBlockingBuildings: (buildingIds) => this.view.buildings.showBlockers(buildingIds.map((id) => this.simulation.buildings.get(id)).filter((building) => building !== undefined)),
      onLandChanged: () => this.handleLandChanged(),
      onToolChanged: (tool) => {
        this.gestures.setToolMode(tool !== null);
        groundGridOpacity.value = tool ? 1 : 0;
        this.dock.markSelectedTool(tool?.id ?? null);
      },
    });
    this.buildingTools = new BuildingTools({
      simulation: () => this.simulation,
      cameraRig: this.view.cameraRig,
      buildingRenderer: this.view.buildings,
      roadRenderer: this.view.roads,
      placementCard,
      buildingCard,
      activeToolBar,
      toaster: this.toaster,
      onBuildingsChanged: () => this.handleBuildingsChanged(),
      onToolChanged: (tool) => {
        this.gestures.setToolMode(tool !== null);
        groundGridOpacity.value = tool ? 1 : 0;
        this.dock.markSelectedTool(tool?.id ?? null);
      },
    });
    this.menu = new MenuScreen(root, {
      onContinue: () => void this.continueLatest(),
      onNewGame: (biome) => void this.startNewGame(biome),
      onLoad: (slotId) => void this.loadSlot(slotId),
      onSave: (slotId) => void this.saveToSlot(slotId),
      onResume: () => this.resume(),
      onMainMenu: () => void this.goToMainMenu(),
      listSaves: (slotIds) => this.storage.list(slotIds),
      mostRecentSave: () => this.storage.mostRecent(["auto", ...NAMED_SLOT_IDS]),
    });
    this.gestures = new MapGestures(canvas, this.view.cameraRig, {
      onTap: (x, y) => this.handleMapTap(x, y),
      onHold: (x, y) => this.handleMapHold(x, y),
      onHoldMove: (x, y) => this.buildingTools.dragMoveTo(x, y),
      onHoldEnd: (x, y) => this.buildingTools.dragEndAt(x, y),
      onToolDragStart: (x, y) => (this.landTools.tool ? this.landTools.dragStartAt(x, y) : this.buildingTools.isActive ? this.buildingTools.dragStartAt(x, y) : this.roadTools.dragStartAt(x, y)),
      onToolDragMove: (x, y) => (this.landTools.tool ? this.landTools.dragMoveTo(x, y) : this.buildingTools.isActive ? this.buildingTools.dragMoveTo(x, y) : this.roadTools.dragMoveTo(x, y)),
      onToolDragEnd: (x, y) => (this.landTools.tool ? this.landTools.dragEndAt(x, y) : this.buildingTools.isActive ? this.buildingTools.dragEndAt(x, y) : this.roadTools.dragEndAt(x, y)),
      onToolDragCancel: () => {
        this.landTools.dragCancel();
        this.roadTools.dragCancel();
        this.buildingTools.dragCancel();
      },
    });
    this.gestures.setEnabled(false);
    window.addEventListener("resize", () => this.view.resize());
    window.visualViewport?.addEventListener("resize", () => this.view.resize());
    new ResizeObserver(() => this.view.resize()).observe(this.view.canvas);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        this.hiddenSince ??= Date.now();
        void this.autosave();
        return;
      }
      this.returnFromBackground();
    });
    window.addEventListener("pageshow", () => this.returnFromBackground());
    window.addEventListener("pagehide", () => void this.autosave());
    this.setPlaying(false);
    void this.menu.openStart();
    requestAnimationFrame(this.frame);
    void navigator.storage?.persist?.();
  }

  get debugState() {
    return {
      playing: this.playing,
      framesRendered: this.framesRendered,
      world: this.simulation.world,
      camera: this.view.cameraRig.snapshot(),
      renderInfo: { calls: this.view.renderer.info.render.calls, triangles: this.view.renderer.info.render.triangles },
    };
  }

  private readonly lastServiceWarningMinutes = new Map<string, number>();

  private warnAboutMissingService(incident: Incident, building: Building): void {
    const now = this.simulation.world.elapsedGameMinutes;
    const last = this.lastServiceWarningMinutes.get(incident.kind);
    if (last !== undefined && now - last < SERVICE_WARNING_GAP_MINUTES) return;
    this.lastServiceWarningMinutes.set(incident.kind, now);
    const help = { fire: "Fire Station", crime: "Police Station", medical: "Hospital" }[incident.kind];
    const noun = INCIDENT_NOUNS[incident.kind];
    const name = definitionOf(building.typeId).name;
    this.toaster.show(incident.problem === "overloaded" ? `${noun} at ${name}, but every ${help} is busy. Build another ${help} (Services).` : `${noun} at ${name}, and no ${help} is close enough. Build one nearby (Services).`);
  }

  private operatingAirports(): Building[] {
    const life = this.simulation.life;
    if (!life) return [];
    const airports: Building[] = [];
    for (const building of this.simulation.buildings.all()) {
      if (building.typeId !== "airport") continue;
      const entry = life.byBuilding.get(building.id);
      if (entry?.complete && entry.roadAccess) airports.push(building);
    }
    return airports;
  }

  debugFlights(): { flightsPerDay: number; planes: Array<{ x: number; y: number; z: number } | null> } {
    return { flightsPerDay: this.simulation.world.statistics.tourism?.flightsPerDay ?? 0, planes: [0, 1, 2].map((index) => this.view.flights.planePosition(index)) };
  }

  debugStartIncident(kind: "fire" | "crime" | "medical", buildingId: number): { id: number; stage: string } | null {
    const incident = this.simulation.startIncidentAt(kind, buildingId);
    return incident ? { id: incident.id, stage: incident.stage } : null;
  }

  debugIncidents(): Array<{ id: number; kind: string; stage: string; buildingId: number }> {
    return this.simulation.incidents.map((incident) => ({ id: incident.id, kind: incident.kind, stage: incident.stage, buildingId: incident.buildingId }));
  }

  debugPaintLand(toolId: string, from: [number, number], to: [number, number]): { valid: boolean; reason: string | null } {
    const proposal = landProposalFor(this.simulation, toolId, { x: from[0], z: from[1] }, { x: to[0], z: to[1] });
    if (!proposal) return { valid: false, reason: "unknown tool" };
    if (proposal.valid) {
      this.simulation.applyLandProposal(proposal);
      this.handleLandChanged();
    }
    return { valid: proposal.valid, reason: proposal.reason };
  }

  debugBuildRoad(toolId: string, from: [number, number], to: [number, number]): { valid: boolean; reason: string | null } {
    const tool = findTool(toolId);
    if (!tool) return { valid: false, reason: "unknown tool" };
    const path = planPath({ x: from[0], z: from[1] }, { x: to[0], z: to[1] });
    const roads = this.simulation.roads;
    const specs: Record<string, RoadBuildSpec> = {
      footpath: { kind: "footpath", parking: false, costPerTileUsd: tool.costUsd },
      "small-street": { kind: "small-street", parking: false, costPerTileUsd: tool.costUsd },
      street: { kind: "street", parking: false, costPerTileUsd: tool.costUsd },
      "street-parking": { kind: "street", parking: true, costPerTileUsd: tool.costUsd },
      avenue: { kind: "avenue", parking: false, costPerTileUsd: tool.costUsd },
    };
    const currentGate = [...roads.all()].find((tile) => tile.cityGate) ?? null;
    const proposal = specs[toolId]
      ? proposeRoad(roads, path, specs[toolId])
      : toolId === "city-gate"
        ? proposeCityGate(roads, { x: to[0], z: to[1] }, currentGate)
        : toolId === "slip-roads"
          ? proposeSlipRoads(roads, { x: to[0], z: to[1] })
          : toolId === "slip-lane"
            ? proposeBranchLane(roads, planBranchLanePath(roads, { x: from[0], z: from[1] }, { x: to[0], z: to[1] }), tool.costUsd)
          : toolId === "bridge" || toolId === "tunnel"
            ? proposeStructureOverRoad(roads, path, toolId, tool.costUsd)
          : proposeUpgrade(roads, path, toolId === "add-pavement" ? "pavement" : toolId === "add-parking-lanes" ? "parking" : "widen");
    if (proposal.valid) {
      this.simulation.applyRoadChanges(proposal.changes, proposal.title);
      this.handleRoadsChanged(proposal.changes.keys());
    }
    return { valid: proposal.valid, reason: proposal.reason };
  }

  debugBuildRail(from: [number, number], to: [number, number]): { valid: boolean; reason: string | null; crossings: number } {
    const simulation = this.simulation;
    const path = planPath({ x: from[0], z: from[1] }, { x: to[0], z: to[1] });
    const proposal = proposeRail({ roads: simulation.roads, rails: simulation.rails, buildingAt: (x, z) => simulation.buildings.atTile(x, z)?.id }, path);
    if (proposal.valid) {
      simulation.applyRailProposal(proposal);
      this.handleRoadsChanged([...proposal.changes.keys(), ...proposal.roadChanges.keys()]);
    }
    return { valid: proposal.valid, reason: proposal.reason, crossings: proposal.crossings };
  }

  debugRail() {
    const simulation = this.simulation;
    const trains = simulation.traffic.trains;
    const time = simulation.traffic.time;
    return {
      lines: simulation.railLines.map((line) => ({ id: line.id, running: line.running, problem: line.problem, stations: line.stations.length, crossings: line.crossings.map((crossing) => crossing.tileKey), trains: trains.trainsOnLine(line.id) })),
      trains: trains.trains(time).map((train) => ({ lineId: train.lineId, x: train.cars[0]?.x ?? 0, z: train.cars[0]?.z ?? 0, speed: train.speed, dwelling: train.dwelling })),
      crossings: simulation.railLines.flatMap((line) => line.crossings.map((crossing) => ({ tileKey: crossing.tileKey, ...trains.crossingPhase(crossing.tileKey, time) }))),
      commuteRailPercent: simulation.world.statistics.commuteRailPercent,
      tileKeys: [...simulation.rails.all()].map((tile) => `${tile.x},${tile.z}`),
    };
  }

  debugWidenConnectedRoad(tileX: number, tileZ: number): { valid: boolean; reason: string | null } {
    const roads = this.simulation.roads;
    const tile = roads.get(tileX, tileZ);
    if (!tile) return { valid: false, reason: "no road" };
    const proposal = proposeUpgrade(roads, connectedRoadTiles(roads, tile), "widen");
    if (proposal.valid) {
      this.simulation.applyRoadChanges(proposal.changes, proposal.title);
      this.handleRoadsChanged(proposal.changes.keys());
    }
    return { valid: proposal.valid, reason: proposal.reason };
  }

  debugTraffic() {
    const traffic = this.simulation.traffic;
    return {
      summary: traffic.summary(),
      time: traffic.time,
      vehicles: traffic.vehicles.vehicles.map((vehicle) => ({ id: vehicle.id, kind: vehicle.kind, state: vehicle.state, x: vehicle.x, z: vehicle.z, speed: vehicle.speed, braking: vehicle.braking, indicator: vehicle.indicator, elevation: vehicle.elevation, stoppedSeconds: vehicle.stoppedSeconds })),
      pedestrians: traffic.pedestrians.pedestrians.map((pedestrian) => ({ id: pedestrian.id, state: pedestrian.state, x: pedestrian.x, z: pedestrian.z, elevation: pedestrian.elevation })),
    };
  }

  debugLife() {
    const simulation = this.simulation;
    return {
      statistics: { ...simulation.world.statistics },
      buses: simulation.traffic.vehicles.buses().map((bus) => ({ id: bus.id, x: bus.x, z: bus.z, dwelling: bus.dwellUntil > 0 })),
      busStops: simulation.traffic.vehicles.busStops.map((stop) => ({ x: stop.x, z: stop.z })),
      walkersToDoors: simulation.traffic.pedestrians.pedestrians.filter((pedestrian) => pedestrian.errand).length,
      minuteOfDay: simulation.traffic.vehicles.minuteOfDay,
      serviceVehicles: simulation.traffic.vehicles.vehicles.filter((vehicle) => vehicle.serviceStops.length > 0).map((vehicle) => ({ id: vehicle.id, kind: vehicle.kind, x: vehicle.x, z: vehicle.z, dwelling: vehicle.dwellUntil > 0, stopRole: vehicle.serviceStops[vehicle.serviceStopIndex]?.role ?? null })),
      buildings: [...simulation.life.byBuilding.values()].map((life) => ({ id: life.buildingId, role: life.role, occupants: life.occupants, capacity: life.capacity, bays: life.nearbyBayIds.length, blocker: life.blocker })),
    };
  }

  debugFastForwardHours(hours: number): void {
    for (let step = 0; step < (hours * 60) / (0.1 * GAME_MINUTES_PER_REAL_SECOND_AT_NORMAL_SPEED); step++) this.simulation.step(0.1);
  }

  debugHighway() {
    const traffic = this.simulation.traffic;
    return {
      arrivals: traffic.arrivalsFromHighway,
      departures: traffic.departuresToHighway,
      vehicles: traffic.highway.vehicles.map((vehicle) => ({ id: vehicle.id, kind: vehicle.kind, lane: vehicle.lane, x: vehicle.x, z: vehicle.z, speed: vehicle.speed })),
    };
  }

  debugSetTrafficControl(tileX: number, tileZ: number, control: TrafficControl): { valid: boolean; reason: string | null } {
    const proposal = proposeTrafficControl(this.simulation.roads, { x: tileX, z: tileZ }, control);
    if (proposal.valid) {
      this.simulation.applyRoadChanges(proposal.changes, proposal.title);
      this.handleRoadsChanged(proposal.changes.keys());
    }
    return { valid: proposal.valid, reason: proposal.reason };
  }

  debugBuildStructure(from: [number, number], to: [number, number], kind: StructureKind, roadKind: RoadBuildSpec["kind"] = "street"): { valid: boolean; reason: string | null } {
    const roads = this.simulation.roads;
    const path = planPath({ x: from[0], z: from[1] }, { x: to[0], z: to[1] });
    const startTile = roads.get(from[0], from[1]);
    const spec: RoadBuildSpec = startTile && startTile.structureId === undefined ? { kind: startTile.kind, lanesPerDirection: startTile.lanesPerDirection, pavement: startTile.pavement, parking: false, costPerTileUsd: 0 } : { kind: roadKind, parking: false, costPerTileUsd: 0 };
    const proposal = pathFollowsRoad(roads, path) ? proposeStructureOverRoad(roads, path, kind, 0) : proposeStructure(roads, path, spec, kind, 0);
    if (proposal.valid) {
      this.simulation.applyRoadChanges(proposal.changes, proposal.title);
      this.handleRoadsChanged(proposal.changes.keys());
    }
    return { valid: proposal.valid, reason: proposal.reason };
  }

  debugRemoveStructure(tileX: number, tileZ: number): { valid: boolean; reason: string | null } {
    const roads = this.simulation.roads;
    const tile = topmostTileAt(roads, tileX, tileZ);
    if (!tile) return { valid: false, reason: "No road here." };
    const proposal = proposeStructureRemoval(roads, tile);
    if (proposal.valid) {
      this.simulation.applyRoadChanges(proposal.changes, proposal.title);
      this.handleRoadsChanged(proposal.changes.keys());
    }
    return { valid: proposal.valid, reason: proposal.reason };
  }

  debugPlaceBuilding(typeId: string, anchor: [number, number], facing: Direction | null = null, progress: number | boolean = true): { valid: boolean; reason: string | null; id: number | null } {
    const proposal = proposeBuilding(this.simulation, {
      typeId,
      anchor: { x: anchor[0], z: anchor[1] },
      facing,
      existing: null,
      newId: this.simulation.allocateBuildingId(),
      elapsedMinutes: this.simulation.world.elapsedGameMinutes - constructionMinutes(typeId) * (progress === true ? 1 : Number(progress)),
      variant: this.simulation.allocateBuildingId(),
    });
    if (!proposal.valid) return { valid: false, reason: proposal.reason, id: null };
    this.simulation.applyBuildingChanges(new Map([[proposal.building.id, proposal.building]]), definitionOf(typeId).name);
    this.handleBuildingsChanged();
    return { valid: true, reason: null, id: proposal.building.id };
  }

  debugBuildings() {
    const elapsed = this.simulation.world.elapsedGameMinutes;
    return [...this.simulation.buildings.all()].map((building) => ({ ...building, progress: constructionProgress(building, elapsed) }));
  }

  debugTileToScreen(tileX: number, tileZ: number): { x: number; y: number } {
    const point = new Vector3((tileX + 0.5) * 16, 0, (tileZ + 0.5) * 16).project(this.view.cameraRig.camera);
    const rect = this.view.canvas.getBoundingClientRect();
    return { x: rect.left + ((point.x + 1) / 2) * rect.width, y: rect.top + ((1 - point.y) / 2) * rect.height };
  }

  debugLookAt(x: number, z: number, viewHeightMetres: number, rotationQuarterTurns = this.view.cameraRig.rotationQuarterTurns): void {
    this.view.cameraRig.restore({ targetX: x, targetZ: z, viewHeightMetres, rotationQuarterTurns });
  }

  private readonly frameTimings = { simulationMs: 0, sceneUpdateMs: 0, renderMs: 0, frameGapMs: 0 };

  private recordTiming(name: keyof Game["frameTimings"], milliseconds: number): void {
    this.frameTimings[name] += (milliseconds - this.frameTimings[name]) * 0.05;
  }

  debugPerformance() {
    const info = this.view.renderer.info;
    return { ...this.frameTimings, pixelRatio: this.view.quality.pixelRatio, drawCalls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures, vehicles: this.simulation.traffic.vehicles.vehicles.length, pedestrians: this.simulation.traffic.pedestrians.pedestrians.length };
  }

  private problemTour: { kind: ProblemKind; index: number } | null = null;

  private showProblemBuildings(kind: ProblemKind): void {
    const ids = problemBuildingIds(this.simulation.life, kind);
    if (ids.length === 0) {
      this.clearProblemBuildings();
      this.toaster.show(`No ${PROBLEM_NOUNS[kind]} right now.`);
      return;
    }
    const index = this.problemTour?.kind === kind ? (this.problemTour.index + 1) % ids.length : 0;
    this.problemTour = { kind, index };
    const buildings = ids.map((id) => this.simulation.buildings.get(id)).filter((building): building is Building => building !== undefined);
    const focus = buildings[index];
    if (!focus) return;
    this.view.buildings.showBlockers([focus, ...buildings.filter((building) => building !== focus)], PROBLEM_HIGHLIGHT_COLOUR);
    const centre = buildingCentre(focus);
    const camera = this.view.cameraRig.snapshot();
    this.view.cameraRig.restore({ ...camera, targetX: centre.x, targetZ: centre.z, viewHeightMetres: Math.min(camera.viewHeightMetres, PROBLEM_VIEW_HEIGHT_METRES) });
    this.toaster.show(`${index + 1} of ${ids.length} ${PROBLEM_NOUNS[kind]}: ${definitionOf(focus.typeId).name}.${ids.length > 1 ? " Tap Show again for the next." : ""}`);
  }

  private clearProblemBuildings(): void {
    if (!this.problemTour) return;
    this.problemTour = null;
    this.view.buildings.showBlockers([]);
  }

  private frame = (now: number): void => {
    const deltaSeconds = Math.min(0.1, (now - this.lastFrameTime) / 1000);
    const frameGapMs = now - this.lastFrameTime;
    this.recordTiming("frameGapMs", frameGapMs);
    this.lastFrameTime = now;
    const simulationStart = performance.now();
    if (this.playing) {
      this.simulation.advance(deltaSeconds);
      this.roadTools.update(deltaSeconds);
      if (now - this.lastHudRefresh > HUD_REFRESH_INTERVAL_MS) {
        this.lastHudRefresh = now;
        this.refreshHud();
      }
      if (now - this.lastAutosave > AUTOSAVE_INTERVAL_MS) void this.autosave();
    } else if (this.menu.isOpen && !this.simulation.world.cityName) {
      this.view.cameraRig.target.x += MENU_BACKDROP_DRIFT_METRES_PER_SECOND * deltaSeconds;
    }
    const sceneUpdateStart = performance.now();
    this.recordTiming("simulationMs", sceneUpdateStart - simulationStart);
    const visible = this.view.cameraRig.visibleGroundBounds(20);
    this.refreshStaticWorld();
    this.view.terrain.sync(this.simulation.land);
    this.view.trees.setLand(this.simulation.land);
    this.view.highway.update(visible.minX, visible.maxX, visible.minZ, visible.maxZ);
    this.view.buildings.update(this.simulation.buildings.all(), this.simulation.world.elapsedGameMinutes, now / 1000, this.buildingTools.hiddenBuildingId);
    this.view.traffic.update(this.simulation.traffic, this.simulation.stepFraction, now / 1000, visible);
    this.view.rail.update(this.simulation, this.railRenderTime(), now / 1000);
    this.view.incidents.update(this.simulation.incidents, (id) => this.simulation.buildings.get(id), now / 1000, this.view.cameraRig.viewHeightMetres);
    this.view.flights.update(this.operatingAirports(), this.simulation.world.statistics.tourism?.flightsPerDay ?? 0, this.simulation.world.elapsedGameMinutes);
    const renderStart = performance.now();
    this.recordTiming("sceneUpdateMs", renderStart - sceneUpdateStart);
    this.view.render(deltaSeconds, frameGapMs);
    this.recordTiming("renderMs", performance.now() - renderStart);
    this.framesRendered++;
    requestAnimationFrame(this.frame);
  };

  private railRenderTime(): number {
    const simulation = this.simulation;
    const stepsBehind = 1 - simulation.stepFraction;
    return Math.max(0, simulation.traffic.time - stepsBehind * SIMULATION_STEP_SECONDS * simulation.world.speed);
  }

  private lastInspectorRefresh = 0;

  private refreshHud(): void {
    const now = performance.now();
    if (now - this.lastInspectorRefresh > 1000) {
      this.lastInspectorRefresh = now;
      const inspected = this.buildingTools.inspectedBuilding;
      if (inspected) this.buildingTools.refreshInspector();
    }
    const world = this.simulation.world;
    const date = this.simulation.currentDate();
    this.simulation.refreshHappiness();
    const metrics = this.simulation.metrics();
    const rankings = this.simulation.rankings();
    const weakest = weakestMetric(metrics);
    this.hud.update({
      cityName: world.cityName,
      dateLabel: formatShortDate(date),
      clockLabel: formatClock(date),
      monthLabel: formatMonthYear(date),
      speed: world.speed,
      overallRank: rankings.playerOverallRank,
      liveabilityRank: rankings.playerLiveabilityRank,
      safetyRank: rankings.playerSafetyRank,
      totalCities: rankings.totalCities,
      statistics: world.statistics,
      weakestAspect: weakest ? { name: weakest.name, score: weakest.score! } : null,
      safetyScore: metricById(metrics, "safety").score,
      healthScore: metricById(metrics, "health").score,
    });
    this.cityReport.update({
      metrics,
      happinessPercent: world.statistics.happinessPercent,
      overallRank: rankings.playerOverallRank,
      liveabilityRank: rankings.playerLiveabilityRank,
      safetyRank: rankings.playerSafetyRank,
      totalCities: rankings.totalCities,
      demand: this.simulation.zoneDemand,
      incidents: this.simulation.incidentTally,
      tourism: this.simulation.world.statistics.tourism,
    });
  }

  private buildingViewMode: BuildingViewMode = "solid";

  private cycleBuildingView(): void {
    const next = BUILDING_VIEW_ORDER[(BUILDING_VIEW_ORDER.indexOf(this.buildingViewMode) + 1) % BUILDING_VIEW_ORDER.length];
    this.buildingViewMode = next;
    this.view.buildings.setViewMode(next);
    this.dock.showBuildingView(next);
    this.toaster.show(BUILDING_VIEW_MESSAGES[next]);
  }

  private toggleReport(): void {
    if (this.cityReport.isOpen) {
      this.closeReport();
      return;
    }
    this.dock.closeTray();
    this.cityReport.open({ metrics: [], happinessPercent: null, overallRank: 0, liveabilityRank: 0, safetyRank: 0, totalCities: 0 });
    this.reportButton.classList.add("active");
    document.body.classList.add("report-open");
    this.refreshHud();
  }

  private closeReport(): void {
    this.cityReport.close();
    this.reportButton.classList.remove("active");
    document.body.classList.remove("report-open");
  }

  private setPlaying(playing: boolean): void {
    this.playing = playing;
    document.body.classList.toggle("in-game", playing);
    this.gestures.setEnabled(playing);
  }

  private activateWorld(world: WorldState): void {
    this.simulation = new Simulation(world);
    this.simulation.warmUpTraffic();
    this.simulation.onEvent((event) => {
      if (event.type === "new-month") this.toaster.show(`${formatMonthYear(event.date)} begins.`);
      if (event.type === "incident" && !event.responding) this.warnAboutMissingService(event.incident, event.building);
      if (event.type === "incident-over" && event.incident.stage === "failed" && event.incident.kind === "fire") {
        this.toaster.show(`${definitionOf(event.building.typeId).name} burned down and is being rebuilt. A Fire Station nearby would have saved it.`);
        this.refreshTreeClearance();
      }
      if (event.type === "buildings-grown") {
        this.refreshTreeClearance();
        this.toaster.show(event.buildings.length === 1 ? `A new ${definitionOf(event.buildings[0].typeId).name.toLowerCase()} is going up in your zone.` : `${event.buildings.length} new buildings are going up in your zones.`);
      }
      if (event.type === "building-complete") {
        if (!event.building.grown) this.toaster.show(`${definitionOf(event.building.typeId).name} is finished.`);
        this.refreshTreeClearance();
        this.buildingTools.refreshInspector();
      }
    });
    this.view.resetWorld(world.seed);
    this.view.cameraRig.restore(world.camera);
    this.deselectTools();
    this.roadTools.closeInspector();
    this.buildingTools.closeInspector();
    this.view.roads.rebuildAll(this.simulation.roads, this.simulation.roads.all());
    this.refreshTreeClearance();
    this.dock.setUndoAvailable(false);
    this.dock.closeTray();
    this.closeReport();
    this.renameCard.close();
    this.menu.close();
    this.setPlaying(true);
    this.lastAutosave = performance.now();
    this.refreshHud();
  }

  private captureWorld(): WorldState {
    this.simulation.world.camera = this.view.cameraRig.snapshot();
    return this.simulation.world;
  }

  private async startNewGame(biome: Biome = "grassland"): Promise<void> {
    if (this.simulation.world.cityName) await this.autosave();
    await this.storage.copy("auto", "previous-auto");
    const seed = randomSeed();
    const world = createNewWorld(seed, generateCityName(createRandom(seed)), createCityId(), new Date().toISOString(), biome);
    this.activateWorld(world);
    await this.autosave();
    this.toaster.show(`Welcome to ${world.cityName}. Start by building roads.`);
  }

  private returnFromBackground(): void {
    if (document.visibilityState !== "visible" || this.hiddenSince === null) return;
    const awaySeconds = (Date.now() - this.hiddenSince) / 1000;
    this.hiddenSince = null;
    if (!this.playing) return;
    const awayMinutes = this.simulation.catchUpTimeAway(awaySeconds);
    this.afterTimeAway(awayMinutes);
    if (awayMinutes > 0) this.toaster.show(`${describeTimeAway(awayMinutes)} passed while you were away.`);
  }

  private afterTimeAway(awayMinutes: number): void {
    if (awayMinutes <= 0) return;
    this.lastFrameTime = performance.now();
    this.refreshTreeClearance();
    this.refreshHud();
  }

  private async continueLatest(): Promise<void> {
    const latest = await this.storage.mostRecent(["auto", ...NAMED_SLOT_IDS]);
    if (!latest) return this.startNewGame();
    this.activateWorld(latest.world);
    const awayMinutes = this.simulation.catchUpTimeAway((Date.now() - new Date(latest.savedAtIso).getTime()) / 1000);
    this.afterTimeAway(awayMinutes);
    this.toaster.show(`Welcome back to ${latest.world.cityName}.${awayMinutes > 0 ? ` ${describeTimeAway(awayMinutes)} passed while you were away.` : ""}`);
  }

  private async loadSlot(slotId: SlotId): Promise<void> {
    if (this.simulation.world.cityName) await this.autosave();
    try {
      const save = await this.storage.read(slotId);
      if (!save) return;
      this.activateWorld(save.world);
      this.toaster.show(`${save.world.cityName} loaded.`);
    } catch (error) {
      this.toaster.show(error instanceof Error ? error.message : "That save could not be opened.");
    }
  }

  private async saveToSlot(slotId: SlotId): Promise<void> {
    await this.storage.write(slotId, this.captureWorld());
    await this.storage.write("auto", this.simulation.world);
    this.resume();
    this.toaster.show(`Saved to ${slotLabel(slotId)}.`);
  }

  private async autosave(): Promise<void> {
    if (!this.simulation.world.cityName) return;
    this.lastAutosave = performance.now();
    try {
      await this.storage.write("auto", this.captureWorld());
    } catch {
      this.toaster.show("Autosave failed. Free some storage space.");
    }
  }

  private async openCityMenu(): Promise<void> {
    this.dock.closeTray();
    this.deselectTools();
    this.roadTools.closeInspector();
    this.buildingTools.closeInspector();
    this.setPlaying(false);
    await this.autosave();
    await this.menu.openCityMenu();
  }

  private resume(): void {
    this.menu.close();
    this.setPlaying(true);
    this.refreshHud();
  }

  private async goToMainMenu(): Promise<void> {
    await this.autosave();
    this.setPlaying(false);
    await this.menu.openStart();
  }

  private renameCity(name: string): void {
    this.simulation.world.cityName = sanitiseCityName(name);
    this.refreshHud();
    void this.autosave();
  }

  private cycleSpeed(): void {
    const index = SPEED_CYCLE.indexOf(this.simulation.world.speed);
    this.simulation.setSpeed(SPEED_CYCLE[(index + 1) % SPEED_CYCLE.length]);
    this.refreshHud();
  }

  private chooseTool(tool: ToolDefinition): void {
    if (!tool.unlocked) {
      this.toaster.show(`${tool.name} is not available yet.`);
      return;
    }
    if (isLandTool(tool)) {
      const deselecting = this.landTools.tool?.id === tool.id;
      if (this.roadTools.tool) this.roadTools.deselect();
      if (this.buildingTools.isActive) this.buildingTools.deselect();
      this.roadTools.closeInspector();
      this.buildingTools.closeInspector();
      this.landTools.select(tool);
      if (!deselecting) this.dock.closeTray();
      return;
    }
    if (this.landTools.tool) this.landTools.deselect();
    if (isRoadTool(tool)) {
      const deselecting = this.roadTools.tool?.id === tool.id;
      if (this.buildingTools.isActive) this.buildingTools.deselect();
      this.buildingTools.closeInspector();
      this.roadTools.select(tool);
      if (!deselecting) this.dock.closeTray();
    } else if (isBuildingTool(tool)) {
      const deselecting = this.buildingTools.tool?.id === tool.id;
      if (this.roadTools.tool) this.roadTools.deselect();
      this.roadTools.closeInspector();
      this.buildingTools.select(tool);
      if (!deselecting) this.dock.closeTray();
    }
  }

  private handleMapTap(screenX: number, screenY: number): void {
    if (this.roadTools.tool || this.buildingTools.isActive || this.landTools.tool) return;
    this.closeReport();
    this.clearProblemBuildings();
    if (this.buildingTools.inspectAt(screenX, screenY)) {
      this.roadTools.closeInspector();
      return;
    }
    this.roadTools.inspectAt(screenX, screenY);
  }

  private handleRoadsChanged(changedKeys: Iterable<string>): void {
    this.view.roads.rebuildAround(this.simulation.roads, changedKeys);
    this.refreshTreeClearance();
    this.dock.setUndoAvailable(this.simulation.undoHistory.canUndo);
    this.refreshHud();
    this.lastAutosave = Math.min(this.lastAutosave, performance.now() - AUTOSAVE_INTERVAL_MS + 3000);
  }

  private staticWorldVersion = -1;
  private staticWorldSimulation: Simulation | null = null;

  private refreshStaticWorld(): void {
    const roads = this.simulation.roads;
    if (this.staticWorldVersion !== roads.version || this.staticWorldSimulation !== this.simulation) {
      this.staticWorldVersion = roads.version;
      this.staticWorldSimulation = this.simulation;
      this.view.highway.setConnections(findHighwayConnections(roads.all()));
    }
    const name = this.simulation.world.cityName;
    this.view.highway.setCityName(name);
    this.view.cityGate.update(this.cityGateTile(), name);
  }

  private cityGateTileCache: { version: number; simulation: Simulation | null; tile: RoadTile | null } = { version: -1, simulation: null, tile: null };

  private cityGateTile(): RoadTile | null {
    const roads = this.simulation.roads;
    const cache = this.cityGateTileCache;
    if (cache.version !== roads.version || cache.simulation !== this.simulation) {
      let found: RoadTile | null = null;
      for (const tile of roads.all()) if (tile.cityGate) found = tile;
      this.cityGateTileCache = { version: roads.version, simulation: this.simulation, tile: found };
    }
    return this.cityGateTileCache.tile;
  }

  private refreshTreeClearance(): void {
    const roads = this.simulation.roads;
    const rails = this.simulation.rails;
    const gate = this.cityGateTile();
    const pillars = gate ? cityGatePillars(gate) : [];
    const insideHighway = (z: number, margin: number) => z > HIGHWAY_NORTH_EDGE_Z - margin && z < HIGHWAY_SOUTH_EDGE_Z + margin;
    const lots = [...this.simulation.buildings.all()].map((building) => lotRectangle(building));
    this.view.trees.setHiddenTreeFilter((tree) => {
      const margin = 1.2 * tree.scale;
      if (lots.some((lot) => tree.x > lot.minX - margin && tree.x < lot.maxX + margin && tree.z > lot.minZ - margin && tree.z < lot.maxZ + margin)) return true;
      if (insideHighway(tree.z, margin)) return true;
      if (pillars.some((pillar) => Math.hypot(pillar.x - tree.x, pillar.z - tree.z) < 3 + margin)) return true;
      for (const cornerX of [tree.x - margin, tree.x + margin]) {
        for (const cornerZ of [tree.z - margin, tree.z + margin]) {
          if (rails.get(Math.floor(cornerX / METRES_PER_TILE), Math.floor(cornerZ / METRES_PER_TILE))) return true;
        }
      }
      return roads.size > 0 && pointInsideRoad(roads, tree.x, tree.z, margin);
    });
  }

  private handleMapHold(screenX: number, screenY: number): void {
    if (this.roadTools.tool || this.buildingTools.isActive || this.landTools.tool) return;
    this.closeReport();
    this.roadTools.closeInspector();
    this.buildingTools.holdAt(screenX, screenY);
  }

  private handleLandChanged(): void {
    this.refreshTreeClearance();
    this.dock.setUndoAvailable(this.simulation.undoHistory.canUndo);
    this.lastAutosave = Math.min(this.lastAutosave, performance.now() - AUTOSAVE_INTERVAL_MS + 3000);
  }

  private deselectTools(): void {
    if (this.landTools.tool) this.landTools.deselect();
    if (this.roadTools.tool) this.roadTools.deselect();
    if (this.buildingTools.isActive) this.buildingTools.deselect();
  }

  private handleBuildingsChanged(): void {
    this.refreshTreeClearance();
    this.dock.setUndoAvailable(this.simulation.undoHistory.canUndo);
    this.refreshHud();
    this.lastAutosave = Math.min(this.lastAutosave, performance.now() - AUTOSAVE_INTERVAL_MS + 3000);
  }

  private undo(): void {
    this.deselectTools();
    const result = this.simulation.undo();
    if (!result) {
      this.toaster.show("Nothing to undo.");
      return;
    }
    this.handleRoadsChanged(result.changedKeys);
    this.roadTools.refreshAfterExternalChange();
    if (result.buildingsChanged) this.handleBuildingsChanged();
    if (result.landChanged) this.handleLandChanged();
    this.buildingTools.refreshInspector();
    this.toaster.show(`Undone: ${result.label}.`);
  }

  private mapBounds(): { top: number; bottom: number; left: number; right: number } {
    const hud = this.overlay.querySelector(".hud")?.getBoundingClientRect();
    const dock = this.overlay.querySelector(".dock")?.getBoundingClientRect();
    return { top: hud ? hud.bottom : 0, bottom: dock ? dock.top : window.innerHeight, left: 0, right: window.innerWidth };
  }
}
