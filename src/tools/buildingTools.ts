import { describePeople, formatUsd, type ToolDefinition } from "../sim/catalog";
import { proposeBuilding, type BuildingProposal } from "../sim/buildings/buildingPlacement";
import { anchorOf, constructionProgress, definitionOf, rotateClockwise, specOf, type Building } from "../sim/buildings/buildingTypes";
import { capacitySummary, residentsOf, staffedShare, type CapacitySummary } from "../sim/buildings/serviceCoverage";
import { METRES_PER_TILE } from "../sim/units";
import type { Direction } from "../sim/roads/roadTypes";
import type { TileCoordinate } from "../sim/roads/roadEditing";
import type { Simulation } from "../sim/simulation";
import { localLivingFactor, parkingReachOf, type BuildingLife, type LifeBlocker } from "../sim/life/cityLife";
import { isParkingBuilding, stallCount } from "../sim/buildings/parkingStalls";
import { transitModeOf, transitReachMetres } from "../sim/transit/transitNetwork";
import type { CameraRig } from "../render/cameraRig";
import type { BuildingRenderer } from "../render/buildings/buildingRenderer";
import type { RoadRenderer } from "../render/roads/roadRenderer";
import type { PlacementCard } from "../ui/placementCard";
import type { RoadCard } from "../ui/roadCard";
import type { ActiveToolBar } from "../ui/activeToolBar";
import type { Toaster } from "../ui/toaster";

function parkingLine(simulation: Simulation, building: Building, progress: number): string {
  const total = stallCount(building.typeId);
  if (progress < 1) return `${total} parking spaces when finished`;
  const use = simulation.traffic.parkingLotUse(building.id);
  if (use.stalls === 0) return "Cars cannot get in: put the entrance beside a road";
  return `${use.used} of ${use.stalls} spaces in use · serves buildings within ${parkingReachOf(building.typeId)} m (${parkingReachOf(building.typeId) / 16} tiles)`;
}

function surroundingsLine(life: BuildingLife, typeId: string): string | null {
  if (life.role === "work") return specOf(typeId).influence !== null ? null : "Staff commute here from anywhere in the city";
  if (life.role !== "home") return null;
  const factor = localLivingFactor(life.nearbyNuisance, life.nearbyGreenery);
  if (factor < 0.9) return `Next to industry: ${Math.round((1 - factor) * 100)}% fewer people want to live here`;
  if (factor > 1.02) return `Green space nearby: ${Math.round((factor - 1) * 100)}% more people want to live here`;
  return null;
}

const BLOCKER_WARNINGS: Record<LifeBlocker, string | null> = {
  construction: null,
  "no-road": "No road at the front door. Build a road along its front.",
  "no-jobs": "Waiting for jobs: nobody moves in until there are shops, offices or factories.",
  "jobs-full": "Full for now: the city already has a worker for every job it can fill. Build more workplaces, or parking beside existing ones so they can hire their whole staff.",
  "no-workers": "Short of workers: build more homes nearby.",
  "no-parking": "No parking nearby: people can't drive here. Add Street + Parking within 6 tiles, or a parking lot (12 tiles) or garage (18 tiles).",
  "no-homes": "No workers yet: nobody lives in the city.",
  "no-water": "No water: build a water tower, pumping station or treatment plant.",
  "no-power": "No power: build wind turbines, a solar farm or a gas power plant.",
};

export interface BuildingToolContext {
  simulation: () => Simulation;
  cameraRig: CameraRig;
  buildingRenderer: BuildingRenderer;
  roadRenderer: RoadRenderer;
  placementCard: PlacementCard;
  buildingCard: RoadCard;
  activeToolBar: ActiveToolBar;
  toaster: Toaster;
  onBuildingsChanged: () => void;
  onToolChanged: (tool: ToolDefinition | null) => void;
}

