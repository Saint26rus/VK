"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { ArrowDownToLine, ArrowLeft, ShieldCheck } from "lucide-react";
import { verifyOwnerTestLink } from "@/lib/owner-test-link";
import type { CatalogApp } from "@/lib/catalog";
import { appArtworkStyle } from "@/lib/app-artwork";

type InstallLink = {
  appId: string;
  manifestUrl: string;
  issuedAt: number;
  expiresAt: number;
  bundleIdentifier: string;
  bundleVersion: string;
};
type LinkState =
  "missing" | "checking" | "ready" | "expired" | "invalid" | "unavailable";

export default function InstallLanding({
  app,
  expectedBuild,
}: {
  app: CatalogApp;
  expectedBuild: {
    bundleIdentifier: string;
    bundleVersion: string;
  } | null;
}) {
  const [link, setLink] = useState<InstallLink | null>(null);
  const [state, setState] = useState<LinkState>("missing");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pilotAvailable, setPilotAvailable] = useState(false);
  const [pilotLink, setPilotLink] = useState<{
    url: string;
    expiresAt: number;
  } | null>(null);
  const [pilotBusy, setPilotBusy] = useState(false);
  const [pilotMessage, setPilotMessage] = useState("");
  const [demoStep, setDemoStep] = useState<"idle" | "confirm" | "done">("idle");

  useEffect(() => {
    let active = true;
    setPilotAvailable(false);
    setPilotLink(null);
    setDemoStep("idle");
    void fetch(`/api/install/sessions?app=${encodeURIComponent(app.id)}`, {
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
    })
      .then(
        async (response) =>
          response.ok && (await response.json()).enabled === true,
      )
      .then((enabled) => {
        if (active) setPilotAvailable(enabled);
      })
      .catch(() => {
        if (active) setPilotAvailable(false);
      });
    return () => {
      active = false;
    };
  }, [app.id]);

  async function preparePilot() {
    if (pilotBusy || !pilotAvailable) return;
    setPilotBusy(true);
    setPilotLink(null);
    setPilotMessage("");
    try {
      const response = await fetch("/api/install/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        body: JSON.stringify({ appId: app.id }),
      });
      if (!response.ok) throw new Error("Unavailable");
      const data = await response.json();
      const url = new URL(data.installUrl);
      const manifest = new URL(url.searchParams.get("url") || "");
      const expiresAt = Date.parse(data.expiresAt);
      if (
        url.protocol !== "itms-services:" ||
        url.username ||
        url.password ||
        url.host ||
        url.pathname !== "" ||
        url.hash ||
        [...url.searchParams.keys()].length !== 2 ||
        url.searchParams.get("action") !== "download-manifest" ||
        manifest.username ||
        manifest.password ||
        manifest.origin !== window.location.origin ||
        manifest.pathname !== "/api/install/manifest.plist" ||
        manifest.hash ||
        [...manifest.searchParams.keys()].length !== 1 ||
        !/^[A-Za-z0-9_-]{43}$/.test(
          manifest.searchParams.get("ticket") || "",
        ) ||
        !Number.isFinite(expiresAt) ||
        expiresAt <= Date.now() ||
        expiresAt > Date.now() + 15 * 60 * 1000
      )
        throw new Error("Invalid installation link");
      setPilotLink({ url: data.installUrl, expiresAt });
      setPilotMessage(
        "Манифест подготовлен. Нажмите ещё раз, чтобы открыть установку iOS.",
      );
    } catch {
      setPilotMessage(
        "Не удалось подготовить установку. Проверьте вход в личный кабинет.",
      );
    } finally {
      setPilotBusy(false);
    }
  }

  useEffect(() => {
    let active = true;
    let revision = 0;
    function clearTimer() {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    }
    async function readLink() {
      const current = ++revision;
      clearTimer();
      setLink(null);
      const fragment = window.location.hash;
      if (!fragment || fragment === "#") {
        setState("missing");
        return;
      }
      if (!expectedBuild) {
        setState("unavailable");
        return;
      }
      setState("checking");
      try {
        const response = await fetch(
          "/install-assets/owner-test-public-key.json",
          {
            cache: "no-store",
            credentials: "omit",
            redirect: "error",
            referrerPolicy: "no-referrer",
          },
        );
        if (!response.ok) throw new Error("Unavailable verification key");
        const text = await response.text();
        if (text.length > 16384) throw new Error("Invalid verification key");
        const publicKey: JsonWebKey = JSON.parse(text);
        const verified = await verifyOwnerTestLink(fragment, app.id, publicKey);
        if (!active || current !== revision) return;
        if (
          !verified ||
          verified.bundleIdentifier !== expectedBuild.bundleIdentifier ||
          verified.bundleVersion !== expectedBuild.bundleVersion
        ) {
          setState("invalid");
          return;
        }
        const remaining = verified.expiresAt - Date.now();
        if (remaining <= 0) {
          setState("expired");
          return;
        }
        setLink(verified);
        setState("ready");
        timer.current = setTimeout(
          () => {
            if (active && current === revision) {
              setLink(null);
              setState("expired");
            }
          },
          Math.min(remaining, 2147483647),
        );
      } catch {
        if (active && current === revision) setState("unavailable");
      }
    }
    void readLink();
    window.addEventListener("hashchange", readLink);
    return () => {
      active = false;
      revision++;
      clearTimer();
      window.removeEventListener("hashchange", readLink);
    };
  }, [app.id, expectedBuild]);

  function install(event: MouseEvent<HTMLAnchorElement>) {
    if (pilotAvailable && pilotLink) {
      if (pilotLink.expiresAt <= Date.now()) {
        event.preventDefault();
        setPilotLink(null);
        setPilotMessage("Ссылка истекла. Подготовьте установку повторно.");
      }
      return;
    }
    if (!link || state !== "ready" || link.expiresAt <= Date.now()) {
      event.preventDefault();
      if (link) {
        setLink(null);
        setState("expired");
      }
    }
  }

  const ready = state === "ready" && link !== null;
  const pilotReady = pilotAvailable && pilotLink !== null;
  const artwork = appArtworkStyle(app.artworkTile, app.id);
  const message =
    state === "ready"
      ? "Пробная ссылка готова"
      : state === "checking"
        ? "Проверяем пробную ссылку…"
        : state === "expired"
          ? "Срок пробной ссылки истёк. Нужна новая ссылка."
          : state === "invalid"
            ? "Ссылка недействительна или её срок истёк."
            : state === "unavailable"
              ? "Пробная установка пока недоступна. Попробуйте открыть ссылку позже."
              : "Для установки нужна действующая пробная ссылка.";

  return (
    <div className="install-shell">
      <header className="install-topbar">
        <Link href="/" className="install-brand" aria-label="Тапли — главная">
          tapli<span>.</span>
        </Link>
        <span className="install-top-note">Приложение для вашего iPhone</span>
      </header>
      <main className="install-main">
        <section className="install-card" aria-labelledby="install-title">
          <div className="install-card-head">
            <div
              className={`install-app-icon${artwork ? " app-icon-artwork" : ""}`}
              style={{
                background: app.color,
                color: app.id === "snapchat" ? "#1c2638" : "#fff",
                ...artwork,
              }}
              aria-hidden="true"
            >
              {artwork ? null : app.mark || app.name.slice(0, 2)}
            </div>
            <span className="install-trial">Пробная установка · 0 ₽</span>
          </div>
          <p className="install-kicker">УСТАНОВКА НА IPHONE</p>
          <h1 id="install-title">{app.name}</h1>
          <p className="install-tagline">{app.tagline}</p>
          <dl className="install-details">
            <div>
              <dt>Версия</dt>
              <dd>{app.version || "Уточняется"}</dd>
            </div>
            <div>
              <dt>Для iPhone</dt>
              <dd>
                {app.minimumIos ? `iOS ${app.minimumIos}+` : "Уточняется"}
              </dd>
            </div>
            <div>
              <dt>Размер</dt>
              <dd>
                {app.sizeBytes
                  ? `${new Intl.NumberFormat("ru-RU", {
                      maximumFractionDigits: 1,
                    }).format(app.sizeBytes / 1000000)} МБ`
                  : "Уточняется"}
              </dd>
            </div>
          </dl>
          <div
            id="install-status"
            className="install-link-status"
            role="status"
            aria-live="polite"
            data-state={state}
          >
            <ShieldCheck size={17} aria-hidden="true" />
            <span>
              {pilotAvailable
                ? pilotMessage ||
                  "Закрытая пробная установка владельца. Подпись не подтверждена."
                : message}
              {ready && (
                <small>
                  Действует до{" "}
                  <time dateTime={new Date(link.expiresAt).toISOString()}>
                    {new Intl.DateTimeFormat("ru-RU", {
                      hour: "2-digit",
                      minute: "2-digit",
                    }).format(link.expiresAt)}
                  </time>
                </small>
              )}
            </span>
          </div>
          {!pilotAvailable && !ready && state === "missing" && (
            <section aria-label="Демонстрационная установка">
              <p className="install-safari-note">
                Демо-режим: бесплатно, без скачивания IPA и установки на iPhone.
              </p>
              {demoStep === "idle" && (
                <button
                  type="button"
                  className="install-button"
                  onClick={() => setDemoStep("confirm")}
                >
                  <ArrowDownToLine size={20} aria-hidden="true" />
                  Установить (демо)
                </button>
              )}
              {demoStep === "confirm" && (
                <>
                  <p role="status">
                    Пробный запрос для «{app.name}», версия {app.version}.
                    Подтвердите проверку интерфейса.
                  </p>
                  <button
                    type="button"
                    className="install-button"
                    onClick={() => setDemoStep("done")}
                  >
                    Подтвердить демо
                  </button>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setDemoStep("idle")}
                  >
                    Отмена
                  </button>
                </>
              )}
              {demoStep === "done" && (
                <>
                  <p role="status">
                    Проверка интерфейса пройдена. Приложение не скачано и не
                    установлено. Реальная установка требует разрешения.
                  </p>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setDemoStep("idle")}
                  >
                    Повторить демо
                  </button>
                </>
              )}
              <p className="install-safari-note">Реальная установка:</p>
            </section>
          )}
          {pilotAvailable && !pilotReady ? (
            <button
              type="button"
              id="install-button"
              className="install-button"
              onClick={preparePilot}
              disabled={pilotBusy}
            >
              <ArrowDownToLine size={20} aria-hidden="true" />
              {pilotBusy ? "Подготовка…" : "Установить"}
            </button>
          ) : (
            <a
              id="install-button"
              className="install-button"
              href={
                pilotReady
                  ? pilotLink.url
                  : ready
                    ? `itms-services://?action=download-manifest&url=${encodeURIComponent(link.manifestUrl)}`
                    : undefined
              }
              aria-disabled={!pilotReady && !ready}
              tabIndex={pilotReady || ready ? 0 : -1}
              onClick={install}
            >
              <ArrowDownToLine size={20} aria-hidden="true" />
              Установить
            </a>
          )}
          <p className="install-safari-note">
            Откройте эту страницу в Safari на iPhone.
          </p>
          <ol className="install-steps">
            <li>Нажмите «Установить».</li>
            <li>Подтвердите запрос iPhone, если он появится.</li>
            <li>Дождитесь результата на домашнем экране.</li>
          </ol>
          <p className="install-warning">
            Пробная сборка. Подпись пока не подтверждена — iPhone может
            отклонить установку.
          </p>
          <Link className="install-back" href="/catalog">
            <ArrowLeft size={15} aria-hidden="true" /> В каталог Тапли
          </Link>
        </section>
      </main>
      <footer className="install-footer">
        Тапли · Нужные приложения — под рукой
      </footer>
    </div>
  );
}
