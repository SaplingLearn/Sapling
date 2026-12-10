import { describe, expect, it } from "vitest";
import {
  featureLabel, formatLimit, formatShare, limitModeLabel, parseUsdInput,
  tierFallbackName, usedShare,
} from "./aiPlanFormat";

describe("aiPlanFormat", () => {
  it("says a limit the way a person would", () => {
    expect(formatLimit(null)).toBe("No limit");
    expect(formatLimit(0)).toBe("AI off");
    expect(formatLimit(2)).toBe("$2.00 a day");
    expect(formatLimit(0.5)).toBe("$0.50 a day");
  });

  it("computes the used share, capped, with a $0 limit fully used", () => {
    expect(usedShare(1, 4)).toBe(0.25);
    expect(usedShare(9, 2)).toBe(1);
    expect(usedShare(0, 0)).toBe(1);
    expect(usedShare(5, null)).toBeNull();
    expect(formatShare(0.004)).toBe("<1%");
    expect(formatShare(0)).toBe("0%");
    expect(formatShare(0.625)).toBe("63%");
  });

  it("parses what an admin types as dollars", () => {
    expect(parseUsdInput("2.50")).toBe(2.5);
    expect(parseUsdInput(" $1,000 ")).toBe(1000);
    expect(parseUsdInput("0")).toBe(0);
    expect(parseUsdInput("")).toBeNull();
    expect(parseUsdInput("-1")).toBeNull();
    expect(parseUsdInput("abc")).toBeNull();
  });

  it("labels tiers, limit modes and features", () => {
    expect(tierFallbackName("plus")).toBe("Plus");
    expect(tierFallbackName(undefined)).toBe("Free");
    expect(tierFallbackName("gold")).toBe("Free");
    expect(limitModeLabel("custom")).toBe("Custom limit");
    expect(limitModeLabel("unlimited")).toBe("No limit");
    expect(limitModeLabel("tier")).toBe("Tier limit");
    expect(featureLabel("chat_tutor")).toBe("Chat tutor");
    expect(featureLabel("")).toBe("Other");
    expect(featureLabel("study-guide")).toBe("Study guide");
  });
});
