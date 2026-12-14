export const primaryStoreOrigin = "https://tapliapp.ru";

export function isLiveStoreOrigin(value: unknown): value is string {
  return (
    value === primaryStoreOrigin ||
    value === "https://applo-store-demo.onrender.com"
  );
}

// Next can construct request.url with the internal listener behind Render.
// Only select a pre-approved origin. Never derive redirects from forwarded hosts.
export function storeRequestOrigin(request: Request, configured: string) {
  const url = new URL(request.url);
  if (url.protocol !== "https:") return null;
  const host = request.headers.get("host")?.toLowerCase() ?? url.host;
  if (
    host !== url.host &&
    !["localhost", "0.0.0.0", "127.0.0.1", "[::1]", "[::]"].includes(
      url.hostname,
    )
  )
    return null;
  const target = "https://" + host;
  if (target === configured) return configured;
  return isLiveStoreOrigin(configured) && isLiveStoreOrigin(target)
    ? target
    : null;
}

export function storePostOrigin(request: Request, configured: string) {
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return null;
  const target = storeRequestOrigin(request, configured);
  return request.headers.get("origin") === target ? target : null;
}
