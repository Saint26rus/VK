import {
  createAccountRecovery,
  disabledRecovery,
  type AccountRecovery,
} from "@/server/account-recovery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let recovery: AccountRecovery | undefined;

function configuredRecovery() {
  if (process.env.TAPLI_AUTH_ENABLED !== "true") return null;
  if (recovery) return recovery;
  try {
    recovery = createAccountRecovery({
      projectUrl: process.env.TAPLI_SUPABASE_URL || "",
      publishableKey: process.env.TAPLI_SUPABASE_PUBLISHABLE_KEY || "",
      origin: process.env.TAPLI_PUBLIC_ORIGIN || "",
      signupEnabled: process.env.TAPLI_SIGNUP_ENABLED === "true",
      pilotUserId: process.env.TAPLI_AUTH_PILOT_USER_ID,
    });
    return recovery;
  } catch {
    return null;
  }
}

export function GET(request: Request) {
  return configuredRecovery()?.get(request) ?? disabledRecovery();
}

export function POST(request: Request) {
  return configuredRecovery()?.post(request) ?? disabledRecovery();
}
