import type { PathSample } from "../traffic/pathGeometry";
import { TRACK_OFFSET_METRES } from "./railTypes";
import { DIRECTION_STEP, DIRECTIONS, EAST, HALF_TILE, oppositeDirection, tileCentre, tileKey, WEST } from "../roads/roadTypes";
import { METRES_PER_TILE } from "../units";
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
const OCCUPANCY_SAMPLE_METRES = 2;
const BLOCK_SAFETY_SECONDS = 10;
const OFFSET_SEARCH_STEP_SECONDS = 3;
const TIMETABLE_CHOICES_TRIED = 8;
const TIMETABLE_SLACK_STEP = 0.08;
const SHARED_TRACK_PROBLEM = "Too many lines share this track for their trains to pass safely. Add stations further apart or build a separate line.";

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
  departFrom: number;
  departTo: number;
}

interface Service {
  line: RailLineGeometry;
  legs: Leg[];
  legStarts: number[];
  cycleSeconds: number;
  trainCount: number;
  offsets: number[];
}

interface Occupancy {
  block: string;
  start: number;
  end: number;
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

function wrapInterval(start: number, end: number, period: number): [number, number] {
  const turns = Math.floor(start / period);
  return [start - turns * period, end - turns * period];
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
    const groups = new Map<number, Service[]>();
    for (const line of lines) {
      if (!line.running) continue;
      const created = line.closed ? [this.createService(line, [this.loopLeg(line, true)]), this.createService(line, [this.loopLeg(line, false)])] : [this.createService(line, this.shuttleLegs(line))];
      const group = groups.get(line.componentId) ?? [];
      group.push(...created);
      groups.set(line.componentId, group);
    }
    for (const group of groups.values()) {
      const shared = new Set(group.map((service) => service.line.id)).size > 1;
      const scheduled = shared ? this.shareTimetable(group) : group;
      this.services.push(...scheduled);
    }
    for (const service of this.services) this.registerCrossings(service);
  }

  private createService(line: RailLineGeometry, legs: Leg[]): Service {
    const legStarts: number[] = [];
    let cycle = 0;
    for (const leg of legs) {
      legStarts.push(cycle);
      cycle += leg.duration;
    }
    const trainCount = Math.max(1, Math.min(MOST_TRAINS_PER_SERVICE, Math.floor(cycle / SMALLEST_TRAIN_SPACING_SECONDS)));
    return { line, legs, legStarts, cycleSeconds: cycle, trainCount, offsets: Array.from({ length: trainCount }, (_, index) => (index * cycle) / trainCount) };
  }

  private stretchTo(service: Service, period: number): void {
    const lastLeg = service.legs[service.legs.length - 1];
    const extra = period - service.cycleSeconds;
    if (extra <= 0) return;
    lastLeg.dwellAtEnd += extra;
    lastLeg.duration += extra;
    service.cycleSeconds = period;
  }

  private shareTimetable(group: Service[]): Service[] {
    const wanted = group.map((service) => service.trainCount);
    const longest = Math.max(...group.map((service) => service.cycleSeconds));
    const choices = Array.from({ length: TIMETABLE_CHOICES_TRIED }, (_, index) => longest * (1 + index * TIMETABLE_SLACK_STEP));
    let best: Service[] = [];
    let bestServices: Service[] = group;
    for (const period of choices) {
      const linesEndingAt = new Map<number, number>();
      const usesArrivalTrack = (stationId: number) => {
        const before = linesEndingAt.get(stationId) ?? 0;
        linesEndingAt.set(stationId, before + 1);
        return before % 2 === 1;
      };
      const services = group.map((service) => {
        const stations = service.line.stations;
        const atStart = usesArrivalTrack(stations[0].buildingId);
        const atEnd = usesArrivalTrack(stations[stations.length - 1].buildingId);
        return this.createService(service.line, this.shuttleLegs(service.line, atStart, atEnd));
      });
      const occupancies = services.map((service) => {
        this.stretchTo(service, period);
        return this.occupancyOf(service);
      });
      const takenBy = services.map(() => new Map<string, Array<[number, number]>>());
      const othersOf = (index: number) => takenBy.filter((_, other) => other !== index);
      const claim = (index: number, offsets: number[]) => {
        const taken = new Map<string, Array<[number, number]>>();
        for (const offset of offsets) {
          for (const entry of occupancies[index]) {
            const list = taken.get(entry.block) ?? [];
            list.push(wrapInterval(entry.start - offset, entry.end - offset, period));
            taken.set(entry.block, list);
          }
        }
        takenBy[index] = taken;
        services[index].trainCount = offsets.length;
        services[index].offsets = offsets;
      };
      const placed = new Set<number>();
      services.forEach((_, index) => {
        const offsets = this.fitTrains(occupancies[index], 1, period, othersOf(index));
        if (!offsets) return;
        claim(index, offsets);
        placed.add(index);
      });
      for (let more = 2; more <= MOST_TRAINS_PER_SERVICE; more++) {
        services.forEach((service, index) => {
          if (!placed.has(index) || wanted[index] < more || service.trainCount !== more - 1) return;
          const offsets = this.fitTrains(occupancies[index], more, period, othersOf(index), true);
          if (offsets) claim(index, offsets);
        });
      }
      const placedServices = services.filter((_, index) => placed.has(index));
      if (placedServices.length > best.length) {
        best = placedServices;
        bestServices = services;
      }
      if (placedServices.length === services.length) break;
    }
    for (const service of bestServices) {
      if (best.includes(service)) continue;
      service.line.running = false;
      service.line.problem = SHARED_TRACK_PROBLEM;
    }
    return best;
  }

