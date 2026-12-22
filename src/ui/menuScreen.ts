import { NAMED_SLOT_IDS, slotLabel, type SaveFile, type SlotId } from "../save/saveSchema";
import type { SaveListing } from "../save/saveStorage";
import { createElement, escapeHtml, formatCount, onPress } from "./dom";
import { icon } from "./icons";
import { BIOME_DETAILS, BIOME_LABELS, BIOMES, type Biome } from "../sim/land/landTypes";

export interface MenuHandlers {
  onContinue: () => void;
  onNewGame: (biome: Biome) => void;
  onLoad: (slotId: SlotId) => void;
  onSave: (slotId: SlotId) => void;
  onResume: () => void;
  onMainMenu: () => void;
  listSaves: (slotIds: SlotId[]) => Promise<SaveListing[]>;
  mostRecentSave: () => Promise<SaveFile | null>;
}

type MenuView = "start" | "load" | "city" | "save" | "land";

export const GAME_TITLE = "City Builder";

function relativeTime(iso: string): string {
  const seconds = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function describeSave(save: SaveFile): string {
  return `${save.summary.dateLabel} · ${formatCount(save.summary.population)} people · ${relativeTime(save.savedAtIso)}`;
}

export class MenuScreen {
  readonly element: HTMLElement;
  private readonly panel: HTMLElement;
  private view: MenuView = "start";
  private inGame = false;
  private renderToken = 0;

  constructor(parent: HTMLElement, private readonly handlers: MenuHandlers) {
    this.element = createElement("div", "menu-screen");
    this.element.dataset.testid = "menu-screen";
    this.panel = createElement("div", "menu-panel");
    this.element.appendChild(this.panel);
    parent.appendChild(this.element);
  }

  get isOpen(): boolean {
    return this.element.classList.contains("visible");
  }

  async openStart(): Promise<void> {
    this.inGame = false;
    this.element.classList.add("visible", "start");
    await this.show("start");
  }

  async openCityMenu(): Promise<void> {
    this.inGame = true;
    this.element.classList.add("visible");
    this.element.classList.remove("start");
    await this.show("city");
  }

  close(): void {
    this.element.classList.remove("visible", "start");
  }

  private async show(view: MenuView): Promise<void> {
    this.view = view;
    const token = ++this.renderToken;
    const content = await this.build(view);
    if (token !== this.renderToken) return;
    this.panel.replaceChildren(...content);
    this.panel.dataset.view = view;
  }

  private button(label: string, iconName: Parameters<typeof icon>[0], handler: () => void, variant = "", detail = ""): HTMLButtonElement {
    const button = createElement("button", `menu-button ${variant}`.trim());
    button.innerHTML = `${icon(iconName)}<span class="menu-button-text"><span class="menu-button-label">${escapeHtml(label)}</span>${detail ? `<span class="menu-button-detail">${escapeHtml(detail)}</span>` : ""}</span>`;
    onPress(button, handler);
    return button;
  }

  private heading(text: string, backTo: MenuView | null): HTMLElement {
    const header = createElement("div", "menu-heading");
    if (backTo) {
      const back = createElement("button", "menu-back", "‹ Back");
      onPress(back, () => void this.show(backTo));
      header.appendChild(back);
    }
    header.appendChild(createElement("h2", "", escapeHtml(text)));
    return header;
  }

  private async build(view: MenuView): Promise<HTMLElement[]> {
    switch (view) {
      case "start": {
        const title = createElement("div", "menu-title", `<h1>${GAME_TITLE}</h1><p>Plan it. Build it. Watch it live.</p>`);
        const items: HTMLElement[] = [title];
        const recent = await this.handlers.mostRecentSave();
        if (recent) {
          const continueButton = this.button("Continue City", "home", () => this.handlers.onContinue(), "primary", `${recent.summary.cityName} · ${describeSave(recent)}`);
          continueButton.dataset.testid = "continue-button";
          items.push(continueButton);
        }
        const newGame = this.button("New Game", "plus", () => void this.show("land"), recent ? "" : "primary", "Pick your land: meadows, forest, desert or snow");
        newGame.dataset.testid = "new-game-button";
        items.push(newGame);
        const load = this.button("Load City", "folder", () => void this.show("load"));
        load.dataset.testid = "load-button";
        items.push(load);
        return items;
      }
      case "city": {
        const resume = this.button("Resume", "play", () => this.handlers.onResume(), "primary");
        resume.dataset.testid = "resume-button";
        const save = this.button("Save City", "save", () => void this.show("save"));
        save.dataset.testid = "save-city-button";
        const load = this.button("Load City", "folder", () => void this.show("load"));
        const newGame = this.button("New Game", "plus", () => void this.show("land"));
        newGame.dataset.testid = "new-game-button";
        const main = this.button("Main Menu", "home", () => this.handlers.onMainMenu());
        return [this.heading("City Menu", null), resume, save, load, newGame, main];
      }
      case "land": {
        const choices = BIOMES.map((biome) => {
          const choice = this.button(BIOME_LABELS[biome], "land", () => this.handlers.onNewGame(biome), biome === "grassland" ? "primary" : "", BIOME_DETAILS[biome]);
          choice.dataset.testid = `biome-${biome}`;
          return choice;
        });
        return [this.heading("Choose Your Land", this.inGame ? "city" : "start"), ...choices];
      }
      case "save": {
        const listings = await this.handlers.listSaves(NAMED_SLOT_IDS);
        const rows = listings.map((listing) => {
          const detail = listing.save ? `${listing.save.summary.cityName} · ${describeSave(listing.save)}` : "Empty";
          const row = this.button(slotLabel(listing.slotId), "save", () => this.handlers.onSave(listing.slotId), "slot", detail);
          row.dataset.testid = `save-${listing.slotId}`;
          return row;
        });
        return [this.heading("Save City", "city"), ...rows];
      }
      case "load": {
        const slotIds: SlotId[] = ["auto", "previous-auto", ...NAMED_SLOT_IDS];
        const listings = await this.handlers.listSaves(slotIds);
        const rows = listings
          .filter((listing) => listing.save || listing.problem || NAMED_SLOT_IDS.includes(listing.slotId))
          .map((listing) => {
            const detail = listing.problem ?? (listing.save ? `${listing.save.summary.cityName} · ${describeSave(listing.save)}` : "Empty");
            const row = this.button(slotLabel(listing.slotId), "folder", () => listing.save && this.handlers.onLoad(listing.slotId), `slot${listing.save ? "" : " empty"}`, detail);
            row.dataset.testid = `load-${listing.slotId}`;
            if (!listing.save) row.disabled = true;
            return row;
          });
        return [this.heading("Load City", this.inGame ? "city" : "start"), ...rows];
      }
    }
  }

  refresh(): void {
    void this.show(this.view);
  }
}
