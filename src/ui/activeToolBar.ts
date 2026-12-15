import { createElement, escapeHtml, onPress } from "./dom";
import { icon } from "./icons";

export class ActiveToolBar {
  private readonly element: HTMLElement;
  private readonly label: HTMLElement;
  private readonly dragLabel: HTMLElement;

  constructor(parent: HTMLElement, onDeselect: () => void) {
    this.element = createElement("button", "active-tool");
    this.element.dataset.testid = "active-tool";
    this.label = createElement("span", "active-tool-label");
    this.element.append(this.label, createElement("span", "active-tool-close", `${icon("close")}<span>Deselect</span>`));
    onPress(this.element, onDeselect);
    this.dragLabel = createElement("div", "drag-label");
    this.dragLabel.dataset.testid = "drag-label";
    parent.append(this.element, this.dragLabel);
  }

  show(toolName: string): void {
    this.label.innerHTML = escapeHtml(toolName);
    this.element.classList.add("visible");
    document.body.classList.add("tool-active");
  }

  hide(): void {
    this.element.classList.remove("visible");
    document.body.classList.remove("tool-active");
    this.hideDragLabel();
  }

  showDragLabel(text: string, screenX: number, screenY: number, valid: boolean): void {
    this.dragLabel.textContent = text;
    this.dragLabel.classList.add("visible");
    this.dragLabel.classList.toggle("invalid", !valid);
    const width = this.dragLabel.offsetWidth;
    const x = Math.min(window.innerWidth - width / 2 - 8, Math.max(width / 2 + 8, screenX));
    const y = Math.max(96, screenY - 70);
    this.dragLabel.style.transform = `translate(${x - width / 2}px, ${y}px)`;
  }

  hideDragLabel(): void {
    this.dragLabel.classList.remove("visible");
  }
}
