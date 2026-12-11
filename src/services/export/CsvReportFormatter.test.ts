import { describe, expect, it } from "vitest";
import type { StatisticsReport } from "@/services/StatisticsService";
import { formatReportAsCsv } from "./CsvReportFormatter";
import { buildStatisticsContent } from "./StatisticsReportContent";

const REPORT: StatisticsReport = {
  period: { from: "2026-11-11", to: "2026-12-10" },
  students: 1234,
  partners: 3,
  activeOffers: 4,
  redeemedCoupons: 2,
  byCategory: [
    { name: "Hrana i piće", count: 1 },
    { name: "Šport", count: 1 },
  ],
  byCity: [{ name: "Đakovo", count: 2 }],
  revenueEur: null,
};

function csv(report: Partial<StatisticsReport> = {}): string {
  return formatReportAsCsv(buildStatisticsContent({ ...REPORT, ...report }));
}

function lines(text: string): string[] {
  return text.replace(/^﻿/, "").split("\r\n");
}

describe("formatReportAsCsv", () => {
  it("počinje BOM-om, da Excel prepozna UTF-8", () => {
    expect(csv().charCodeAt(0)).toBe(0xfeff);
  });

  it("retke odvaja s CRLF i završava novim retkom", () => {
    const text = csv();
    expect(text.endsWith("\r\n")).toBe(true);
    expect(text.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  it("ima naslov i razdoblje u hrvatskom obliku", () => {
    expect(lines(csv()).slice(0, 2)).toEqual([
      "Statistika platforme UniDeal",
      "Razdoblje;11. 11. 2026. – 10. 12. 2026.",
    ]);
  });

  it("sadrži iste brojke kao stranica, odvojene točkom-zarezom", () => {
    const rows = lines(csv());
    expect(rows).toContain("Pokazatelj;Vrijednost;Napomena");
    expect(rows).toContain("Studenti;1234;do 10. 12. 2026.");
    expect(rows).toContain("Partneri;3;do 10. 12. 2026.");
    expect(rows).toContain("Aktivne ponude;4;trenutačno");
    expect(rows).toContain("Iskorišteni kuponi;2;u odabranom razdoblju");
  });

  it("prihod bez izvora podataka prikazuje kao „—”, a ne kao 0", () => {
    expect(lines(csv())).toContain("Prihod od pretplata;—;još nije dostupno");
  });

  it("poznati prihod prikazuje s decimalnim zarezom", () => {
    expect(lines(csv({ revenueEur: 129.5 }))).toContain("Prihod od pretplata (EUR);129,50;u odabranom razdoblju");
  });

  it("ima tablice po kategorijama i gradovima s hrvatskim slovima", () => {
    const rows = lines(csv());
    const categories = rows.indexOf("Iskorišteni kuponi po kategorijama");
    expect(rows.slice(categories, categories + 4)).toEqual([
      "Iskorišteni kuponi po kategorijama",
      "Kategorija;Iskorišteni kuponi",
      "Hrana i piće;1",
      "Šport;1",
    ]);
    const cities = rows.indexOf("Iskorišteni kuponi po gradovima");
    expect(rows.slice(cities, cities + 3)).toEqual(["Iskorišteni kuponi po gradovima", "Grad;Iskorišteni kuponi", "Đakovo;2"]);
  });

  it("za praznu tablicu ispisuje isti tekst kao stranica", () => {
    const rows = lines(csv({ byCategory: [], byCity: [] }));
    expect(rows.filter((row) => row === "Nema iskorištenih kupona u odabranom razdoblju.")).toHaveLength(2);
  });

  it("stavlja u navodnike vrijednost s odvajačem ili navodnikom", () => {
    const rows = lines(csv({ byCategory: [{ name: 'Kava; čaj i "ostalo"', count: 3 }] }));
    expect(rows).toContain('"Kava; čaj i ""ostalo""";3');
  });

  it("tekst koji bi Excel izvršio kao formulu ostaje tekst", () => {
    const rows = lines(csv({ byCity: [{ name: "=HYPERLINK(\"http://x\")", count: 1 }, { name: "-Grad", count: 1 }] }));
    expect(rows).toContain('"\'=HYPERLINK(""http://x"")";1');
    expect(rows).toContain("'-Grad;1");
  });
});
