import { createElement, escapeHtml, onPress } from "./dom";
import { icon } from "./icons";

export class ActiveToolBar {
  private readonly element: HTMLElement;
  private readonly label: HTMLElement;
  private readonly dragLabel: HTMLElement;
  private readonly options: HTMLElement;
  private optionHandler: ((id: string) => void) | null = null;

  constructor(parent: HTMLElement, onDeselect: () => void) {
    this.element = createElement("button", "active-tool");
    this.element.dataset.testid = "active-tool";
    this.label = createElement("span", "active-tool-label");
    this.element.append(this.label, createElement("span", "active-tool-close", `${icon("close")}<span>Deselect</span>`));
    onPress(this.element, onDeselect);
    this.dragLabel = createElement("div", "drag-label");
    this.dragLabel.dataset.testid = "drag-label";
    this.options = createElement("div", "tool-options");
    this.options.dataset.testid = "tool-options";
    this.options.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-option]");
      if (!button) return;
      event.stopPropagation();
      this.optionHandler?.(button.dataset.option!);
    });
    parent.append(this.element, this.options, this.dragLabel);
  }

  showOptions(title: string, choices: Array<{ id: string; label: string }>, selected: string, onPick: (id: string) => void): void {
    this.optionHandler = onPick;
    this.options.innerHTML = `<span class="tool-options-title">${escapeHtml(title)}</span>${choices.map((choice) => `<button class="tool-option${choice.id === selected ? " selected" : ""}" data-option="${escapeHtml(choice.id)}" data-testid="brush-${escapeHtml(choice.id)}"><span class="brush-dot" style="--dot:${Math.min(18, 4 + Number(choice.id))}px"></span>${escapeHtml(choice.label)}</button>`).join("")}`;
    this.options.classList.add("visible");
  }

  hideOptions(): void {
    this.optionHandler = null;
    this.options.classList.remove("visible");
  }

  show(toolName: string): void {
    this.label.innerHTML = escapeHtml(toolName);
    this.element.classList.add("visible");
    document.body.classList.add("tool-active");
  }

  hide(): void {
    this.element.classList.remove("visible");
    this.hideOptions();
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
