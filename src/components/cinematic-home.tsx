"use client";

import Link from "next/link";
import { ArrowDown, ArrowUpRight, Check, ChevronRight } from "lucide-react";
import {
  apps,
  categories,
  findApp,
  money,
  type CatalogApp,
} from "@/lib/catalog";
import { appArtworkStyle } from "@/lib/app-artwork";
import CinematicScene from "./cinematic-scene";
import "./cinematic-home.css";

const featured = [
  "max",
  "vk-original",
  "whatsapp",
  "tiktok",
  "avito-ios",
  "sber-finance-online",
]
  .map(findApp)
  .filter((app): app is CatalogApp => Boolean(app));

function HomeAppArtwork({ app }: { app: CatalogApp }) {
  const artwork = appArtworkStyle(app.artworkTile, app.id);
  return (
    <span
      className={`cinema-app-artwork${artwork ? " cinema-app-artwork-image" : ""}`}
      style={artwork ?? { background: app.color }}
      aria-hidden="true"
    >
      {artwork ? null : (app.mark ?? app.name.slice(0, 1))}
    </span>
  );
}

export default function CinematicHome() {
  return (
    <div className="cinematic-home">
      <section
        className="cinema-chapter cinema-intro hero"
        data-cinema-chapter="intro"
        aria-labelledby="cinema-intro-title"
      >
        <div
          className="cinema-ambient cinema-ambient-rose"
          aria-hidden="true"
        />
        <div className="cinema-chapter-inner">
          <div className="cinema-chapter-stage hero-art" aria-hidden="true">
            <CinematicScene variant="phone" studio />
          </div>
          <div className="cinema-chapter-copy hero-copy">
            <p className="cinema-kicker">
              <span /> ПРИЛОЖЕНИЯ ДЛЯ IPHONE
            </p>
            <h1 id="cinema-intro-title">
              Твой iPhone.
              <br />
              <span>Твои приложения.</span>
            </h1>
            <p className="cinema-lead">
              То, что нужно тебе. <br />В пространстве Tapli.
            </p>
            <div className="cinema-actions">
              <Link
                className="cinema-button cinema-button-light"
                href="/catalog"
              >
                Найти приложение <ArrowUpRight size={19} aria-hidden="true" />
              </Link>
              <Link
                className="cinema-button cinema-button-outline"
                href="/account"
              >
                Попробовать бесплатно
              </Link>
            </div>
            <p className="cinema-hero-note">
              <span>{apps.length}</span> приложения · {categories.length - 1}{" "}
              категорий
            </p>
          </div>
        </div>
        <a className="cinema-scroll-cue" href="#cinema-discover">
          <span /> Листай дальше <ArrowDown size={17} aria-hidden="true" />
        </a>
        <span className="cinema-chapter-number" aria-hidden="true">
          01 — 03
        </span>
      </section>

      <section
        className="cinema-chapter cinema-discover"
        id="cinema-discover"
        data-cinema-chapter="discover"
        aria-labelledby="cinema-discover-title"
      >
        <div
          className="cinema-ambient cinema-ambient-lilac"
          aria-hidden="true"
        />
        <div className="cinema-chapter-inner">
          <div className="cinema-chapter-stage" aria-hidden="true">
            <CinematicScene variant="orbit" studio />
          </div>
          <div className="cinema-chapter-copy" data-reveal>
            <p className="cinema-kicker">ТВОЙ ПОВСЕДНЕВНЫЙ НАБОР</p>
            <h2 id="cinema-discover-title">
              Всё, что
              <br />
              <span>тебе нужно.</span>
            </h2>
            <p className="cinema-lead">
              Для общения. Для дела. <br />И для всего остального.
            </p>
            <div
              className="cinema-category-links"
              aria-label="Категории приложений"
            >
              {["Общение", "Видео", "Игры", "Сервисы"].map((category) => (
                <Link
                  key={category}
                  href={`/catalog?category=${encodeURIComponent(category)}`}
                >
                  {category}
                  <ArrowUpRight size={13} aria-hidden="true" />
                </Link>
              ))}
            </div>
            <Link className="cinema-text-link" href="/catalog">
              Исследовать каталог <ArrowUpRight size={20} aria-hidden="true" />
            </Link>
          </div>
        </div>
        <span className="cinema-chapter-number" aria-hidden="true">
          02 — 03
        </span>
      </section>

      <section
        className="cinema-chapter cinema-install"
        data-cinema-chapter="install"
        aria-labelledby="cinema-install-title"
      >
        <div
          className="cinema-ambient cinema-ambient-blue"
          aria-hidden="true"
        />
        <div className="cinema-chapter-inner">
          <div className="cinema-chapter-stage" aria-hidden="true">
            <CinematicScene variant="installer" studio />
          </div>
          <div className="cinema-chapter-copy" data-reveal>
            <p className="cinema-kicker">ТВОЙ ФАЙЛ. ТВОЙ ВЫБОР.</p>
            <h2 id="cinema-install-title">
              Из файла.
              <br />
              <span>В приложение.</span>
            </h2>
            <p className="cinema-lead">
              Войди в аккаунт, выбери файл и разреши его загрузку.
            </p>
            <ol
              className="cinema-install-steps"
              aria-label="Два шага установки"
            >
              <li>
                <span>01</span>
                <strong>Подготовить установку</strong>
              </li>
              <li>
                <span>02</span>
                <strong>Установить</strong>
                <Check size={16} aria-hidden="true" />
              </li>
            </ol>
            <p className="cinema-install-note">
              Нужен уже подписанный IPA.{" "}
              <Link href="/legal/installation">
                Об установке <ChevronRight size={12} aria-hidden="true" />
              </Link>
            </p>
            <Link
              className="cinema-button cinema-button-light"
              href="/installer"
            >
              Открыть установщик <ArrowUpRight size={19} aria-hidden="true" />
            </Link>
          </div>
        </div>
        <span className="cinema-chapter-number" aria-hidden="true">
          03 — 03
        </span>
      </section>

      <section
        aria-labelledby="pay-preview-title"
        className="pay-preview"
        data-reveal
      >
        <Link href="/pay" prefetch={false}>
          <span className="pay-preview-logo" aria-hidden="true" />
          <div>
            <p className="cinema-kicker">В разработке</p>
            <h2 id="pay-preview-title">
              Tapli <span>Pay</span>
            </h2>
            <p>Бесконтактная оплата с iPhone</p>
          </div>
          <span className="pay-preview-more">
            <span>О проекте</span> <ArrowUpRight aria-hidden="true" size={21} />
          </span>
        </Link>
      </section>

      <section
        className="cinema-collection"
        aria-labelledby="cinema-collection-title"
      >
        <div className="cinema-collection-heading" data-reveal>
          <div>
            <p className="cinema-kicker">
              ЗНАКОМЫЕ ПРИЛОЖЕНИЯ. НОВЫЕ ВОЗМОЖНОСТИ.
            </p>
            <h2 id="cinema-collection-title">Ближе к тебе.</h2>
          </div>
          <Link className="cinema-text-link" href="/catalog">
            Весь каталог <ArrowUpRight size={20} aria-hidden="true" />
          </Link>
        </div>
        <div className="cinema-app-grid">
          {featured.map((app, index) => (
            <Link
              href={`/apps/${app.id}`}
              className="cinema-featured-app"
              key={app.id}
              data-reveal
              style={{ "--app-index": index } as React.CSSProperties}
            >
              <div className="cinema-featured-top">
                <HomeAppArtwork app={app} />
                <ArrowUpRight size={18} aria-hidden="true" />
              </div>
              <p>{app.category}</p>
              <h3>{app.name}</h3>
              <div className="cinema-featured-bottom">
                <span>Услуга установки</span>
                <strong>{money(app.price)}</strong>
              </div>
            </Link>
          ))}
        </div>
        <p className="cinema-price-note">
          Цены предварительные, оплата отключена. Доступ к установке зависит от
          аккаунта и выбранной сборки.
        </p>
      </section>

      <section
        className="cinema-trial"
        data-reveal
        aria-labelledby="cinema-trial-title"
      >
        <div className="cinema-trial-orb" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <div>
          <p className="cinema-kicker">ПОЗНАКОМЬСЯ С TAPLI</p>
          <h2 id="cinema-trial-title">Начни с первого.</h2>
          <p>
            До первой покупки можно бесплатно получить одно приложение на
            аккаунт. Выбери его из доступных в кабинете. После получения выбор
            нельзя изменить.
          </p>
        </div>
        <Link className="cinema-button cinema-button-light" href="/account">
          Выбрать бесплатно <ArrowUpRight size={19} aria-hidden="true" />
        </Link>
      </section>
    </div>
  );
}
