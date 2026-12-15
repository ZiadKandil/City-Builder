import type { LaneGraph } from "./laneGraph";

const LANE_CHANGE_PENALTY_SECONDS = 3;
const HEURISTIC_SPEED = 17;

export class MinHeap {
  private readonly ids: number[] = [];
  private readonly priorities: number[] = [];

  get size(): number {
    return this.ids.length;
  }

  push(id: number, priority: number): void {
    this.ids.push(id);
    this.priorities.push(priority);
    let index = this.ids.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this.priorities[parent] <= this.priorities[index]) break;
      this.swap(parent, index);
      index = parent;
    }
  }

  pop(): number {
    const top = this.ids[0];
    const lastId = this.ids.pop()!;
    const lastPriority = this.priorities.pop()!;
    if (this.ids.length > 0) {
      this.ids[0] = lastId;
      this.priorities[0] = lastPriority;
      let index = 0;
      for (;;) {
        const left = index * 2 + 1;
        const right = left + 1;
        let smallest = index;
        if (left < this.ids.length && this.priorities[left] < this.priorities[smallest]) smallest = left;
        if (right < this.ids.length && this.priorities[right] < this.priorities[smallest]) smallest = right;
        if (smallest === index) break;
        this.swap(smallest, index);
        index = smallest;
      }
    }
    return top;
  }

  private swap(first: number, second: number): void {
    [this.ids[first], this.ids[second]] = [this.ids[second], this.ids[first]];
    [this.priorities[first], this.priorities[second]] = [this.priorities[second], this.priorities[first]];
  }
}

export interface RouteRequest {
  from: number;
  to: number;
  allowLaneChangeFromStart: boolean;
}

export function planRoute(graph: LaneGraph, request: RouteRequest): number[] | null {
  const links = graph.links;
  const target = links[request.to];
  const source = links[request.from];
  if (!target || !source) return null;
  if (request.from === request.to) return [];
  const cost = new Map<number, number>();
  const cameFrom = new Map<number, number>();
  const heap = new MinHeap();
  const estimate = (id: number) => {
    const end = links[id].path.end;
    return Math.hypot(end.x - target.path.start.x, end.z - target.path.start.z) / HEURISTIC_SPEED;
  };
  const relax = (id: number, from: number, newCost: number) => {
    if (id === request.from || newCost >= (cost.get(id) ?? Infinity)) return;
    cost.set(id, newCost);
    cameFrom.set(id, from);
    heap.push(id, newCost + estimate(id));
  };
  for (const nextId of source.next) relax(nextId, request.from, links[nextId].path.length / links[nextId].speedLimit);
  if (request.allowLaneChangeFromStart) {
    for (const neighbourId of source.laneNeighbours) relax(neighbourId, request.from, LANE_CHANGE_PENALTY_SECONDS);
  }
  const closed = new Set<number>();
  while (heap.size > 0) {
    const current = heap.pop();
    if (closed.has(current)) continue;
    closed.add(current);
    if (current === request.to) break;
    const currentCost = cost.get(current)!;
    const link = links[current];
    for (const nextId of link.next) relax(nextId, current, currentCost + links[nextId].path.length / links[nextId].speedLimit);
    for (const neighbourId of link.laneNeighbours) {
      relax(neighbourId, current, currentCost + LANE_CHANGE_PENALTY_SECONDS + (links[neighbourId].path.length / links[neighbourId].speedLimit) * 0.5);
    }
  }
  if (!cameFrom.has(request.to)) return null;
  const route: number[] = [];
  let walker = request.to;
  while (walker !== request.from) {
    route.push(walker);
    walker = cameFrom.get(walker)!;
    if (route.length > 100000) return null;
  }
  return route.reverse();
}
