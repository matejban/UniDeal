import { PDFDocument } from "pdf-lib";
import { beforeAll, describe, expect, it } from "vitest";
import type { StatisticsReport } from "@/services/StatisticsService";
import { formatReportAsPdf, loadPdfFonts, type PdfFonts } from "./PdfReportFormatter";
import { buildStatisticsContent } from "./StatisticsReportContent";

const REPORT: StatisticsReport = {
  period: { from: "2026-11-11", to: "2026-12-10" },
  students: 1234,
  partners: 3,
  activeOffers: 4,
  redeemedCoupons: 2,
  byCategory: [{ name: "Hrana i piće", count: 1 }],
  byCity: [{ name: "Đakovo", count: 1 }],
  revenueEur: null,
};

let fonts: PdfFonts;

beforeAll(async () => {
  fonts = await loadPdfFonts();
});

async function pdf(report: Partial<StatisticsReport> = {}): Promise<Uint8Array> {
  return formatReportAsPdf(buildStatisticsContent({ ...REPORT, ...report }), fonts);
}

describe("formatReportAsPdf", () => {
  it("daje ispravnu PDF datoteku", async () => {
    const bytes = await pdf();
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    await expect(PDFDocument.load(bytes)).resolves.toBeDefined();
  });

  it("u naslovu dokumenta ima naziv izvještaja i razdoblje", async () => {
    const doc = await PDFDocument.load(await pdf());
    expect(doc.getTitle()).toBe("Statistika platforme UniDeal, 11. 11. 2026. – 10. 12. 2026.");
  });

  it("ispisuje hrvatska slova, koja ugrađeni PDF fontovi nemaju", async () => {
    const names = [{ name: "Čakovec, Đurđevac, Šibenik, Žminj, Ćićarija", count: 1 }];
    await expect(pdf({ byCity: names, byCategory: names })).resolves.toBeInstanceOf(Uint8Array);
  });

  it("ugrađuje samo korištene znakove fonta, pa je datoteka mala", async () => {
    // Cijeli Noto Sans ima oko 600 KB po rezu.
    expect((await pdf()).length).toBeLessThan(100_000);
  });

  it("kratki izvještaj stane na jednu stranicu", async () => {
    const doc = await PDFDocument.load(await pdf());
    expect(doc.getPageCount()).toBe(1);
  });

  it("dugačke tablice nastavlja na sljedećoj stranici", async () => {
    const byCity = Array.from({ length: 120 }, (_, i) => ({ name: `Grad ${i + 1}`, count: i + 1 }));
    const doc = await PDFDocument.load(await pdf({ byCity }));
    expect(doc.getPageCount()).toBeGreaterThan(1);
  });

  it("radi i s praznim tablicama, poznatim prihodom i predugačkim nazivom", async () => {
    await expect(pdf({ byCategory: [], byCity: [] })).resolves.toBeInstanceOf(Uint8Array);
    await expect(pdf({ revenueEur: 129.5 })).resolves.toBeInstanceOf(Uint8Array);
    await expect(pdf({ byCategory: [{ name: "Vrlo dugačak naziv kategorije ".repeat(10), count: 1 }] })).resolves.toBeInstanceOf(
      Uint8Array,
    );
  });
});
