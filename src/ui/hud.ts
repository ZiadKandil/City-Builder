import { formatSignedUsd, formatUsd } from "../sim/catalog";
import { commuteText, openJobReasons, vacantHomeReasons } from "../sim/cityMetrics";
import type { ProblemKind } from "../sim/life/cityLife";
import type { CityStatistics, GameSpeed } from "../sim/worldState";
import { createElement, escapeHtml, formatCount, onPress, setTextIfChanged } from "./dom";
import { icon, ICONS } from "./icons";

export interface HudSnapshot {
  cityName: string;
  dateLabel: string;
  clockLabel: string;
  monthLabel: string;
  speed: GameSpeed;
  overallRank: number;
  liveabilityRank: number;
  safetyRank: number;
  totalCities: number;
  statistics: CityStatistics;
  weakestAspect: { name: string; score: number } | null;
  safetyScore: number | null;
  healthScore: number | null;
}

export interface HudHandlers {
  onOpenMenu: () => void;
  onRenameCity: () => void;
  onCycleSpeed: () => void;
  onShowProblem: (kind: ProblemKind) => void;
}

type BriefLine = string | { text: string; show: ProblemKind | null };

const VACANT_HOME_PROBLEMS: Partial<Record<string, ProblemKind>> = { "no-road": "homes-no-road", appeal: "homes-unattractive" };
const OPEN_JOB_PROBLEMS: Partial<Record<string, ProblemKind>> = { "no-road": "work-no-road", "hard-to-reach": "work-hard-to-reach" };

type ChipKey = "city" | "date" | "rank" | "money" | "population" | "jobs" | "parking" | "happiness";

const HOLD_TO_BRIEF_MS = 360;
const BRIEF_LINGER_MS = 2600;

const SPEED_LABELS: Record<GameSpeed, string> = { 0: "Paused", 1: "Normal", 2: "Fast", 4: "Fastest" };
const SPEED_ICONS: Record<GameSpeed, string> = { 0: ICONS.pause, 1: ICONS.play, 2: ICONS.fast, 4: ICONS.fastest };

export class Hud {
  readonly element: HTMLElement;
  private readonly values = new Map<ChipKey, HTMLElement>();
  private readonly chips = new Map<ChipKey, HTMLElement>();
  private readonly speedButton: HTMLButtonElement;
  private readonly brief: HTMLElement;
  private snapshot: HudSnapshot | null = null;
  private openBriefKey: ChipKey | null = null;
  private briefHideTimer: number | null = null;
  private renderedSpeed: GameSpeed | null = null;

  constructor(parent: HTMLElement, private readonly handlers: HudHandlers) {
    this.element = createElement("header", "hud");
    const firstRow = createElement("div", "hud-row");
    const secondRow = createElement("div", "hud-row hud-row-stats");
    const menuButton = createElement("button", "hud-icon-button", icon("menu"));
    menuButton.setAttribute("aria-label", "City menu");
    menuButton.dataset.testid = "menu-button";
    onPress(menuButton, () => this.handlers.onOpenMenu());
    firstRow.appendChild(menuButton);
    firstRow.appendChild(this.createChip("city", "", "chip-city"));
    firstRow.appendChild(this.createChip("date", "", "chip-date"));
    this.speedButton = createElement("button", "hud-icon-button speed-button");
    this.speedButton.dataset.testid = "speed-button";
    onPress(this.speedButton, () => this.handlers.onCycleSpeed());
    firstRow.appendChild(this.speedButton);
    firstRow.appendChild(this.createChip("rank", icon("globe"), "chip-rank"));
    secondRow.appendChild(this.createChip("money", '<span class="chip-glyph">∞</span>', "chip-money"));
    secondRow.appendChild(this.createChip("population", icon("people")));
    secondRow.appendChild(this.createChip("jobs", icon("briefcase")));
    secondRow.appendChild(this.createChip("parking", icon("parking")));
    secondRow.appendChild(this.createChip("happiness", icon("smile")));
    this.element.append(firstRow, secondRow);
    this.brief = createElement("div", "chip-brief");
    this.brief.dataset.testid = "chip-brief";
    this.element.appendChild(this.brief);
    parent.appendChild(this.element);
    document.addEventListener("pointerdown", (event) => {
      if (this.openBriefKey && !this.element.contains(event.target as Node)) this.hideBrief();
    });
  }

