import type { PathSample } from "../traffic/pathGeometry";
import { TRACK_OFFSET_METRES } from "./railTypes";
import { CAR_GAP_METRES, CAR_LENGTH_METRES, CARS_PER_TRAIN, crossoverClearanceMetres, CROSSOVER_LENGTH_METRES, TRAIN_LENGTH_METRES, type RailLineGeometry } from "./railLines";

const CRUISE_SPEED = 22;
const CURVE_SPEED = 8;
const CROSSOVER_SPEED = 11;
const ACCELERATION = 0.9;
const BRAKING = 0.9;
const STATION_DWELL_SECONDS = 25;
const TERMINAL_DWELL_SECONDS = 40;
const SMALLEST_TRAIN_SPACING_SECONDS = 80;
const MOST_TRAINS_PER_SERVICE = 4;
export const CROSSING_WARNING_SECONDS = 14;
const BARRIER_DELAY_AFTER_LIGHTS_SECONDS = 4;
const BARRIER_LOWERING_SECONDS = 6;
const BARRIER_RAISE_AFTER_TRAIN_SECONDS = 2;
const BARRIER_RAISING_SECONDS = 5;
const BOGIE_SPREAD = 0.34;

interface Leg {
  forward: boolean;
  headStart: number;
  headEnd: number;
  arrival: Float64Array;
  stopIndices: Set<number>;
  dwellAtEnd: number;
  duration: number;
  crossoverFrom: number;
  crossoverTo: number;
}

interface Service {
  line: RailLineGeometry;
  legs: Leg[];
  legStarts: number[];
  cycleSeconds: number;
  trainCount: number;
}

export interface CarPose {
  x: number;
  z: number;
  headingX: number;
  headingZ: number;
  carIndex: number;
}

export interface TrainPose {
  lineId: number;
  cars: CarPose[];
  speed: number;
  dwelling: boolean;
}

export interface CrossingWindow {
  start: number;
  end: number;
  cycle: number;
  offsets: number[];
}

export interface CrossingPhase {
  closed: boolean;
  lowered: number;
}

export interface CrossoverSpan {
  lineId: number;
  from: number;
  to: number;
  forwardFrame: boolean;
}

function smoothStep(value: number): number {
  const clamped = Math.max(0, Math.min(1, value));
  return clamped * clamped * (3 - 2 * clamped);
}

export class TrainService {
  private services: Service[] = [];
  private readonly windows = new Map<string, CrossingWindow[]>();
  private readonly sample: PathSample = { x: 0, z: 0, headingX: 1, headingZ: 0 };
  lines: RailLineGeometry[] = [];

  setLines(lines: RailLineGeometry[]): void {
    this.lines = lines;
    this.services = [];
    this.windows.clear();
    for (const line of lines) {
      if (!line.running) continue;
      if (line.closed) {
        this.addService(line, [this.loopLeg(line, true)]);
        this.addService(line, [this.loopLeg(line, false)]);
      } else {
        this.addService(line, this.shuttleLegs(line));
      }
    }
  }

  get trainCount(): number {
    return this.services.reduce((total, service) => total + service.trainCount, 0);
  }

  trainsOnLine(lineId: number): number {
    return this.services.filter((service) => service.line.id === lineId).reduce((total, service) => total + service.trainCount, 0);
  }

  roundTripSeconds(lineId: number): number {
    return this.services.find((service) => service.line.id === lineId)?.cycleSeconds ?? 0;
  }

  crossovers(): CrossoverSpan[] {
    const spans: CrossoverSpan[] = [];
    for (const service of this.services) {
      if (service.line.closed) continue;
      for (const leg of service.legs) spans.push({ lineId: service.line.id, from: leg.crossoverFrom, to: leg.crossoverTo, forwardFrame: leg.forward });
    }
    return spans;
  }

