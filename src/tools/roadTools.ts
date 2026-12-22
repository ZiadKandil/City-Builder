import { isHighwayRow } from "../sim/highway/highwayLayout";
import { isStructureTile, kindOfLevel, structureLevelOf, structureMembers, STRUCTURE_NAMES, topmostTileAt } from "../sim/roads/structures";
import { findTool, formatSignedUsd, formatUsd, type ToolDefinition } from "../sim/catalog";
import { parkingBaysChange, planPath, proposeCityGate, proposeCityGateRemoval, proposeDemolish, proposeRoad, proposeSlipRoads, proposeTrafficControl, proposeTrafficControlRemoval, proposeStructure, proposeStructureOverRoad, pathFollowsRoad, proposeStructureRemoval, hasTrafficControl, TRAFFIC_CONTROLS, proposeUpgrade, connectedRoadTiles, continuesStraightFrom, oneWayStateOf, proposeOneWay, proposeOneWayAt, proposeBranchLane, planBranchLanePath, extensionSpec, UPGRADE_COST_PER_TILE_USD, type RoadBuildSpec, type RoadProposal, type TileCoordinate, type TrafficControl } from "../sim/roads/roadEditing";
import { OverlayRoadView } from "../sim/roads/roadNetwork";
import { parkingBaysOf } from "../sim/roads/roadLayout";
import { armDirections, describeLanes, isFootpath, tileCentre, ROAD_KIND_LABELS, roadKey, tileKey, type RoadKind, type RoadTile } from "../sim/roads/roadTypes";
import { METRES_PER_TILE } from "../sim/units";
import { isHighwayConnection } from "../sim/highway/highwayLayout";

import type { Simulation } from "../sim/simulation";
import type { CameraRig } from "../render/cameraRig";
import type { RoadRenderer } from "../render/roads/roadRenderer";
import type { PlacementCard } from "../ui/placementCard";
import type { RoadCard } from "../ui/roadCard";
import type { ActiveToolBar } from "../ui/activeToolBar";
import type { Toaster } from "../ui/toaster";
import type { RailRenderer } from "../render/rail/railRenderer";
import { connectedRailTiles, proposeRail, proposeRailRemoval, type RailProposal } from "../sim/rail/railEditing";
import { parseRoadKey } from "../sim/roads/roadTypes";

const ROAD_TOOL_SPECS: Record<string, { kind: RoadKind; parking: boolean }> = {
  footpath: { kind: "footpath", parking: false },
  "small-street": { kind: "small-street", parking: false },
  street: { kind: "street", parking: false },
  "street-parking": { kind: "street", parking: true },
  avenue: { kind: "avenue", parking: false },
};

const UNDERPASS_TOOLS: Record<string, "tunnel" | "bridge"> = { tunnel: "tunnel", bridge: "bridge" };

const UPGRADE_TOOLS: Record<string, "pavement" | "parking" | "widen"> = {
  "add-pavement": "pavement",
  "add-parking-lanes": "parking",
  widen: "widen",
};

const TRAFFIC_CONTROL_TOOLS: Record<string, TrafficControl> = {
  "traffic-light": "traffic-light",
  crosswalk: "crosswalk",
  roundabout: "roundabout",
  "u-turn": "u-turn",
  "bus-bay": "bus-bay",
};

const CONTROL_DESCRIPTIONS: Record<TrafficControl, string> = {
  "traffic-light": "traffic lights",
  crosswalk: "zebra crosswalk",
  roundabout: "roundabout",
  "u-turn": "U-turn",
  "bus-bay": "bus bay",
};

const CONTROL_ACTION_LABELS: Record<TrafficControl, string> = {
  "traffic-light": "Lights",
  crosswalk: "Crosswalk",
  roundabout: "Roundabout",
  "u-turn": "U-turn",
  "bus-bay": "Bus bay",
};

const EXTEND_TOOL_ID = "extend-road";
const SLIP_LANE_TOOL_ID = "slip-lane";
const RAIL_TOOL_ID = "rail";
const RAIL_EXTEND_HINT = "Drag from the end of the railway outwards to extend it.";

const ONE_WAY_ACTION_DETAIL = { "two-way": "Make", forward: "Flip", backward: "Undo" } as const;


const TAP_TOOLS = new Set(["slip-roads", "city-gate", "one-way", ...Object.keys(TRAFFIC_CONTROL_TOOLS)]);

const FLOW_DESCRIPTIONS = {
  empty: "quiet, no cars right now",
  free: "free-flowing",
  busy: "busy but moving",
  slow: "slow",
  jammed: "jammed",
} as const;

const EDGE_PAN_ZONE_PIXELS = 42;
const EDGE_PAN_SPEED_PIXELS_PER_SECOND = 420;

