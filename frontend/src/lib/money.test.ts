import { describe, expect, it } from "vitest";
import { fmtUsd } from "./money";

describe("fmtUsd", () => {
  it("formats sub-cent dollars readably", () => {
    expect(fmtUsd(null)).toBe("—");
    expect(fmtUsd(0)).toBe("$0");
    expect(fmtUsd(0.00004)).toBe("<$0.0001");
    expect(fmtUsd(0.0042)).toBe("$0.0042");
    expect(fmtUsd(0.0123)).toBe("$0.0123");
    expect(fmtUsd(0.36)).toBe("$0.36");
    expect(fmtUsd(0.14837)).toBe("$0.148");
    expect(fmtUsd(12.345)).toBe("$12.35");
  });

  it("never writes fewer than two decimals", () => {
    expect(fmtUsd(0.5)).toBe("$0.50");
    expect(fmtUsd(0.1)).toBe("$0.10");
    expect(fmtUsd(0.9999)).toBe("$1.00");
    expect(fmtUsd(2)).toBe("$2.00");
  });
});