  private fitTrains(occupancy: Occupancy[], count: number, period: number, others: Array<Map<string, Array<[number, number]>>>, exactCount = false): number[] | null {
    const clashes = (offset: number) =>
      occupancy.some((entry) => {
        const [start, end] = wrapInterval(entry.start - offset, entry.end - offset, period);
        for (const taken of others) {
          for (const [otherStart, otherEnd] of taken.get(entry.block) ?? []) {
            for (const shift of [-period, 0, period]) if (start < otherEnd + shift && otherStart + shift < end) return true;
          }
        }
        return false;
      });
    for (let trains = count; trains >= (exactCount ? count : 1); trains--) {
      for (let base = 0; base < period / trains; base += OFFSET_SEARCH_STEP_SECONDS) {
        const offsets = Array.from({ length: trains }, (_, index) => base + (index * period) / trains);
        if (offsets.every((offset) => !clashes(offset))) return offsets;
      }
    }
    return null;
  }

  private occupancyOf(service: Service): Occupancy[] {
    const byBlock = new Map<string, Occupancy>();
    const line = service.line;
    service.legs.forEach((leg, legIndex) => {
      const legStart = service.legStarts[legIndex];
      for (let position = leg.headStart - TRAIN_LENGTH_METRES; position <= leg.headEnd; position += OCCUPANCY_SAMPLE_METRES) {
        const enter = position <= leg.headStart ? 0 : this.timeAtHead(leg, position);
        const leave = position + TRAIN_LENGTH_METRES >= leg.headEnd ? leg.duration : this.timeAtHead(leg, position + TRAIN_LENGTH_METRES);
        for (const block of this.blocksAt(line, leg, position)) {
          const key = `${block}|${legIndex}`;
          const start = legStart + enter - BLOCK_SAFETY_SECONDS;
          const end = legStart + leave + BLOCK_SAFETY_SECONDS;
          const existing = byBlock.get(key);
          if (existing) {
            existing.start = Math.min(existing.start, start);
            existing.end = Math.max(existing.end, end);
          } else byBlock.set(key, { block, start, end });
        }
      }
    });
    return [...byBlock.values()];
  }

