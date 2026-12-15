import { formatSignedUsd, formatUsd, type ToolDefinition } from "../sim/catalog";
import { computeRoadTotals, planPath, proposeDemolish, proposeRoad, proposeUpgrade, straightSegmentTiles, UPGRADE_COST_PER_TILE_USD, type RoadProposal, type TileCoordinate } from "../sim/roads/roadEditing";
import { OverlayRoadView } from "../sim/roads/roadNetwork";
import { describeLanes, MAX_LANES_PER_DIRECTION, ROAD_KIND_LABELS, type RoadKind, type RoadTile } from "../sim/roads/roadTypes";
import { METRES_PER_TILE } from "../sim/units";
import type { Simulation } from "../sim/simulation";
import type { CameraRig } from "../render/cameraRig";
import type { RoadRenderer } from "../render/roads/roadRenderer";
import type { PlacementCard } from "../ui/placementCard";
import type { RoadCard } from "../ui/roadCard";
import type { ActiveToolBar } from "../ui/activeToolBar";
import type { Toaster } from "../ui/toaster";

const ROAD_TOOL_SPECS: Record<string, { kind: RoadKind; parking: boolean }> = {
  "small-street": { kind: "small-street", parking: false },
  street: { kind: "street", parking: false },
  "street-parking": { kind: "street", parking: true },
  avenue: { kind: "avenue", parking: false },
};

const UPGRADE_TOOLS: Record<string, "pavement" | "parking" | "widen"> = {
  "add-pavement": "pavement",
  "add-parking-lanes": "parking",
  widen: "widen",
};

const EDGE_PAN_ZONE_PIXELS = 42;
const EDGE_PAN_SPEED_PIXELS_PER_SECOND = 420;

export interface RoadToolContext {
  simulation: () => Simulation;
  cameraRig: CameraRig;
  roadRenderer: RoadRenderer;
  placementCard: PlacementCard;
  roadCard: RoadCard;
  activeToolBar: ActiveToolBar;
  toaster: Toaster;
  mapBounds: () => { top: number; bottom: number; left: number; right: number };
  onRoadsChanged: (changedKeys: Iterable<string>) => void;
  onToolChanged: (tool: ToolDefinition | null) => void;
}

type Phase = "idle" | "dragging" | "previewing";

export function isRoadTool(tool: ToolDefinition): boolean {
  return tool.id in ROAD_TOOL_SPECS || tool.id in UPGRADE_TOOLS || tool.id === "remove-road";
}

export class RoadTools {
  private activeTool: ToolDefinition | null = null;
  private phase: Phase = "idle";
  private dragStart: TileCoordinate | null = null;
  private dragEnd: TileCoordinate | null = null;
  private lastPointer: { x: number; y: number } | null = null;
  private proposal: RoadProposal | null = null;
  private inspectedTile: RoadTile | null = null;
  private hintShown = new Set<string>();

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
    this.activeTool = tool;
    this.context.activeToolBar.show(tool.name);
    this.context.onToolChanged(tool);
    if (!this.hintShown.has(tool.id)) {
      this.hintShown.add(tool.id);
      this.context.toaster.show(tool.id in ROAD_TOOL_SPECS ? "Drag on the map to draw. Use two fingers to move the map." : "Drag along a road. Use two fingers to move the map.");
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
    const roadSpec = ROAD_TOOL_SPECS[tool.id];
    if (roadSpec) return proposeRoad(network, path, { ...roadSpec, costPerTileUsd: tool.costUsd });
    const upgrade = UPGRADE_TOOLS[tool.id];
    if (upgrade) return proposeUpgrade(network, path, upgrade);
    if (tool.id === "remove-road") return proposeDemolish(network, path);
    return null;
  }

  private refreshProposal(): void {
    this.proposal = this.buildProposal();
    const network = this.context.simulation().roads;
    const proposal = this.proposal;
    this.context.roadRenderer.showGhost(network, proposal && proposal.changes.size > 0 ? proposal.changes : null, proposal?.valid ?? false);
    this.context.roadRenderer.showHighlights(proposal ? new OverlayRoadView(network, proposal.changes) : network, proposal?.blockers ?? [], []);
    this.updateDragLabel();
  }

  private updateDragLabel(): void {
    if (this.phase !== "dragging" || !this.lastPointer || !this.proposal) return;
    const proposal = this.proposal;
    const cost = proposal.costUsd > 0 ? ` · ${formatUsd(proposal.costUsd)}` : "";
    const text = proposal.valid ? `${proposal.summary}${cost}` : (proposal.reason ?? "Not possible here");
    this.context.activeToolBar.showDragLabel(proposal.valid ? text : shorten(text), this.lastPointer.x, this.lastPointer.y, proposal.valid);
  }

