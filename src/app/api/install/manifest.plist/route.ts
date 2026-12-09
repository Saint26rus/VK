import { NextRequest } from "next/server";
import { serveAsset } from "@/server/install-gateway";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export function GET(request: NextRequest) {
  return serveAsset(request, "manifest");
}
export const HEAD = GET;
