import { formatClock, formatMonthYear, formatShortDate } from "./sim/calendar";
import { generateCityName, sanitiseCityName } from "./sim/cityNames";
import { createRandom, randomSeed } from "./sim/random";
import { Simulation } from "./sim/simulation";
import { createNewWorld, type GameSpeed, type WorldState } from "./sim/worldState";
import type { ToolDefinition } from "./sim/catalog";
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
    this.hud = new Hud(overlay, {
      onOpenMenu: () => void this.openCityMenu(),
      onRenameCity: () => this.renameCard.open(this.simulation.world.cityName, (name) => this.renameCity(name)),
      onCycleSpeed: () => this.cycleSpeed(),
    });
    this.dock = new Dock(overlay, {
      onToolChosen: (tool) => this.chooseTool(tool),
      onUndo: () => this.toaster.show("Nothing to undo."),
      onRotate: () => this.view.cameraRig.rotateQuarterTurn(1),
      onCategoryOpened: () => this.closeReport(),
    });
    this.reportButton = createElement("button", "report-button", icon("report"));
    this.reportButton.setAttribute("aria-label", "City report");
    this.reportButton.dataset.testid = "report-button";
    onPress(this.reportButton, () => this.toggleReport());
    overlay.appendChild(this.reportButton);
    this.cityReport = new CityReport(overlay, () => this.closeReport());
    this.renameCard = new RenameCard(overlay);
    this.toaster = new Toaster(overlay);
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
    this.gestures = new MapGestures(canvas, this.view.cameraRig, {});
    this.gestures.setEnabled(false);
    window.addEventListener("resize", () => this.view.resize());
    window.visualViewport?.addEventListener("resize", () => this.view.resize());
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

  private frame = (now: number): void => {
    const deltaSeconds = Math.min(0.1, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;
    if (this.playing) {
      this.simulation.advance(deltaSeconds);
      if (now - this.lastHudRefresh > HUD_REFRESH_INTERVAL_MS) {
        this.lastHudRefresh = now;
        this.refreshHud();
      }
      if (now - this.lastAutosave > AUTOSAVE_INTERVAL_MS) void this.autosave();
    } else if (this.menu.isOpen && !this.simulation.world.cityName) {
      this.view.cameraRig.target.x += MENU_BACKDROP_DRIFT_METRES_PER_SECOND * deltaSeconds;
    }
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
    }
  }
}
