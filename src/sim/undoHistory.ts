import type { RoadChanges } from "./roads/roadNetwork";

export interface UndoEntry {
  label: string;
  roadsBefore: RoadChanges;
}

const MAX_UNDO_ENTRIES = 40;

export class UndoHistory {
  private entries: UndoEntry[] = [];

  push(entry: UndoEntry): void {
    this.entries.push(entry);
    if (this.entries.length > MAX_UNDO_ENTRIES) this.entries.shift();
  }

  pop(): UndoEntry | undefined {
    return this.entries.pop();
  }

  clear(): void {
    this.entries = [];
  }

  get canUndo(): boolean {
    return this.entries.length > 0;
  }
}
