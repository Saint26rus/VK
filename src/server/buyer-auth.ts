// Server-side identity verification. No secret/service-role key is needed.
type Config = {
  projectUrl: string;
  publishableKey: string;
  fetcher?: typeof fetch;
};

export function createBuyerAuthenticator(config: Config) {
  const project = new URL(config.projectUrl);
  if (
    project.protocol !== "https:" ||
    project.username ||
    project.password ||
    project.pathname !== "/" ||
    project.search ||
    project.hash ||
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.publishableKey)
  ) {
    throw new Error("Invalid buyer authentication configuration");
  }
  const endpoint = new URL("/auth/v1/user", project);
  const fetcher = config.fetcher ?? fetch;

  return async function authenticate(request: Request): Promise<string | null> {
    const authorization = request.headers.get("authorization") ?? "";
    // Only a buyer access token, never a browser-supplied user ID.
    if (
      authorization.length > 8192 ||
      !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(
        authorization,
      )
    ) {
      return null;
    }
    try {
      const result = await fetcher(endpoint, {
        method: "GET",
        headers: {
          apikey: config.publishableKey,
          authorization,
          accept: "application/json",
        },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      if (!result.ok) return null;
      const user: unknown = await result.json();
      if (typeof user !== "object" || user === null) return null;
      const record = user as Record<string, unknown>;
      // Anonymous accounts are not eligible for the one-time buyer trial.
      if (
        record.role !== "authenticated" ||
        record.is_anonymous !== false ||
        typeof record.id !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          record.id,
        )
      ) {
        return null;
      }
      return record.id;
    } catch {
      // Fail closed on network errors, timeout, malformed JSON or redirects.
      return null;
    }
  };
}