  update(snapshot: HudSnapshot): void {
    this.snapshot = snapshot;
    const statistics = snapshot.statistics;
    setTextIfChanged(this.values.get("city")!, snapshot.cityName);
    setTextIfChanged(this.values.get("date")!, `${snapshot.clockLabel} · ${snapshot.dateLabel.replace(/ \d{4}$/, "")}`);
    setTextIfChanged(this.values.get("rank")!, `#${snapshot.overallRank}`);
    setTextIfChanged(this.values.get("money")!, formatSignedUsd(statistics.monthlyBalanceUsd));
    setTextIfChanged(this.values.get("population")!, `${formatCount(statistics.population)}/${formatCount(statistics.housingCapacity)}`);
    setTextIfChanged(this.values.get("jobs")!, `${formatCount(statistics.jobsFilled)}/${formatCount(statistics.jobsTotal)}`);
    setTextIfChanged(this.values.get("parking")!, `${formatCount(statistics.parkingUsed)}/${formatCount(statistics.parkingTotal)}`);
    setTextIfChanged(this.values.get("happiness")!, statistics.happinessPercent === null ? "–" : `${Math.round(statistics.happinessPercent)}%`);
    if (this.renderedSpeed !== snapshot.speed) {
      this.renderedSpeed = snapshot.speed;
      this.speedButton.innerHTML = `<span class="icon">${SPEED_ICONS[snapshot.speed]}</span>`;
      this.speedButton.setAttribute("aria-label", `Game speed: ${SPEED_LABELS[snapshot.speed]}`);
      this.speedButton.classList.toggle("paused", snapshot.speed === 0);
    }
    if (this.openBriefKey) this.renderBrief(this.openBriefKey);
  }

  private createChip(key: ChipKey, leading: string, extraClass = ""): HTMLElement {
    const chip = createElement("button", `chip ${extraClass}`.trim());
    chip.dataset.testid = `chip-${key}`;
    chip.innerHTML = leading;
    const value = createElement("span", "chip-value");
    chip.appendChild(value);
    this.values.set(key, value);
    this.chips.set(key, chip);
    let holdTimer: number | null = null;
    let heldOpen = false;
    chip.addEventListener("pointerdown", () => {
      heldOpen = false;
      holdTimer = window.setTimeout(() => {
        heldOpen = true;
        this.showBrief(key, false);
      }, HOLD_TO_BRIEF_MS);
    });
    const endHold = () => {
      if (holdTimer !== null) window.clearTimeout(holdTimer);
      holdTimer = null;
      if (heldOpen) this.scheduleBriefHide();
    };
    chip.addEventListener("pointerup", endHold);
    chip.addEventListener("pointerleave", endHold);
    chip.addEventListener("pointercancel", endHold);
    chip.addEventListener("contextmenu", (event) => event.preventDefault());
    chip.addEventListener("click", (event) => {
      event.stopPropagation();
      if (heldOpen) return;
      if (key === "city") {
        this.hideBrief();
        this.handlers.onRenameCity();
        return;
      }
      if (this.openBriefKey === key) this.hideBrief();
      else this.showBrief(key, true);
    });
    return chip;
  }

  private showBrief(key: ChipKey, autoHide: boolean): void {
    this.openBriefKey = key;
    this.renderBrief(key);
    this.brief.classList.add("visible");
    for (const [chipKey, chip] of this.chips) chip.classList.toggle("active", chipKey === key);
    if (this.briefHideTimer !== null) window.clearTimeout(this.briefHideTimer);
    this.briefHideTimer = null;
    if (autoHide) this.scheduleBriefHide(BRIEF_LINGER_MS + 1400);
  }

  private scheduleBriefHide(delay = BRIEF_LINGER_MS): void {
    if (this.briefHideTimer !== null) window.clearTimeout(this.briefHideTimer);
    this.briefHideTimer = window.setTimeout(() => this.hideBrief(), delay);
  }

  private hideBrief(): void {
    this.openBriefKey = null;
    this.brief.classList.remove("visible");
    for (const chip of this.chips.values()) chip.classList.remove("active");
  }

