import { createElement, escapeHtml, onPress } from "./dom";

export interface PlacementCardContent {
  title: string;
  costLine: string;
  detailLines: string[];
  warning: string | null;
  problem: string | null;
  confirmLabel: string;
  canConfirm: boolean;
  rotateLabel?: string;
}

export class PlacementCard {
  private readonly element: HTMLElement;
  private readonly body: HTMLElement;
  private readonly confirmButton: HTMLButtonElement;
  private readonly rotateButton: HTMLButtonElement;
  private rotateHandler: (() => void) | null = null;
  private confirmHandler: (() => void) | null = null;
  private cancelHandler: (() => void) | null = null;

  constructor(parent: HTMLElement) {
    this.element = createElement("section", "info-card placement-card");
    this.element.dataset.testid = "placement-card";
    this.body = createElement("div", "placement-body");
    const actions = createElement("div", "card-actions");
    const cancel = createElement("button", "card-button", "Cancel");
    cancel.dataset.testid = "placement-cancel";
    onPress(cancel, () => this.cancelHandler?.());
    this.confirmButton = createElement("button", "card-button primary", "Build");
    this.confirmButton.dataset.testid = "placement-confirm";
    onPress(this.confirmButton, () => {
      if (!this.confirmButton.disabled) this.confirmHandler?.();
    });
    this.rotateButton = createElement("button", "card-button card-rotate", "⟳ Rotate");
    this.rotateButton.dataset.testid = "placement-rotate";
    onPress(this.rotateButton, () => this.rotateHandler?.());
    actions.append(cancel, this.rotateButton, this.confirmButton);
    this.element.append(this.body, actions);
    parent.appendChild(this.element);
  }

  get isOpen(): boolean {
    return this.element.classList.contains("visible");
  }

  show(content: PlacementCardContent, onConfirm: () => void, onCancel: () => void, onRotate: (() => void) | null = null): void {
    this.confirmHandler = onConfirm;
    this.cancelHandler = onCancel;
    this.rotateHandler = onRotate;
    this.rotateButton.hidden = !onRotate;
    this.rotateButton.textContent = content.rotateLabel ?? "⟳ Rotate";
    const lines = [
      `<div class="placement-title">${escapeHtml(content.title)}</div>`,
      `<div class="placement-cost">${escapeHtml(content.costLine)}</div>`,
      ...content.detailLines.map((line) => `<div class="placement-detail">${escapeHtml(line)}</div>`),
      content.warning ? `<div class="placement-warning">${escapeHtml(content.warning)}</div>` : "",
      content.problem ? `<div class="placement-problem">${escapeHtml(content.problem)}</div>` : "",
    ];
    this.body.innerHTML = lines.join("");
    this.confirmButton.textContent = content.confirmLabel;
    this.confirmButton.disabled = !content.canConfirm;
    this.element.classList.add("visible");
    document.body.classList.add("card-open");
  }

  hide(): void {
    this.element.classList.remove("visible");
    document.body.classList.remove("card-open");
  }
}
