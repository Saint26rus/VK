import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "applo — приложения для вашего iPhone",
    template: "%s · applo",
  },
  description:
    "Демонстрация магазина приложений для iPhone: каталог, оформление заказа и пошаговые инструкции.",
  robots: { index: false, follow: false },
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
