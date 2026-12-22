import { describe, expect, it } from "vitest";
import { nearestWaterTile, poseAlong, routeFromStart, routeLength, waterReach } from "../src/sim/tourism/waterRoutes";
import type { LandView } from "../src/sim/land/landTypes";

function landWithWater(isWater: (x: number, z: number) => boolean): LandView {
  return { isWater, version: 1 } as unknown as LandView;
}

describe("boats sail only on water", () => {
  const lShapedLake = landWithWater((x, z) => (x >= 0 && x < 20 && z >= 0 && z < 3) || (x >= 17 && x < 20 && z >= 0 && z < 20));

  it("finds the water behind a dock and a route that never crosses land", () => {
    const start = nearestWaterTile(lShapedLake, 1, -2)!;
    expect(start).toEqual({ x: 1, z: 0 });
    const reach = waterReach(lShapedLake, start, 5000);
    expect(reach.farthest.z).toBeGreaterThan(15);
    const route = routeFromStart(reach, reach.farthest);
    const length = routeLength(route);
    for (let distance = 0; distance <= length; distance += 4) {
      const pose = poseAlong(route, distance);
      expect(lShapedLake.isWater(Math.floor(pose.x / 16), Math.floor(pose.z / 16))).toBe(true);
    }
  });

  it("turns the boat to face where it is going", () => {
    const route = [{ x: 0, z: 0 }, { x: 100, z: 0 }, { x: 100, z: 100 }];
    expect(poseAlong(route, 10).headingX).toBeCloseTo(1);
    expect(poseAlong(route, 190).headingZ).toBeCloseTo(1);
    const corner = poseAlong(route, 100);
    expect(corner.headingX).toBeGreaterThan(0.3);
    expect(corner.headingZ).toBeGreaterThan(0.3);
  });

  it("has nowhere to go without water", () => {
    expect(nearestWaterTile(landWithWater(() => false), 0, 0)).toBeNull();
  });
});
