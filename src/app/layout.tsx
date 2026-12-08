import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import "./trial.css";

export const metadata: Metadata = {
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
      <body>
        {children}
        <div className="account-entry">
          <Link href="/account">Личный кабинет</Link>
        </div>
      </body>
    </html>
  );
}
