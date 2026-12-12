import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Тапли",
    short_name: "tapli",
    description:
      "Тапли — приложения для iPhone в одном месте. Находите нужное в каталоге или подготовьте установку собственного подписанного IPA.",
    start_url: "/",
    display: "standalone",
    background_color: "#090910",
    theme_color: "#0c0b13",
    lang: "ru",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  };
}
