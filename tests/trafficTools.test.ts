import { describe, expect, it } from "vitest";
import { connectedRoadTiles, proposeUpgrade, planPath, proposeDemolish, proposeStructure, proposeStructureOverRoad, pathFollowsRoad, proposeStructureRemoval, proposeTrafficControl, type TrafficControl } from "../src/sim/roads/roadEditing";
import type { StructureKind } from "../src/sim/roads/structures";
import { NORTH, SOUTH, EAST, WEST } from "../src/sim/roads/roadTypes";
import { roundaboutGeometryOf } from "../src/sim/roads/roadLayout";
import { migrateSave } from "../src/save/migrations";
import { RoadNetwork as RoadNetworkForStructures, type RoadNetwork } from "../src/sim/roads/roadNetwork";
import { TrafficSystem } from "../src/sim/traffic/trafficSystem";
import { AVENUE, build, STREET, testCity } from "./support/testCity";
import { overlappingVehiclePairs } from "./support/trafficChecks";

function addControl(network: RoadNetwork, x: number, z: number, control: TrafficControl) {
  const proposal = proposeTrafficControl(network, { x, z }, control);
  if (proposal.valid) network.apply(proposal.changes);
  return proposal;
}

interface RunReport {
  overlaps: number;
  longestStop: number;
  linksUsed: Set<number>;
  traffic: TrafficSystem;
}

function run(network: RoadNetwork, seed: number, steps: number, busCount = 0, everyStep: (traffic: TrafficSystem) => void = () => {}): RunReport {
  const traffic = new TrafficSystem(seed);
  traffic.sync(network);
  if (busCount > 0) traffic.setTripPlan({ places: [], fleetTarget: 45, busCount, servicePlaces: [], schoolBusCount: 0, ambulanceCount: 0, errandCount: 0, staffCars: 0 }, null);
  const linksUsed = new Set<number>();
  let overlaps = 0;
  let longestStop = 0;
  for (let step = 0; step < steps; step++) {
    traffic.step(0.1);
    for (const vehicle of traffic.vehicles.vehicles) {
      linksUsed.add(vehicle.linkId);
      if (vehicle.state !== "parked" && vehicle.dwellUntil === 0) longestStop = Math.max(longestStop, vehicle.stoppedSeconds);
    }
    if (step % 5 === 0) overlaps += overlappingVehiclePairs(traffic.vehicles.vehicles).length;
    everyStep(traffic);
  }
  return { overlaps, longestStop, linksUsed, traffic };
}

describe("roundabouts", () => {
  it("fit junctions of any road and replace traffic lights", () => {
    const network = testCity();
    expect(addControl(network, 2, 3, "roundabout").reason).toContain("junction");
    expect(addControl(network, 2, -8, "traffic-light").valid).toBe(true);
    expect(addControl(network, 2, -8, "roundabout").reason).toContain("traffic lights");
    network.apply(new Map([["2,-8", { ...network.get(2, -8)!, trafficLights: false }]]));
    expect(addControl(network, 2, -8, "roundabout").valid).toBe(true);
    expect(network.get(2, -8)!.trafficLights).toBe(false);
    expect(addControl(network, 2, -8, "traffic-light").reason).toContain("roundabout");
  });

  it("send every movement anticlockwise around the island without collisions or jams", () => {
    const network = testCity();
    for (const [x, z] of [[2, -8], [8, -8], [2, 6], [8, 6]]) expect(addControl(network, x, z, "roundabout").valid).toBe(true);
    expect(addControl(network, 4, 6, "roundabout").reason).toContain("Too close");
    const traffic = new TrafficSystem(1);
    traffic.sync(network);
    const ringLinks = traffic.graph.links.filter((link) => link.junction?.roundabout);
    expect(ringLinks.length).toBeGreaterThan(16);
    for (const link of ringLinks) {
      const sample = { x: 0, z: 0, headingX: 0, headingZ: 0 };
      const [tileX, tileZ] = link.tileKey.split(",").map(Number);
      const centreX = tileX * 16 + 8;
      const centreZ = tileZ * 16 + 8;
      link.path.sample(link.path.length / 2, sample);
      const cross = (sample.x - centreX) * sample.headingZ - (sample.z - centreZ) * sample.headingX;
      if (link.turn !== "right") expect(cross).toBeLessThan(0);
    }
    const report = run(network, 1, 3000);
    expect(report.overlaps).toBe(0);
    expect(report.longestStop).toBeLessThan(140);
    expect(ringLinks.filter((link) => report.linksUsed.has(link.id)).length).toBeGreaterThan(6);
  }, 120000);
});

