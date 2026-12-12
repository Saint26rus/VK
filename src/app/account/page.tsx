"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import Store from "@/components/store";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getInstallReturnTo } from "@/lib/account-return";
import "./account.css";

type Order = {
  id: string;
  kind: string;
  status: string;
  created_at: string;
  total_minor: number;
  currency: string;
};

type Account = {
  profile: { display_name: string }[];
  orders: Order[];
  trial: { claimed_at: string; order_item_id: string; app_id: string }[];
  ownerPilotStatus?: string | null;
  pilotDownload?: boolean;
  otaEnabled?: boolean;
  trialEnabled?: boolean;
  trialEligible?: boolean;
  trialApps?: { app_id: string; name: string; terms_version: string }[];
};

const messages: Record<string, string> = {
  AUTH_DISABLED: "Личный кабинет пока не открыт. Скоро здесь появится вход.",
  SIGNUP_CLOSED: "Регистрация пока закрыта.",
  LOGIN_FAILED: "Проверьте почту, пароль и подтверждение адреса.",
  SIGNUP_FAILED: "Не удалось зарегистрироваться. Проверьте данные.",
  INVALID_INPUT: "Введите почту и пароль от 8 до 128 символов.",
  RATE_LIMITED: "Слишком много попыток. Попробуйте позже.",
  ACCOUNT_UNAVAILABLE: "Сервис временно недоступен. Попробуйте ещё раз.",
  FORBIDDEN: "Запрос отклонён. Обновите страницу.",
  CHECK_EMAIL:
    "Если регистрация доступна, подтвердите адрес по письму и войдите.",
};

const statuses: Record<string, string> = {
  pending_payment: "Ожидает оплаты",
  paid: "Оплачен",
  fulfilled: "Выдано",
  refunded: "Возвращён",
  partially_refunded: "Частичный возврат",
  cancelled: "Отменён",
};

