import { describe, expect, it } from "vitest";
import type { UserRole } from "@/domain/User";
import type { ExportFormat, StatisticsPeriod } from "@/services/StatisticsService";
import { handleExportRequest, type StatisticsExporter } from "./exportRequest";

const PERIOD = { from: "2026-01-01", to: "2026-01-31" };

class FakeExporter implements StatisticsExporter {
  exports: [StatisticsPeriod, ExportFormat][] = [];

  resolvePeriod(from: unknown, to: unknown) {
    if (from === undefined && to === undefined) return { period: PERIOD, invalid: false };
    if (typeof from !== "string" || typeof to !== "string" || from > to) return { period: PERIOD, invalid: true };
    return { period: { from, to }, invalid: false };
  }

  async exportReport(period: StatisticsPeriod, format: ExportFormat) {
    this.exports.push([period, format]);
    return {
      filename: `statistika_${period.from}_${period.to}.${format}`,
      contentType: format === "csv" ? "text/csv; charset=utf-8" : "application/pdf",
      body: format === "csv" ? "\uFEFFStatistika" : new Uint8Array([0x25, 0x50, 0x44, 0x46]),
    };
  }
}

async function request(query: string, role: UserRole | null = "admin", loggedIn = true) {
  const exporter = new FakeExporter();
  const response = await handleExportRequest(
    { user: loggedIn ? { role } : null, params: new URLSearchParams(query) },
    exporter,
  );
  return { response, exporter };
}

describe("handleExportRequest", () => {
  it("administrator preuzima CSV za odabrano razdoblje", async () => {
    const { response, exporter } = await request("vrsta=statistika&format=csv&od=2026-02-01&do=2026-02-28");

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toBe(
      'attachment; filename="statistika_2026-02-01_2026-02-28.csv"',
    );
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(exporter.exports).toEqual([[{ from: "2026-02-01", to: "2026-02-28" }, "csv"]]);
    // text() bi BOM uklonio, pa se provjeravaju bajtovi: BOM mora stići do Excela.
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });

  it("administrator preuzima PDF", async () => {
    const { response } = await request("format=pdf&od=2026-01-01&do=2026-01-31");

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Content-Disposition")).toBe(
      'attachment; filename="statistika_2026-01-01_2026-01-31.pdf"',
    );
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([0x25, 0x50, 0x44, 0x46]));
  });

  it("bez razdoblja izvozi zadano razdoblje", async () => {
    const { response, exporter } = await request("format=csv");

    expect(response.status).toBe(200);
    expect(exporter.exports).toEqual([[PERIOD, "csv"]]);
  });

  it.each<[string, UserRole | null]>([
    ["student", "student"],
    ["partner", "partner"],
    ["korisnik bez uloge", null],
  ])("%s dobiva 403 i ništa se ne izvozi", async (_, role) => {
    const { response, exporter } = await request("format=csv", role);

    expect(response.status).toBe(403);
    expect(exporter.exports).toEqual([]);
  });

  it("neprijavljen ili deaktiviran korisnik dobiva 401", async () => {
    const { response, exporter } = await request("format=csv", null, false);

    expect(response.status).toBe(401);
    expect(exporter.exports).toEqual([]);
  });

  it.each([
    ["bez formata", "od=2026-01-01&do=2026-01-31"],
    ["nepoznat format", "format=xlsx"],
    ["ponovljen format", "format=csv&format=pdf"],
    ["nepoznata vrsta", "vrsta=korisnici&format=csv"],
    ["početak nakon kraja", "format=csv&od=2026-02-01&do=2026-01-01"],
  ])("%s daje 400 i ništa se ne izvozi", async (_, query) => {
    const { response, exporter } = await request(query);

    expect(response.status).toBe(400);
    expect(exporter.exports).toEqual([]);
  });
});
