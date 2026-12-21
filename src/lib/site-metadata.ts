import type { Metadata } from "next";

const fallbackOrigin = "https://applo-store-demo.onrender.com";

function configuredOrigin() {
  try {
    const url = new URL(process.env.TAPLI_PUBLIC_ORIGIN ?? fallbackOrigin);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      return fallbackOrigin;
    return url.origin;
  } catch {
    return fallbackOrigin;
  }
}

export const siteOrigin = configuredOrigin();

// Customer checkout and catalogue delivery are not live yet. Keep indexing
// closed until the complete customer flow and published terms are ready.
export const previewRobots = { index: false, follow: false } as const;

export function publicPageMetadata(
  path: string,
  title: string,
  description: string,
): Metadata {
  const url = new URL(path, siteOrigin).href;
  return {
    title,
    description,
    alternates: { canonical: url },
    robots: previewRobots,
    openGraph: {
      type: "website",
      siteName: "Tapli",
      locale: "ru_RU",
      url,
      title,
      description,
    },
    twitter: { card: "summary", title, description },
  };
}
