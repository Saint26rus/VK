import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
};

async function pilot(request: NextRequest, action: "status" | "create") {
  const base = process.env.TAPLI_SUPABASE_URL;
  const key = process.env.TAPLI_SUPABASE_PUBLISHABLE_KEY;
  const origin = process.env.TAPLI_PUBLIC_ORIGIN;
  const token = request.cookies.get("__Host-tapli-buyer")?.value;
  const fail = (status: number) =>
    NextResponse.json({ code: "PILOT_UNAVAILABLE" }, { status, headers });
  if (
    process.env.TAPLI_AUTH_ENABLED !== "true" ||
    !base ||
    !key ||
    !origin ||
    !token
  )
    return fail(404);
  if (
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key) ||
    token.length > 3500 ||
    !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)
  )
    return fail(404);
  try {
    if (
      new URL(base).origin !== base ||
      !base.startsWith("https://") ||
      new URL(origin).origin !== origin ||
      !origin.startsWith("https://")
    )
      return fail(404);
    if (
      action === "create" &&
      (request.headers.get("origin") !== origin ||
        !request.headers.get("content-type")?.startsWith("application/json"))
    )
      return fail(403);
    const r = await fetch(
      new URL("/functions/v1/tapli-yookassa-site-pilot", base),
      {
        method: "POST",
        headers: {
          apikey: key,
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(35000),
      },
    );
    if (!r.ok) return fail(r.status === 401 || r.status === 404 ? 404 : 503);
    const data = await r.json();
    if (
      data.ok !== true ||
      data.test !== true ||
      !["not_started", "pending_payment", "paid", "cancelled"].includes(
        data.status,
      )
    )
      return fail(503);
    const output: { status: string; test: true; confirmation_url?: string } = {
      status: data.status,
      test: true,
    };
    if (
      action === "create" &&
      data.status === "pending_payment" &&
      data.confirmation_url
    ) {
      const url = new URL(data.confirmation_url);
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        !["yoomoney.ru", "yookassa.ru"].some(
          (host) => url.hostname === host || url.hostname.endsWith("." + host),
        )
      )
        return fail(503);
      output.confirmation_url = url.href;
    }
    return NextResponse.json(output, { headers });
  } catch {
    return fail(503);
  }
}

export function GET(request: NextRequest) {
  return pilot(request, "status");
}
export function POST(request: NextRequest) {
  return pilot(request, "create");
}
