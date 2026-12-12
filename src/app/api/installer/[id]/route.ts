import type { NextRequest } from "next/server";
import {
  personalInstallerDelete,
  personalInstallerPrepare,
  personalInstallerUpload,
} from "@/server/personal-installer";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };
export async function PUT(request: NextRequest, context: Context) {
  return personalInstallerUpload(request, (await context.params).id);
}
export async function POST(request: NextRequest, context: Context) {
  return personalInstallerPrepare(request, (await context.params).id);
}
export async function DELETE(request: NextRequest, context: Context) {
  return personalInstallerDelete(request, (await context.params).id);
}
