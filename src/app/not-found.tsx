import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

export default function NotFound() {
  return (
    <main className="main-container">
      <section className="not-found-page" aria-labelledby="not-found-title">
        <Link href="/" className="wordmark" aria-label="Тапли — главная">
          tapli
          <span />
        </Link>
        <span className="eyebrow">404 · ЭТОЙ СТРАНИЦЫ НЕТ</span>
        <h1 className="page-title" id="not-found-title">
          Вернёмся к приложениям.
        </h1>
        <p className="page-lead">
          Возможно, адрес изменился. Найдите приложение в каталоге или
          обратитесь в поддержку.
        </p>
        <div className="not-found-actions">
          <Link className="button button-primary" href="/catalog">
            Открыть каталог <ArrowUpRight size={18} aria-hidden="true" />
          </Link>
          <Link className="button button-secondary" href="/help">
            Нужна помощь
          </Link>
        </div>
      </section>
    </main>
  );
}
