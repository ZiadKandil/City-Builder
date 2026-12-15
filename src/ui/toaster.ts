import { createElement } from "./dom";

const TOAST_VISIBLE_MS = 2600;
const TOAST_FADE_MS = 220;
const MAX_QUEUED_TOASTS = 4;

export class Toaster {
  private readonly element: HTMLDivElement;
  private readonly queue: string[] = [];
  private showing = false;

  constructor(parent: HTMLElement) {
    this.element = createElement("div", "toast");
    this.element.setAttribute("role", "status");
    parent.appendChild(this.element);
  }

  show(message: string): void {
    if (this.queue.includes(message) || this.element.textContent === message && this.showing) return;
    if (this.queue.length >= MAX_QUEUED_TOASTS) this.queue.shift();
    this.queue.push(message);
    if (!this.showing) this.next();
  }

  private next(): void {
    const message = this.queue.shift();
    if (!message) {
      this.showing = false;
      return;
    }
    this.showing = true;
    this.element.textContent = message;
    this.element.classList.add("visible");
    window.setTimeout(() => {
      this.element.classList.remove("visible");
      window.setTimeout(() => this.next(), TOAST_FADE_MS);
    }, TOAST_VISIBLE_MS);
  }
}