  crossoverTracks(): Array<{ lineId: number; points: Array<{ x: number; z: number }> }> {
    const tracks: Array<{ lineId: number; points: Array<{ x: number; z: number }> }> = [];
    for (const service of this.services) {
      if (service.line.closed) continue;
      for (const leg of service.legs) {
        if (!Number.isFinite(leg.crossoverFrom)) continue;
        const points: Array<{ x: number; z: number }> = [];
        for (let position = leg.crossoverFrom - 3; position <= leg.crossoverTo + 3; position += 1) points.push(this.pointOnLeg(service.line, leg, position));
        tracks.push({ lineId: service.line.id, points });
      }
    }
    return tracks;
  }

  private addService(line: RailLineGeometry, legs: Leg[]): void {
    const legStarts: number[] = [];
    let cycle = 0;
    for (const leg of legs) {
      legStarts.push(cycle);
      cycle += leg.duration;
    }
    const trainCount = Math.max(1, Math.min(MOST_TRAINS_PER_SERVICE, Math.floor(cycle / SMALLEST_TRAIN_SPACING_SECONDS)));
    const service: Service = { line, legs, legStarts, cycleSeconds: cycle, trainCount };
    this.services.push(service);
    const offsets = Array.from({ length: trainCount }, (_, index) => (index * cycle) / trainCount);
    for (const crossing of line.crossings) {
      legs.forEach((leg, legIndex) => {
        const lineLength = line.centreline.length;
        const positions = leg.forward ? [crossing.along] : [lineLength - crossing.along];
        if (line.closed) positions.push(positions[0] + lineLength);
        for (const position of positions) {
          const front = position - crossing.roadHalfWidth;
          const rear = position + crossing.roadHalfWidth + TRAIN_LENGTH_METRES;
          if (rear < leg.headStart || front > leg.headEnd) continue;
          const arrive = front <= leg.headStart ? 0 : this.timeAtHead(leg, front);
          const clear = rear >= leg.headEnd ? leg.duration : this.timeAtHead(leg, rear);
          const start = legStarts[legIndex] + arrive - (front <= leg.headStart ? BARRIER_DELAY_AFTER_LIGHTS_SECONDS + BARRIER_LOWERING_SECONDS : CROSSING_WARNING_SECONDS);
          const end = legStarts[legIndex] + clear + BARRIER_RAISE_AFTER_TRAIN_SECONDS + BARRIER_RAISING_SECONDS;
          const list = this.windows.get(crossing.tileKey) ?? [];
          list.push({ start, end, cycle, offsets });
          this.windows.set(crossing.tileKey, list);
        }
      });
    }
  }

  private speedLimits(line: RailLineGeometry, forward: boolean, crossoverFrom: number, crossoverTo: number, metres: number, headStart: number): Float64Array {
    const length = line.centreline.length;
    const pointLimit = (legPosition: number): number => {
      let limit = CRUISE_SPEED;
      if (legPosition >= crossoverFrom && legPosition <= crossoverTo) limit = CROSSOVER_SPEED;
      const wrapped = line.closed ? ((legPosition % length) + length) % length : legPosition;
      const along = forward ? wrapped : length - wrapped;
      for (const curve of line.curves) if (along >= curve.from - 1 && along <= curve.to + 1) limit = Math.min(limit, CURVE_SPEED);
      return limit;
    };
    const raw = new Float64Array(metres + 1 + Math.ceil(TRAIN_LENGTH_METRES));
    const bodyOffset = Math.ceil(TRAIN_LENGTH_METRES);
    for (let index = 0; index < raw.length; index++) raw[index] = pointLimit(headStart - bodyOffset + index);
    const limits = new Float64Array(metres + 1);
    for (let index = 0; index <= metres; index++) {
      let lowest = Infinity;
      for (let back = 0; back <= bodyOffset; back++) lowest = Math.min(lowest, raw[index + bodyOffset - back]);
      limits[index] = lowest;
    }
    return limits;
  }

