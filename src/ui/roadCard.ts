import { createElement, escapeHtml, onPress } from "./dom";
import { icon } from "./icons";

export interface RoadCardAction {
  id: string;
  label: string;
  detail: string;
  enabled: boolean;
}

export interface RoadCardContent {
  title: string;
  lines: string[];
  warning: string | null;
  actions: RoadCardAction[];
}

export class RoadCard {
  private readonly element: HTMLElement;
  private readonly body: HTMLElement;
  private readonly actionRow: HTMLElement;
  private actionHandler: ((id: string) => void) | null = null;
  private closeHandler: (() => void) | null = null;

  constructor(parent: HTMLElement, private readonly testPrefix = "road") {
    this.element = createElement("section", `info-card ${testPrefix}-card road-card`);
    this.element.dataset.testid = `${testPrefix}-card`;
    const top = createElement("div", "card-top");
    this.body = createElement("div", "placement-body");
    const close = createElement("button", "tray-close", icon("close"));
    close.setAttribute("aria-label", "Close");
    onPress(close, () => this.closeHandler?.());
    top.append(this.body, close);
    this.actionRow = createElement("div", "card-actions road-actions");
    this.actionRow.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-action]");
      if (!button || button.disabled) return;
      event.stopPropagation();
      this.actionHandler?.(button.dataset.action!);
    });
    this.element.append(top, this.actionRow);
    parent.appendChild(this.element);
  }

  private renderedBody = "";
  private renderedActions = "";

  get isOpen(): boolean {
    return this.element.classList.contains("visible");
  }

  show(content: RoadCardContent, onAction: (id: string) => void, onClose: () => void): void {
    this.actionHandler = onAction;
    this.closeHandler = onClose;
    const bodyHtml = [
      `<div class="placement-title">${escapeHtml(content.title)}</div>`,
      ...content.lines.map((line) => `<div class="placement-detail">${escapeHtml(line)}</div>`),
      content.warning ? `<div class="placement-warning">${escapeHtml(content.warning)}</div>` : "",
    ].join("");
    if (bodyHtml !== this.renderedBody) {
      this.body.innerHTML = bodyHtml;
      this.renderedBody = bodyHtml;
    }
    const actionsHtml = content.actions
      .map(
        (action) =>
          `<button class="card-button compact" data-action="${action.id}" data-testid="${this.testPrefix}-action-${action.id}" ${action.enabled ? "" : "disabled"}><span>${escapeHtml(action.label)}</span><small>${escapeHtml(action.detail)}</small></button>`,
      )
      .join("");
    if (actionsHtml !== this.renderedActions) {
      this.actionRow.innerHTML = actionsHtml;
      this.renderedActions = actionsHtml;
    }
    this.element.classList.add("visible");
    document.body.classList.add("card-open");
  }

  hide(): void {
    this.element.classList.remove("visible");
    document.body.classList.remove("card-open");
  }
}
