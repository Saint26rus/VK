export function installationUnavailable(head = false): Response {
  const headers = {
    "Cache-Control": "private, no-store, max-age=0",
    Pragma: "no-cache",
    Expires: "0",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
    "X-Content-Type-Options": "nosniff",
    "Content-Type": "application/json; charset=utf-8",
  };
  if (head) return new Response(null, { status: 503, headers });
  return Response.json(
    {
      code: "INSTALLATION_NOT_CONFIGURED",
      message: "Защищённая установка ещё не подключена.",
    },
    { status: 503, headers },
  );
}