  private renderBrief(key: ChipKey): void {
    if (!this.snapshot) return;
    const { title, lines } = this.describe(key, this.snapshot);
    const html = `<strong>${escapeHtml(title)}</strong>${lines.map((line) => (typeof line === "string" || !line.show ? `<span>${escapeHtml(typeof line === "string" ? line : line.text)}</span>` : `<span class="brief-line-with-action">${escapeHtml(line.text)} <button class="brief-show" data-problem="${line.show}" data-testid="brief-show-${line.show}">Show</button></span>`)).join("")}`;
    if (this.brief.innerHTML !== html) {
      this.brief.innerHTML = html;
      this.brief.querySelectorAll<HTMLButtonElement>(".brief-show").forEach((button) => {
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          if (this.briefHideTimer !== null) window.clearTimeout(this.briefHideTimer);
          this.briefHideTimer = null;
          this.handlers.onShowProblem(button.dataset.problem as ProblemKind);
        });
      });
    }
  }

  private describe(key: ChipKey, snapshot: HudSnapshot): { title: string; lines: BriefLine[] } {
    const statistics = snapshot.statistics;
    switch (key) {
      case "city":
        return { title: snapshot.cityName, lines: ["Your city. Tap the name to rename it."] };
      case "date":
        return { title: `${snapshot.dateLabel} · ${snapshot.clockLabel}`, lines: [`Game speed: ${SPEED_LABELS[snapshot.speed]}.`, "Use the speed button to pause or fast-forward."] };
      case "rank":
        return {
          title: `World rank #${snapshot.overallRank} of ${snapshot.totalCities}`,
          lines: [`Best place to live: #${snapshot.liveabilityRank} · Safest: #${snapshot.safetyRank}`, statistics.population > 0 ? "Updated every month from your city's real conditions." : "Cities without residents rank last."],
        };
      case "money":
        return {
          title: "Funds: unlimited",
          lines: [`${snapshot.monthLabel}: income ${formatUsd(statistics.monthlyIncomeUsd)}, upkeep ${formatUsd(statistics.monthlyUpkeepUsd)}.`, `Monthly balance ${formatSignedUsd(statistics.monthlyBalanceUsd)}. Costs are shown but never charged.`],
        };
      case "population": {
        const vacant = Math.max(0, statistics.housingCapacity - statistics.population);
        const commute = statistics.population > 0 ? [`Getting to work: ${commuteText(statistics)}.`] : [];
        const waiting = statistics.housingCapacity > 0 && statistics.jobsTotal === 0 ? ["Nobody moves in until there are jobs to go to."] : statistics.housingCapacity > 0 && statistics.waterSupply <= 0 ? ["Nobody moves in until there is water (Utility tab)."] : statistics.housingCapacity > 0 && statistics.powerSupply <= 0 ? ["Nobody moves in until there is power (Utility tab)."] : [];
        const utilities = statistics.housingCapacity > 0 ? [`Water ${Math.round(statistics.waterDemand).toLocaleString("en-US")} of ${Math.round(statistics.waterSupply).toLocaleString("en-US")} m³/day · power ${statistics.powerDemand} of ${statistics.powerSupply} MW.`] : [];
        return {
          title: `${statistics.population.toLocaleString("en-US")} residents`,
          lines: statistics.housingCapacity > 0 ? [`Homes for ${statistics.housingCapacity.toLocaleString("en-US")} · ${vacant.toLocaleString("en-US")} vacant.`, ...(waiting.length > 0 ? waiting : vacantHomeReasons(statistics).map((entry) => ({ text: entry.text, show: VACANT_HOME_PROBLEMS[entry.reason] ?? null }))), ...utilities, ...commute] : ["No homes yet. Build roads, then apartments."],
        };
      }
      case "jobs":
        return {
          title: `${statistics.jobsFilled.toLocaleString("en-US")} of ${statistics.jobsTotal.toLocaleString("en-US")} jobs filled`,
          lines:
            statistics.jobsTotal > 0
              ? [
                  `${(statistics.jobsTotal - statistics.jobsFilled).toLocaleString("en-US")} jobs still open.`,
                  ...openJobReasons(statistics).map((entry) => ({ text: entry.text, show: OPEN_JOB_PROBLEMS[entry.reason] ?? null })),
                  statistics.workforce > 0 ? `${Math.round(Math.max(0, ((statistics.workforce - statistics.jobsFilled) / statistics.workforce) * 100))}% of ${statistics.workforce.toLocaleString("en-US")} workers are unemployed.` : "Workers come from the homes you build.",
                ]
              : ["No workplaces yet. Shops, offices and factories add jobs."],
        };
      case "parking":
        return {
          title: `${statistics.parkingUsed.toLocaleString("en-US")} of ${statistics.parkingTotal.toLocaleString("en-US")} parking bays in use`,
          lines:
            statistics.parkingTotal > 0
              ? [
                  `Street parking ${(statistics.parkingStreetBays ?? 0).toLocaleString("en-US")} bays · lots and garages ${Math.max(0, statistics.parkingTotal - (statistics.parkingStreetBays ?? 0)).toLocaleString("en-US")} spaces.`,
                  `People need about ${statistics.parkingDemand.toLocaleString("en-US")} spaces at busy times.`,
                  statistics.circlingDrivers > 0 ? `${statistics.circlingDrivers} drivers are circling, looking for a space.` : "Drivers park in bays near where they are going.",
                  ...(statistics.homesWithoutParking > 0 ? [{ text: `${statistics.homesWithoutParking} home${statistics.homesWithoutParking === 1 ? " has" : "s have"} no parking nearby.`, show: "homes-no-parking" as ProblemKind }] : []),
                ]
              : ["No parking yet. Add parking lanes so people can drive."],
        };
      case "happiness":
        return {
          title: statistics.happinessPercent === null ? "Happiness" : `Happiness ${Math.round(statistics.happinessPercent)}%`,
          lines:
            statistics.happinessPercent === null
              ? ["Nobody lives here yet.", "Open the City Report (chart button) to see every aspect."]
              : [
                  `Safety ${snapshot.safetyScore ?? "–"}% · Health ${snapshot.healthScore ?? "–"}%`,
                  snapshot.weakestAspect ? `Weakest: ${snapshot.weakestAspect.name} ${snapshot.weakestAspect.score}%. See the City Report.` : "See the City Report for every aspect.",
                ],
        };
    }
  }
}
