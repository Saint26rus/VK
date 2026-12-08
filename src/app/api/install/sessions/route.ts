import { installationUnavailable } from "@/server/install-unavailable";

export const dynamic = "force-dynamic";

// Requires real Auth, private DB/storage and a verified IPA before activation.
export function POST() {
  return installationUnavailable();
}