  private buildLeg(line: RailLineGeometry, forward: boolean, headStart: number, headEnd: number, stops: number[], crossoverFrom: number, crossoverTo: number): Leg {
    const metres = Math.max(1, Math.ceil(headEnd - headStart));
    const step = (headEnd - headStart) / metres;
    const speeds = this.speedLimits(line, forward, crossoverFrom, crossoverTo, metres, headStart);
    const stopIndices = new Set<number>([0, metres]);
    for (const stop of stops) stopIndices.add(Math.max(1, Math.min(metres - 1, Math.round((stop - headStart) / step))));
    for (const index of stopIndices) speeds[index] = 0;
    for (let index = metres - 1; index >= 0; index--) speeds[index] = Math.min(speeds[index], Math.sqrt(speeds[index + 1] ** 2 + 2 * BRAKING * step));
    for (let index = 1; index <= metres; index++) speeds[index] = Math.min(speeds[index], Math.sqrt(speeds[index - 1] ** 2 + 2 * ACCELERATION * step));
    const arrival = new Float64Array(metres + 1);
    for (let index = 1; index <= metres; index++) {
      const departure = arrival[index - 1] + (index - 1 > 0 && stopIndices.has(index - 1) ? STATION_DWELL_SECONDS : 0);
      arrival[index] = departure + (2 * step) / Math.max(0.05, speeds[index - 1] + speeds[index]);
    }
    return { forward, headStart, headEnd, arrival, stopIndices, dwellAtEnd: TERMINAL_DWELL_SECONDS, duration: arrival[metres] + TERMINAL_DWELL_SECONDS, crossoverFrom, crossoverTo };
  }

  private shuttleLegs(line: RailLineGeometry): Leg[] {
    const length = line.centreline.length;
    const half = TRAIN_LENGTH_METRES / 2;
    const clampHead = (head: number) => Math.max(TRAIN_LENGTH_METRES + 1, Math.min(length - 2, head));
    const forwardStops = line.stations.map((station) => clampHead(station.along + half));
    const backwardStops = [...line.stations].reverse().map((station) => clampHead(length - station.along + half));
    const legFor = (forward: boolean, stops: number[]) => {
      const headStart = stops[0];
      const headEnd = stops[stops.length - 1];
      const crossoverTo = headEnd - TRAIN_LENGTH_METRES - crossoverClearanceMetres();
      return this.buildLeg(line, forward, headStart, headEnd, stops.slice(1, -1), crossoverTo - CROSSOVER_LENGTH_METRES, crossoverTo);
    };
    return [legFor(true, forwardStops), legFor(false, backwardStops)];
  }

  private loopLeg(line: RailLineGeometry, forward: boolean): Leg {
    const length = line.centreline.length;
    const half = TRAIN_LENGTH_METRES / 2;
    const heads = line.stations.map((station) => (forward ? station.along : length - station.along) + half).sort((first, second) => first - second);
    const headStart = heads[0];
    return this.buildLeg(line, forward, headStart, headStart + length, heads.slice(1), Infinity, Infinity);
  }

  private timeAtHead(leg: Leg, head: number): number {
    const metres = leg.arrival.length - 1;
    const position = ((head - leg.headStart) / (leg.headEnd - leg.headStart)) * metres;
    if (position <= 0) return 0;
    if (position >= metres) return leg.arrival[metres];
    const index = Math.floor(position);
    const departure = leg.arrival[index] + (index > 0 && leg.stopIndices.has(index) ? STATION_DWELL_SECONDS : 0);
    return departure + (leg.arrival[index + 1] - departure) * (position - index);
  }

