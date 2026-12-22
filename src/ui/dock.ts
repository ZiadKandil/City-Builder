import { CATEGORY_LABELS, CATEGORY_ORDER, describeCost, describePeople, formatUsd, toolsInCategory, type ToolCategory, type ToolDefinition } from "../sim/catalog";
import { createElement, escapeHtml, onPress } from "./dom";
import { icon, type IconName } from "./icons";

export interface DockHandlers {
  onToolChosen: (tool: ToolDefinition) => void;
  onUndo: () => void;
  onRotate: () => void;
  onCycleBuildingView: () => void;
  onCategoryOpened: () => void;
}

const CATEGORY_ICONS: Record<ToolCategory, IconName> = {
  land: "land",
  roads: "roads",
  traffic: "traffic",
  homes: "homes",
  work: "work",
  services: "services",
  fun: "fun",
  places: "places",
  utilities: "utilities",
};

export class Dock {
  readonly element: HTMLElement;
  private readonly tray: HTMLElement;
  private readonly trayTitle: HTMLElement;
  private readonly trayCards: HTMLElement;
  private readonly categoryButtons = new Map<ToolCategory, HTMLButtonElement>();
  private readonly undoButton: HTMLButtonElement;
  readonly rotateButton: HTMLButtonElement;
  readonly buildingViewButton: HTMLButtonElement;
  private openCategory: ToolCategory | null = null;

  constructor(parent: HTMLElement, private readonly handlers: DockHandlers) {
    this.tray = createElement("section", "tool-tray");
    this.tray.dataset.testid = "tool-tray";
    const trayHeader = createElement("div", "tray-header");
    this.trayTitle = createElement("span", "tray-title");
    const trayClose = createElement("button", "tray-close", icon("close"));
    trayClose.setAttribute("aria-label", "Close");
    onPress(trayClose, () => this.closeTray());
    trayHeader.append(this.trayTitle, trayClose);
    this.trayCards = createElement("div", "tray-cards");
    this.tray.append(trayHeader, this.trayCards);

    this.rotateButton = createElement("button", "rotate-button", icon("rotate"));
    this.rotateButton.setAttribute("aria-label", "Rotate view");
    this.rotateButton.dataset.testid = "rotate-button";
    onPress(this.rotateButton, () => this.handlers.onRotate());
    this.buildingViewButton = createElement("button", "rotate-button building-view-button", icon("buildingView"));
    this.buildingViewButton.setAttribute("aria-label", "Change how buildings are shown");
    this.buildingViewButton.dataset.testid = "building-view-button";
    this.buildingViewButton.dataset.mode = "solid";
    onPress(this.buildingViewButton, () => this.handlers.onCycleBuildingView());

    this.element = createElement("nav", "dock");
    for (const category of CATEGORY_ORDER) {
      const button = createElement("button", "dock-button", `${icon(CATEGORY_ICONS[category])}<span class="dock-label">${CATEGORY_LABELS[category]}</span>`);
      button.dataset.testid = `dock-${category}`;
      onPress(button, () => this.toggleCategory(category));
      this.categoryButtons.set(category, button);
      this.element.appendChild(button);
    }
    this.undoButton = createElement("button", "dock-button dock-undo", `${icon("undo")}<span class="dock-label">Undo</span>`);
    this.undoButton.dataset.testid = "dock-undo";
    onPress(this.undoButton, () => this.handlers.onUndo());
    this.element.appendChild(this.undoButton);
    this.setUndoAvailable(false);
    parent.append(this.tray, this.rotateButton, this.buildingViewButton, this.element);
  }

  showBuildingView(mode: string): void {
    this.buildingViewButton.dataset.mode = mode;
  }

  private selectedToolId: string | null = null;

  markSelectedTool(toolId: string | null): void {
    this.selectedToolId = toolId;
    for (const card of this.trayCards.querySelectorAll<HTMLElement>(".tool-card")) card.classList.toggle("selected", card.dataset.testid === `tool-${toolId}`);
  }

  setUndoAvailable(available: boolean): void {
    this.undoButton.classList.toggle("disabled", !available);
    this.undoButton.setAttribute("aria-disabled", String(!available));
  }

  isTrayOpen(): boolean {
    return this.openCategory !== null;
  }

  closeTray(): void {
    this.openCategory = null;
    this.tray.classList.remove("visible");
    document.body.classList.remove("tray-open");
    for (const button of this.categoryButtons.values()) button.classList.remove("active");
  }

  private toggleCategory(category: ToolCategory): void {
    if (this.openCategory === category) {
      this.closeTray();
      return;
    }
    this.openCategory = category;
    for (const [key, button] of this.categoryButtons) button.classList.toggle("active", key === category);
    this.trayTitle.textContent = CATEGORY_LABELS[category];
    this.trayCards.innerHTML = "";
    for (const tool of toolsInCategory(category)) this.trayCards.appendChild(this.createToolCard(tool));
    this.trayCards.scrollLeft = 0;
    this.tray.classList.add("visible");
    document.body.classList.add("tray-open");
    this.handlers.onCategoryOpened();
  }

  private createToolCard(tool: ToolDefinition): HTMLElement {
    const card = createElement("button", `tool-card${tool.unlocked ? "" : " locked"}${tool.id === this.selectedToolId ? " selected" : ""}`);
    card.dataset.testid = `tool-${tool.id}`;
    const people = describePeople(tool);
    const upkeepUnit = tool.costUnit === "each" ? "/mo" : "/mo per tile";
    card.innerHTML = `
      <span class="tool-name">${escapeHtml(tool.name)}</span>
      <span class="tool-cost">${escapeHtml(describeCost(tool))}</span>
      ${tool.upkeepMonthlyUsd > 0 ? `<span class="tool-upkeep">Upkeep ${escapeHtml(formatUsd(tool.upkeepMonthlyUsd))}${upkeepUnit}</span>` : `<span class="tool-upkeep">${tool.category === "land" ? "Drag to paint" : "Drag over roads"}</span>`}
      ${people.length ? `<span class="tool-people">${escapeHtml(people.slice(0, 2).join(" · "))}</span>` : ""}
      ${tool.unlocked ? "" : `<span class="tool-lock">${icon("lock")}Not yet available</span>`}`;
    onPress(card, () => this.handlers.onToolChosen(tool));
    return card;
  }
}
