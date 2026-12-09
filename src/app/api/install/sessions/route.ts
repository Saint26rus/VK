import { createSession, pilotStatus } from "@/server/install-gateway";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const POST = createSession;
export const GET = pilotStatus;