  private showPlacementCard(): void {
    const proposal = this.proposal;
    if (!proposal) {
      this.clearPreview();
      return;
    }
    const roads = this.context.simulation().roads;
    const detailLines: string[] = [];
    let warning: string | null = null;
    let baysAdded = 0;
    for (const [key, next] of proposal.changes) {
      const [x, z] = key.split(",").map(Number);
      const previous = roads.get(x, z);
      baysAdded += (next ? computeRoadTotals([next]).parkingBays : 0) - (previous ? computeRoadTotals([previous]).parkingBays : 0);
    }
    if (baysAdded > 0) detailLines.push(`+${baysAdded} parking bays`);
    if (baysAdded < 0) detailLines.push(`${baysAdded} parking bays`);
    const newTiles = [...proposal.changes.values()].filter((tile): tile is RoadTile => tile !== null);
    if (this.activeTool && this.activeTool.id in ROAD_TOOL_SPECS && newTiles.some((tile) => !tile.pavement)) {
      warning = "No pavement: people will walk on the road and slow traffic.";
    }
    const isRemoval = this.activeTool?.id === "remove-road";
    this.context.placementCard.show(
      {
        title: `${proposal.title} · ${proposal.summary}`,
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
    this.context.placementCard.hide();
    this.context.activeToolBar.hideDragLabel();
    const roads = this.context.simulation().roads;
    this.context.roadRenderer.showGhost(roads, null, true);
    this.context.roadRenderer.showHighlights(roads, [], []);
  }

  inspectAt(screenX: number, screenY: number): boolean {
    const coordinate = this.tileAt(screenX, screenY);
    const roads = this.context.simulation().roads;
    const tile = coordinate ? roads.get(coordinate.x, coordinate.z) : undefined;
    if (!tile) {
      this.closeInspector();
      return false;
    }
    this.inspectedTile = tile;
    this.showInspector();
    return true;
  }

  closeInspector(): void {
    if (!this.inspectedTile) return;
    this.inspectedTile = null;
    this.context.roadCard.hide();
    this.context.roadRenderer.showHighlights(this.context.simulation().roads, [], []);
  }

  refreshAfterExternalChange(): void {
    if (!this.inspectedTile) return;
    const fresh = this.context.simulation().roads.get(this.inspectedTile.x, this.inspectedTile.z);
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
    const segment = straightSegmentTiles(roads, tile);
    const segmentTiles = segment.map((coordinate) => roads.get(coordinate.x, coordinate.z)!).filter(Boolean);
    const tileCount = segment.length;
    const kindLabel = tile.parking ? `${ROAD_KIND_LABELS[tile.kind]} + Parking` : ROAD_KIND_LABELS[tile.kind];
    const pavementText = tile.pavement ? "pavement both sides" : "no pavement";
    const parkingText = tile.parking ? `${segmentTiles.filter((entry) => entry.parking).length * 4} parking bays` : "no parking";
    const canWiden = tile.lanesPerDirection < MAX_LANES_PER_DIRECTION[tile.kind];
    this.context.roadRenderer.showHighlights(roads, [], segmentTiles);
    this.context.roadCard.show(
      {
        title: `${kindLabel} · ${tileCount} tile${tileCount === 1 ? "" : "s"}`,
        lines: [`${describeLanes(tile)} · ${pavementText} · ${parkingText}`, "Flow: quiet, no traffic yet."],
        warning: tile.pavement ? null : "People walk on the road here and slow traffic.",
        actions: [
          { id: "pavement", label: "Pavement", detail: tile.pavement ? "Built" : formatUsd(UPGRADE_COST_PER_TILE_USD.pavement * tileCount), enabled: !tile.pavement },
          { id: "parking", label: "Parking", detail: tile.parking ? "Built" : formatUsd(UPGRADE_COST_PER_TILE_USD.parking * tileCount), enabled: !tile.parking },
          { id: "widen", label: "Widen", detail: canWiden ? formatUsd(UPGRADE_COST_PER_TILE_USD.widen * tileCount) : "Max lanes", enabled: canWiden },
          { id: "remove", label: "Remove", detail: "Free", enabled: true },
        ],
      },
      (actionId) => this.applyInspectorAction(actionId, segment),
      () => this.closeInspector(),
    );
  }

  private applyInspectorAction(actionId: string, segment: TileCoordinate[]): void {
    const simulation = this.context.simulation();
    const roads = simulation.roads;
    const proposal = actionId === "remove" ? proposeDemolish(roads, segment) : proposeUpgrade(roads, segment, actionId as "pavement" | "parking" | "widen");
    if (!proposal.valid) {
      this.context.roadRenderer.showHighlights(new OverlayRoadView(roads, proposal.changes), proposal.blockers, []);
      this.context.toaster.show(proposal.reason ?? "Not possible here.");
      return;
    }
    simulation.applyRoadChanges(proposal.changes, proposal.title);
    this.context.onRoadsChanged(proposal.changes.keys());
    this.context.toaster.show(actionId === "remove" ? "Road removed." : `${proposal.title}: done for ${formatUsd(proposal.costUsd)}.`);
    if (actionId === "remove") this.closeInspector();
    else this.refreshAfterExternalChange();
  }
}

function shorten(text: string): string {
  const firstSentence = text.split(". ")[0];
  return firstSentence.endsWith(".") ? firstSentence : `${firstSentence}.`;
}
