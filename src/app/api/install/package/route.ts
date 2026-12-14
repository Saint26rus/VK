import { NextRequest } from "next/server";
import { serveAsset } from "@/server/install-gateway";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export function GET(request: NextRequest) {
  return serveAsset(request, "download");
}
export const HEAD = GET;
