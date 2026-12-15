import { MAX_CITY_NAME_LENGTH } from "../sim/cityNames";
import { createElement, onPress } from "./dom";

export class RenameCard {
  private readonly element: HTMLElement;
  private readonly input: HTMLInputElement;
  private submitHandler: ((name: string) => void) | null = null;

  constructor(parent: HTMLElement) {
    this.element = createElement("form", "info-card rename-card");
    this.element.dataset.testid = "rename-card";
    const title = createElement("div", "info-card-title", "Rename City");
    this.input = createElement("input", "text-input");
    this.input.maxLength = MAX_CITY_NAME_LENGTH;
    this.input.autocomplete = "off";
    this.input.setAttribute("aria-label", "City name");
    const actions = createElement("div", "card-actions");
    const cancel = createElement("button", "card-button", "Cancel");
    cancel.type = "button";
    onPress(cancel, () => this.close());
    const save = createElement("button", "card-button primary", "Save");
    save.type = "submit";
    actions.append(cancel, save);
    this.element.append(title, this.input, actions);
    this.element.addEventListener("submit", (event) => {
      event.preventDefault();
      this.submitHandler?.(this.input.value);
      this.close();
    });
    parent.appendChild(this.element);
  }

  open(currentName: string, onSubmit: (name: string) => void): void {
    this.submitHandler = onSubmit;
    this.input.value = currentName;
    this.element.classList.add("visible");
    this.input.focus();
    this.input.select();
  }

  close(): void {
    this.element.classList.remove("visible");
    this.input.blur();
  }

  get isOpen(): boolean {
    return this.element.classList.contains("visible");
  }
}