describe("roundabouts on wide roads", () => {
  it("grow to fit an avenue junction with a ring lane for each avenue lane", () => {
    const network = testCity();
    expect(addControl(network, 2, 0, "roundabout").valid).toBe(true);
    const ring = roundaboutGeometryOf(network, network.get(2, 0)!);
    expect(ring.ringLanes).toBe(2);
    expect(ring.outerRadius).toBeGreaterThan(10);
    const traffic = new TrafficSystem(3);
    traffic.sync(network);
    const ringLinks = traffic.graph.links.filter((link) => link.junction?.roundabout && link.tileKey === "2,0");
    expect(ringLinks.length).toBeGreaterThan(8);
    const report = run(network, 3, 3000);
    expect(report.overlaps).toBe(0);
    expect(report.longestStop).toBeLessThan(140);
    expect(ringLinks.filter((link) => report.linksUsed.has(link.id)).length).toBeGreaterThan(3);
  }, 120000);
});

describe("U-turns", () => {
  it("go on straight pieces of any two-way road", () => {
    const network = testCity();
    expect(addControl(network, 2, 0, "u-turn").reason).toContain("straight");
    expect(addControl(network, 2, 3, "u-turn").valid).toBe(true);
    expect(addControl(network, 5, 0, "u-turn").valid).toBe(true);
    expect(addControl(network, 5, 0, "u-turn").reason).toContain("already");
    const traffic = new TrafficSystem(4);
    traffic.sync(network);
    expect(traffic.graph.links.filter((link) => link.turn === "u-turn" && link.junction && link.tileKey === "2,3")).toHaveLength(2);
    const report = run(network, 4, 3000);
    expect(report.overlaps).toBe(0);
    expect(report.longestStop).toBeLessThan(140);
  }, 120000);

  it("link each inner lane to the opposite inner lane and keep traffic flowing", () => {
    const network = testCity();
    expect(addControl(network, 5, 0, "u-turn").valid).toBe(true);
    expect(addControl(network, 11, 0, "u-turn").valid).toBe(true);
    const traffic = new TrafficSystem(9);
    traffic.sync(network);
    const turns = traffic.graph.links.filter((link) => link.turn === "u-turn" && link.junction && link.tileKey === "5,0");
    expect(turns).toHaveLength(2);
    for (const turn of turns) {
      expect(turn.previous.length).toBeGreaterThan(0);
      expect(turn.next.length).toBeGreaterThan(0);
      const heading = turn.path.startHeading();
      const exitHeading = turn.path.endHeading();
      expect(heading.x * exitHeading.x + heading.z * exitHeading.z).toBeLessThan(-0.9);
    }
    const report = run(network, 9, 3000);
    expect(report.overlaps).toBe(0);
    expect(report.longestStop).toBeLessThan(140);
  }, 120000);
});

