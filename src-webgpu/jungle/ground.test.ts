import { describe, expect, it } from "vitest";
import { JungleGround } from "./ground";
import { buildJungleTerrain } from "./terrain";

describe("JungleGround", () => {
  it("is deterministic for a seed", () => {
    const a = new JungleGround(42);
    const b = new JungleGround(42);
    const points = [[0, 0], [12, -140], [-20, -320]] as const;
    expect(points.map(([x, z]) => a.heightAt(x, z)))
      .toEqual(points.map(([x, z]) => b.heightAt(x, z)));
  });

  it("keeps the authored trail below its shoulders", () => {
    const ground = new JungleGround(20260801);
    const center = ground.trail.pointAt(0.42);
    const trail = ground.heightAt(center.x, center.z);
    const shoulder = ground.heightAt(center.x + 9, center.z);
    expect(shoulder).toBeGreaterThan(trail);
  });

  it("builds indexed terrain with portable placement attributes", () => {
    const terrain = buildJungleTerrain(new JungleGround(7), 4);
    expect(terrain.vertices).toBeGreaterThan(1_000);
    expect(terrain.triangles).toBeGreaterThan(2_000);
    expect(terrain.geometry.getAttribute("trailWeight")).toBeDefined();
    expect(terrain.geometry.getAttribute("hollow")).toBeDefined();
    expect(terrain.geometry.index).not.toBeNull();
  });
});