export interface RoadToolContext {
  simulation: () => Simulation;
  cameraRig: CameraRig;
  roadRenderer: RoadRenderer;
  railRenderer: RailRenderer;
  placementCard: PlacementCard;
  roadCard: RoadCard;
  activeToolBar: ActiveToolBar;
  toaster: Toaster;
  mapBounds: () => { top: number; bottom: number; left: number; right: number };
  onRoadsChanged: (changedKeys: Iterable<string>) => void;
  showBlockingBuildings: (buildingIds: number[]) => void;
  onToolChanged: (tool: ToolDefinition | null) => void;
}

type Phase = "idle" | "dragging" | "previewing";

export function isRoadTool(tool: ToolDefinition): boolean {
  return tool.id === SLIP_LANE_TOOL_ID || tool.id in ROAD_TOOL_SPECS || tool.id in UNDERPASS_TOOLS || tool.id === EXTEND_TOOL_ID || tool.id in UPGRADE_TOOLS || TAP_TOOLS.has(tool.id) || tool.id === "remove-road" || tool.id === RAIL_TOOL_ID;
}

export class RoadTools {
  private activeTool: ToolDefinition | null = null;
  private phase: Phase = "idle";
  private dragStart: TileCoordinate | null = null;
  private dragEnd: TileCoordinate | null = null;
  private lastPointer: { x: number; y: number } | null = null;
  private proposal: RoadProposal | null = null;
  private railProposal: RailProposal | null = null;
  private inspectedRail: TileCoordinate | null = null;
  private inspectedTile: RoadTile | null = null;
  private hintShown = new Set<string>();
  private extendProfile: RoadBuildSpec | null = null;

  constructor(private readonly context: RoadToolContext) {}

  get tool(): ToolDefinition | null {
    return this.activeTool;
  }

  get isDragging(): boolean {
    return this.phase === "dragging";
  }

  select(tool: ToolDefinition): void {
    if (this.activeTool?.id === tool.id) {
      this.deselect();
      return;
    }
    this.closeInspector();
    this.clearPreview();
    if (tool.id !== EXTEND_TOOL_ID) this.extendProfile = null;
    this.activeTool = tool;
    this.context.activeToolBar.show(tool.name);
    this.context.onToolChanged(tool);
    if (!this.hintShown.has(tool.id)) {
      this.hintShown.add(tool.id);
      this.context.toaster.show(firstUseHint(tool.id));
    }
  }

  deselect(): void {
    this.clearPreview();
    this.activeTool = null;
    this.context.activeToolBar.hide();
    this.context.onToolChanged(null);
  }

  private tileAt(screenX: number, screenY: number): TileCoordinate | null {
    const ground = this.context.cameraRig.screenToGround(screenX, screenY);
    if (!ground) return null;
    return { x: Math.floor(ground.x / METRES_PER_TILE), z: Math.floor(ground.z / METRES_PER_TILE) };
  }

  dragStartAt(screenX: number, screenY: number): void {
    if (!this.activeTool) return;
    const tile = this.tileAt(screenX, screenY);
    if (!tile) return;
    this.context.placementCard.hide();
    this.phase = "dragging";
    this.dragStart = tile;
    this.dragEnd = tile;
    this.lastPointer = { x: screenX, y: screenY };
    this.refreshProposal();
  }

  dragMoveTo(screenX: number, screenY: number): void {
    if (this.phase !== "dragging") return;
    this.lastPointer = { x: screenX, y: screenY };
    const tile = this.tileAt(screenX, screenY);
    if (!tile || (this.dragEnd && tile.x === this.dragEnd.x && tile.z === this.dragEnd.z)) {
      this.updateDragLabel();
      return;
    }
    this.dragEnd = tile;
    this.refreshProposal();
  }

  dragEndAt(screenX: number, screenY: number): void {
    if (this.phase !== "dragging") return;
    this.dragMoveTo(screenX, screenY);
    this.phase = "previewing";
    this.lastPointer = null;
    this.context.activeToolBar.hideDragLabel();
    this.showPlacementCard();
  }

  dragCancel(): void {
    if (this.phase === "dragging") this.clearPreview();
  }

