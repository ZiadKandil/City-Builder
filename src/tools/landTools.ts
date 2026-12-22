import { findTool, formatUsd, type ToolDefinition } from "../sim/catalog";
import { planPath } from "../sim/roads/roadEditing";
import { BRUSH_SIZES, BrushStroke, proposeLandEdit, rectangleTiles, riverTiles, type LandBrush, type LandCoordinate, type LandProposal } from "../sim/land/landEditing";
import { METRES_PER_TILE } from "../sim/units";
import { landKey } from "../sim/land/landTypes";
import { footprintTiles, type Building } from "../sim/buildings/buildingTypes";
import type { Surface } from "../sim/land/landTypes";
import type { Simulation } from "../sim/simulation";
import type { CameraRig } from "../render/cameraRig";
import type { TerrainRenderer } from "../render/terrainRenderer";
import type { ActiveToolBar } from "../ui/activeToolBar";
import type { Toaster } from "../ui/toaster";
import type { PlacementCard } from "../ui/placementCard";
import type { RoadRenderer } from "../render/roads/roadRenderer";

const SURFACE_TOOLS: Record<string, Surface> = {
  "land-grass": "grass",
  "land-forest": "forest",
  "land-desert": "desert",
  "land-beach": "beach",
  "land-snow": "snow",
  "land-rock": "rock",
};

const SHAPE_TOOLS: Record<string, LandBrush> = {
  "zone-homes": { kind: "zone", zone: "homes" },
  "zone-shops": { kind: "zone", zone: "shops" },
  "zone-industry": { kind: "zone", zone: "industry" },
  "zone-remove": { kind: "zone", zone: null },
  "land-raise": { kind: "raise" },
  "land-lower": { kind: "lower" },
  "land-flatten": { kind: "flatten" },
  "land-lake": { kind: "lake" },
  "land-sea": { kind: "sea" },
  "land-river": { kind: "river" },
};

const BRUSH_SIZE_LABELS: Record<number, string> = { 1: "1", 3: "3", 5: "5", 9: "9", 15: "15" };
const DEFAULT_BRUSH_SIZE = 5;

export function paintsFreehand(brush: LandBrush): boolean {
  return brush.kind === "surface" || brush.kind === "raise" || brush.kind === "lower" || brush.kind === "flatten" || brush.kind === "lake" || brush.kind === "sea";
}

const FIRST_USE_HINTS: Record<string, string> = {
  "zone-homes": "Drag beside roads to zone for homes, then tap Build. Homes go up on every tile that touches a road.",
  "zone-shops": "Drag beside roads to zone for shops and offices, then tap Build. They go up on every tile that touches a road.",
  "zone-industry": "Drag beside roads to zone for industry, then tap Build. Keep it away from homes: it's noisy.",
  "zone-remove": "Drag to remove zoning. Buildings already standing stay.",
  "land-raise": "Pick a brush size and paint over the land to raise it one step. Paint again over the middle for a taller mountain, then tap Build.",
  "land-lower": "Paint over hills to bring them down one step, then tap Build.",
  "land-flatten": "Paint to make land flat and dry again: removes hills, lakes, rivers and sea.",
  "land-lake": "Pick a brush size and paint a lake with your finger, then tap Build. Roads cross water only on bridges.",
  "land-sea": "Paint the sea with a big brush, then tap Build. A sandy beach appears along the shore. Ships and yachts can sail on it.",
  "land-river": "Drag a line to dig a river two tiles wide. Use the Bridge tool to cross it.",
};

const VALID_BRUSH_COLOUR = 0x9cf07a;
const WATER_BRUSH_COLOUR = 0x5ec8ff;
const INVALID_BRUSH_COLOUR = 0xff4a3a;
const ZONE_BRUSH_COLOURS = { homes: 0x5fe07a, shops: 0x58b4ff, industry: 0xffc040 } as const;

export interface LandToolContext {
  simulation: () => Simulation;
  cameraRig: CameraRig;
  terrain: TerrainRenderer;
  roadRenderer: RoadRenderer;
  activeToolBar: ActiveToolBar;
  toaster: Toaster;
  placementCard: PlacementCard;
  showBlockingBuildings: (buildingIds: number[]) => void;
  showPlannedBuildings: (buildings: Building[]) => void;
  onLandChanged: () => void;
  onToolChanged: (tool: ToolDefinition | null) => void;
}

export function isLandTool(tool: ToolDefinition): boolean {
  return tool.id in SURFACE_TOOLS || tool.id in SHAPE_TOOLS;
}

export function landBrushFor(toolId: string): LandBrush | null {
  const surface = SURFACE_TOOLS[toolId];
  if (surface) return { kind: "surface", surface };
  return SHAPE_TOOLS[toolId] ?? null;
}

export function landTilesFor(brush: LandBrush, start: LandCoordinate, end: LandCoordinate): LandCoordinate[] {
  return brush.kind === "river" ? riverTiles(planPath(start, end)) : rectangleTiles(start, end);
}