  private blocksAt(line: RailLineGeometry, leg: Leg, legPosition: number): string[] {
    const point = this.pointOnLeg(line, leg, legPosition);
    const tileX = Math.floor(point.x / METRES_PER_TILE);
    const tileZ = Math.floor(point.z / METRES_PER_TILE);
    const key = tileKey(tileX, tileZ);
    const tile = line.tileConnections.get(key);
    if (!tile) return [];
    const both = [`${key}:a`, `${key}:b`];
    const directions = DIRECTIONS.filter((direction) => (tile.connections & direction) !== 0);
    if (directions.length > 2 || Math.abs(this.lateralAt(leg, legPosition)) < TRACK_OFFSET_METRES * 0.9) return both;
    const centreX = tileCentre(tileX);
    const centreZ = tileCentre(tileZ);
    if (directions.length === 2 && directions[0] !== oppositeDirection(directions[1])) {
      const first = DIRECTION_STEP[directions[0]];
      const second = DIRECTION_STEP[directions[1]];
      const pivotX = centreX + (first.dx + second.dx) * HALF_TILE;
      const pivotZ = centreZ + (first.dz + second.dz) * HALF_TILE;
      return [Math.hypot(point.x - pivotX, point.z - pivotZ) < HALF_TILE ? both[0] : both[1]];
    }
    const alongX = (tile.connections & (EAST | WEST)) !== 0;
    return [(alongX ? point.z - centreZ : point.x - centreX) < 0 ? both[0] : both[1]];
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
        for (const [from, to] of [[leg.crossoverFrom, leg.crossoverTo], [leg.departFrom, leg.departTo]]) {
          if (!Number.isFinite(from)) continue;
          const points: Array<{ x: number; z: number }> = [];
          for (let position = from - 3; position <= to + 3; position += 1) points.push(this.pointOnLeg(service.line, leg, position));
          tracks.push({ lineId: service.line.id, points });
        }
      }
    }
    return tracks;
  }

  private registerCrossings(service: Service): void {
    const { line, legs, legStarts } = service;
    const cycle = service.cycleSeconds;
    const offsets = service.offsets;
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

  private speedLimits(line: RailLineGeometry, forward: boolean, crossovers: Array<[number, number]>, metres: number, headStart: number): Float64Array {
    const length = line.centreline.length;
    const pointLimit = (legPosition: number): number => {
      let limit = CRUISE_SPEED;
      if (crossovers.some(([from, to]) => legPosition >= from && legPosition <= to)) limit = CROSSOVER_SPEED;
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

  private buildLeg(line: RailLineGeometry, forward: boolean, headStart: number, headEnd: number, stops: number[], crossoverFrom: number, crossoverTo: number, departFrom = Infinity, departTo = Infinity): Leg {
    const metres = Math.max(1, Math.ceil(headEnd - headStart));
    const step = (headEnd - headStart) / metres;
    const speeds = this.speedLimits(line, forward, [[crossoverFrom, crossoverTo], [departFrom, departTo]], metres, headStart);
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
    return { forward, headStart, headEnd, arrival, stopIndices, dwellAtEnd: TERMINAL_DWELL_SECONDS, duration: arrival[metres] + TERMINAL_DWELL_SECONDS, crossoverFrom, crossoverTo, departFrom, departTo };
  }

  private shuttleLegs(line: RailLineGeometry, waitOnArrivalTrackAtStart = false, waitOnArrivalTrackAtEnd = false): Leg[] {
    const length = line.centreline.length;
    const half = TRAIN_LENGTH_METRES / 2;
    const clampHead = (head: number) => Math.max(TRAIN_LENGTH_METRES + 1, Math.min(length - 2, head));
    const forwardStops = line.stations.map((station) => clampHead(station.along + half));
    const backwardStops = [...line.stations].reverse().map((station) => clampHead(length - station.along + half));
    const legFor = (forward: boolean, stops: number[], departAfterLeaving: boolean, waitOnArrivalTrack: boolean) => {
      const headStart = stops[0];
      const headEnd = stops[stops.length - 1];
      const crossoverTo = headEnd - TRAIN_LENGTH_METRES - crossoverClearanceMetres();
      const departFrom = headStart + crossoverClearanceMetres();
      return this.buildLeg(
        line,
        forward,
        headStart,
        headEnd,
        stops.slice(1, -1),
        waitOnArrivalTrack ? Infinity : crossoverTo - CROSSOVER_LENGTH_METRES,
        waitOnArrivalTrack ? Infinity : crossoverTo,
        departAfterLeaving ? departFrom : Infinity,
        departAfterLeaving ? departFrom + CROSSOVER_LENGTH_METRES : Infinity,
      );
    };
    return [legFor(true, forwardStops, waitOnArrivalTrackAtStart, waitOnArrivalTrackAtEnd), legFor(false, backwardStops, waitOnArrivalTrackAtEnd, waitOnArrivalTrackAtStart)];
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
    let side = 1;
    if (Number.isFinite(leg.departFrom)) side = -1 + 2 * smoothStep((legPosition - leg.departFrom) / (leg.departTo - leg.departFrom));
    if (Number.isFinite(leg.crossoverFrom) && legPosition > leg.crossoverFrom) side = side - 2 * smoothStep((legPosition - leg.crossoverFrom) / (leg.crossoverTo - leg.crossoverFrom));
    return TRACK_OFFSET_METRES * side;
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
        const cycleTime = (((time + service.offsets[index]) % service.cycleSeconds) + service.cycleSeconds) % service.cycleSeconds;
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
