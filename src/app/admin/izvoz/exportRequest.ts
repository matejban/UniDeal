import type { UserRole } from "@/domain/User";
import type { ExportedFile, ExportFormat, StatisticsPeriod } from "@/services/StatisticsService";
// Relativno, jer testovi (Vitest) ne razrješavaju "@/" kod uvoza vrijednosti.
import { isExportFormat } from "../../../services/StatisticsService";

// Ono što obrada zahtjeva treba od StatisticsService, da se može ispitati bez baze.
export type StatisticsExporter = {
  resolvePeriod(from: unknown, to: unknown): { period: StatisticsPeriod; invalid: boolean };
  exportReport(period: StatisticsPeriod, format: ExportFormat): Promise<ExportedFile>;
};

export type ExportRequest = {
  // Prijavljeni korisnik; null ako nije prijavljen ili je račun deaktiviran.
  user: { role: UserRole | null } | null;
  params: URLSearchParams;
};

function textResponse(status: number, message: string): Response {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

// Jedan parametar iz URL-a; ponovljen parametar (?format=csv&format=pdf) nije ispravan.
function single(params: URLSearchParams, name: string): string | string[] | undefined {
  const values = params.getAll(name);
  return values.length > 1 ? values : values[0];
}

// Preuzimanje izvještaja (F-031): GET /admin/izvoz?vrsta=statistika&format=csv|pdf&od=GGGG-MM-DD&do=GGGG-MM-DD.
// Za razliku od stranica (requireRole daje 404), korisnik koji nije administrator dobiva 403, kako traži #44.
export async function handleExportRequest(
  { user, params }: ExportRequest,
  statistics: StatisticsExporter,
): Promise<Response> {
  if (!user) return textResponse(401, "Za preuzimanje izvještaja potrebna je prijava.");
  if (user.role !== "admin") return textResponse(403, "Izvještaje može preuzeti samo administrator.");

  const kind = single(params, "vrsta") ?? "statistika";
  if (kind !== "statistika") return textResponse(400, "Nepoznata vrsta izvještaja.");

  const format = single(params, "format");
  if (!isExportFormat(format)) return textResponse(400, "Format mora biti csv ili pdf.");

  // Gumbi na /admin uvijek šalju ispravno razdoblje. Za neispravno se ne izvozi drugo razdoblje bez upozorenja.
  const { period, invalid } = statistics.resolvePeriod(single(params, "od"), single(params, "do"));
  if (invalid) return textResponse(400, "Razdoblje nije ispravno.");

  const file = await statistics.exportReport(period, format);
  return new Response(file.body as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": `attachment; filename="${file.filename}"`,
      // Izvještaj sadrži podatke za administratora, pa ga preglednik i posrednici ne spremaju.
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
