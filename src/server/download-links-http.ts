import type { createDownloadLinks } from "./download-links.ts";

const privateHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

export function downloadLinkResponse(
  links: ReturnType<typeof createDownloadLinks>,
  config: {
    publicOrigin: string;
    authenticate(request: Request): Promise<string | null>;
  },
) {
  function json(body: unknown, status: number) {
    return Response.json(body, { status, headers: privateHeaders });
  }

  return async function post(request: Request, orderItemId: string) {
    // orderItemId is an untrusted route parameter. No client-supplied payment
    // status, price, storage key, artifact ID, or owner is used.
    if (request.method !== "POST")
      return json({ code: "METHOD_NOT_ALLOWED" }, 405);
    if (request.headers.get("origin") !== new URL(config.publicOrigin).origin)
      return json({ code: "ORIGIN_NOT_ALLOWED" }, 403);

    const userId = await config.authenticate(request);
    if (!userId) return json({ code: "SIGN_IN_REQUIRED" }, 401);
    const result = await links.issue(userId, orderItemId);
    // Same response for nonexistent, unowned and unavailable items.
    if (!result) return json({ code: "DOWNLOAD_UNAVAILABLE" }, 404);
    return json(result, 201);
  };
}
