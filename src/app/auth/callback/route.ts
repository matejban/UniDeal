import { NextResponse, type NextRequest } from "next/server";
import { isDeactivated } from "@/lib/auth";
import { safeRedirectPath, welcomePath } from "@/lib/redirect";
import { isAllowedStudentEmail } from "@/lib/studentDomains";
import { createClient } from "@/lib/supabase/server";

// Microsoft i poveznica iz e-maila za potvrdu registracije preusmjeravaju ovamo (preko Supabasea)
// s jednokratnim kodom koji se mijenja za sesiju.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeRedirectPath(searchParams.get("next") ?? undefined);

  if (!code) {
    // Supabase šalje razlog neuspjeha u parametrima error i error_description.
    console.error("Prijava: povratak bez koda:", searchParams.get("error"), searchParams.get("error_description"));
    return NextResponse.redirect(new URL("/prijava?greska=1", origin));
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    // Potvrda e-maila otvorena u drugom pregledniku: adresa je potvrđena, ali sesije nema.
    if (searchParams.has("potvrda")) return NextResponse.redirect(new URL("/prijava?poruka=potvrdeno", origin));
    console.error("Prijava: zamjena koda nije uspjela:", error.message);
    return NextResponse.redirect(new URL("/prijava?greska=1", origin));
  }

  // Microsoftom se prijavljuju samo studenti hrvatskih visokih učilišta.
  const { user } = data;
  // app_metadata.provider je način kojim je račun stvoren, a ne način ove prijave.
  const createdWithMicrosoft = user.app_metadata.provider === "azure";
  if (createdWithMicrosoft && !(await isAllowedStudentEmail(user.email ?? ""))) {
    // Račun koji je ova prijava stvorila (student na čekanju) briše se, da adresa ne ostane zauzeta za kasniju
    // registraciju partnera. Funkcija briše samo nepotvrđenog studenta, koji nema kupone ni recenzije.
    const { error: discardError } = await supabase.rpc("discard_unverified_student");
    if (discardError) console.error("Prijava: brisanje nepotvrđenog računa nije uspjelo:", discardError.message);
    await supabase.auth.signOut({ scope: "local" });
    return NextResponse.redirect(new URL("/prijava?greska=domena", origin));
  }

  // Korisnik koji je istu studentsku adresu prije koristio za Google ili e-mail dobio je ulogu partner;
  // kad mu se pridruži Microsoft identitet, postaje student, ako adresa pripada visokom učilištu i još nije
  // registrirao partnera (provjerava funkcija u bazi, pa je ponovni poziv bez učinka).
  if (!createdWithMicrosoft && hasIdentity(user.app_metadata.providers, "azure")) {
    const { error: claimError } = await supabase.rpc("claim_student_role");
    if (claimError) console.error("Prijava: preuzimanje uloge studenta nije uspjelo:", claimError.message);
  }

  // Račun koji je administrator deaktivirao ne može se prijaviti (F-026).
  if (await isDeactivated(supabase, user.id)) {
    await supabase.auth.signOut();
    return NextResponse.redirect(new URL("/prijava?greska=deaktiviran", origin));
  }

  return NextResponse.redirect(new URL(welcomePath(next), origin));
}

function hasIdentity(providers: unknown, provider: string): boolean {
  return Array.isArray(providers) && providers.includes(provider);
}