describe("bus bays", () => {
  it("need a straight road with a pavement", () => {
    const network = testCity();
    expect(addControl(network, 2, 0, "bus-bay").reason).toContain("straight");
    expect(addControl(network, 1, 9, "bus-bay").valid).toBe(false);
    expect(addControl(network, 2, 3, "bus-bay").valid).toBe(true);
  });

  it("let buses wait off the lane while cars pass", () => {
    const network = testCity();
    expect(addControl(network, 2, 3, "bus-bay").valid).toBe(true);
    expect(addControl(network, 8, -3, "bus-bay").valid).toBe(true);
    let busesInBay = 0;
    let carsPassingBus = 0;
    const report = run(network, 4, 4000, 2, (traffic) => {
      const vehicles = traffic.vehicles.vehicles;
      for (const bus of vehicles) {
        if (bus.kind !== "bus" || bus.dwellUntil === 0 || Math.abs(bus.lateral) < 2.5) continue;
        busesInBay++;
        if (vehicles.some((car) => car !== bus && car.linkId === bus.linkId && car.speed > 1.5 && Math.abs(car.distance - bus.distance) < 4)) carsPassingBus++;
      }
    });
    expect(report.traffic.graph.busBays).toHaveLength(4);
    expect(report.traffic.vehicles.busStops.filter((stop) => stop.pullIn > 0)).toHaveLength(4);
    expect(busesInBay).toBeGreaterThan(0);
    expect(carsPassingBus).toBeGreaterThan(0);
    expect(report.overlaps).toBe(0);
    expect(report.longestStop).toBeLessThan(140);
  }, 120000);
});

function proposeDrawn(network: RoadNetwork, from: [number, number], to: [number, number], kind: StructureKind, spec = STREET) {
  return proposeStructure(network, planPath({ x: from[0], z: from[1] }, { x: to[0], z: to[1] }), spec, kind, 38000);
}

function draw(network: RoadNetwork, from: [number, number], to: [number, number], kind: StructureKind, spec = STREET) {
  const proposal = proposeDrawn(network, from, to, kind, spec);
  if (proposal.valid) network.apply(proposal.changes);
  return proposal;
}

