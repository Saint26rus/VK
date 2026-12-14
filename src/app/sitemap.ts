import type { MetadataRoute } from "next";
import { apps } from "@/lib/catalog";
import { legalDocuments } from "@/lib/legal-documents";
import { siteOrigin } from "@/lib/site-metadata";

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = [
    "/",
    "/catalog",
    "/pay",
    "/help",
    "/legal",
    ...legalDocuments.map((document) => `/legal/${document.id}`),
    ...apps.map((app) => `/apps/${app.id}`),
  ];
  return paths.map((path) => ({ url: new URL(path, siteOrigin).href }));
}