  update(deltaSeconds: number): void {
    if (this.phase !== "dragging" || !this.lastPointer) return;
    const bounds = this.context.mapBounds();
    const pointer = this.lastPointer;
    let panX = 0;
    let panY = 0;
    if (pointer.x < bounds.left + EDGE_PAN_ZONE_PIXELS) panX = -1;
    else if (pointer.x > bounds.right - EDGE_PAN_ZONE_PIXELS) panX = 1;
    if (pointer.y < bounds.top + EDGE_PAN_ZONE_PIXELS) panY = -1;
    else if (pointer.y > bounds.bottom - EDGE_PAN_ZONE_PIXELS) panY = 1;
    if (panX === 0 && panY === 0) return;
    const distance = EDGE_PAN_SPEED_PIXELS_PER_SECOND * deltaSeconds;
    this.context.cameraRig.panByScreenDelta(pointer.x, pointer.y, pointer.x - panX * distance, pointer.y - panY * distance);
    const tile = this.tileAt(pointer.x, pointer.y);
    if (tile && this.dragEnd && (tile.x !== this.dragEnd.x || tile.z !== this.dragEnd.z)) {
      this.dragEnd = tile;
      this.refreshProposal();
    }
  }

  private buildProposal(): RoadProposal | null {
    const tool = this.activeTool;
    if (!tool || !this.dragStart || !this.dragEnd) return null;
    const network = this.context.simulation().roads;
    const path = planPath(this.dragStart, this.dragEnd);
    if (tool.id === EXTEND_TOOL_ID && this.extendProfile) return proposeRoad(network, path, this.extendProfile);
    if (tool.id === SLIP_LANE_TOOL_ID) return proposeBranchLane(network, planBranchLanePath(network, this.dragStart, this.dragEnd), tool.costUsd);
    const underpass = UNDERPASS_TOOLS[tool.id];
    if (underpass) {
      const continued = continuesStraightFrom(network, path);
      const base = continued ? extensionSpec(continued) : { ...ROAD_TOOL_SPECS.street, costPerTileUsd: findTool("street")?.costUsd ?? 0 };
      if (path.some((coordinate) => isHighwayRow(coordinate.z))) return proposeRoad(network, path, { ...base, underpass, underpassCostPerTileUsd: tool.costUsd });
      if (pathFollowsRoad(network, path)) return proposeStructureOverRoad(network, path, underpass, tool.costUsd);
      const startTile = network.get(path[0].x, path[0].z);
      const structureBase = startTile && !isStructureTile(startTile) && !startTile.underpass ? extensionSpec(startTile) : base;
      return proposeStructure(network, path, structureBase, underpass, tool.costUsd);
    }
    const roadSpec = ROAD_TOOL_SPECS[tool.id];
    if (roadSpec) {
      const continued = continuesStraightFrom(network, path);
      const sameProfile = continued && continued.kind === roadSpec.kind && continued.parking === roadSpec.parking;
      return proposeRoad(network, path, sameProfile ? extensionSpec(continued) : { ...roadSpec, costPerTileUsd: tool.costUsd });
    }
    const upgrade = UPGRADE_TOOLS[tool.id];
    if (upgrade) return proposeUpgrade(network, path, upgrade);
    if (tool.id === "remove-road") return proposeDemolish(network, path);
    const control = TRAFFIC_CONTROL_TOOLS[tool.id];
    if (control) return proposeTrafficControl(network, this.dragEnd, control);
    if (tool.id === "slip-roads") return proposeSlipRoads(network, this.dragEnd);
    if (tool.id === "one-way") return proposeOneWayAt(network, this.dragEnd);
    if (tool.id === "city-gate") {
      let currentGate: RoadTile | null = null;
      for (const tile of network.all()) if (tile.cityGate) currentGate = tile;
      return proposeCityGate(network, this.dragEnd, currentGate);
    }
    return null;
  }

  private buildRailProposal(): RailProposal | null {
    const tool = this.activeTool;
    if (!tool || !this.dragStart || !this.dragEnd) return null;
    const simulation = this.context.simulation();
    const path = planPath(this.dragStart, this.dragEnd);
    if (tool.id === RAIL_TOOL_ID) {
      return proposeRail({ roads: simulation.roads, rails: simulation.rails, buildingAt: (x, z) => simulation.buildings.atTile(x, z)?.id }, path);
    }
    if (tool.id === "remove-road") {
      const hasRoad = path.some((coordinate) => simulation.roads.get(coordinate.x, coordinate.z));
      const hasRail = path.some((coordinate) => simulation.rails.get(coordinate.x, coordinate.z));
      const startsOnRail = !!simulation.rails.get(this.dragStart.x, this.dragStart.z);
      if (hasRail && (startsOnRail || !hasRoad)) return proposeRailRemoval(simulation.rails, path);
    }
    return null;
  }

  private refreshProposal(): void {
    this.railProposal = this.buildRailProposal();
    if (this.railProposal) {
      this.refreshRailProposal(this.railProposal);
      return;
    }
    this.context.railRenderer.showGhost(null, true);
    this.proposal = this.buildProposal();
    const network = this.context.simulation().roads;
    const proposal = this.proposal;
    this.context.roadRenderer.showGhost(network, proposal && proposal.changes.size > 0 ? proposal.changes : null, proposal?.valid ?? false);
    this.context.roadRenderer.showHighlights(proposal ? new OverlayRoadView(network, proposal.changes) : network, proposal?.blockers ?? [], []);
    this.context.showBlockingBuildings(proposal?.blockingBuildingIds ?? []);
    this.updateDragLabel();
  }

