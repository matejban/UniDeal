// Vraća putanju unutar aplikacije za preusmjeravanje nakon prijave; vanjske adrese postaju "/".
export function safeRedirectPath(next: string | undefined): string {
  const base = "http://localhost";
  let url: URL;
  try {
    url = new URL(next ?? "/", base);
  } catch {
    // npr. "//" ili "http://[" nisu ispravne adrese
    return "/";
  }
  // "/.//zlo.example.com" i "http://localhost//zlo.example.com" imaju naš origin, ali putanju "//zlo.example.com",
  // koju bi preglednik pri preusmjeravanju pročitao kao adresu drugog poslužitelja.
  if (url.origin !== base || url.pathname.startsWith("//")) {
    return "/";
  }
  return url.pathname + url.search + url.hash;
}

// Nakon prijave korisnik prolazi kroz /dobrodoslica, koja ga odmah šalje dalje ako je već prihvatio uvjete (F-032).
export function welcomePath(next: string): string {
  return `/dobrodoslica?next=${encodeURIComponent(next)}`;
}
