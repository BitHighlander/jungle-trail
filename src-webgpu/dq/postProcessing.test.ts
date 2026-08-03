import { describe, expect, it } from "vitest";
import { DqAdaptivePostQuality } from "./postProcessing";

describe("DQ adaptive post quality adapter", () => {
  it("ignores startup noise and reacts only to sustained median frame time", () => {
    const governor = new DqAdaptivePostQuality(3);
    let change = null;
    for (let frame = 0; frame < 380; frame++) {
      change = governor.update(1 / 60, frame % 40 === 0 ? 200 : 8, 60) ?? change;
    }
    expect(change).toBeNull();
    expect(governor.tier).toBe(3);

    for (let frame = 0; frame < 140; frame++) {
      change = governor.update(1 / 60, 24, 60) ?? change;
    }
    expect(change).toBe(2);
    expect(governor.tier).toBe(2);
  });

  it("restores a tier after cooldown when strong headroom returns", () => {
    const governor = new DqAdaptivePostQuality(2);
    let change = null;
    for (let frame = 0; frame < 560; frame++) {
      change = governor.update(1 / 60, 5, 60) ?? change;
    }
    expect(change).toBe(3);
    expect(governor.tier).toBe(3);
  });
});