  private refreshRailProposal(proposal: RailProposal): void {
    this.proposal = null;
    const network = this.context.simulation().roads;
    this.context.roadRenderer.showGhost(network, null, true);
    this.context.railRenderer.showGhost([...proposal.changes.keys()].map((key) => parseRoadKey(key)), proposal.valid);
    this.context.roadRenderer.showHighlights(network, proposal.blockingRoads, []);
    this.context.showBlockingBuildings(proposal.blockingBuildingIds);
    this.updateDragLabel();
  }

  private updateDragLabel(): void {
    if (this.phase !== "dragging" || !this.lastPointer) return;
    const proposal = this.railProposal ?? this.proposal;
    if (!proposal) return;
    const cost = proposal.costUsd > 0 ? ` · ${formatUsd(proposal.costUsd)}` : "";
    const text = proposal.valid ? `${proposal.summary}${cost}` : (proposal.reason ?? "Not possible here");
    this.context.activeToolBar.showDragLabel(proposal.valid ? text : shorten(text), this.lastPointer.x, this.lastPointer.y, proposal.valid);
  }

  private showRailPlacementCard(proposal: RailProposal): void {
    const isRemoval = this.activeTool?.id === "remove-road";
    const detailLines = isRemoval ? [] : ["Double track, electrified. Trains cross roads at level crossings with barriers.", "Build two Train Stations beside it (Utility tab) to start trains."];
    this.context.placementCard.show(
      {
        title: `${proposal.title} · ${proposal.summary}`,
        costLine: isRemoval ? "Free" : `${formatUsd(proposal.costUsd)} · upkeep ${formatSignedUsd(proposal.upkeepChangeUsd)}/mo`,
        detailLines: proposal.valid ? detailLines : [],
        warning: null,
        problem: proposal.valid ? null : proposal.reason,
        confirmLabel: isRemoval ? "Remove" : "Build",
        canConfirm: proposal.valid,
      },
      () => this.confirmRail(),
      () => this.clearPreview(),
    );
  }

  private confirmRail(): void {
    const proposal = this.railProposal;
    if (!proposal || !proposal.valid) return;
    const simulation = this.context.simulation();
    simulation.applyRailProposal(proposal);
    this.railProposal = null;
    const changedKeys = [...proposal.changes.keys(), ...proposal.roadChanges.keys()];
    this.clearPreview();
    this.context.onRoadsChanged(changedKeys);
    const isRemoval = this.activeTool?.id === "remove-road";
    this.context.toaster.show(isRemoval ? "Railway removed." : `${proposal.title} built for ${formatUsd(proposal.costUsd)}.`);
    this.deselect();
  }

  private showPlacementCard(): void {
    if (this.railProposal) {
      this.showRailPlacementCard(this.railProposal);
      return;
    }
    const proposal = this.proposal;
    if (!proposal) {
      this.clearPreview();
      return;
    }
    const roads = this.context.simulation().roads;
    const detailLines: string[] = [];
    let warning: string | null = null;
    const baysAdded = parkingBaysChange(roads, proposal.changes);
    if (baysAdded > 0) detailLines.push(`+${baysAdded} parking bays`);
    if (baysAdded < 0) detailLines.push(`${baysAdded} parking bays`);
    const newTiles = [...proposal.changes.values()].filter((tile): tile is RoadTile => tile !== null);
    if (this.activeTool && (this.activeTool.id in ROAD_TOOL_SPECS || this.activeTool.id in UNDERPASS_TOOLS || this.activeTool.id === EXTEND_TOOL_ID) && newTiles.some((tile) => !tile.pavement)) {
      warning = "No pavement: people will walk on the road and slow traffic.";
    }
    const isRemoval = this.activeTool?.id === "remove-road";
    const isTrafficControl = !!this.activeTool && TAP_TOOLS.has(this.activeTool.id) && this.activeTool.id !== "slip-roads";
    if (isTrafficControl && proposal.valid) detailLines.push(proposal.summary);
    if (proposal.valid && proposal.title.includes("Slip Roads")) detailLines.push("Exit and entrance ramps join the highway");
    this.context.placementCard.show(
      {
        title: isTrafficControl ? proposal.title : `${proposal.title} · ${proposal.summary}`,
        costLine: isRemoval ? "Free" : `${formatUsd(proposal.costUsd)} · upkeep ${formatSignedUsd(proposal.upkeepChangeUsd)}/mo`,
        detailLines: proposal.valid ? detailLines : [],
        warning: proposal.valid ? warning : null,
        problem: proposal.valid ? null : proposal.reason,
        confirmLabel: isRemoval ? "Remove" : "Build",
        canConfirm: proposal.valid,
      },
      () => this.confirm(),
      () => this.clearPreview(),
    );
  }

