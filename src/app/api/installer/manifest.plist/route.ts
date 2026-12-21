import type { NextRequest } from "next/server";
import { personalInstallerAsset } from "@/server/personal-installer";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = (request: NextRequest) =>
  personalInstallerAsset(request, "manifest");
export const HEAD = GET;
