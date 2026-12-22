import type { RoadChanges } from "./roads/roadNetwork";
import type { BuildingChanges } from "./buildings/buildingTypes";
import type { RailChanges } from "./rail/railNetwork";
import type { LandChanges } from "./land/landMap";

export interface UndoEntry {
  label: string;
  roadsBefore: RoadChanges;
  buildingsBefore: BuildingChanges;
  railsBefore?: RailChanges;
  landBefore?: LandChanges;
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
