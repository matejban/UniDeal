import type { NextConfig } from "next";

// Slike partnera i ponuda dolaze iz Supabase Storagea našeg projekta (#13). Dopušten je samo taj poslužitelj,
// da se kroz optimizaciju slika ne mogu provlačiti slike iz tuđih Supabase projekata.
// Bez postavljene adrese (npr. build u CI-ju) ostaje općeniti uzorak.
function storagePattern(): { protocol: "http" | "https"; hostname: string; port?: string; pathname: string } {
  const pathname = "/storage/v1/object/public/**";
  try {
    const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    return { protocol: url.protocol === "http:" ? "http" : "https", hostname: url.hostname, port: url.port, pathname };
  } catch {
    return { protocol: "https", hostname: "*.supabase.co", pathname };
  }
}

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [storagePattern()],
  },
  // Ruta za izvoz (#44) fontove za PDF čita s diska, pa ih Vercel mora uključiti u njezinu funkciju.
  outputFileTracingIncludes: {
    "/admin/izvoz": ["./src/services/export/fonts/*"],
  },
  experimental: {
    serverActions: {
      // Server Actioni po zadanom primaju najviše 1 MB, a slika smije imati 2 MB.
      bodySizeLimit: "3mb",
    },
  },
};

export default nextConfig;
