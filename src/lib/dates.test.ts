import { describe, expect, it } from "vitest";
import { formatDate, todayInZagreb } from "./dates";

describe("todayInZagreb", () => {
  it("zimi je Zagreb sat ispred UTC-a, pa novi dan počinje u 23 h po UTC-u", () => {
    expect(todayInZagreb(new Date("2026-12-16T22:59:00Z"))).toBe("2026-12-16");
    expect(todayInZagreb(new Date("2026-12-16T23:00:00Z"))).toBe("2026-12-17");
  });

  it("ljeti je Zagreb dva sata ispred UTC-a", () => {
    expect(todayInZagreb(new Date("2026-07-01T21:59:00Z"))).toBe("2026-07-01");
    expect(todayInZagreb(new Date("2026-07-01T22:00:00Z"))).toBe("2026-07-02");
  });

  it("prijelaz godine", () => {
    expect(todayInZagreb(new Date("2026-12-31T23:30:00Z"))).toBe("2027-01-01");
  });
});

describe("formatDate", () => {
  it("datum u hrvatskom obliku (NF-11)", () => {
    expect(formatDate("2026-12-31")).toBe("31. 12. 2026.");
    expect(formatDate("2027-01-05")).toBe("5. 1. 2027.");
  });

  it("tekst koji nije datum ostaje isti", () => {
    expect(formatDate("")).toBe("");
    expect(formatDate("uskoro")).toBe("uskoro");
  });
});
