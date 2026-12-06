export function GET() {
  return Response.json({
    status: "ok",
    mode: "demo",
    checkout: "disabled",
    version: "0.1.0",
  });
}