  private confirm(): void {
    const proposal = this.proposal;
    if (!proposal || !proposal.valid) return;
    const simulation = this.context.simulation();
    const label = proposal.title;
    simulation.applyRoadChanges(proposal.changes, label);
    const changedKeys = [...proposal.changes.keys()];
    this.proposal = null;
    this.context.roadRenderer.showGhost(simulation.roads, null, true);
    this.context.roadRenderer.showHighlights(simulation.roads, [], []);
    this.context.showBlockingBuildings([]);
    this.context.placementCard.hide();
    this.phase = "idle";
    this.context.onRoadsChanged(changedKeys);
    const isRemoval = this.activeTool?.id === "remove-road";
    this.context.toaster.show(isRemoval ? "Road removed." : `${label} built for ${formatUsd(proposal.costUsd)}.`);
    this.deselect();
  }

  private clearPreview(): void {
    this.phase = "idle";
    this.dragStart = null;
    this.dragEnd = null;
    this.lastPointer = null;
    this.proposal = null;
    this.railProposal = null;
    this.context.railRenderer.showGhost(null, true);
    this.context.placementCard.hide();
    this.context.activeToolBar.hideDragLabel();
    const roads = this.context.simulation().roads;
    this.context.roadRenderer.showGhost(roads, null, true);
    this.context.roadRenderer.showHighlights(roads, [], []);
    this.context.showBlockingBuildings([]);
  }

  inspectAt(screenX: number, screenY: number): boolean {
    const coordinate = this.tileAt(screenX, screenY);
    const roads = this.context.simulation().roads;
    const tile = coordinate ? topmostTileAt(roads, coordinate.x, coordinate.z) : undefined;
    if (!tile && coordinate && this.context.simulation().rails.get(coordinate.x, coordinate.z)) {
      this.closeInspector();
      this.inspectedRail = coordinate;
      this.showRailInspector();
      return true;
    }
    if (!tile) {
      this.closeInspector();
      return false;
    }
    this.inspectedTile = tile;
    this.showInspector();
    return true;
  }

  private startExtending(tile: RoadTile): void {
    const profile = extensionSpec(tile);
    const tool = extendToolFor(tile, profile.costPerTileUsd);
    this.activeTool = null;
    this.select(tool);
    this.extendProfile = profile;
  }

  private showRailInspector(): void {
    const coordinate = this.inspectedRail;
    if (!coordinate) return;
    const simulation = this.context.simulation();
    const segment = connectedRailTiles(simulation.rails, coordinate);
    const segmentKeys = new Set(segment.map((entry) => tileKey(entry.x, entry.z)));
    const networkLines = simulation.railLines.filter((candidate) => candidate.tileKeys.some((key) => segmentKeys.has(key)));
    const line = networkLines.find((candidate) => candidate.running) ?? networkLines[0];
    const runningLines = networkLines.filter((candidate) => candidate.running);
    const trains = simulation.traffic.trains;
    const lines: string[] = ["Double track, electrified, for passenger trains."];
    let warning: string | null = null;
    const describe = (candidate: typeof line) => {
      const trainCount = trains.trainsOnLine(candidate.id);
      return `${candidate.stations.length} stations · ${trainCount} train${trainCount === 1 ? "" : "s"} · round trip about ${Math.round(trains.roundTripSeconds(candidate.id) / 60)} min`;
    };
    if (runningLines.length > 1) {
      lines.push(`${runningLines.length} train lines share this railway.`);
      runningLines.forEach((candidate, index) => lines.push(`Line ${index + 1}: ${describe(candidate)}`));
      const stopped = networkLines.find((candidate) => !candidate.running);
      if (stopped) warning = stopped.problem;
    } else if (line && line.running) {
      lines.push(describe(line));
    } else {
      warning = line?.problem ?? "Build two Train Stations beside this railway (Utility tab) to start trains.";
    }
    const crossings = new Set(networkLines.flatMap((candidate) => candidate.crossings.map((crossing) => crossing.tileKey))).size;
    lines.push(crossings > 0 ? `${crossings} level crossing${crossings === 1 ? "" : "s"}: barriers close for each train, cars and walkers wait.` : "No level crossings.");
    this.context.roadCard.show(
      {
        title: `Railway · ${segment.length} tile${segment.length === 1 ? "" : "s"}`,
        lines,
        warning,
        actions: [
          { id: "extend", label: "Extend", detail: `${formatUsd(findTool(RAIL_TOOL_ID)?.costUsd ?? 0)}/tile`, enabled: true },
          { id: "remove-tile", label: "Remove tile", detail: "Free", enabled: true },
          { id: "remove", label: "Remove all", detail: "Free", enabled: true },
        ],
      },
      (actionId) => {
        if (actionId === "extend") {
          const railTool = findTool(RAIL_TOOL_ID);
          if (!railTool) return;
          this.closeInspector();
          this.hintShown.add(RAIL_TOOL_ID);
          this.select(railTool);
          this.context.toaster.show(RAIL_EXTEND_HINT);
          return;
        }
        if (actionId !== "remove" && actionId !== "remove-tile") return;
        const proposal = proposeRailRemoval(simulation.rails, actionId === "remove-tile" ? [coordinate] : segment);
        if (!proposal.valid) {
          this.context.toaster.show(proposal.reason ?? "Not possible here.");
          return;
        }
        simulation.applyRailProposal(proposal);
        this.context.onRoadsChanged([...proposal.changes.keys(), ...proposal.roadChanges.keys()]);
        this.context.toaster.show(actionId === "remove-tile" ? "Railway tile removed. Drag Remove along a railway to take out a longer piece." : "Railway removed.");
        this.closeInspector();
      },
      () => this.closeInspector(),
    );
  }