describe("bridges and tunnels drawn like roads", () => {
  it("lift a road over a crossroads on ramps and refuse joins part-way", () => {
    const network = testCity();
    expect(proposeDrawn(network, [5, -3], [5, -1], "bridge").reason).toContain("at least 5 tiles");
    expect(draw(network, [-1, 0], [5, 0], "bridge", AVENUE).valid).toBe(true);
    expect(network.get(0, 0)!.ramp).toEqual({ towards: EAST, level: 1, step: 2 });
    expect(network.get(1, 0)!.ramp).toEqual({ towards: EAST, level: 1, step: 1 });
    expect(network.get(3, 0)!.ramp).toEqual({ towards: WEST, level: 1, step: 1 });
    expect(network.get(2, 0)!.connections).toBe(NORTH | SOUTH);
    expect(network.getAt(2, 0, 1)!.connections).toBe(EAST | WEST);
    expect(network.getAt(2, 0, 1)!.kind).toBe("avenue");
    expect(addControl(network, 1, 0, "crosswalk").valid).toBe(false);
    expect(build(network, [3, 0], [3, -3]).reason).toContain("part-way");
    expect(proposeDrawn(network, [1, -3], [1, 3], "bridge").valid).toBe(false);
  });

  it("carry traffic and walkers over roads and under them with no overlaps or jams", () => {
    const network = testCity();
    expect(draw(network, [-4, -8], [-4, 6], "bridge").valid).toBe(true);
    expect(draw(network, [11, -8], [11, 6], "tunnel").valid).toBe(true);
    expect(draw(network, [-1, 0], [5, 0], "bridge", AVENUE).valid).toBe(true);
    const traffic = new TrafficSystem(3);
    traffic.sync(network);
    expect(traffic.graph.junctions.has("2,0")).toBe(false);
    const deck = traffic.graph.links.filter((link) => link.tileKey === "-4,0,1");
    expect(deck.length).toBeGreaterThan(0);
    expect(deck.every((link) => link.grade!.start === 6.5 && link.grade!.end === 6.5)).toBe(true);
    expect(traffic.graph.links.filter((link) => link.tileKey === "11,0,-1").every((link) => link.grade!.start === -7)).toBe(true);
    let seenHigh = 0;
    let seenLow = 0;
    let hiddenBelow = 0;
    let walkersHigh = 0;
    const report = run(network, 3, 4000, 0, (current) => {
      for (const vehicle of current.vehicles.vehicles) {
        if (vehicle.elevation > 6) seenHigh++;
        if (vehicle.elevation < -6) seenLow++;
        if (vehicle.elevation < -5 && vehicle.opacity > 0.01) hiddenBelow++;
      }
      for (const walker of current.pedestrians.pedestrians) if (walker.elevation > 6) walkersHigh++;
    });
    expect(report.overlaps).toBe(0);
    expect(report.longestStop).toBeLessThan(140);
    expect(seenHigh).toBeGreaterThan(0);
    expect(seenLow).toBeGreaterThan(0);
    expect(hiddenBelow).toBe(0);
    expect(walkersHigh).toBeGreaterThan(0);
  }, 120000);

  it("disappear whole when a ramp is bulldozed or the structure is removed", () => {
    const network = testCity();
    draw(network, [-1, 0], [5, 0], "bridge", AVENUE);
    const removal = proposeDemolish(network, [{ x: 3, z: 0 }]);
    expect(removal.valid).toBe(true);
    network.apply(removal.changes);
    expect(network.getAt(2, 0, 1)).toBeUndefined();
    expect([...network.all()].some((tile) => tile.structureId !== undefined)).toBe(false);
    draw(network, [11, -8], [11, 6], "tunnel");
    const undo = proposeStructureRemoval(network, network.get(11, -6)!);
    expect(undo.valid).toBe(true);
    network.apply(undo.changes);
    expect([...network.all()].some((tile) => tile.structureId !== undefined || tile.level)).toBe(false);
    expect(network.get(11, 0)!.connections).toBe(EAST | WEST);
  });

  it("convert old crossroads flyovers in saves into drawn bridges", () => {
    const separation = { kind: "flyover", axis: "north-south", junctionX: 2, junctionZ: 0 };
    const roads = [-2, -1, 0, 1, 2].map((z) => ({ x: 2, z, kind: "avenue", connections: z === 0 ? NORTH | SOUTH | EAST | WEST : NORTH | SOUTH, pavement: true, parking: false, lanesPerDirection: 2, separation }));
    roads.push({ x: 1, z: 0, kind: "street", connections: EAST | WEST, pavement: true, parking: false, lanesPerDirection: 1, separation: undefined as never });
    const migrated = migrateSave({ version: 8, world: { roads } }) as unknown as { version: number; world: { roads: Array<Record<string, unknown>> } };
    expect(migrated.version).toBeGreaterThanOrEqual(9);
    const tiles = migrated.world.roads;
    expect(tiles.some((tile) => "separation" in tile && tile.separation)).toBe(false);
    const span = tiles.find((tile) => tile.level === 1)!;
    expect(span).toMatchObject({ x: 2, z: 0, connections: NORTH | SOUTH, kind: "avenue" });
    expect(tiles.find((tile) => tile.x === 2 && tile.z === 0 && !tile.level)!.connections).toBe(EAST | WEST);
    expect(tiles.find((tile) => tile.x === 2 && tile.z === -1)!.ramp).toEqual({ towards: SOUTH, level: 1, step: 1 });
    expect(tiles.find((tile) => tile.x === 2 && tile.z === 2)!.ramp).toEqual({ towards: NORTH, level: 1, step: 2 });
  });
});

function convert(network: RoadNetwork, from: [number, number], to: [number, number], kind: StructureKind) {
  const path = planPath({ x: from[0], z: from[1] }, { x: to[0], z: to[1] });
  expect(pathFollowsRoad(network, path)).toBe(true);
  const proposal = proposeStructureOverRoad(network, path, kind, 38000);
  if (proposal.valid) network.apply(proposal.changes);
  return proposal;
}

