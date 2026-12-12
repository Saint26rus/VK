"use client";

import Link from "next/link";
import { ArrowRight, Check, Gift, Layers } from "lucide-react";
import type { ReactNode } from "react";
import { findApp, type CatalogApp } from "@/lib/catalog";

export type DemoTrial = { orderId: string; appId: string; createdAt: string };

export default function TrialPicker({
  apps,
  selectedId,
  onSelect,
  acknowledged,
  onAcknowledge,
  onConfirm,
  ready,
  trial,
  renderIcon,
}: {
  apps: CatalogApp[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  acknowledged: boolean;
  onAcknowledge: (value: boolean) => void;
  onConfirm: () => void;
  ready: boolean;
  trial: DemoTrial | null;
  renderIcon: (app: CatalogApp) => ReactNode;
}) {
  const selected = apps.find((app) => app.id === selectedId);
  const usedApp = trial && findApp(trial.appId);
  return (
    <>
      <div className="page-heading">
        <span className="eyebrow">ПОЗНАКОМЬТЕСЬ С ТАПЛИ</span>
        <h1 className="page-title">Одно приложение — бесплатно</h1>
        <p className="page-lead">
          Выберите то, что нужно вашему iPhone, и оцените сервис до первой
          покупки.
        </p>
      </div>
      {!ready ? (
        <p role="status">Проверяем пробный выбор…</p>
      ) : trial ? (
        <section className="trial-used-banner panel" data-reveal>
          <span className="empty-icon">
            <Gift />
          </span>
          <h2>Пробный выбор уже сделан</h2>
          <p>
            {usedApp?.name || "Приложение"} добавлено в ваш пробный демозаказ.
            Вернитесь к инструкции и продолжите с сохранённого шага.
          </p>
          <Link
            href={`/guide/${trial.orderId}/${trial.appId}`}
            className="button button-primary"
          >
            Продолжить инструкцию <ArrowRight size={17} />
          </Link>
          <Link href="/orders" className="text-link">
            <Layers size={16} /> Мои приложения
          </Link>
          <p className="trial-preview-note">
            Это демонстрация. Выбор сохраняется в этом браузере; реальная
            установка пока недоступна.
          </p>
        </section>
      ) : (
        <div className="trial-layout">
          <section aria-label="Приложение для бесплатной пробы">
            <div className="section-head">
              <h2>Что попробуем?</h2>
              <span className="muted">Выберите одно</span>
            </div>
            <div className="trial-options">
              {apps.map((app) => (
                <button
                  type="button"
                  className={`trial-option ${app.id === selectedId ? "is-selected" : ""}`}
                  aria-pressed={app.id === selectedId}
                  aria-label={`Выбрать ${app.name} бесплатно`}
                  key={app.id}
                  onClick={() => onSelect(app.id)}
                >
                  <span className="trial-option-icon">{renderIcon(app)}</span>
                  <span className="trial-option-info">
                    <strong>{app.name}</strong>
                    <small>{app.category}</small>
                  </span>
                  <span className="trial-option-price">0 ₽</span>
                  <span className="trial-check" aria-hidden="true">
                    {app.id === selectedId && <Check size={14} />}
                  </span>
                </button>
              ))}
            </div>
            <p className="trial-preview-note">
              Выберите приложение из каталога, чтобы посмотреть пробный
              сценарий. Реальную установку готовим; сейчас доступен демозаказ
              без оплаты.
            </p>
          </section>
          <aside className="trial-summary panel" data-reveal>
            <span className="trial-kicker">
              <Gift size={16} /> ПЕРВОЕ ЗНАКОМСТВО
            </span>
            <h2>Ваша бесплатная проба</h2>
            <div className="trial-summary-price">0 ₽</div>
            <div className="trial-summary-line">
              <span>Приложение</span>
              <strong>{selected?.name || "Ещё не выбрано"}</strong>
            </div>
            <ul className="trial-conditions">
              <li>Одно приложение на выбор.</li>
              <li>Пробный заказ и пошаговая инструкция.</li>
              <li>
                До первой покупки: одна проба на аккаунт при запуске сервиса.
              </li>
            </ul>
            <label className="agreement">
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(event) => onAcknowledge(event.target.checked)}
              />
              <span>
                Понимаю, что это пробный демозаказ без реальной установки.
              </span>
            </label>
            <button
              type="button"
              className="button button-primary full-width"
              disabled={!selected || !acknowledged || !ready}
              onClick={onConfirm}
            >
              Оформить пробный демозаказ <ArrowRight size={17} />
            </button>
            <p className="trial-preview-note">
              Оплата не запрашивается. В этой демонстрации один выбор
              сохраняется только в текущем браузере.
            </p>
          </aside>
        </div>
      )}
    </>
  );
}
