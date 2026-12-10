"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apps, categories } from "@/lib/catalog";

type Result = "passed" | "failed";
const storageKey = "tapli.install-review.v1";

export default function InstallReviewPage() {
  const [results, setResults] = useState<Record<string, Result>>({});
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw: unknown = JSON.parse(localStorage.getItem(storageKey) || "{}");
      if (raw && typeof raw === "object") {
        const saved = raw as Record<string, unknown>;
        const restored: Record<string, Result> = {};
        for (const app of apps) {
          const value = saved[app.id];
          if (value === "passed" || value === "failed") {
            restored[app.id] = value;
          }
        }
        setResults(restored);
      }
    } catch {
      // The review remains usable when browser storage is unavailable.
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(results));
    } catch {
      // Results remain in memory for this visit.
    }
  }, [loaded, results]);

  const passed = apps.filter((app) => results[app.id] === "passed").length;
  const failed = apps.filter((app) => results[app.id] === "failed").length;

  function record(id: string, value: string) {
    setResults((previous) => {
      const next = { ...previous };
      if (value === "passed" || value === "failed") next[id] = value;
      else delete next[id];
      return next;
    });
  }

  return (
    <main className="main-container install-review">
      <Link href="/catalog" className="button button-secondary">
        Вернуться в каталог
      </Link>
      <section className="panel review-intro">
        <h1>Проверка установки</h1>
        <p>Без оплаты и корзины. Откройте страницу нужного приложения.</p>
        <p>
          Кнопка «Установить (демо)» проверяет интерфейс без скачивания IPA.
          Скачивание IPA возможно только при действующем разрешении на сборку.
          Отметки ниже — ваши личные результаты, а не подтверждение сервера.
        </p>
        <div className="review-stats" aria-live="polite">
          <strong>
            Проверено: {passed + failed} из {apps.length}
          </strong>
          <span>Работает: {passed}</span>
          <span>Не работает: {failed}</span>
        </div>
        <progress value={passed + failed} max={apps.length} />
        <p>Результаты сохраняются в этом браузере, если доступно хранилище.</p>
      </section>
      {categories
        .filter((category) => category !== "Все")
        .map((category) => (
          <section key={category} className="review-group">
            <h2>{category}</h2>
            <div className="review-grid">
              {apps
                .filter((app) => app.category === category)
                .map((app) => (
                  <article className="panel review-app" key={app.id}>
                    <h3>{app.name}</h3>
                    <p>Версия: {app.version}</p>
                    <Link
                      href={`/install/${app.id}`}
                      className="button button-primary full-width"
                      aria-label={`Проверить установку ${app.name}`}
                    >
                      Проверить установку
                    </Link>
                    <label>
                      Результат проверки
                      <select
                        aria-label={`Результат: ${app.name}`}
                        value={results[app.id] || ""}
                        onChange={(event) => record(app.id, event.target.value)}
                      >
                        <option value="">Не проверено</option>
                        <option value="passed">Установилось и работает</option>
                        <option value="failed">
                          Не установилось / не работает
                        </option>
                      </select>
                    </label>
                  </article>
                ))}
            </div>
          </section>
        ))}
    </main>
  );
}
