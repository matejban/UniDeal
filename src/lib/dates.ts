// Datumi u aplikaciji računaju se po zagrebačkom vremenu, a ne po UTC-u: između ponoći i 1 h (ljeti 2 h)
// UTC je još u jučerašnjem danu, pa bi ponuda vrijedila dan dulje, a obrazac bi prihvatio jučerašnji datum.
// Isto pravilo u bazi daje funkcija private.today() (supabase/migrations).
const zagrebDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Zagreb",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// Današnji datum u Zagrebu u obliku GGGG-MM-DD.
export function todayInZagreb(now: Date = new Date()): string {
  const parts = zagrebDate.formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

// GGGG-MM-DD u hrvatski oblik, npr. 31. 12. 2026. (NF-11). Datum se ne pretvara u vrijeme,
// da se ne pomakne zbog vremenske zone. Tekst koji nije datum vraća se nepromijenjen.
export function formatDate(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return date;
  return `${Number(match[3])}. ${Number(match[2])}. ${match[1]}.`;
}
