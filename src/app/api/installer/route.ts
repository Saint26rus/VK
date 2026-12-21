import {
  personalInstallerStart,
  personalInstallerStatus,
} from "@/server/personal-installer";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = personalInstallerStatus;
export const POST = personalInstallerStart;