  closeInspector(): void {
    if (this.inspectedRail) {
      this.inspectedRail = null;
      this.context.roadCard.hide();
    }
    if (!this.inspectedTile) return;
    this.inspectedTile = null;
    this.context.roadCard.hide();
    this.context.roadRenderer.showHighlights(this.context.simulation().roads, [], []);
    this.context.showBlockingBuildings([]);
  }

  refreshAfterExternalChange(): void {
    if (this.inspectedRail) {
      if (this.context.simulation().rails.get(this.inspectedRail.x, this.inspectedRail.z)) this.showRailInspector();
      else this.closeInspector();
    }
    if (!this.inspectedTile) return;
    const fresh = this.context.simulation().roads.getAt(this.inspectedTile.x, this.inspectedTile.z, this.inspectedTile.level ?? 0);
    if (!fresh) this.closeInspector();
    else {
      this.inspectedTile = fresh;
      this.showInspector();
    }
  }

  private showInspector(): void {
    const tile = this.inspectedTile;
    if (!tile) return;
    const roads = this.context.simulation().roads;
    if (isStructureTile(tile)) {
      this.showStructureInspector(tile);
      return;
    }
    const segment = connectedRoadTiles(roads, tile);
    const segmentTiles = segment.map((coordinate) => (coordinate.level ? roads.getAt(coordinate.x, coordinate.z, coordinate.level) : roads.get(coordinate.x, coordinate.z))).filter((entry): entry is RoadTile => entry !== undefined);
    const tileCount = segment.length;
    if (isFootpath(tile)) {
      const walkers = this.context.simulation().traffic.pedestrians.pedestrians.filter((walker) => Math.abs(walker.x - tileCentre(tile.x)) < 64 && Math.abs(walker.z - tileCentre(tile.z)) < 64).length;
      this.context.roadRenderer.showHighlights(roads, [], segmentTiles);
      this.context.roadCard.show(
        {
          title: `Footpath · ${tileCount} tile${tileCount === 1 ? "" : "s"}`,
          lines: ["For people on foot only. Buildings beside it can open onto it.", "Where it touches a road, walkers step onto that road's pavement.", `${walkers} walker${walkers === 1 ? "" : "s"} nearby.`],
          warning: null,
          actions: [
            { id: "extend", label: "Extend", detail: `${formatUsd(extensionSpec(tile).costPerTileUsd)}/tile`, enabled: true },
            { id: "remove", label: "Remove", detail: "Free", enabled: true },
          ],
        },
        (actionId) => this.applyInspectorAction(actionId, segment, tile),
        () => this.closeInspector(),
      );
      return;
    }
    const kindLabel = tile.parking ? `${ROAD_KIND_LABELS[tile.kind]} + Parking` : ROAD_KIND_LABELS[tile.kind];
    const pavementText = tile.pavement ? "pavement both sides" : "no pavement";
    const flow = this.context.simulation().traffic.flowOnTiles(new Set(segment.map((coordinate) => tileKey(coordinate.x, coordinate.z))));
    const flowText = flow.vehicles === 0 ? `Flow: ${FLOW_DESCRIPTIONS.empty}.` : `Flow: ${FLOW_DESCRIPTIONS[flow.level]} · ${flow.vehicles} vehicle${flow.vehicles === 1 ? "" : "s"}.`;
    const structureLevel = structureLevelOf(tile);
    const presentControls = TRAFFIC_CONTROLS.filter((control) => hasTrafficControl(tile, control));
    const controlActions = [
      ...presentControls.map((control) => ({ id: `remove-${control}`, label: CONTROL_ACTION_LABELS[control], detail: "Remove", enabled: true })),
      ...(tile.cityGate ? [{ id: "remove-city-gate", label: "Gate", detail: "Remove", enabled: true }] : []),
      ...(structureLevel ? [{ id: "remove-structure", label: STRUCTURE_NAMES[kindOfLevel(structureLevel)], detail: "Remove", enabled: true }] : []),
    ];
    const separationText = structureLevel ? `${STRUCTURE_NAMES[kindOfLevel(structureLevel)].toLowerCase()}${tile.ramp ? " ramp" : ""}` : null;
    const controlText = [separationText, ...presentControls.map((control) => CONTROL_DESCRIPTIONS[control]), tile.cityGate ? "City Gate" : null, isHighwayConnection(tile) ? "slip roads to the highway" : null].filter(Boolean).join(" · ");
    const parkingText = tile.parking ? `${segmentTiles.reduce((total, entry) => total + parkingBaysOf(roads, entry), 0)} parking bays` : "no parking";
    this.context.roadRenderer.showHighlights(roads, [], segmentTiles);
    this.context.roadCard.show(
      {
        title: `${kindLabel} · ${tileCount} tile${tileCount === 1 ? "" : "s"}`,
        lines: [`${describeLanes(tile)} · ${pavementText} · ${parkingText}`, ...(controlText ? [`This tile: ${controlText}`] : []), flowText],
        warning: tile.pavement ? null : "People walk on the road here and slow traffic.",
        actions: [
          { id: "pavement", label: "Pavement", detail: tile.pavement ? "Built" : formatUsd(UPGRADE_COST_PER_TILE_USD.pavement * tileCount), enabled: !tile.pavement },
          { id: "parking", label: "Parking", detail: tile.parking ? "Built" : formatUsd(UPGRADE_COST_PER_TILE_USD.parking * tileCount), enabled: !tile.parking },
          { id: "widen", label: "Widen", detail: formatUsd(UPGRADE_COST_PER_TILE_USD.widen * tileCount), enabled: true },
          ...(tile.kind !== "avenue" && armDirections(tile.connections).length === 2 ? [{ id: "one-way", label: "One-way", detail: ONE_WAY_ACTION_DETAIL[oneWayStateOf(roads, tile)], enabled: true }] : []),
          { id: "extend", label: "Extend", detail: `${formatUsd(extensionSpec(tile).costPerTileUsd)}/tile`, enabled: true },
          ...controlActions,
          { id: "remove", label: "Remove", detail: "Free", enabled: true },
        ],
      },
      (actionId) => this.applyInspectorAction(actionId, segment, tile),
      () => this.closeInspector(),
    );
  }