export function landProposalFor(simulation: Simulation, toolId: string, start: LandCoordinate, end: LandCoordinate): LandProposal | null {
  const brush = landBrushFor(toolId);
  if (!brush) return null;
  return landProposalForTiles(simulation, brush, landTilesFor(brush, start, end));
}

export function landProposalForTiles(simulation: Simulation, brush: LandBrush, tiles: LandCoordinate[]): LandProposal {
  const world = { land: simulation.land, roads: simulation.roads, rails: simulation.rails, buildingAt: (x: number, z: number) => simulation.buildings.atTile(x, z)?.id };
  return proposeLandEdit(world, brush, tiles);
}

const ZONE_BUILDING_WORDS: Record<string, [string, string]> = {
  homes: ["home building", "home buildings"],
  shops: ["shop or office", "shops and offices"],
  industry: ["industrial building", "industrial buildings"],
};

export function finalLandProposalFor(simulation: Simulation, toolId: string, start: LandCoordinate, end: LandCoordinate): LandProposal | null {
  const proposal = landProposalFor(simulation, toolId, start, end);
  const brush = landBrushFor(toolId);
  if (!proposal || !brush || brush.kind !== "zone" || !brush.zone) return proposal;
  if (proposal.blockingRoads.length > 0 || proposal.blockingBuildingIds.length > 0) return proposal;
  const zone = brush.zone;
  const zoneAfter = (x: number, z: number) => {
    const key = landKey(x, z);
    return proposal.changes.has(key) ? (proposal.changes.get(key)?.zone ?? undefined) : simulation.land.zoneAt(x, z);
  };
  const tiles = landTilesFor(brush, start, end);
  const buildings = simulation.planZoneFill(zone, tiles, zoneAfter);
  const emptyTiles = tiles.filter((tile) => zoneAfter(tile.x, tile.z) === zone && !simulation.buildings.atTile(tile.x, tile.z) && !buildings.some((building) => footprintTiles(building).some((covered) => covered.x === tile.x && covered.z === tile.z))).length;
  const [one, many] = ZONE_BUILDING_WORDS[zone];
  const buildingCost = buildings.reduce((total, building) => total + (findTool(building.typeId)?.costUsd ?? 0), 0);
  const notes = [buildings.length > 0 ? `builds ${buildings.length} ${buildings.length === 1 ? one : many}` : "", emptyTiles > 0 ? `${emptyTiles} tile${emptyTiles === 1 ? "" : "s"} too far from a road stay empty` : ""].filter((note) => note);
  const summary = [proposal.tileCount > 0 ? proposal.summary : "", ...notes].filter((part) => part).join(" · ");
  if (!proposal.valid && proposal.tileCount === 0 && buildings.length > 0) return { ...proposal, valid: true, reason: null, buildings, summary, costUsd: proposal.costUsd + buildingCost };
  if (proposal.valid && buildings.length === 0) return { ...proposal, buildings, summary, reason: null };
  return { ...proposal, buildings, summary, costUsd: proposal.costUsd + buildingCost };
}

export class LandTools {
  private activeTool: ToolDefinition | null = null;
  private dragStart: LandCoordinate | null = null;
  private dragEnd: LandCoordinate | null = null;
  private proposal: LandProposal | null = null;
  private stroke: BrushStroke | null = null;
  private brushSize = DEFAULT_BRUSH_SIZE;
  private hintShown = new Set<string>();

  constructor(private readonly context: LandToolContext) {}

  get tool(): ToolDefinition | null {
    return this.activeTool;
  }

  select(tool: ToolDefinition): void {
    if (this.activeTool?.id === tool.id) {
      this.deselect();
      return;
    }
    this.clearPreview();
    this.activeTool = tool;
    this.context.activeToolBar.show(tool.name);
    this.showBrushSizes();
    this.context.onToolChanged(tool);
    if (!this.hintShown.has(tool.id)) {
      this.hintShown.add(tool.id);
      this.context.toaster.show(FIRST_USE_HINTS[tool.id] ?? `Drag a box to paint ${tool.name.toLowerCase()}, then tap Build. The tool stays on until you close it.`);
    }
  }

  private showBrushSizes(): void {
    const brush = this.activeTool ? landBrushFor(this.activeTool.id) : null;
    if (!brush || !paintsFreehand(brush)) {
      this.context.activeToolBar.hideOptions();
      return;
    }
    this.context.activeToolBar.showOptions(
      "Brush",
      BRUSH_SIZES.map((size) => ({ id: String(size), label: BRUSH_SIZE_LABELS[size] })),
      String(this.brushSize),
      (id) => {
        this.brushSize = Number(id);
        this.showBrushSizes();
      },
    );
  }

  get currentBrushSize(): number {
    return this.brushSize;
  }

  deselect(): void {
    this.clearPreview();
    this.activeTool = null;
    this.context.activeToolBar.hideOptions();
    this.context.activeToolBar.hide();
    this.context.onToolChanged(null);
  }

  private tileAt(screenX: number, screenY: number): LandCoordinate | null {
    const ground = this.context.cameraRig.screenToGround(screenX, screenY);
    if (!ground) return null;
    return { x: Math.floor(ground.x / METRES_PER_TILE), z: Math.floor(ground.z / METRES_PER_TILE) };
  }

