import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { ReportCell, ReportContent, ReportSection } from "./StatisticsReportContent";

export type PdfFonts = { regular: Uint8Array; bold: Uint8Array };

// Ugrađeni PDF fontovi (Helvetica i sl.) nemaju č, ć, đ, š i ž, pa se ugrađuje Noto Sans (licenca OFL, fonts/OFL.txt).
const FONTS_DIR = path.join(process.cwd(), "src", "services", "export", "fonts");

let cachedFonts: Promise<PdfFonts> | undefined;

// Fontovi se s diska čitaju samo pri prvom izvozu, a zatim se drže u memoriji.
export function loadPdfFonts(): Promise<PdfFonts> {
  cachedFonts ??= Promise.all([
    readFile(path.join(FONTS_DIR, "NotoSans-Regular.ttf")),
    readFile(path.join(FONTS_DIR, "NotoSans-Bold.ttf")),
  ]).then(([regular, bold]) => ({ regular, bold }));
  // Ako čitanje ne uspije, sljedeći izvoz pokušava ponovno.
  cachedFonts.catch(() => {
    cachedFonts = undefined;
  });
  return cachedFonts;
}

// A4 u PDF točkama (1/72 inča).
const PAGE = { width: 595.28, height: 841.89 };
const MARGIN = 50;
const CONTENT_WIDTH = PAGE.width - 2 * MARGIN;
const SIZE = { title: 18, section: 13, text: 10.5, footer: 9 };
const ROW_HEIGHT = 18;
const TEXT_COLOR = rgb(0.1, 0.1, 0.1);
const MUTED_COLOR = rgb(0.42, 0.45, 0.5);
const LINE_COLOR = rgb(0.85, 0.86, 0.88);

// Širine stupaca: tablica pregleda ima napomenu, a tablice po kategorijama i gradovima samo naziv i broj.
function columnWidths(columns: number): number[] {
  return columns === 3 ? [180, 90, CONTENT_WIDTH - 270] : [CONTENT_WIDTH - 130, 130];
}

// Broj u hrvatskom obliku, isto kao na stranici /admin (NF-11).
function formatCell(cell: ReportCell): string {
  return typeof cell === "number" ? cell.toLocaleString("hr-HR", { maximumFractionDigits: 2 }) : cell;
}

// Predugačak tekst (npr. naziv kategorije) skraćuje se s „…”, da ne prijeđe u susjedni stupac.
function fit(text: string, font: PDFFont, size: number, width: number): string {
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  let result = text;
  while (result.length > 0 && font.widthOfTextAtSize(`${result}…`, size) > width) {
    result = result.slice(0, -1);
  }
  return `${result}…`;
}

class PdfWriter {
  private page!: PDFPage;
  private y = 0;

  constructor(
    private readonly doc: PDFDocument,
    private readonly regular: PDFFont,
    private readonly bold: PDFFont,
  ) {
    this.newPage();
  }

  private newPage() {
    this.page = this.doc.addPage([PAGE.width, PAGE.height]);
    this.y = PAGE.height - MARGIN;
  }

  // Nova stranica ako do donjeg ruba nema mjesta za traženu visinu.
  private ensureSpace(height: number) {
    if (this.y - height < MARGIN + ROW_HEIGHT) this.newPage();
  }

  text(text: string, { size = SIZE.text, bold = false, color = TEXT_COLOR, gap = 6 } = {}) {
    this.ensureSpace(size + gap);
    this.y -= size;
    this.page.drawText(text, { x: MARGIN, y: this.y, size, font: bold ? this.bold : this.regular, color });
    this.y -= gap;
  }

  space(height: number) {
    this.y -= height;
  }

  private row(cells: ReportCell[], widths: number[], bold: boolean, color = TEXT_COLOR) {
    const font = bold ? this.bold : this.regular;
    let x = MARGIN;
    cells.forEach((cell, index) => {
      const width = widths[index];
      const text = fit(formatCell(cell), font, SIZE.text, width - 8);
      // Drugi stupac u svim tablicama je broj (ili „—”), pa je s naslovom poravnat udesno, kao na stranici.
      const textX = index === 1 ? x + width - 8 - font.widthOfTextAtSize(text, SIZE.text) : x;
      this.page.drawText(text, { x: textX, y: this.y - SIZE.text - 3, size: SIZE.text, font, color });
      x += width;
    });
    this.y -= ROW_HEIGHT;
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: MARGIN + CONTENT_WIDTH, y: this.y },
      thickness: 0.5,
      color: LINE_COLOR,
    });
  }

  section(section: ReportSection) {
    // Naslov ne ostaje sam na dnu stranice: uz njega mora stati zaglavlje i barem jedan redak.
    this.ensureSpace(SIZE.section + 8 + 2 * ROW_HEIGHT);
    this.text(section.title, { size: SIZE.section, bold: true, gap: 8 });

    const widths = columnWidths(section.columns.length);
    this.row(section.columns, widths, true, MUTED_COLOR);
    if (section.rows.length === 0 && section.emptyText) {
      this.text(section.emptyText, { color: MUTED_COLOR, gap: 4 });
      this.space(4);
    }
    for (const cells of section.rows) {
      this.ensureSpace(ROW_HEIGHT);
      this.row(cells, widths, false);
    }
  }

  // Na dnu svake stranice naslov izvještaja i „Stranica x / y”.
  footer(title: string) {
    const pages = this.doc.getPages();
    pages.forEach((page, index) => {
      const label = `Stranica ${index + 1} / ${pages.length}`;
      const options = { y: MARGIN / 2, size: SIZE.footer, font: this.regular, color: MUTED_COLOR };
      page.drawText(title, { ...options, x: MARGIN });
      page.drawText(label, {
        ...options,
        x: MARGIN + CONTENT_WIDTH - this.regular.widthOfTextAtSize(label, SIZE.footer),
      });
    });
  }
}

// Izvještaj kao PDF (F-031), s istim sadržajem kao CSV i stranica /admin.
export async function formatReportAsPdf(content: ReportContent, fonts: PdfFonts): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  // subset: u PDF ide samo dio fonta sa znakovima koji se koriste, pa je datoteka mala.
  const regular = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });

  doc.setTitle(`${content.title}, ${content.period}`);
  doc.setLanguage("hr-HR");
  doc.setCreator("UniDeal");
  doc.setProducer("UniDeal");

  const writer = new PdfWriter(doc, regular, bold);
  writer.text(content.title, { size: SIZE.title, bold: true, gap: 8 });
  writer.text(`Razdoblje: ${content.period}`, { color: MUTED_COLOR, gap: 20 });
  for (const section of content.sections) {
    writer.section(section);
    writer.space(20);
  }
  writer.footer(content.title);

  return doc.save();
}