const SERVICE_NAMES: Record<string, string> = {
  police: "Police",
  fire: "Fire service",
  health: "Health care",
  education: "Schooling",
  parks: "Green space",
  civic: "Civic life",
  entertainment: "Entertainment",
  banking: "Banking",
};

function capacityLines(summary: CapacitySummary | null): string[] {
  if (!summary) return [];
  const own = `Handles ${summary.handlesResidents.toLocaleString("en-US")} residents (${summary.fullyStaffedResidents.toLocaleString("en-US")} fully staffed)`;
  const city = summary.capacityPercent === null ? `${SERVICE_NAMES[summary.kind]}: nobody lives here yet` : `${SERVICE_NAMES[summary.kind]}: ${summary.cityHandlesResidents.toLocaleString("en-US")} of ${summary.cityResidents.toLocaleString("en-US")} residents handled (${summary.capacityPercent}%)`;
  return [own, city];
}

function utilityLine(building: Building, staffed: boolean): string | null {
  const definition = definitionOf(building.typeId);
  const share = staffed ? staffedShare(building) : 1;
  if (definition.waterSupplyCubicMetresPerDay) return `Supplies ${Math.round(definition.waterSupplyCubicMetresPerDay * share).toLocaleString("en-US")} m³ of water a day`;
  if (definition.powerSupplyMegawatts) return `Generates ${(Math.round(definition.powerSupplyMegawatts * share * 10) / 10).toLocaleString("en-US")} MW of power`;
  return null;
}

export class BuildingTools {
  private activeTool: ToolDefinition | null = null;
  private moving: Building | null = null;
  private anchor: TileCoordinate | null = null;
  private facing: Direction | null = null;
  private proposal: BuildingProposal | null = null;
  private dragging = false;
  private inspected: Building | null = null;
  private hintShown = new Set<string>();

  constructor(private readonly context: BuildingToolContext) {}

  get tool(): ToolDefinition | null {
    return this.activeTool;
  }

  get isActive(): boolean {
    return this.activeTool !== null || this.moving !== null;
  }

  get hiddenBuildingId(): number | null {
    return this.moving?.id ?? null;
  }

  get inspectedBuilding(): Building | null {
    return this.inspected;
  }

  select(tool: ToolDefinition): void {
    if (this.activeTool?.id === tool.id) {
      this.deselect();
      return;
    }
    this.closeInspector();
    this.endMove();
    this.clearPreview();
    this.activeTool = tool;
    this.context.activeToolBar.show(tool.name);
    this.context.onToolChanged(tool);
    if (!this.hintShown.has("place")) {
      this.hintShown.add("place");
      this.context.toaster.show("Tap where you want it. Drag to move it, ⟳ to turn it.");
    }
  }

  deselect(): void {
    this.clearPreview();
    this.endMove();
    this.activeTool = null;
    this.context.activeToolBar.hide();
    this.context.onToolChanged(null);
  }

  private tileAt(screenX: number, screenY: number): TileCoordinate | null {
    const ground = this.context.cameraRig.screenToGround(screenX, screenY);
    if (!ground) return null;
    return { x: Math.floor(ground.x / METRES_PER_TILE), z: Math.floor(ground.z / METRES_PER_TILE) };
  }

  buildingAt(screenX: number, screenY: number): Building | undefined {
    const tile = this.tileAt(screenX, screenY);
    return tile ? this.context.simulation().buildings.atTile(tile.x, tile.z) : undefined;
  }

  private typeId(): string | null {
    return this.moving?.typeId ?? this.activeTool?.id ?? null;
  }

  dragStartAt(screenX: number, screenY: number): void {
    if (!this.isActive) return;
    this.dragging = true;
    this.context.placementCard.hide();
    this.moveAnchorTo(screenX, screenY);
  }

  dragMoveTo(screenX: number, screenY: number): void {
    if (this.dragging) this.moveAnchorTo(screenX, screenY);
  }

  dragEndAt(screenX: number, screenY: number): void {
    if (!this.dragging) return;
    this.dragging = false;
    this.moveAnchorTo(screenX, screenY);
    this.showPlacementCard();
  }