  private showStructureInspector(tile: RoadTile): void {
    const roads = this.context.simulation().roads;
    const level = structureLevelOf(tile) ?? 1;
    const name = STRUCTURE_NAMES[kindOfLevel(level)];
    const members = structureMembers(roads, tile);
    const stretch = connectedRoadTiles(roads, tile);
    const spanCount = members.filter((member) => member.level).length;
    const flow = this.context.simulation().traffic.flowOnTiles(new Set(members.map((member) => roadKey(member))));
    const flowText = flow.vehicles === 0 ? `Flow: ${FLOW_DESCRIPTIONS.empty}.` : `Flow: ${FLOW_DESCRIPTIONS[flow.level]} · ${flow.vehicles} vehicle${flow.vehicles === 1 ? "" : "s"}.`;
    const placeText = level === 1 ? "Passes over roads. Walkers use its pavements." : "Passes under roads and buildings. No walkers inside.";
    this.context.roadRenderer.showHighlights(roads, [], members);
    this.context.roadCard.show(
      {
        title: `${name} · ${spanCount} tile${spanCount === 1 ? "" : "s"} + ramps`,
        lines: [`${describeLanes(tile)} · ${placeText}`, flowText],
        warning: null,
        actions: [
          { id: "widen", label: "Widen", detail: formatUsd(UPGRADE_COST_PER_TILE_USD.widen * stretch.length), enabled: true },
          ...(level === 1 ? [{ id: "pavement", label: "Pavement", detail: tile.pavement ? "Built" : formatUsd(UPGRADE_COST_PER_TILE_USD.pavement * stretch.length), enabled: !tile.pavement }] : []),
          { id: "remove-structure", label: name, detail: "Remove", enabled: true },
        ],
      },
      (actionId) => this.applyInspectorAction(actionId, actionId === "remove-structure" ? [{ x: tile.x, z: tile.z }] : stretch, tile),
      () => this.closeInspector(),
    );
  }

