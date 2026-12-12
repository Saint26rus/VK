import type { Metadata } from "next";
import "./globals.css";
import "./trial.css";
import "./cinematic-theme.css";
import { MotionPreferenceSync } from "@/components/motion-toggle";
import CinematicBackdrop from "@/components/cinematic-backdrop";
import { siteOrigin } from "@/lib/site-metadata";

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin),
  title: {
    default: "Тапли · Нужные приложения — под рукой",
    template: "%s · Тапли",
  },
  description:
    "Тапли — приложения для вашего iPhone в одном месте. Находите нужное в удобном каталоге, оформляйте заказ и устанавливайте по понятной пошаговой инструкции.",
  robots: { index: false, follow: false },
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru">
      <body className="cinema-theme">
        <CinematicBackdrop />
        <MotionPreferenceSync />
        {children}
      </body>
    </html>
  );
}