describe("bridges and tunnels made from selected road tiles", () => {
  it("lift the selected tiles over a junction and add the ramps on the road beyond them", () => {
    const network = testCity();
    const avenue = network.get(0, 0)!;
    expect(convert(network, [2, -7], [2, -7], "bridge").reason).toContain("no room for the ramps");
    expect(convert(network, [2, 0], [2, 0], "bridge").valid).toBe(true);
    expect(network.get(-1, 0)!.ramp).toBeUndefined();
    expect(network.get(0, 0)!.ramp).toEqual({ towards: EAST, level: 1, step: 2 });
    expect(network.get(1, 0)!.ramp).toEqual({ towards: EAST, level: 1, step: 1 });
    expect(network.get(3, 0)!.ramp).toEqual({ towards: WEST, level: 1, step: 1 });
    expect(network.get(4, 0)!.ramp).toEqual({ towards: WEST, level: 1, step: 2 });
    expect(network.get(5, 0)!.ramp).toBeUndefined();
    expect(network.get(2, 0)!.connections).toBe(NORTH | SOUTH);
    expect(network.get(2, 0)!.kind).toBe("street");
    const deck = network.getAt(2, 0, 1)!;
    expect(deck.kind).toBe("avenue");
    expect(deck.lanesPerDirection).toBe(avenue.lanesPerDirection);
    expect(deck.pavement).toBe(avenue.pavement);
    expect(network.get(0, 0)!.connections & WEST).toBe(WEST);
    expect(network.get(4, 0)!.connections & EAST).toBe(EAST);
    const street = testCity();
    expect(convert(street, [2, -1], [2, 1], "bridge").valid).toBe(true);
    expect(street.getAt(2, 0, 1)!.kind).toBe("street");
    expect(street.get(2, 0)!.kind).toBe("avenue");
    expect(street.get(2, -3)!.ramp).toEqual({ towards: SOUTH, level: 1, step: 2 });
    const report = run(network, 4, 3000);
    expect(report.overlaps).toBe(0);
    expect(report.longestStop).toBeLessThan(140);
  });

  it("sink selected road tiles into a tunnel under a crossing street", () => {
    const network = testCity();
    const tunnel = convert(network, [8, -6], [8, 4], "tunnel");
    expect(tunnel.valid).toBe(true);
    expect(network.getAt(8, 0, -1)!.connections).toBe(NORTH | SOUTH);
    expect(network.get(8, 0)!.connections).toBe(EAST | WEST);
    expect(network.get(8, 0)!.kind).toBe("avenue");
    expect(convert(network, [-6, -7], [-6, -7], "bridge").reason).toContain("no room for the ramps");
  });
});

describe("widening bridges and tunnels", () => {
  for (const kind of ["bridge", "tunnel"] as StructureKind[]) {
    it(`widens a road together with its ${kind}`, () => {
      const network = new RoadNetworkForStructures();
      build(network, [0, 0], [20, 0]);
      build(network, [10, -5], [10, 5]);
      const path = planPath({ x: 6, z: 0 }, { x: 14, z: 0 });
      const structure = proposeStructureOverRoad(network, path, kind, 0);
      expect(structure.valid).toBe(true);
      network.apply(structure.changes);
      const stretch = connectedRoadTiles(network, network.get(2, 0)!);
      expect(stretch.some((coordinate) => coordinate.level !== undefined)).toBe(true);
      expect(stretch.some((coordinate) => coordinate.x === 20)).toBe(true);
      const widened = proposeUpgrade(network, stretch, "widen");
      expect(widened.valid, widened.reason ?? "").toBe(true);
      network.apply(widened.changes);
      const level = kind === "bridge" ? 1 : -1;
      for (const x of [9, 10, 11]) expect(network.getAt(x, 0, level)!.lanesPerDirection).toBe(2);
      expect(network.get(10, 0)!.lanesPerDirection).toBe(1);
      expect(network.get(20, 0)!.lanesPerDirection).toBe(2);
    });
  }

  it("widens the bridge when dragging along it rather than the road below", () => {
    const network = new RoadNetworkForStructures();
    build(network, [0, 0], [20, 0]);
    build(network, [10, -5], [10, 5]);
    network.apply(proposeStructureOverRoad(network, planPath({ x: 6, z: 0 }, { x: 14, z: 0 }), "bridge", 0).changes);
    const widened = proposeUpgrade(network, planPath({ x: 0, z: 0 }, { x: 20, z: 0 }), "widen");
    expect(widened.valid, widened.reason ?? "").toBe(true);
    network.apply(widened.changes);
    expect(network.getAt(10, 0, 1)!.lanesPerDirection).toBe(2);
    expect(network.get(10, 0)!.lanesPerDirection).toBe(1);
  });
});