  dragCancel(): void {
    this.dragging = false;
  }

  private moveAnchorTo(screenX: number, screenY: number): void {
    const tile = this.tileAt(screenX, screenY);
    if (!tile) return;
    if (this.anchor && this.anchor.x === tile.x && this.anchor.z === tile.z && this.proposal) return;
    this.anchor = tile;
    this.refreshProposal();
  }

  private refreshProposal(): void {
    const typeId = this.typeId();
    if (!typeId || !this.anchor) return;
    const simulation = this.context.simulation();
    this.proposal = proposeBuilding(simulation, {
      typeId,
      anchor: this.anchor,
      facing: this.facing,
      existing: this.moving,
      newId: simulation.allocateBuildingId(),
      elapsedMinutes: simulation.world.elapsedGameMinutes,
      variant: Math.floor(simulation.world.elapsedGameMinutes) + simulation.allocateBuildingId() * 7,
    });
    const proposal = this.proposal;
    this.context.buildingRenderer.showGhost(proposal.building, proposal.valid);
    this.context.buildingRenderer.showBlockers(proposal.blockingBuildings);
    this.context.roadRenderer.showHighlights(simulation.roads, proposal.blockingRoads, []);
  }

  private showPlacementCard(): void {
    const proposal = this.proposal;
    const typeId = this.typeId();
    if (!proposal || !typeId) return;
    const definition = definitionOf(typeId);
    const simulation = this.context.simulation();
    const summary = capacitySummary(proposal.building, simulation.buildings.all(), simulation.world.elapsedGameMinutes, simulation.world.statistics.population);
    const people = describePeople(definition).join(" · ");
    const isMove = this.moving !== null;
    this.context.placementCard.show(
      {
        title: isMove ? `Move ${definition.name}` : definition.name,
        costLine: isMove ? "Free · keeps its progress" : `${formatUsd(definition.costUsd)} · upkeep ${formatUsd(definition.upkeepMonthlyUsd)}/mo`,
        detailLines: proposal.valid ? [people, transitPlacementLine(typeId) ?? capacityLines(summary)[1] ?? ""].filter(Boolean) : [],
        warning: proposal.warning,
        problem: proposal.valid ? null : proposal.reason,
        confirmLabel: isMove ? "Move here" : "Build",
        canConfirm: proposal.valid,
      },
      () => this.confirm(),
      () => this.cancel(),
      () => this.rotatePreview(),
    );
  }

  private rotatePreview(): void {
    if (!this.proposal) return;
    this.facing = rotateClockwise(this.proposal.building.facing);
    this.refreshProposal();
    this.showPlacementCard();
  }

  private confirm(): void {
    const proposal = this.proposal;
    if (!proposal || !proposal.valid) return;
    const simulation = this.context.simulation();
    const definition = definitionOf(proposal.building.typeId);
    const isMove = this.moving !== null;
    simulation.applyBuildingChanges(new Map([[proposal.building.id, proposal.building]]), isMove ? `Move ${definition.name}` : definition.name);
    this.context.toaster.show(isMove ? `${definition.name} moved.` : `${definition.name}: construction started for ${formatUsd(definition.costUsd)}.`);
    const placed = proposal.building;
    this.deselect();
    this.context.onBuildingsChanged();
    if (isMove) this.inspect(simulation.buildings.get(placed.id) ?? null);
  }

  private cancel(): void {
    if (this.moving) {
      const moved = this.moving;
      this.deselect();
      this.inspect(this.context.simulation().buildings.get(moved.id) ?? null);
      return;
    }
    this.clearPreview();
  }

  private clearPreview(): void {
    this.anchor = null;
    this.facing = null;
    this.proposal = null;
    this.dragging = false;
    this.context.placementCard.hide();
    this.context.buildingRenderer.showGhost(null, true);
    this.context.buildingRenderer.showBlockers([]);
    this.context.roadRenderer.showHighlights(this.context.simulation().roads, [], []);
  }

