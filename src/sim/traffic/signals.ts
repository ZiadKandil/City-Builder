import type { Direction } from "../roads/roadTypes";
import { isVertical } from "../roads/roadTypes";
import type { SignalGroup } from "./laneGraph";

export type SignalAspect = "green" | "amber" | "red";

export const SIGNAL_GREEN_SECONDS = 16;
export const SIGNAL_AMBER_SECONDS = 3;
export const SIGNAL_ALL_RED_SECONDS = 2;
const HALF_CYCLE = SIGNAL_GREEN_SECONDS + SIGNAL_AMBER_SECONDS + SIGNAL_ALL_RED_SECONDS;
const PEDESTRIAN_WALK_SECONDS = 7;

export function junctionSignalOffset(junctionKey: string): number {
  let hash = 0;
  for (let index = 0; index < junctionKey.length; index++) hash = (hash * 31 + junctionKey.charCodeAt(index)) >>> 0;
  return (hash % 1000) / 1000 * HALF_CYCLE * 2;
}

function phaseTime(timeSeconds: number, offset: number): number {
  const cycle = HALF_CYCLE * 2;
  return (((timeSeconds + offset) % cycle) + cycle) % cycle;
}

export function signalAspect(group: SignalGroup, timeSeconds: number, offset: number): SignalAspect {
  const local = phaseTime(timeSeconds, offset);
  const ownStart = group === "north-south" ? 0 : HALF_CYCLE;
  const intoOwn = (local - ownStart + HALF_CYCLE * 2) % (HALF_CYCLE * 2);
  if (intoOwn < SIGNAL_GREEN_SECONDS) return "green";
  if (intoOwn < SIGNAL_GREEN_SECONDS + SIGNAL_AMBER_SECONDS) return "amber";
  return "red";
}

export function greenSecondsLeft(group: SignalGroup, timeSeconds: number, offset: number): number {
  const local = phaseTime(timeSeconds, offset);
  const ownStart = group === "north-south" ? 0 : HALF_CYCLE;
  const intoOwn = (local - ownStart + HALF_CYCLE * 2) % (HALF_CYCLE * 2);
  return intoOwn < SIGNAL_GREEN_SECONDS ? SIGNAL_GREEN_SECONDS - intoOwn : 0;
}

export function groupOfArm(direction: Direction): SignalGroup {
  return isVertical(direction) ? "north-south" : "east-west";
}

export function pedestrianWalkAllowed(crossedArm: Direction, timeSeconds: number, offset: number): boolean {
  const crossedGroup = groupOfArm(crossedArm);
  const parallelGroup: SignalGroup = crossedGroup === "north-south" ? "east-west" : "north-south";
  if (signalAspect(crossedGroup, timeSeconds, offset) !== "red") return false;
  return greenSecondsLeft(parallelGroup, timeSeconds, offset) > SIGNAL_GREEN_SECONDS - PEDESTRIAN_WALK_SECONDS;
}
