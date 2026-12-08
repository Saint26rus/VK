import { installationUnavailable } from "@/server/install-unavailable";

export const dynamic = "force-dynamic";

// Real streaming must validate fresh entitlement and handle HEAD/Range/retries.
export function GET() {
  return installationUnavailable();
}
export function HEAD() {
  return installationUnavailable(true);
}