  private endMove(): void {
    this.moving = null;
  }

  startMove(building: Building, followPointer: boolean): void {
    this.closeInspector();
    this.clearPreview();
    this.activeTool = null;
    this.moving = building;
    this.facing = building.facing;
    this.anchor = anchorOf(building);
    this.dragging = followPointer;
    this.context.activeToolBar.show(`Move ${definitionOf(building.typeId).name}`);
    this.context.onToolChanged(definitionOf(building.typeId));
    this.refreshProposal();
    if (!followPointer) this.showPlacementCard();
  }

  holdAt(screenX: number, screenY: number): boolean {
    const building = this.buildingAt(screenX, screenY);
    if (!building) return false;
    this.startMove(building, true);
    return true;
  }

  inspectAt(screenX: number, screenY: number): boolean {
    const building = this.buildingAt(screenX, screenY);
    if (!building) {
      this.closeInspector();
      return false;
    }
    this.inspect(building);
    return true;
  }

  private inspect(building: Building | null): void {
    this.inspected = building;
    if (!building) {
      this.closeInspector();
      return;
    }
    this.showInspector();
  }

  closeInspector(): void {
    if (!this.inspected) return;
    this.inspected = null;
    this.context.buildingCard.hide();
    this.context.buildingRenderer.showSelection(null);
    this.context.buildingRenderer.showBlockers([]);
  }

  refreshInspector(): void {
    if (!this.inspected) return;
    const fresh = this.context.simulation().buildings.get(this.inspected.id);
    if (!fresh) this.closeInspector();
    else {
      this.inspected = fresh;
      this.showInspector();
    }
  }

  private showInspector(): void {
    const building = this.inspected;
    if (!building) return;
    const simulation = this.context.simulation();
    const definition = definitionOf(building.typeId);
    const elapsed = simulation.world.elapsedGameMinutes;
    const progress = constructionProgress(building, elapsed);
    const summary = capacitySummary(building, simulation.buildings.all(), elapsed, simulation.world.statistics.population);
    const status = progress < 1 ? `Under construction · ${Math.floor(progress * 100)}%` : "Open";
    const lines: string[] = [];
    const residents = residentsOf(building);
    const life = simulation.life.byBuilding.get(building.id);
    const occupants = life?.occupants ?? 0;
    if (residents > 0) lines.push(progress < 1 ? `Homes for ${residents} people when finished` : `${occupants} of ${residents} residents${occupants < (life?.target ?? 0) ? " · moving in" : occupants >= residents ? " · full" : ""}`);
    else if (isParkingBuilding(building.typeId)) lines.push(parkingLine(simulation, building, progress));
    else if (definition.jobs) lines.push(progress < 1 ? `${definition.jobs} jobs when finished` : `${occupants} of ${definition.jobs} jobs filled${definition.visitors ? ` · ${definition.visitors} visitors/day` : ""}`);
    const transitInfo = transitLine(simulation, building, progress >= 1);
    if (transitInfo) lines.push(transitInfo);
    const surroundings = life ? surroundingsLine(life, building.typeId) : null;
    if (surroundings) lines.push(surroundings);
    if (life && progress >= 1 && life.parkingDemand > 0) lines.push(life.nearbyBayIds.length === 0 ? "No parking nearby" : `Parking: ${life.nearbyBayIds.length} bays within a short walk`);
    lines.push(...capacityLines(summary));
    const utility = utilityLine(building, progress >= 1);
    if (utility) lines.push(utility);
    lines.push(`Upkeep ${formatUsd(definition.upkeepMonthlyUsd)}/mo`);
    this.context.buildingRenderer.showSelection(building);
    this.context.buildingCard.show(
      {
        title: `${definition.name} · ${status}`,
        lines: lines.slice(0, 3),
        warning: life?.blocker ? BLOCKER_WARNINGS[life.blocker] : null,
        actions: [
          { id: "move", label: "Move", detail: "Free", enabled: true },
          { id: "rotate", label: "⟳ Rotate", detail: "Free", enabled: true },
          { id: "remove", label: "Remove", detail: "Free", enabled: true },
        ],
      },
      (actionId) => this.applyInspectorAction(actionId, building),
      () => this.closeInspector(),
    );
  }

