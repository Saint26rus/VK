import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Тапли",
    short_name: "tapli",
    description:
      "Тапли — приложения для вашего iPhone в одном месте. Находите нужное в удобном каталоге, оформляйте заказ и устанавливайте по понятной пошаговой инструкции.",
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
