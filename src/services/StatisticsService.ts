import type { PlatformStatistics, StatisticsRepository } from "@/repositories/StatisticsRepository";
import { formatReportAsCsv } from "./export/CsvReportFormatter";
import { formatReportAsPdf, loadPdfFonts, type PdfFonts } from "./export/PdfReportFormatter";
import { buildStatisticsContent } from "./export/StatisticsReportContent";

export type StatisticsPeriod = { from: string; to: string };
// Prihod je null dok ne postoji izvor podataka (#34), da se ne prikaže lažna nula.
export type StatisticsReport = PlatformStatistics & { period: StatisticsPeriod; revenueEur: number | null };

export const EXPORT_FORMATS = ["csv", "pdf"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

// Datoteka za preuzimanje (F-031): ruta je samo prosljeđuje, a sadržaj i ime određuje servis.
export type ExportedFile = { filename: string; contentType: string; body: string | Uint8Array };

export function isExportFormat(value: unknown): value is ExportFormat {
  return typeof value === "string" && (EXPORT_FORMATS as readonly string[]).includes(value);
}

const CONTENT_TYPES: Record<ExportFormat, string> = {
  csv: "text/csv; charset=utf-8",
  pdf: "application/pdf",
};

const DEFAULT_DAYS = 30;

function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  // 2026-02-31 bi se inače pretvorio u 3. ožujka.
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function addDays(date: string, days: number): string {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

function todayInZagreb(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Zagreb" });
}

// Statistika platforme za administratora (F-030). Vraća obične objekte, jer iste podatke koristi i izvoz (#44).
export class StatisticsService {
  constructor(
    private readonly statistics: StatisticsRepository,
    private readonly today: () => string = todayInZagreb,
    private readonly loadFonts: () => Promise<PdfFonts> = loadPdfFonts,
  ) {}

  // Razdoblje iz URL-a. Bez datuma vrijedi zadnjih 30 dana, a uz neispravan datum isto to uz oznaku greške.
  resolvePeriod(from: unknown, to: unknown): { period: StatisticsPeriod; invalid: boolean } {
    const end = this.today();
    const fallback = { from: addDays(end, 1 - DEFAULT_DAYS), to: end };
    if (!from && !to) return { period: fallback, invalid: false };

    const periodTo = to || end;
    if (!isValidDate(periodTo)) return { period: fallback, invalid: true };
    const periodFrom = from || addDays(periodTo, 1 - DEFAULT_DAYS);
    if (!isValidDate(periodFrom) || periodFrom > periodTo) return { period: fallback, invalid: true };
    return { period: { from: periodFrom, to: periodTo }, invalid: false };
  }

  async getReport(period: StatisticsPeriod): Promise<StatisticsReport> {
    const statistics = await this.statistics.getStatistics(period.from, period.to);
    return { ...statistics, period, revenueEur: null };
  }

  // Izvoz u CSV ili PDF (F-031). Podaci dolaze iz getReport(), kao i na stranici /admin, pa su brojke iste.
  async exportReport(period: StatisticsPeriod, format: ExportFormat): Promise<ExportedFile> {
    if (!isExportFormat(format)) throw new Error(`Nepoznat format izvoza: ${String(format)}`);

    const content = buildStatisticsContent(await this.getReport(period));
    const body = format === "csv" ? formatReportAsCsv(content) : await formatReportAsPdf(content, await this.loadFonts());
    return {
      filename: `statistika_${period.from}_${period.to}.${format}`,
      contentType: CONTENT_TYPES[format],
      body,
    };
  }
}
