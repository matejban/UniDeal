import type { ReportCell, ReportContent } from "./StatisticsReportContent";

// BOM na početku: bez njega Excel UTF-8 datoteku čita u krivom kodiranju, pa č, ć i ž postanu nečitljivi.
const BOM = "﻿";
// Točka-zarez je zadani odvajač u Excelu s hrvatskim postavkama, jer je zarez decimalni znak.
const SEPARATOR = ";";
// CSV standard (RFC 4180) propisuje CRLF.
const NEWLINE = "\r\n";

// Tekst koji počinje ovim znakovima Excel bi izvršio kao formulu (npr. grad „=HYPERLINK(...)” koji je upisao partner).
const FORMULA_START = /^[=+\-@\t\r]/;

function formatNumber(value: number): string {
  // Cijeli broj bez točaka za tisućice, da ga Excel prepozna kao broj; decimalni s decimalnim zarezom.
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(".", ",");
}

function formatText(value: string): string {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  // Navodnici oko vrijednosti s odvajačem, navodnikom ili novim retkom; navodnik u vrijednosti se udvostručuje.
  return /[;"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function formatCell(cell: ReportCell): string {
  return typeof cell === "number" ? formatNumber(cell) : formatText(cell);
}

function line(cells: ReportCell[]): string {
  return cells.map(formatCell).join(SEPARATOR);
}

// Izvještaj kao CSV (F-031): naslov, razdoblje, a zatim svaki odjeljak s naslovom, zaglavljem i retcima.
export function formatReportAsCsv(content: ReportContent): string {
  const lines = [line([content.title]), line(["Razdoblje", content.period])];
  for (const section of content.sections) {
    lines.push("", line([section.title]), line(section.columns));
    if (section.rows.length === 0 && section.emptyText) {
      lines.push(line([section.emptyText]));
    } else {
      lines.push(...section.rows.map(line));
    }
  }
  return BOM + lines.join(NEWLINE) + NEWLINE;
}