function AccountPanel() {
  const router = useRouter();
  const [returnTo, setReturnTo] = useState<string | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);
  const [disabled, setDisabled] = useState(false);
  const [signupEnabled, setSignupEnabled] = useState(false);
  const [trialAccepted, setTrialAccepted] = useState(false);
  const [installLink, setInstallLink] = useState<{
    url: string;
    expires: number;
  } | null>(null);

  async function load() {
    try {
      const response = await fetch("/api/account", { cache: "no-store" });
      const data = await response.json();
      if (response.ok) {
        setAccount(data);
        setDisabled(false);
      } else {
        setAccount(null);
        setDisabled(data.code === "AUTH_DISABLED");
        setSignupEnabled(data.signupEnabled === true);
        if (data.signupEnabled !== true) setMode("login");
        if (response.status !== 401)
          setMessage(messages[data.code] ?? messages.ACCOUNT_UNAVAILABLE);
      }
    } catch {
      setMessage(messages.ACCOUNT_UNAVAILABLE);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    // No implicit token or authorization code is consumed by this page.
    const target = getInstallReturnTo(location.search);
    setReturnTo(target);
    if (location.search || location.hash)
      history.replaceState(
        null,
        "",
        target ? `/account?returnTo=${encodeURIComponent(target)}` : "/account",
      );
    void load();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: mode, email, password }),
      });
      const data = await response.json();
      if (response.ok && mode === "login") {
        setPassword("");
        if (returnTo) router.replace(returnTo);
        else await load();
      } else {
        setMessage(messages[data.code] ?? messages.ACCOUNT_UNAVAILABLE);
        if (data.code === "CHECK_EMAIL") {
          setMode("login");
          setPassword("");
        }
      }
    } catch {
      setMessage(messages.ACCOUNT_UNAVAILABLE);
    } finally {
      setBusy(false);
    }
  }

  async function claimTrial(appId: string, termsVersion: string) {
    if (!trialAccepted) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await fetch("/api/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "claim_trial",
          appId,
          termsVersion,
          accepted: true,
        }),
      });
      if (result.ok) {
        setTrialAccepted(false);
        await load();
        setMessage("Бесплатное приложение добавлено в ваш кабинет.");
      } else {
        const data = await result.json();
        setMessage(
          data.code === "TRIAL_ALREADY_CLAIMED"
            ? "Бесплатное право уже использовано."
            : "Приложение пока недоступно для бесплатной выдачи.",
        );
      }
    } catch {
      setMessage(messages.ACCOUNT_UNAVAILABLE);
    } finally {
      setBusy(false);
    }
  }

  async function downloadPilot(event: React.MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await fetch("/api/account?test_download=1", {
        cache: "no-store",
      });
      if (
        !result.ok ||
        !result.headers.get("content-type")?.startsWith("text/plain")
      ) {
        setMessage(
          result.status === 401
            ? "Войдите снова, чтобы скачать тестовый файл."
            : "Не удалось скачать тестовый файл. Попробуйте ещё раз.",
        );
        return;
      }
      const blob = await result.blob();
      if (blob.size !== 85) throw new Error("Unexpected test file size");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "tapli-test.txt";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setMessage("Не удалось скачать тестовый файл. Попробуйте ещё раз.");
    } finally {
      setBusy(false);
    }
  }

  async function prepareInstall(itemId: string | null) {
    setBusy(true);
    setInstallLink(null);
    setMessage("");
    try {
      const result = await fetch("/api/install/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          itemId === null ? { appId: "rutube" } : { itemId },
        ),
        cache: "no-store",
      });
      if (!result.ok) throw new Error("Unavailable");
      const data = await result.json();
      const url = new URL(data.installUrl);
      const manifest = new URL(url.searchParams.get("url") || "");
      const expires = Date.parse(data.expiresAt);
      if (
        url.protocol !== "itms-services:" ||
        url.username ||
        url.password ||
        url.host ||
        url.pathname !== "" ||
        url.hash ||
        url.searchParams.get("action") !== "download-manifest" ||
        [...url.searchParams.keys()].length !== 2 ||
        manifest.username ||
        manifest.password ||
        manifest.hash ||
        manifest.origin !== location.origin ||
        manifest.pathname !== "/api/install/manifest.plist" ||
        [...manifest.searchParams.keys()].length !== 1 ||
        !/^[A-Za-z0-9_-]{43}$/.test(
          manifest.searchParams.get("ticket") || "",
        ) ||
        !Number.isFinite(expires) ||
        expires <= Date.now() ||
        expires > Date.now() + 15 * 60 * 1000
      )
        throw new Error("Unavailable");
      setInstallLink({ url: data.installUrl, expires });
      if (itemId === null)
        setMessage("Манифест подготовлен. Подтвердите установку iOS.");
    } catch {
      setMessage(
        itemId === null
          ? "Сервер отклонил подготовку тестового манифеста. Проверьте диагностику."
          : "Установка пока недоступна. Проверьте право на приложение и попробуйте ещё раз.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setInstallLink(null);
    setBusy(true);
    try {
      const response = await fetch("/api/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "logout" }),
      });
      if (!response.ok) throw new Error("logout failed");
      setAccount(null);
      setEmail("");
      setPassword("");
      setMessage("");
      await load();
    } catch {
      setMessage(messages.ACCOUNT_UNAVAILABLE);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="tapli-account">
      <section className="account-panel">
        <h1>Личный кабинет</h1>
        {returnTo && (
          <p>
            {account ? (
              <Link href={returnTo}>Вернуться к установке приложения</Link>
            ) : (
              "После входа откроется выбранное приложение."
            )}
          </p>
        )}
        {message && <p role="status">{message}</p>}
        {account ? (
          <>
            <p>{account.profile[0]?.display_name || "Ваш аккаунт"}</p>
            <Link href="/review" className="button button-secondary">
              Проверить все 44 приложения без оплаты
            </Link>
            <h2>Первое приложение</h2>
            <p>
              {account.trial.length
                ? "Бесплатное право уже использовано."
                : account.trialEligible === false
                  ? "Бесплатная проба доступна только до первой покупки."
                  : "Бесплатное право ещё не использовано."}
            </p>
            {!account.trialEnabled ? (
              <p>Выдача приложений пока отключена.</p>
            ) : account.trial.length > 0 ? (
              <p>
                <a
                  href={
                    "/api/account?download=" +
                    encodeURIComponent(account.trial[0].order_item_id)
                  }
                  download
                >
                  Скачать разрешённый IPA
                </a>
              </p>
            ) : account.trialEligible === false ? (
              <p>Получение бесплатного приложения недоступно.</p>
            ) : account.trialApps?.length ? (
              <>
                <p>
                  Выберите одно приложение. Бесплатное право действует один раз
                  на аккаунт.
                </p>
                <label>
                  <input
                    type="checkbox"
                    checked={trialAccepted}
                    onChange={(event) => setTrialAccepted(event.target.checked)}
                  />
                  Я понимаю, что выбор нельзя заменить после получения.
                </label>
                {account.trialApps.map((app) => (
                  <article key={app.app_id} className="account-order">
                    <strong>{app.name}</strong>
                    <span>0 ₽</span>
                    <button
                      type="button"
                      disabled={busy || !trialAccepted}
                      onClick={() => claimTrial(app.app_id, app.terms_version)}
                    >
                      Получить бесплатно
                    </button>
                  </article>
                ))}
              </>
            ) : (
              <p>
                Проверенные приложения для бесплатной выдачи пока отсутствуют.
              </p>
            )}
            <article className="account-order">
              <strong>Есть собственный IPA?</strong>
              <span>
                Загрузите подписанный файл в личный установщик и подготовьте
                установку на iPhone.
              </span>
              <Link className="button button-secondary" href="/installer">
                Открыть установщик
              </Link>
            </article>
            {account.otaEnabled === true && account.trial.length > 0 && (
              <article className="account-order">
                <strong>Установщик IPA</strong>
                <span>
                  Откройте Safari на iPhone. Установка доступна только для
                  разрешённой подписанной сборки.
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => prepareInstall(account.trial[0].order_item_id)}
                >
                  {busy ? "Готовим установку…" : "Подготовить установку"}
                </button>
                {installLink && (
                  <a
                    className="button button-primary"
                    href={installLink.url}
                    onClick={(event) => {
                      if (installLink.expires <= Date.now()) {
                        event.preventDefault();
                        setInstallLink(null);
                        setMessage(
                          "Срок ссылки истёк. Подготовьте установку повторно.",
                        );
                      }
                    }}
                    rel="noreferrer"
                  >
                    Установить
                  </a>
                )}
              </article>
            )}
            {account.ownerPilotStatus && (
              <article className="account-order">
                <strong>Тестовая установка RUTUBE 46.6</strong>
                <span>
                  {account.ownerPilotStatus === "READY"
                    ? "Закрытый тест доступен. Бесплатное право не расходуется."
                    : `Диагностика: ${account.ownerPilotStatus}`}
                </span>
                <span>Проверка подписи и установка выполняются отдельно.</span>
                {!installLink ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => prepareInstall(null)}
                  >
                    {busy ? "Готовим установку…" : "Подготовить установку"}
                  </button>
                ) : (
                  <a
                    className="button button-primary"
                    href={installLink.url}
                    rel="noreferrer"
                    onClick={(event) => {
                      if (installLink.expires <= Date.now()) {
                        event.preventDefault();
                        setInstallLink(null);
                        setMessage(
                          "Ссылка истекла. Подготовьте установку повторно.",
                        );
                      }
                    }}
                  >
                    Установить
                  </a>
                )}
              </article>
            )}
            {account.pilotDownload === true && (
              <article className="account-order">
                <strong>Проверка защищённого скачивания</strong>
                <span>
                  Текстовый файл, 85 байт. Не приложение, без заказа и без
                  расходования бесплатного права.
                </span>
                <a
                  className="button button-secondary"
                  href="/api/account?test_download=1"
                  onClick={downloadPilot}
                  download
                >
                  Скачать тестовый файл
                </a>
              </article>
            )}
            <h2>Мои заказы</h2>
            {account.orders.length === 0 && <p>У вас пока нет заказов.</p>}
            {account.orders.map((order) => (
              <article key={order.id} className="account-order">
                <strong>
                  {order.kind === "trial" ? "Бесплатное приложение" : "Заказ"}
                </strong>
                <span>{statuses[order.status] || "Обрабатывается"}</span>
                <span>
                  {new Intl.NumberFormat("ru-RU", {
                    style: "currency",
                    currency: order.currency,
                  }).format(order.total_minor / 100)}
                </span>
              </article>
            ))}
            <button type="button" disabled={busy} onClick={logout}>
              Выйти
            </button>
          </>
        ) : (
          <form onSubmit={submit}>
            <p>
              Войдите, чтобы проверить право на бесплатное приложение и увидеть
              свои заказы.
            </p>
            <h2>{mode === "login" ? "Вход" : "Регистрация"}</h2>
            <label>
              Электронная почта
              <input
                type="email"
                autoComplete="email"
                required
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={busy || disabled}
              />
            </label>
            <label>
              Пароль
              <input
                type="password"
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                required
                minLength={8}
                maxLength={128}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={busy || disabled}
              />
            </label>
            <button type="submit" disabled={busy || disabled}>
              {mode === "login" ? "Войти" : "Создать аккаунт"}
            </button>
            <button
              type="button"
              hidden={!signupEnabled}
              disabled={busy || disabled || !signupEnabled}
              onClick={() => {
                setMode(mode === "login" ? "signup" : "login");
                setPassword("");
                setMessage("");
              }}
            >
              {mode === "login" ? "Зарегистрироваться" : "У меня есть аккаунт"}
            </button>
            <p className="account-legal-links">
              <Link href="/legal/terms">Условия сервиса</Link> ·{" "}
              <Link href="/legal/privacy">Конфиденциальность</Link>
            </p>
          </form>
        )}
        <Link href="/catalog">Вернуться в каталог</Link>
      </section>
    </div>
  );
}

export default function AccountPage() {
  return (
    <Suspense fallback={<p role="status">Загружаем личный кабинет…</p>}>
      <Store accountContent={<AccountPanel />} />
    </Suspense>
  );
}
