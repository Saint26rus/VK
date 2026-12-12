import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/site-metadata";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      // The public demo is deliberately not indexed before customer launch.
      // Retain the private exclusions when public indexing is opened later.
      disallow: [
        "/",
        "/account",
        "/api/",
        "/install/",
        "/installer",
        "/checkout",
        "/orders",
        "/guide",
        "/trial",
        "/review",
        "/tools/",
      ],
    },
    host: siteOrigin,
    sitemap: `${siteOrigin}/sitemap.xml`,
  };
}
