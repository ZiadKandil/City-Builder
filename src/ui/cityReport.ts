import { GRADE_LABELS, type CityMetric, type MetricId } from "../sim/cityMetrics";
import { createElement, escapeHtml, onPress } from "./dom";
import { icon } from "./icons";
import type { ZoneDemand } from "../sim/growth/zoneGrowth";

export interface CityReportSnapshot {
  metrics: CityMetric[];
  happinessPercent: number | null;
  overallRank: number;
  liveabilityRank: number;
  safetyRank: number;
  totalCities: number;
  demand?: ZoneDemand;
}

const DEMAND_LABELS: Array<[keyof ZoneDemand, string]> = [["homes", "Homes"], ["shops", "Shops"], ["industry", "Industry"]];

function demandWord(value: number): string {
  if (value > 0.6) return "High";
  if (value > 0.25) return "Some";
  if (value > 0.05) return "Low";
  return "None";
}

export class CityReport {
  readonly element: HTMLElement;
  private readonly header: HTMLElement;
  private readonly list: HTMLElement;
  private expandedMetric: MetricId | null = null;
  private lastRenderedHtml = "";
  private snapshot: CityReportSnapshot | null = null;

  constructor(parent: HTMLElement, private readonly onClose: () => void) {
    this.element = createElement("section", "city-report");
    this.element.dataset.testid = "city-report";
    const top = createElement("div", "report-top");
    this.header = createElement("div", "report-header");
    const close = createElement("button", "tray-close", icon("close"));
    close.setAttribute("aria-label", "Close report");
    onPress(close, () => this.onClose());
    top.append(this.header, close);
    this.list = createElement("div", "report-list");
    this.list.addEventListener("click", (event) => {
      const row = (event.target as HTMLElement).closest<HTMLElement>("[data-metric]");
      if (!row) return;
      event.stopPropagation();
      const id = row.dataset.metric as MetricId;
      this.expandedMetric = this.expandedMetric === id ? null : id;
      if (this.snapshot) this.update(this.snapshot);
    });
    this.element.append(top, this.list);
    parent.appendChild(this.element);
  }

  get isOpen(): boolean {
    return this.element.classList.contains("visible");
  }

  open(snapshot: CityReportSnapshot): void {
    this.element.classList.add("visible");
    this.update(snapshot);
  }

  close(): void {
    this.element.classList.remove("visible");
    this.expandedMetric = null;
  }

  update(snapshot: CityReportSnapshot): void {
    this.snapshot = snapshot;
    if (!this.isOpen) return;
    const happiness = snapshot.happinessPercent === null ? "–" : `${snapshot.happinessPercent}%`;
    const headerHtml = `<strong>City Report</strong><span>Happiness ${happiness} · World #${snapshot.overallRank} · Safest #${snapshot.safetyRank} of ${snapshot.totalCities}</span>`;
    if (this.header.innerHTML !== headerHtml) this.header.innerHTML = headerHtml;
    const demand = snapshot.demand
      ? `<div class="demand-row" data-testid="zone-demand"><span class="demand-title">Zone demand</span>${DEMAND_LABELS.map(([key, label]) => `<span class="demand-item demand-${key}"><span class="demand-name">${label}</span><span class="demand-bar"><span style="width:${Math.round(Math.max(0, snapshot.demand![key]) * 100)}%"></span></span><span class="demand-word">${demandWord(snapshot.demand![key])}</span></span>`).join("")}</div>`
      : "";
    const rows = demand + snapshot.metrics.map((metric) => this.rowHtml(metric)).join("");
    if (rows !== this.lastRenderedHtml) {
      this.lastRenderedHtml = rows;
      this.list.innerHTML = rows;
    }
  }

  private rowHtml(metric: CityMetric): string {
    const expanded = this.expandedMetric === metric.id;
    const width = metric.score ?? 0;
    const value = metric.score === null ? "–" : `${metric.score}%`;
    const details = expanded ? `<div class="metric-details"><span>${escapeHtml(metric.summary)}</span>${metric.details.map((line) => `<span>${escapeHtml(line)}</span>`).join("")}</div>` : "";
    return `<button class="metric-row grade-${metric.grade}${expanded ? " expanded" : ""}" data-metric="${metric.id}" data-testid="metric-${metric.id}">
      <span class="metric-line">
        <span class="metric-name">${escapeHtml(metric.name)}</span>
        <span class="metric-bar"><span style="width:${width}%"></span></span>
        <span class="metric-value">${value}</span>
        <span class="metric-grade">${GRADE_LABELS[metric.grade]}</span>
      </span>${details}
    </button>`;
  }
}
