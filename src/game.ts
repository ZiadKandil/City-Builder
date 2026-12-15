import { formatClock, formatMonthYear, formatShortDate } from "./sim/calendar";
import { generateCityName, sanitiseCityName } from "./sim/cityNames";
import { createRandom, randomSeed } from "./sim/random";
import { Simulation } from "./sim/simulation";
import { createNewWorld, type GameSpeed, type WorldState } from "./sim/worldState";
import { findTool, type ToolDefinition } from "./sim/catalog";
import { connectedRoadTiles, planPath, proposeRoad, proposeTrafficControl, proposeUpgrade, type RoadBuildSpec } from "./sim/roads/roadEditing";
import { Vector3 } from "three";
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
import { groundGridOpacity } from "./render/ground";
import { pointInsideRoad } from "./sim/roads/roadFootprint";
import { findHighwayConnections, HIGHWAY_NORTH_EDGE_Z, HIGHWAY_SOUTH_EDGE_Z } from "./sim/highway/highwayLayout";
import { cityGatePillars } from "./sim/roads/cityGateLayout";
import type { RoadTile } from "./sim/roads/roadTypes";

const AUTOSAVE_INTERVAL_MS = 45_000;
const HUD_REFRESH_INTERVAL_MS = 250;
const SPEED_CYCLE: GameSpeed[] = [1, 2, 4, 0];
const MENU_BACKDROP_DRIFT_METRES_PER_SECOND = 6;

