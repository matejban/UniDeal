import type { PendingPartner } from "@/domain/Partner";
import { requireRole } from "@/lib/auth";
import { partnerService } from "@/services";
import { decidePartner } from "./actions";

// Poslužitelj radi po UTC-u, pa se datum prijave prikazuje po zagrebačkom vremenu (NF-11).
function formatCreated(date: Date): string {
  return date.toLocaleDateString("hr-HR", { timeZone: "Europe/Zagreb" });
}

// Tablica profila s gumbima za odluku. Odbijenom partneru nudi se samo odobrenje.
function PartnerTable({ partners, canReject }: { partners: PendingPartner[]; canReject: boolean }) {
  return (
    <table className="w-full text-left text-sm">
      <thead className="border-b border-gray-200 text-gray-500">
        <tr>
          <th className="px-4 py-2 font-medium">Naziv</th>
          <th className="px-4 py-2 font-medium">OIB</th>
          <th className="px-4 py-2 font-medium">Kategorija</th>
          <th className="px-4 py-2 font-medium">Adresa</th>
          <th className="px-4 py-2 font-medium">Kontakt</th>
          <th className="px-4 py-2 font-medium">Prijavljen</th>
          <th className="px-4 py-2" />
        </tr>
      </thead>
      <tbody>
        {partners.map((p) => (
          <tr key={p.id} className="border-b border-gray-100 last:border-0">
            <td className="px-4 py-2">{p.name}</td>
            <td className="px-4 py-2">{p.oib}</td>
            <td className="px-4 py-2">{p.category || "—"}</td>
            <td className="px-4 py-2">
              {p.address}, {p.city}
            </td>
            <td className="px-4 py-2">
              {p.ownerEmail ?? "—"}
              <br />
              {p.phone}
            </td>
            <td className="px-4 py-2">{formatCreated(p.createdAt)}</td>
            <td className="px-4 py-2">
              <form action={decidePartner} className="flex justify-end gap-2">
                <input type="hidden" name="partnerId" value={p.id} />
                <button
                  name="decision"
                  value="odobren"
                  className="rounded bg-blue-700 px-3 py-1 text-white hover:bg-blue-800"
                >
                  Odobri
                </button>
                {canReject && (
                  <button
                    name="decision"
                    value="odbijen"
                    className="rounded border border-gray-300 px-3 py-1 hover:border-red-700 hover:text-red-700"
                  >
                    Odbij
                  </button>
                )}
              </form>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function AdminPartnersPage({ searchParams }: { searchParams: Promise<{ greska?: string }> }) {
  await requireRole("admin");
  const { greska } = await searchParams;
  const [pending, rejected] = await Promise.all([partnerService.getPending(), partnerService.getRejected()]);

  return (
    <div>
      <h1 className="text-2xl font-bold">Partneri na čekanju odobrenja</h1>
      {greska && (
        <p className="mt-4 rounded bg-red-50 p-3 text-sm text-red-700">Odluka nije spremljena. Pokušaj ponovno.</p>
      )}

      <div className="mt-6 overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <PartnerTable partners={pending} canReject />
        {pending.length === 0 && <p className="p-4 text-sm text-gray-500">Nema partnera na čekanju.</p>}
      </div>

      {/* Odluka se može naknadno promijeniti (F-025): odbijeni profil ostaje ovdje dok ga administrator ne odobri. */}
      {rejected.length > 0 && (
        <section className="mt-10">
          <h2 className="text-xl font-semibold">Odbijeni partneri</h2>
          <p className="mt-1 text-sm text-gray-600">
            Odbijeni profil nije javno vidljiv. Ako je partner ispravio podatke, možeš ga naknadno odobriti.
          </p>
          <div className="mt-4 overflow-x-auto rounded-lg border border-gray-200 bg-white">
            <PartnerTable partners={rejected} canReject={false} />
          </div>
        </section>
      )}
    </div>
  );
}
