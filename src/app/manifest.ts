import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "applo — приложения для iPhone",
    short_name: "applo",
    description: "Демонстрация магазина приложений для iPhone",
    start_url: "/",
    display: "standalone",
    background_color: "#f8f9fc",
    theme_color: "#ffffff",
    lang: "ru",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  };
}
