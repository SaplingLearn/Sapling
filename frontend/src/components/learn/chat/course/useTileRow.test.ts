import { describe, expect, it } from "vitest";
import { tileColumns, TILE_COLS_DEFAULT } from "./useTileRow";

describe("the course page's one row of artifact tiles", () => {
  it("fits as many 176px tiles (12px apart) as the column holds", () => {
    expect(tileColumns(552)).toBe(3); // 3 × 176 + 2 × 12
    expect(tileColumns(551)).toBe(2);
    expect(tileColumns(870)).toBe(4);
    expect(tileColumns(1000)).toBe(5);
  });

  it("shows two on a phone and never more than six", () => {
    expect(tileColumns(342)).toBe(2);
    expect(tileColumns(200)).toBe(2);
    expect(tileColumns(4000)).toBe(6);
  });

  it("falls back to four where the column has not been measured", () => {
    expect(tileColumns(0)).toBe(TILE_COLS_DEFAULT);
    expect(tileColumns(Number.NaN)).toBe(TILE_COLS_DEFAULT);
  });
});
