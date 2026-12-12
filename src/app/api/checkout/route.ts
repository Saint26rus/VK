import { yookassaReadiness } from "@/server/yookassa-readiness";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

// A status endpoint is safe to expose: no keys, merchant IDs or account data.
export function GET() {
  const readiness = yookassaReadiness();
  return Response.json(
    {
      enabled: readiness.enabled,
      provider: readiness.provider,
      providerConfigured: readiness.providerConfigured,
      pipelineConnected: readiness.pipelineConnected,
      code: readiness.code,
    },
    { headers },
  );
}

// Fail closed: adding provider keys alone cannot charge or grant entitlement.
export function POST() {
  return Response.json(
    {
      code: "CHECKOUT_NOT_CONFIGURED",
      message: "Реальная оплата ещё не подключена.",
    },
    { status: 503, headers },
  );
}