  private applyInspectorAction(actionId: string, building: Building): void {
    const simulation = this.context.simulation();
    const definition = definitionOf(building.typeId);
    if (actionId === "move") {
      this.startMove(building, false);
      return;
    }
    if (actionId === "remove") {
      simulation.applyBuildingChanges(new Map([[building.id, null]]), `Remove ${definition.name}`);
      this.closeInspector();
      this.context.onBuildingsChanged();
      this.context.toaster.show(`${definition.name} removed. Undo brings it back.`);
      return;
    }
    let facing = building.facing;
    for (let turn = 0; turn < 3; turn++) {
      facing = rotateClockwise(facing);
      const proposal = proposeBuilding(simulation, { typeId: building.typeId, anchor: anchorOf(building), facing, existing: building, newId: building.id, elapsedMinutes: simulation.world.elapsedGameMinutes, variant: building.variant });
      if (proposal.valid) {
        simulation.applyBuildingChanges(new Map([[building.id, proposal.building]]), `Rotate ${definition.name}`);
        this.context.onBuildingsChanged();
        this.inspect(simulation.buildings.get(building.id) ?? null);
        return;
      }
      if (turn === 0 && proposal.blockingBuildings.length + proposal.blockingRoads.length > 0) {
        this.context.buildingRenderer.showBlockers(proposal.blockingBuildings);
        this.context.roadRenderer.showHighlights(simulation.roads, proposal.blockingRoads, []);
      }
    }
    this.context.toaster.show("It can't turn here: something is in the way.");
  }
}

function transitPlacementLine(typeId: string): string | null {
  const mode = transitModeOf(typeId);
  if (mode === "bus") return `Buses run to homes and jobs within ${Math.round(transitReachMetres(typeId))} m`;
  if (mode === "metro") return `Serves ${Math.round(transitReachMetres(typeId))} m around it · needs 2+ stations`;
  if (mode === "rail") return `Place it beside a railway · serves ${Math.round(transitReachMetres(typeId))} m · needs 2+ stations on the line`;
  return null;
}

function transitLine(simulation: Simulation, building: Building, open: boolean): string | null {
  const mode = transitModeOf(building.typeId);
  if (!mode) return null;
  if (!open) return mode === "bus" ? "Buses start when it opens" : "Trains start when it opens";
  const life = simulation.life;
  const riders = (count: number) => `${count.toLocaleString("en-US")} commuters ride`;
  if (mode === "bus") {
    const buses = simulation.traffic.vehicles.buses().length;
    const stops = simulation.traffic.vehicles.busStops.length;
    if (stops < 2) return "No bus route yet: buses need streets with pavements near homes and jobs";
    return `${buses} bus${buses === 1 ? "" : "es"} · ${stops} stops · ${riders(life.commute.busRiders)}`;
  }
  if (mode === "rail") {
    const line = simulation.railLines.find((candidate) => candidate.stations.some((station) => station.buildingId === building.id));
    if (!line) return "Not beside a railway: build track along its long side";
    if (!line.running) return line.problem ?? "Trains are not running yet";
    const trains = simulation.traffic.trains.trainsOnLine(line.id);
    return `${line.stations.length} stations on the line · ${trains} train${trains === 1 ? "" : "s"} · ${riders(life.commute.railRiders)}`;
  }
  const stations = life.transit.metroStations.length;
  if (!life.transit.metroRunning) return "Build a second Metro Station to open the line";
  return `Line links ${stations} stations · ${riders(life.commute.metroRiders)}`;
}
