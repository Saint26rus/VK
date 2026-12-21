import { getCheckout, postCheckout } from "@/server/checkout-gateway";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const GET = getCheckout;
export const POST = postCheckout;