  private headAtTime(leg: Leg, time: number): { head: number; dwelling: boolean; speed: number } {
    const arrival = leg.arrival;
    const metres = arrival.length - 1;
    const step = (leg.headEnd - leg.headStart) / metres;
    if (time >= arrival[metres]) return { head: leg.headEnd, dwelling: true, speed: 0 };
    let low = 0;
    let high = metres;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (arrival[middle] <= time) low = middle;
      else high = middle;
    }
    const departure = arrival[low] + (low > 0 && leg.stopIndices.has(low) ? STATION_DWELL_SECONDS : 0);
    if (time <= departure && departure > arrival[low]) return { head: leg.headStart + low * step, dwelling: true, speed: 0 };
    const span = Math.max(0.001, arrival[low + 1] - departure);
    const fraction = Math.max(0, Math.min(1, (time - departure) / span));
    return { head: leg.headStart + (low + fraction) * step, dwelling: false, speed: step / span };
  }

  private lateralAt(leg: Leg, legPosition: number): number {
    if (!Number.isFinite(leg.crossoverFrom)) return TRACK_OFFSET_METRES;
    const progress = smoothStep((legPosition - leg.crossoverFrom) / (leg.crossoverTo - leg.crossoverFrom));
    return TRACK_OFFSET_METRES * (1 - 2 * progress);
  }

  private pointOnLeg(line: RailLineGeometry, leg: Leg, legPosition: number): { x: number; z: number } {
    const length = line.centreline.length;
    const wrapped = line.closed ? ((legPosition % length) + length) % length : Math.max(0, Math.min(length, legPosition));
    const along = leg.forward ? wrapped : length - wrapped;
    const sample = line.centreline.sample(along, this.sample);
    const headingX = leg.forward ? sample.headingX : -sample.headingX;
    const headingZ = leg.forward ? sample.headingZ : -sample.headingZ;
    const lateral = this.lateralAt(leg, legPosition);
    return { x: sample.x - headingZ * lateral, z: sample.z + headingX * lateral };
  }

  trains(time: number): TrainPose[] {
    const poses: TrainPose[] = [];
    for (const service of this.services) {
      for (let index = 0; index < service.trainCount; index++) {
        const cycleTime = (((time + (index * service.cycleSeconds) / service.trainCount) % service.cycleSeconds) + service.cycleSeconds) % service.cycleSeconds;
        let legIndex = service.legs.length - 1;
        while (legIndex > 0 && service.legStarts[legIndex] > cycleTime) legIndex--;
        const leg = service.legs[legIndex];
        const state = this.headAtTime(leg, cycleTime - service.legStarts[legIndex]);
        const cars: CarPose[] = [];
        for (let car = 0; car < CARS_PER_TRAIN; car++) {
          const centre = state.head - CAR_LENGTH_METRES / 2 - car * (CAR_LENGTH_METRES + CAR_GAP_METRES);
          const front = this.pointOnLeg(service.line, leg, centre + CAR_LENGTH_METRES * BOGIE_SPREAD);
          const rear = this.pointOnLeg(service.line, leg, centre - CAR_LENGTH_METRES * BOGIE_SPREAD);
          const spanX = front.x - rear.x;
          const spanZ = front.z - rear.z;
          const spanLength = Math.hypot(spanX, spanZ) || 1;
          cars.push({ x: (front.x + rear.x) / 2, z: (front.z + rear.z) / 2, headingX: spanX / spanLength, headingZ: spanZ / spanLength, carIndex: car });
        }
        poses.push({ lineId: service.line.id, cars, speed: state.speed, dwelling: state.dwelling });
      }
    }
    return poses;
  }

  crossingPhase(tileKey: string, time: number): CrossingPhase {
    const windows = this.windows.get(tileKey);
    if (!windows) return { closed: false, lowered: 0 };
    let closed = false;
    let lowered = 0;
    for (const window of windows) {
      for (const offset of window.offsets) {
        const cycleTime = (((time + offset) % window.cycle) + window.cycle) % window.cycle;
        for (const candidate of [cycleTime - window.cycle, cycleTime, cycleTime + window.cycle]) {
          if (candidate < window.start || candidate > window.end) continue;
          closed = true;
          const down = smoothStep((candidate - window.start - BARRIER_DELAY_AFTER_LIGHTS_SECONDS) / BARRIER_LOWERING_SECONDS);
          const up = smoothStep((window.end - candidate) / BARRIER_RAISING_SECONDS);
          lowered = Math.max(lowered, Math.min(down, up));
        }
      }
    }
    return { closed, lowered };
  }

  hasCrossing(tileKey: string): boolean {
    return this.windows.has(tileKey);
  }
}
