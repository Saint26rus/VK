"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { ArrowDownToLine, ArrowLeft, ShieldCheck } from "lucide-react";
import { verifyOwnerTestLink } from "@/lib/owner-test-link";
import type { CatalogApp } from "@/lib/catalog";
import { appArtworkStyle } from "@/lib/app-artwork";
import MotionToggle from "./motion-toggle";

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
type AccessState =
  "checking" | "ready" | "signin" | "denied" | "temporary" | "closed";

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
  const [accessState, setAccessState] = useState<AccessState>("checking");
  const pilotAvailable = accessState === "ready";
  const [pilotLink, setPilotLink] = useState<{
    url: string;
    expiresAt: number;
  } | null>(null);
  const [pilotBusy, setPilotBusy] = useState(false);
  const [pilotMessage, setPilotMessage] = useState("");
  const accessCheck = useRef<(() => Promise<void>) | null>(null);
  const appRevision = useRef(0);
  const prepareController = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    let revision = 0;
    let inFlight = false;
    let lastStarted = 0;
    let controller: AbortController | null = null;
    const timeouts = new Set<ReturnType<typeof setTimeout>>();
    appRevision.current++;
    setAccessState("checking");
    setPilotLink(null);
    setPilotBusy(false);
    setPilotMessage("");

    async function checkAccess() {
      if (!active || inFlight) return;
      inFlight = true;
      lastStarted = Date.now();
      const current = ++revision;
      controller = new AbortController();
      const signal = controller.signal;
      const timeout = setTimeout(() => controller?.abort(), 15000);
      timeouts.add(timeout);
      setAccessState((previous) =>
        previous === "ready" ? previous : "checking",
      );
      try {
        const response = await fetch(
          `/api/install/sessions?app=${encodeURIComponent(app.id)}`,
          {
            cache: "no-store",
            credentials: "same-origin",
            redirect: "error",
            signal,
          },
        );
        const data = await response.json().catch(() => null);
        if (!active || current !== revision) return;
        if (
          response.ok &&
          (!data ||
            typeof data !== "object" ||
            Array.isArray(data) ||
            typeof data.enabled !== "boolean")
        )
          throw new Error("Invalid access response");
        const next: AccessState = !response.ok
          ? response.status === 401
            ? "signin"
            : "temporary"
          : data.enabled === true
            ? "ready"
            : data.reason === "SIGN_IN_REQUIRED"
              ? "signin"
              : data.reason === "ACCESS_UNAVAILABLE"
                ? "denied"
                : data.reason === "TEMPORARY_UNAVAILABLE"
                  ? "temporary"
                  : "closed";
        setAccessState(next);
        setPilotMessage("");
        if (next !== "ready") setPilotLink(null);
      } catch {
        if (active && current === revision) {
          setAccessState("temporary");
          setPilotLink(null);
        }
      } finally {
        clearTimeout(timeout);
        timeouts.delete(timeout);
        if (current === revision) inFlight = false;
      }
    }

    function recheckOnReturn() {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastStarted >= 1000
      )
        void checkAccess();
    }
    accessCheck.current = checkAccess;
    void checkAccess();
    window.addEventListener("focus", recheckOnReturn);
    document.addEventListener("visibilitychange", recheckOnReturn);
    return () => {
      active = false;
      revision++;
      appRevision.current++;
      controller?.abort();
      prepareController.current?.abort();
      for (const timeout of timeouts) clearTimeout(timeout);
      if (accessCheck.current === checkAccess) accessCheck.current = null;
      window.removeEventListener("focus", recheckOnReturn);
      document.removeEventListener("visibilitychange", recheckOnReturn);
    };
  }, [app.id]);

  function retryAccess() {
    void accessCheck.current?.();
  }

  useEffect(() => {
    if (!pilotLink) return;
    const remaining = pilotLink.expiresAt - Date.now();
    const timeout = setTimeout(
      () => {
        setPilotLink(null);
        setPilotMessage("Ссылка истекла. Подготовьте установку повторно.");
      },
      Math.max(0, Math.min(remaining, 2147483647)),
    );
    return () => clearTimeout(timeout);
  }, [pilotLink]);

  async function preparePilot() {
    if (pilotBusy || !pilotAvailable) return;
    const current = appRevision.current;
    const controller = new AbortController();
    prepareController.current = controller;
    const timeout = setTimeout(() => controller.abort(), 20000);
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
        signal: controller.signal,
      });
      if (current !== appRevision.current) return;
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        if (current !== appRevision.current) return;
        if (response.status === 401 || error.code === "SIGN_IN_REQUIRED") {
          setAccessState("signin");
          return;
        }
        if (response.status === 403 || error.code === "ACCESS_UNAVAILABLE") {
          setAccessState("denied");
          return;
        }
        throw new Error("Unavailable");
      }
      const data = await response.json();
      if (current !== appRevision.current) return;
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
        "Всё готово. Нажмите «Установить», чтобы открыть установку на iPhone.",
      );
    } catch {
      if (current !== appRevision.current) return;
      setAccessState("temporary");
      setPilotMessage(
        "Не удалось подготовить ссылку. Повторите проверку доступа.",
      );
    } finally {
      clearTimeout(timeout);
      if (prepareController.current === controller)
        prepareController.current = null;
      if (current === appRevision.current) setPilotBusy(false);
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
    if (link && state === "ready") {
      if (link.expiresAt <= Date.now()) {
        event.preventDefault();
        setLink(null);
        setState("expired");
      }
      return;
    }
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
  const accountHref = `/account?returnTo=${encodeURIComponent(`/install/${app.id}`)}`;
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
  const accessMessage =
    accessState === "checking"
      ? "Проверяем доступ…"
      : accessState === "signin"
        ? "Войдите в личный кабинет, чтобы установить приложение."
        : accessState === "denied"
          ? "В этом аккаунте нет доступа к приложению."
          : accessState === "temporary"
            ? pilotMessage || "Не удалось проверить доступ. Попробуйте ещё раз."
            : "Не удалось подтвердить доступ. Откройте личный кабинет или повторите проверку.";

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
            data-access-state={accessState}
          >
            <ShieldCheck size={17} aria-hidden="true" />
            <span>
              {ready
                ? message
                : pilotAvailable
                  ? pilotMessage ||
                    "Доступ к этой сборке открыт для вашего аккаунта."
                  : state !== "missing"
                    ? message
                    : accessMessage}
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
          {ready || pilotReady ? (
            <a
              id="install-button"
              className="install-button"
              href={
                ready
                  ? `itms-services://?action=download-manifest&url=${encodeURIComponent(link.manifestUrl)}`
                  : pilotLink!.url
              }
              onClick={install}
            >
              <ArrowDownToLine size={20} aria-hidden="true" />
              Установить
            </a>
          ) : pilotAvailable ? (
            <button
              type="button"
              id="install-button"
              className="install-button"
              onClick={preparePilot}
              disabled={pilotBusy}
              aria-busy={pilotBusy}
            >
              <ArrowDownToLine size={20} aria-hidden="true" />
              {pilotBusy ? "Готовим установку…" : "Подготовить установку"}
            </button>
          ) : accessState === "signin" || accessState === "denied" ? (
            <Link
              id="install-button"
              className="install-button"
              href={accountHref}
            >
              <ArrowDownToLine size={20} aria-hidden="true" />
              {accessState === "signin"
                ? "Войти и установить"
                : "Открыть личный кабинет"}
            </Link>
          ) : accessState === "temporary" ? (
            <button
              type="button"
              id="install-button"
              className="install-button"
              onClick={retryAccess}
            >
              Проверить ещё раз
            </button>
          ) : accessState === "checking" ? (
            <button
              type="button"
              id="install-button"
              className="install-button"
              disabled
              aria-busy="true"
              aria-disabled="true"
            >
              Проверяем доступ…
            </button>
          ) : (
            <a
              id="install-button"
              className="install-button"
              aria-disabled="true"
              tabIndex={-1}
              onClick={install}
            >
              <ArrowDownToLine size={20} aria-hidden="true" />
              Установить
            </a>
          )}
          {!ready &&
            !pilotReady &&
            !pilotAvailable &&
            accessState !== "checking" && (
              <div className="install-recovery-actions">
                {accessState !== "temporary" && (
                  <button
                    type="button"
                    className="install-retry"
                    onClick={retryAccess}
                  >
                    Проверить ещё раз
                  </button>
                )}
                {accessState !== "signin" && accessState !== "denied" && (
                  <Link className="install-recovery-account" href={accountHref}>
                    Открыть личный кабинет
                  </Link>
                )}
              </div>
            )}
          <p className="install-safari-note">
            {!ready && !pilotAvailable
              ? "Войдите в том же Safari, в котором будете устанавливать приложение."
              : "Откройте эту страницу в Safari на iPhone."}
          </p>
          <ol className="install-steps">
            {!ready && <li>Нажмите «Подготовить установку».</li>}
            <li>Нажмите «Установить», когда ссылка будет готова.</li>
            <li>Подтвердите запрос iPhone, если он появится.</li>
            <li>Дождитесь результата на домашнем экране.</li>
          </ol>
          <p className="install-warning">
            {pilotAvailable
              ? "Если срок ссылки истёк, нажмите «Подготовить установку» ещё раз."
              : accessState !== "closed"
                ? "Если страница открыта внутри другого приложения, откройте её в Safari."
                : "Пробная сборка. Подпись пока не подтверждена — iPhone может отклонить установку."}
          </p>
          <Link className="install-back" href="/catalog">
            <ArrowLeft size={15} aria-hidden="true" /> В каталог Тапли
          </Link>
        </section>
      </main>
      <footer className="install-footer">
        <span>Тапли · Нужные приложения — под рукой</span>
        <MotionToggle />
      </footer>
    </div>
  );
}
