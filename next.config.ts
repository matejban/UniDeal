import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Slike partnera i ponuda dolaze iz Supabase Storagea (#13).
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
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