  dragStartAt(screenX: number, screenY: number): void {
    if (!this.activeTool) return;
    const tile = this.tileAt(screenX, screenY);
    if (!tile) return;
    this.clearPreview();
    this.dragStart = tile;
    this.dragEnd = tile;
    const brush = landBrushFor(this.activeTool.id);
    if (brush && paintsFreehand(brush)) {
      this.stroke = new BrushStroke(this.brushSize);
      this.stroke.extendTo(tile);
    }
    this.refresh(screenX, screenY);
  }

  dragMoveTo(screenX: number, screenY: number): void {
    if (!this.dragStart) return;
    const tile = this.tileAt(screenX, screenY);
    if (!tile || (this.dragEnd && tile.x === this.dragEnd.x && tile.z === this.dragEnd.z)) return;
    this.dragEnd = tile;
    if (this.stroke && !this.stroke.extendTo(tile)) return;
    this.refresh(screenX, screenY);
  }

  dragEndAt(screenX: number, screenY: number): void {
    if (!this.dragStart) return;
    this.dragMoveTo(screenX, screenY);
    const tool = this.activeTool;
    const brush = tool ? landBrushFor(tool.id) : null;
    if (tool && brush?.kind === "zone" && brush.zone && this.dragEnd) {
      this.proposal = finalLandProposalFor(this.context.simulation(), tool.id, this.dragStart, this.dragEnd);
      this.context.showPlannedBuildings(this.proposal?.buildings ?? []);
    }
    const proposal = this.proposal;
    this.dragStart = null;
    this.dragEnd = null;
    this.stroke = null;
    this.context.activeToolBar.hideDragLabel();
    if (!proposal) {
      this.clearPreview();
      return;
    }
    this.context.placementCard.show(
      {
        title: `${proposal.title} · ${proposal.summary}`,
        costLine: proposal.costUsd > 0 ? formatUsd(proposal.costUsd) : "Free",
        detailLines: [],
        warning: null,
        problem: proposal.valid ? null : (proposal.reason ?? "The land can't be changed here."),
        confirmLabel: "Build",
        canConfirm: proposal.valid,
      },
      () => this.confirm(),
      () => this.clearPreview(),
    );
  }

  private confirm(): void {
    const proposal = this.proposal;
    if (!proposal || !proposal.valid) return;
    this.context.simulation().applyLandProposal(proposal);
    this.clearPreview();
    this.context.onLandChanged();
    this.context.toaster.show(proposal.costUsd > 0 ? `${proposal.title} · ${proposal.summary} · ${formatUsd(proposal.costUsd)}` : `${proposal.title} · ${proposal.summary}`);
  }

  dragCancel(): void {
    this.clearPreview();
  }

  private refresh(screenX: number, screenY: number): void {
    const tool = this.activeTool;
    if (!tool || !this.dragStart || !this.dragEnd) return;
    const simulation = this.context.simulation();
    const brush = landBrushFor(tool.id);
    if (!brush) return;
    const tiles = this.stroke ? this.stroke.tiles : landTilesFor(brush, this.dragStart, this.dragEnd);
    const proposal = this.stroke ? landProposalForTiles(simulation, brush, this.stroke.tiles) : landProposalFor(simulation, tool.id, this.dragStart, this.dragEnd);
    this.proposal = proposal;
    const valid = proposal?.valid ?? false;
    const colour = !valid && proposal?.tileCount ? INVALID_BRUSH_COLOUR : brush.kind === "zone" && brush.zone ? ZONE_BRUSH_COLOURS[brush.zone] : brush.kind === "lake" || brush.kind === "river" || brush.kind === "sea" ? WATER_BRUSH_COLOUR : VALID_BRUSH_COLOUR;
    this.context.terrain.showBrush(simulation.land, tiles, colour);
    this.context.roadRenderer.showHighlights(simulation.roads, proposal?.blockingRoads ?? [], []);
    this.context.showBlockingBuildings(proposal?.blockingBuildingIds ?? []);
    if (proposal) {
      const text = proposal.valid ? `${proposal.title} · ${proposal.summary}${proposal.costUsd > 0 ? ` · ${formatUsd(proposal.costUsd)}` : ""}` : (proposal.reason ?? "Not possible here");
      this.context.activeToolBar.showDragLabel(text.length > 70 ? `${text.slice(0, 67)}…` : text, screenX, screenY, proposal.valid);
    }
  }

  private clearPreview(): void {
    this.stroke = null;
    this.dragStart = null;
    this.dragEnd = null;
    this.proposal = null;
    this.context.placementCard.hide();
    this.context.showPlannedBuildings([]);
    this.context.terrain.showBrush(null, [], VALID_BRUSH_COLOUR);
    this.context.activeToolBar.hideDragLabel();
    const roads = this.context.simulation().roads;
    this.context.roadRenderer.showHighlights(roads, [], []);
    this.context.showBlockingBuildings([]);
  }
}

export function landToolCost(toolId: string): number {
  return findTool(toolId)?.costUsd ?? 0;
}
