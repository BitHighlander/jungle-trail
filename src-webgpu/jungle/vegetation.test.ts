import { describe, expect, it } from "vitest";
import { JungleGround } from "./ground";
import { createVegetationPlan } from "./vegetation";

describe("WebGPU vegetation placement", () => {
  it("is deterministic and includes the full first jungle layer", () => {
    const ground = new JungleGround(20260801);
    const a = createVegetationPlan(ground, 7717);
    const b = createVegetationPlan(ground, 7717);

    expect(a).toEqual(b);
    expect(a).toHaveLength(10_797);
    expect(new Set(a.map((placement) => placement.species))).toEqual(
      new Set([
        "tree", "canopy", "subcanopy", "palm", "sapling", "broadleaf",
        "fern", "tussock", "sprig", "litterMat", "rootRun", "log",
        "thicket", "vine", "deadVine",
      ]),
    );
  });

  it("keeps the walkable trail clear of trunks and understory", () => {
    const ground = new JungleGround(20260801);
    const placements = createVegetationPlan(ground, 7717);

    for (const placement of placements) {
      if (placement.species === "canopy" || placement.species === "rootRun") continue;
      const distance = ground.trail.nearest(placement.x, placement.z).dist;
      expect(distance).toBeGreaterThan(placement.species === "tree" ? 3.5 : 0.72);
    }
  });
});
