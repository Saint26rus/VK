import { installationUnavailable } from "@/server/install-unavailable";

export const dynamic = "force-dynamic";

// Never generate a manifest from browser/localStorage entitlement claims.
export function GET() {
  return installationUnavailable();
}
export function HEAD() {
  return installationUnavailable(true);
}
