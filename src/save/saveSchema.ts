import type { WorldState } from "../sim/worldState";

export const CURRENT_SAVE_VERSION = 10;

export type SlotId = "auto" | "previous-auto" | "slot-1" | "slot-2" | "slot-3" | "slot-4" | "slot-5";

export const NAMED_SLOT_IDS: SlotId[] = ["slot-1", "slot-2", "slot-3", "slot-4", "slot-5"];

export interface SaveSummary {
  cityName: string;
  population: number;
  dateLabel: string;
}

export interface SaveFile {
  version: number;
  slotId: SlotId;
  savedAtIso: string;
  summary: SaveSummary;
  world: WorldState;
}

export function slotLabel(slotId: SlotId): string {
  if (slotId === "auto") return "Autosave";
  if (slotId === "previous-auto") return "Previous City";
  return `Slot ${slotId.slice(-1)}`;
}
