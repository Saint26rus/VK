import { apps } from "./catalog.ts";

/** Only installation pages from this catalog may be a post-login destination. */
export function getInstallReturnTo(search: string): string | null {
  if (
    typeof search !== "string" ||
    !search.startsWith("?") ||
    search.length > 2048
  )
    return null;
  const values = new URLSearchParams(search).getAll("returnTo");
  if (values.length !== 1) return null;
  const match = /^\/install\/([a-z0-9-]+)$/.exec(values[0]);
  return match && apps.some((app) => app.id === match[1]) ? values[0] : null;
}