  private applyInspectorAction(actionId: string, segment: TileCoordinate[], tile: RoadTile): void {
    if (actionId === "extend") {
      this.startExtending(tile);
      return;
    }
    const simulation = this.context.simulation();
    const roads = simulation.roads;
    const proposal = inspectorProposal(actionId, roads, segment, tile);
    if (!proposal.valid) {
      this.context.roadRenderer.showHighlights(new OverlayRoadView(roads, proposal.changes), proposal.blockers, []);
      this.context.showBlockingBuildings(proposal.blockingBuildingIds);
      this.context.toaster.show(proposal.reason ?? "Not possible here.");
      return;
    }
    simulation.applyRoadChanges(proposal.changes, proposal.title);
    this.context.onRoadsChanged(proposal.changes.keys());
    this.context.toaster.show(actionId === "remove" ? "Road removed." : actionId.startsWith("remove-") ? `${proposal.title}: done.` : `${proposal.title}: done for ${formatUsd(proposal.costUsd)}.`);
    if (actionId === "remove") this.closeInspector();
    else this.refreshAfterExternalChange();
  }
}

function extendToolFor(tile: RoadTile, costPerTileUsd: number): ToolDefinition {
  const kindLabel = tile.parking ? `${ROAD_KIND_LABELS[tile.kind]} + Parking` : ROAD_KIND_LABELS[tile.kind];
  return { id: EXTEND_TOOL_ID, category: "roads", name: `Extend ${kindLabel}`, costUsd: costPerTileUsd, costUnit: "tile", upkeepMonthlyUsd: 0, unlocked: true };
}

function inspectorProposal(actionId: string, roads: Simulation["roads"], segment: TileCoordinate[], tile: RoadTile): RoadProposal {
  if (actionId === "remove") return proposeDemolish(roads, segment);
  const removedControl = TRAFFIC_CONTROLS.find((control) => actionId === `remove-${control}`);
  if (removedControl) return proposeTrafficControlRemoval(roads, tile, removedControl);
  if (actionId === "remove-city-gate") return proposeCityGateRemoval(roads, tile);
  if (actionId === "remove-structure") return proposeStructureRemoval(roads, tile);
  if (actionId === "one-way") return proposeOneWay(roads, tile);
  return proposeUpgrade(roads, segment, actionId as "pavement" | "parking" | "widen");
}

function firstUseHint(toolId: string): string {
  if (toolId === "traffic-light") return "Tap a junction where three or four roads meet.";
  if (toolId === "crosswalk") return "Tap a straight piece of road.";
  if (toolId === "roundabout") return "Tap any junction. The ring grows to fit the roads, with one lane per lane of the widest road.";
  if (toolId === "u-turn") return "Tap a straight piece of any two-way road. On avenues it opens the median.";
  if (toolId === "one-way") return "Tap a street between two junctions. Tap again to flip it, a third time to make it two-way.";
  if (toolId === SLIP_LANE_TOOL_ID) return "Start on the ground right beside a straight road, drag a tile or two along it, then away until you reach another road. Drag in the direction traffic flows on that side to make an exit; drag against it to make an entry that merges in.";
  if (toolId === "slip-roads") return "Tap the highway where you want an exit and an entrance.";
  if (toolId === "city-gate") return "Tap a straight road, ideally the avenue from the highway.";
  if (toolId === "footpath") return "Drag a path for people on foot, on its own or up to a road. Stop beside a road: walkers step onto its pavement. Buildings can face a footpath.";
  if (toolId === "bridge") return "Drag along a road, tile by tile: the tiles you select become a bridge with the same lanes and pavements, rising on 2-tile ramps over the streets below. Or drag over open ground to build a new one.";
  if (toolId === "tunnel") return "Drag along a road, tile by tile: the tiles you select sink into a tunnel with the same lanes, dipping on 2-tile ramps under the streets. Or drag over open ground to build a new one.";
  if (toolId === RAIL_TOOL_ID) return "Drag a railway in straight lines; corners curve gently. It may cross any straight road at a level crossing. Start a drag from the middle of a railway to branch off it: each pair of ends with stations becomes its own train line. Tap a railway to extend it or remove a tile; drag Remove along it to take out a piece. Then build two Train Stations beside it (Utility tab).";
  if (toolId === EXTEND_TOOL_ID) return "Drag from the end of the road outwards. New pieces copy its lanes, parking and pavement.";
  if (toolId in ROAD_TOOL_SPECS) return "Drag on the map to draw. Use two fingers to move the map.";
  return "Drag along a road. Use two fingers to move the map.";
}

function shorten(text: string): string {
  const firstSentence = text.split(". ")[0];
  return firstSentence.endsWith(".") ? firstSentence : `${firstSentence}.`;
}
