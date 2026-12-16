import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { statisticsService } from "@/services";
import { handleExportRequest } from "./exportRequest";

// Izvoz statistike u CSV ili PDF (F-031, #44). Neprijavljenog korisnika proxy već šalje na prijavu.
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  return handleExportRequest({ user, params: request.nextUrl.searchParams }, statisticsService);
}