function createCityId(): string {
  return `city-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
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
  private readonly overlay: HTMLElement;
  private readonly gestures: MapGestures;
  private lastFrameTime = performance.now();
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
    });
    this.dock = new Dock(overlay, {
      onToolChosen: (tool) => this.chooseTool(tool),
      onUndo: () => this.undo(),
      onRotate: () => this.view.cameraRig.rotateQuarterTurn(1),
      onCategoryOpened: () => {
        this.closeReport();
        this.roadTools.closeInspector();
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
    const activeToolBar = new ActiveToolBar(overlay, () => this.roadTools.deselect());
    this.toaster = new Toaster(overlay);
    this.roadTools = new RoadTools({
      simulation: () => this.simulation,
      cameraRig: this.view.cameraRig,
      roadRenderer: this.view.roads,
      placementCard,
      roadCard,
      activeToolBar,
      toaster: this.toaster,
      mapBounds: () => this.mapBounds(),
      onRoadsChanged: (keys) => this.handleRoadsChanged(keys),
      onToolChanged: (tool) => {
        this.gestures.setToolMode(tool !== null);
        groundGridOpacity.value = tool ? 1 : 0;
        this.dock.markSelectedTool(tool?.id ?? null);
      },
    });
    this.menu = new MenuScreen(root, {
      onContinue: () => void this.continueLatest(),
      onNewGame: () => void this.startNewGame(),
      onLoad: (slotId) => void this.loadSlot(slotId),
      onSave: (slotId) => void this.saveToSlot(slotId),
      onResume: () => this.resume(),
      onMainMenu: () => void this.goToMainMenu(),
      listSaves: (slotIds) => this.storage.list(slotIds),
      mostRecentSave: () => this.storage.mostRecent(["auto", ...NAMED_SLOT_IDS]),
    });
    this.gestures = new MapGestures(canvas, this.view.cameraRig, {
      onTap: (x, y) => this.handleMapTap(x, y),
      onToolDragStart: (x, y) => this.roadTools.dragStartAt(x, y),
      onToolDragMove: (x, y) => this.roadTools.dragMoveTo(x, y),
      onToolDragEnd: (x, y) => this.roadTools.dragEndAt(x, y),
      onToolDragCancel: () => this.roadTools.dragCancel(),
    });
    this.gestures.setEnabled(false);
    window.addEventListener("resize", () => this.view.resize());
    window.visualViewport?.addEventListener("resize", () => this.view.resize());
    new ResizeObserver(() => this.view.resize()).observe(this.view.canvas);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") void this.autosave();
    });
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

  debugBuildRoad(toolId: string, from: [number, number], to: [number, number]): { valid: boolean; reason: string | null } {
    const tool = findTool(toolId);
    if (!tool) return { valid: false, reason: "unknown tool" };
    const path = planPath({ x: from[0], z: from[1] }, { x: to[0], z: to[1] });
    const roads = this.simulation.roads;
    const specs: Record<string, RoadBuildSpec> = {
      "small-street": { kind: "small-street", parking: false, costPerTileUsd: tool.costUsd },
      street: { kind: "street", parking: false, costPerTileUsd: tool.costUsd },
      "street-parking": { kind: "street", parking: true, costPerTileUsd: tool.costUsd },
      avenue: { kind: "avenue", parking: false, costPerTileUsd: tool.costUsd },
    };
    const proposal = specs[toolId] ? proposeRoad(roads, path, specs[toolId]) : proposeUpgrade(roads, path, toolId === "add-pavement" ? "pavement" : toolId === "add-parking-lanes" ? "parking" : "widen");
    if (proposal.valid) {
      this.simulation.applyRoadChanges(proposal.changes, proposal.title);
      this.handleRoadsChanged(proposal.changes.keys());
    }
    return { valid: proposal.valid, reason: proposal.reason };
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
      vehicles: traffic.vehicles.vehicles.map((vehicle) => ({ id: vehicle.id, kind: vehicle.kind, state: vehicle.state, x: vehicle.x, z: vehicle.z, speed: vehicle.speed, braking: vehicle.braking, indicator: vehicle.indicator })),
      pedestrians: traffic.pedestrians.pedestrians.map((pedestrian) => ({ id: pedestrian.id, state: pedestrian.state, x: pedestrian.x, z: pedestrian.z })),
    };
  }

  debugHighway() {
    const traffic = this.simulation.traffic;
    return {
      arrivals: traffic.arrivalsFromHighway,
      departures: traffic.departuresToHighway,
      vehicles: traffic.highway.vehicles.map((vehicle) => ({ id: vehicle.id, kind: vehicle.kind, lane: vehicle.lane, x: vehicle.x, z: vehicle.z, speed: vehicle.speed })),
    };
  }

  debugSetTrafficControl(tileX: number, tileZ: number, control: "traffic-light" | "crosswalk"): { valid: boolean; reason: string | null } {
    const proposal = proposeTrafficControl(this.simulation.roads, { x: tileX, z: tileZ }, control);
    if (proposal.valid) {
      this.simulation.applyRoadChanges(proposal.changes, proposal.title);
      this.handleRoadsChanged(proposal.changes.keys());
    }
    return { valid: proposal.valid, reason: proposal.reason };
  }

  debugTileToScreen(tileX: number, tileZ: number): { x: number; y: number } {
    const point = new Vector3((tileX + 0.5) * 16, 0, (tileZ + 0.5) * 16).project(this.view.cameraRig.camera);
    const rect = this.view.canvas.getBoundingClientRect();
    return { x: rect.left + ((point.x + 1) / 2) * rect.width, y: rect.top + ((1 - point.y) / 2) * rect.height };
  }

  debugLookAt(x: number, z: number, viewHeightMetres: number, rotationQuarterTurns = this.view.cameraRig.rotationQuarterTurns): void {
    this.view.cameraRig.restore({ targetX: x, targetZ: z, viewHeightMetres, rotationQuarterTurns });
  }

  private frame = (now: number): void => {
    const deltaSeconds = Math.min(0.1, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;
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
    const visible = this.view.cameraRig.visibleGroundBounds(20);
    this.refreshStaticWorld();
    this.view.highway.update(visible.minX, visible.maxX, visible.minZ, visible.maxZ);
    this.view.traffic.update(this.simulation.traffic, this.simulation.stepFraction, now / 1000, visible);
    this.view.render(deltaSeconds);
    this.framesRendered++;
    requestAnimationFrame(this.frame);
  };

  private refreshHud(): void {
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
    });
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
    this.simulation.onEvent((event) => {
      if (event.type === "new-month") this.toaster.show(`${formatMonthYear(event.date)} begins.`);
    });
    this.view.resetWorld(world.seed);
    this.view.cameraRig.restore(world.camera);
    this.roadTools.deselect();
    this.roadTools.closeInspector();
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

  private async startNewGame(): Promise<void> {
    if (this.simulation.world.cityName) await this.autosave();
    await this.storage.copy("auto", "previous-auto");
    const seed = randomSeed();
    const world = createNewWorld(seed, generateCityName(createRandom(seed)), createCityId(), new Date().toISOString());
    this.activateWorld(world);
    await this.autosave();
    this.toaster.show(`Welcome to ${world.cityName}. Start by building roads.`);
  }

  private async continueLatest(): Promise<void> {
    const latest = await this.storage.mostRecent(["auto", ...NAMED_SLOT_IDS]);
    if (!latest) return this.startNewGame();
    this.activateWorld(latest.world);
    this.toaster.show(`Welcome back to ${latest.world.cityName}.`);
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
    this.roadTools.deselect();
    this.roadTools.closeInspector();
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
    if (isRoadTool(tool)) {
      const deselecting = this.roadTools.tool?.id === tool.id;
      this.roadTools.select(tool);
      if (!deselecting) this.dock.closeTray();
    }
  }

  private handleMapTap(screenX: number, screenY: number): void {
    if (this.roadTools.tool) return;
    this.closeReport();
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
    const gate = this.cityGateTile();
    const pillars = gate ? cityGatePillars(gate) : [];
    const insideHighway = (z: number, margin: number) => z > HIGHWAY_NORTH_EDGE_Z - margin && z < HIGHWAY_SOUTH_EDGE_Z + margin;
    this.view.trees.setHiddenTreeFilter((tree) => {
      const margin = 1.2 * tree.scale;
      if (insideHighway(tree.z, margin)) return true;
      if (pillars.some((pillar) => Math.hypot(pillar.x - tree.x, pillar.z - tree.z) < 3 + margin)) return true;
      return roads.size > 0 && pointInsideRoad(roads, tree.x, tree.z, margin);
    });
  }

  private undo(): void {
    if (this.roadTools.tool) this.roadTools.deselect();
    const result = this.simulation.undo();
    if (!result) {
      this.toaster.show("Nothing to undo.");
      return;
    }
    this.handleRoadsChanged(result.changedKeys);
    this.roadTools.refreshAfterExternalChange();
    this.toaster.show(`Undone: ${result.label}.`);
  }

  private mapBounds(): { top: number; bottom: number; left: number; right: number } {
    const hud = this.overlay.querySelector(".hud")?.getBoundingClientRect();
    const dock = this.overlay.querySelector(".dock")?.getBoundingClientRect();
    return { top: hud ? hud.bottom : 0, bottom: dock ? dock.top : window.innerHeight, left: 0, right: window.innerWidth };
  }
}
