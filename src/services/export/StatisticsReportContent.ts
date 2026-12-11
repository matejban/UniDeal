import type { StatisticsRow } from "@/repositories/StatisticsRepository";
import type { StatisticsReport } from "@/services/StatisticsService";

// Ćelija je broj ili tekst. Svaki izvoz sam odlučuje kako prikazuje broj (CSV bez točaka za tisućice, PDF hrvatski oblik).
export type ReportCell = string | number;

export type ReportSection = {
  title: string;
  columns: string[];
  rows: ReportCell[][];
  // Tekst umjesto prazne tablice, isti kao na stranici /admin.
  emptyText?: string;
};

export type ReportContent = {
  title: string;
  period: string;
  sections: ReportSection[];
};

const NOT_AVAILABLE = "—";

// GGGG-MM-DD u hrvatski oblik (NF-11). Datum se ne pretvara u vrijeme, da se ne pomakne zbog vremenske zone.
export function formatReportDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return `${day}. ${month}. ${year}.`;
}

function breakdown(title: string, column: string, rows: StatisticsRow[]): ReportSection {
  return {
    title,
    columns: [column, "Iskorišteni kuponi"],
    rows: rows.map((row) => [row.name, row.count]),
    emptyText: "Nema iskorištenih kupona u odabranom razdoblju.",
  };
}

// Sadržaj izvještaja koji je zajednički CSV-u i PDF-u (F-031), da obje datoteke imaju iste podatke kao stranica /admin.
export function buildStatisticsContent(report: StatisticsReport): ReportContent {
  const untilEnd = `do ${formatReportDate(report.period.to)}`;
  return {
    title: "Statistika platforme UniDeal",
    period: `${formatReportDate(report.period.from)} – ${formatReportDate(report.period.to)}`,
    sections: [
      {
        title: "Pregled",
        columns: ["Pokazatelj", "Vrijednost", "Napomena"],
        rows: [
          ["Studenti", report.students, untilEnd],
          ["Partneri", report.partners, untilEnd],
          ["Aktivne ponude", report.activeOffers, "trenutačno"],
          ["Iskorišteni kuponi", report.redeemedCoupons, "u odabranom razdoblju"],
          report.revenueEur === null
            ? ["Prihod od pretplata", NOT_AVAILABLE, "još nije dostupno"]
            : ["Prihod od pretplata (EUR)", report.revenueEur, "u odabranom razdoblju"],
        ],
      },
      breakdown("Iskorišteni kuponi po kategorijama", "Kategorija", report.byCategory),
      breakdown("Iskorišteni kuponi po gradovima", "Grad", report.byCity),
    ],
  };
}
