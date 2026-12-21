"use client";

import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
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
  order_items?: {
    id: string;
    app_name: string;
    fulfillment_status: string;
    installation_access: { status: string; expires_at: string } | null;
  }[];
};

type Account = {
  profile: { display_name: string }[];
  orders: Order[];
  trial: { claimed_at: string; order_item_id: string; app_id: string }[];
  ownerPilotStatus?: string | null;
  pilotDownload?: boolean;
  otaEnabled?: boolean;
  paidOtaEnabled?: boolean;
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
  RECOVERY_EMAIL_SENT:
    "Если аккаунт с этой почтой существует, мы отправили письмо для восстановления. Откройте последнюю ссылку в том же браузере, где запросили письмо. Проверьте папку «Спам».",
  RECOVERY_EXPIRED:
    "Ссылка восстановления истекла или была использована. Запросите новое письмо в этом браузере.",
  RECOVERY_UNAVAILABLE:
    "Не удалось подготовить восстановление. Попробуйте позже или напишите help.tapli@mail.ru.",
  INVALID_EMAIL: "Введите корректный адрес электронной почты.",
  INVALID_PASSWORD: "Новый пароль должен содержать от 8 до 128 символов.",
  PASSWORD_REJECTED:
    "Пароль отклонён. Выберите более надёжный пароль, который вы ещё не использовали.",
  PASSWORD_UPDATED: "Пароль изменён. Войдите с новым паролем.",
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
  const [mode, setMode] = useState<"login" | "signup" | "recover" | "reset">(
    "login",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);
  const [disabled, setDisabled] = useState(false);
  const [signupEnabled, setSignupEnabled] = useState(false);
  const [recoveryEnabled, setRecoveryEnabled] = useState(false);
  const initialized = useRef(false);
  const [trialAccepted, setTrialAccepted] = useState(false);
  const [installLink, setInstallLink] = useState<{
    itemId: string | null;
    url: string;
    expires: number;
  } | null>(null);
  const [preparing, setPreparing] = useState<string | null | undefined>();

  async function load() {
    setInstallLink(null);
    try {
      try {
        const recovery = await fetch("/api/account/recovery", {
          cache: "no-store",
        });
        const status = await recovery.json();
        setRecoveryEnabled(recovery.ok && status.enabled === true);
        if (recovery.ok && status.ready === true) {
          setAccount(null);
          setMode("reset");
          setDisabled(false);
          return;
        }
      } catch {
        setRecoveryEnabled(false);
      }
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
    if (initialized.current) return;
    initialized.current = true;
    const target = getInstallReturnTo(location.search);
    const codes = new URLSearchParams(location.search).getAll("code");
    const callbackError =
      new URLSearchParams(location.search).has("error") ||
      new URLSearchParams(location.hash.slice(1)).has("error");
    setReturnTo(target);
    // Remove callback credentials before any subsequent request. Implicit
    // access/refresh tokens in a fragment are never accepted or stored.
    if (location.search || location.hash)
      history.replaceState(
        null,
        "",
        target ? `/account?returnTo=${encodeURIComponent(target)}` : "/account",
      );
    if (codes.length === 1 && codes[0].length <= 512) {
      void (async () => {
        try {
          const response = await fetch("/api/account/recovery", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "exchange", code: codes[0] }),
            cache: "no-store",
          });
          const data = await response.json();
          if (response.ok && data.ready === true) {
            setAccount(null);
            setMode("reset");
            setRecoveryEnabled(true);
            setDisabled(false);
            setBusy(false);
            return;
          }
          setMessage(
            data.code === "NO_RECOVERY_FLOW"
              ? "После подтверждения почты войдите с паролем. Если вы восстанавливали доступ, запросите новое письмо в этом браузере."
              : (messages[data.code] ?? messages.RECOVERY_EXPIRED),
          );
        } catch {
          setMessage(messages.RECOVERY_UNAVAILABLE);
        }
        await load();
      })();
    } else {
      if (codes.length || callbackError)
        setMessage(
          "Ссылка недействительна или истекла. Для восстановления запросите новое письмо. Для входа подтвердите почту и используйте пароль.",
        );
      void load();
    }
  }, []);

  useEffect(() => {
    // A fragment-only navigation does not remount the account page. Remove
    // credentials pasted into an already open tab as well as on first load.
    const clearFragment = () => {
      if (!location.hash) return;
      const target = getInstallReturnTo(location.search);
      history.replaceState(
        null,
        "",
        target ? `/account?returnTo=${encodeURIComponent(target)}` : "/account",
      );
    };
    window.addEventListener("hashchange", clearFragment);
    return () => window.removeEventListener("hashchange", clearFragment);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === "reset" && password !== passwordConfirmation) {
      setMessage("Пароли не совпадают.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const recovery = mode === "recover" || mode === "reset";
      const response = await fetch(
        recovery ? "/api/account/recovery" : "/api/account",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: mode === "reset" ? "reset_password" : mode,
            ...(mode === "reset" ? {} : { email }),
            ...(mode === "recover" ? {} : { password }),
          }),
        },
      );
      const data = await response.json();
      if (response.ok && mode === "login") {
        setPassword("");
        if (returnTo) router.replace(returnTo);
        else await load();
      } else if (response.ok && mode === "reset") {
        setAccount(null);
        setMode("login");
        setPassword("");
        setPasswordConfirmation("");
        setMessage(messages.PASSWORD_UPDATED);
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

  async function returnToLogin() {
    if (mode === "reset") {
      setBusy(true);
      try {
        await fetch("/api/account/recovery", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "cancel" }),
        });
      } catch {
        // A short-lived recovery handle is never used for ordinary sign-in.
      } finally {
        setBusy(false);
      }
    }
    setMode("login");
    setPassword("");
    setPasswordConfirmation("");
    setMessage("");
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
    if (busy) return;
    setBusy(true);
    setPreparing(itemId);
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
      setInstallLink({ itemId, url: data.installUrl, expires });
      if (itemId === null)
        setMessage("Манифест подготовлен. Подтвердите установку iOS.");
    } catch {
      setMessage(
        itemId === null
          ? "Сервер отклонил подготовку тестового манифеста. Проверьте диагностику."
          : "Установка пока недоступна. Проверьте право на приложение и попробуйте ещё раз.",
      );
    } finally {
      setPreparing(undefined);
      setBusy(false);
    }
  }

  function installControl(itemId: string | null) {
    if (installLink?.itemId !== itemId) {
      return (
        <button
          type="button"
          disabled={busy}
          onClick={() => prepareInstall(itemId)}
        >
          {preparing === itemId
            ? "Готовим установку…"
            : "Подготовить установку"}
        </button>
      );
    }
    return (
      <a
        className="button button-primary"
        href={installLink.url}
        rel="noreferrer"
        onClick={(event) => {
          if (installLink.expires <= Date.now()) {
            event.preventDefault();
            setInstallLink(null);
            setMessage("Срок ссылки истёк. Подготовьте установку повторно.");
          }
        }}
      >
        Установить
      </a>
    );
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
              <Link href={returnTo}>
                {returnTo === "/checkout"
                  ? "Вернуться к заказу"
                  : "Вернуться к установке приложения"}
              </Link>
            ) : returnTo === "/checkout" ? (
              "После входа откроется ваш заказ."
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
                  До первой покупки можно один раз выбрать одно приложение на
                  аккаунт.{" "}
                  <Link href="/legal/terms#access">
                    Условия бесплатной пробы
                  </Link>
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
                {installControl(account.trial[0].order_item_id)}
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
                {installControl(null)}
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
                <span>
                  Номер заказа{" "}
                  <bdi className="account-order-id">{order.id}</bdi>
                </span>
                <span>{statuses[order.status] || "Обрабатывается"}</span>
                <span>
                  {new Intl.NumberFormat("ru-RU", {
                    style: "currency",
                    currency: order.currency,
                  }).format(order.total_minor / 100)}
                </span>
                {order.kind === "purchase" &&
                  order.status === "pending_payment" && (
                    <Link
                      className="button button-secondary"
                      href={`/checkout?order=${encodeURIComponent(order.id)}`}
                    >
                      Проверить оплату
                    </Link>
                  )}
                {order.kind === "purchase" &&
                  order.order_items?.map((item) => {
                    const access = item.installation_access;
                    const paid =
                      order.status === "paid" ||
                      order.status === "partially_refunded";
                    const active =
                      item.fulfillment_status === "available" &&
                      access?.status === "active" &&
                      Date.parse(access.expires_at) > Date.now();
                    return (
                      <div className="account-purchase" key={item.id}>
                        <strong>{item.app_name}</strong>
                        {paid &&
                          (active && account.paidOtaEnabled ? (
                            installControl(item.id)
                          ) : (
                            <span>
                              {access &&
                              Date.parse(access.expires_at) <= Date.now()
                                ? "Срок доступа истёк."
                                : "Установка пока недоступна. Для обращения в поддержку укажите номер заказа."}
                            </span>
                          ))}
                      </div>
                    );
                  })}
              </article>
            ))}
            <button type="button" disabled={busy} onClick={logout}>
              Выйти
            </button>
          </>
        ) : (
          <form onSubmit={submit}>
            <p>
              {mode === "recover"
                ? "Получите письмо для смены пароля. Запросите и откройте ссылку в одном браузере, например в Safari на iPhone."
                : mode === "reset"
                  ? "Придумайте новый пароль. После сохранения войдите в аккаунт заново."
                  : mode === "signup"
                    ? "Укажите электронную почту и придумайте пароль. Для входа потребуется подтвердить адрес."
                    : "Войдите, чтобы проверить право на бесплатное приложение и увидеть свои заказы."}
            </p>
            <p className="account-legal-links">
              <Link href="/legal/terms">Условия сервиса</Link> ·{" "}
              <Link href="/legal/privacy">Конфиденциальность</Link>
            </p>
            <h2>
              {
                {
                  login: "Вход",
                  signup: "Регистрация",
                  recover: "Восстановление пароля",
                  reset: "Новый пароль",
                }[mode]
              }
            </h2>
            {mode !== "reset" && (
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
            )}
            {mode !== "recover" && (
              <label>
                {mode === "reset" ? "Новый пароль" : "Пароль"}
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
            )}
            {mode === "reset" && (
              <label>
                Повторите новый пароль
                <input
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={passwordConfirmation}
                  onChange={(event) =>
                    setPasswordConfirmation(event.target.value)
                  }
                  disabled={busy || disabled}
                />
              </label>
            )}
            <button type="submit" disabled={busy || disabled}>
              {
                {
                  login: "Войти",
                  signup: "Создать аккаунт",
                  recover: "Отправить письмо",
                  reset: "Сохранить новый пароль",
                }[mode]
              }
            </button>
            {mode === "login" && recoveryEnabled && (
              <button
                className="account-text-action"
                type="button"
                disabled={busy || disabled}
                onClick={() => {
                  setMode("recover");
                  setPassword("");
                  setMessage("");
                }}
              >
                Забыли пароль?
              </button>
            )}
            {(mode === "recover" || mode === "reset") && (
              <button
                className="account-text-action"
                type="button"
                disabled={busy || disabled}
                onClick={returnToLogin}
              >
                Вернуться ко входу
              </button>
            )}
            <button
              type="button"
              hidden={!signupEnabled || mode === "recover" || mode === "reset"}
              disabled={busy || disabled || !signupEnabled}
              onClick={() => {
                setMode(mode === "login" ? "signup" : "login");
                setPassword("");
                setMessage("");
              }}
            >
              {mode === "login" ? "Зарегистрироваться" : "У меня есть аккаунт"}
            </button>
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
