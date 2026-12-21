"use client";

import Link from "next/link";
import {
  ArrowUpRight,
  CheckCircle2,
  CreditCard,
  RefreshCw,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { money } from "@/lib/catalog";
import { LEGAL_VERSION } from "@/lib/legal-version";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "@/lib/support";
import "./yookassa-checkout.css";

const endpoint = "/api/checkout";
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const attemptStorage = "tapli.checkout.attempt.v1";
const retryWindow = 23 * 60 * 60 * 1000;
const orderStatuses = [
  "pending_payment",
  "paid",
  "cancelled",
  "refunded",
  "partially_refunded",
];

type Attempt = {
  basket: string;
  key: string;
  started: number;
  orderId?: string;
};

// Persist only the retry identity. The browser never stores payment links,
// card details, credentials, or a claim that the payment succeeded.
function previousAttempt(): Attempt | null {
  try {
    const saved = JSON.parse(localStorage.getItem(attemptStorage) || "null");
    if (
      typeof saved?.basket === "string" &&
      uuid.test(saved.key) &&
      Number.isSafeInteger(saved.started)
    )
      return saved;
  } catch {
    // The customer may have turned off browser storage.
  }
  return null;
}

function remember(attempt: Attempt) {
  try {
    localStorage.setItem(attemptStorage, JSON.stringify(attempt));
  } catch {
    // The in-memory key still protects same-page retries.
  }
}

function checkoutUrl(value: unknown) {
  if (typeof value !== "string" || !value.startsWith("https://yoomoney.ru/"))
    return null;
  try {
    const url = new URL(value);
    return url.origin === "https://yoomoney.ru" &&
      !url.username &&
      !url.password &&
      !url.hash
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function readCheckout(query: string, signal: AbortSignal) {
  return fetch(endpoint + query, {
    cache: "no-store",
    redirect: "error",
    signal,
  });
}

export function useYooKassaAvailability(active: boolean) {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    setEnabled(false);
    if (!active) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    readCheckout("", controller.signal)
      .then(async (response) => {
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted)
          setEnabled(
            data?.enabled === true &&
              data.provider === "yookassa" &&
              data.providerConfigured === true &&
              data.pipelineConnected === true,
          );
      })
      .catch(() => {})
      .finally(() => clearTimeout(timer));
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [active]);
  return active && enabled;
}

function SignIn() {
  return (
    <Link
      className="button button-primary full-width"
      href="/account?returnTo=%2Fcheckout"
    >
      Войти в аккаунт <ArrowUpRight size={16} aria-hidden="true" />
    </Link>
  );
}

type CheckoutProps = {
  appIds: string[];
  total: number;
  enabled: boolean;
  onBusy: (busy: boolean) => void;
};

export function YooKassaCheckout({
  appIds,
  total,
  enabled,
  onBusy,
}: CheckoutProps) {
  const [accepted, setAccepted] = useState(false);
  const [state, setState] = useState<
    "idle" | "busy" | "login" | "unavailable" | "retry"
  >("idle");
  const attempt = useRef<Attempt | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      active.current?.abort();
      onBusy(false);
    },
    [onBusy],
  );
  const busy = state === "busy";
  async function pay() {
    if (
      !enabled ||
      !accepted ||
      active.current ||
      state === "login" ||
      state === "unavailable"
    )
      return;
    const request = new AbortController();
    active.current = request;
    onBusy(true);
    setState("busy");
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      request.abort();
    }, 30000);
    try {
      const totalMinor = Math.round(total * 100);
      const sorted = [...appIds].sort();
      const basket = JSON.stringify([LEGAL_VERSION, sorted, totalMinor]);
      const old = attempt.current ?? previousAttempt();
      const now = Date.now();
      const command =
        old &&
        old.basket === basket &&
        now >= old.started &&
        now - old.started < retryWindow
          ? old
          : { basket, started: now, key: crypto.randomUUID() };
      attempt.current = command;
      remember(command);
      const response = await fetch(endpoint, {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        signal: request.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appIds: sorted,
          totalMinor,
          idempotencyKey: command.key,
          termsVersion: LEGAL_VERSION,
        }),
      });
      if (response.status === 401) return setState("login");
      if (response.status === 409) return setState("unavailable");
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (request.signal.aborted) throw new Error();
      if (
        typeof result?.orderId !== "string" ||
        !uuid.test(result.orderId) ||
        !orderStatuses.includes(result.status)
      )
        throw new Error();
      const url =
        result.status === "pending_payment" && result.confirmationUrl != null
          ? checkoutUrl(result.confirmationUrl)
          : null;
      if (
        result.status === "pending_payment" &&
        result.confirmationUrl != null &&
        !url
      )
        throw new Error();
      remember({ ...command, orderId: result.orderId });
      // Even if POST reports a terminal result, obtain it again from the account-bound GET.
      window.location.assign(url ?? "/checkout?order=" + result.orderId);
    } catch {
      if (!request.signal.aborted || timedOut) setState("retry");
    } finally {
      clearTimeout(timer);
      active.current = null;
      onBusy(false);
    }
  }

  return (
    <div className="yoo-checkout">
      <div className="yoo-method">
        <div>
          <CreditCard size={19} aria-hidden="true" />
          <strong>ЮKassa</strong>
        </div>
        {enabled ? (
          <p>
            Оплата пройдёт на странице ЮKassa. После оплаты исполнитель оформит
            чек вручную в приложении «Мой налог».
          </p>
        ) : (
          <>
            <strong>Оплата пока отключена</strong>
            <p>
              Деньги не списываются. Выбранные приложения остаются в корзине.
            </p>
          </>
        )}
      </div>
      {!enabled ? (
        <button className="button button-primary full-width" disabled>
          Скоро откроем покупки
        </button>
      ) : (
        <>
          {state === "login" ? (
            <>
              <p role="status">
                Для оплаты войдите в аккаунт с подтверждённой почтой.
              </p>
              <SignIn />
            </>
          ) : (
            <>
              <div className="yoo-consent">
                <input
                  id="purchase-consent"
                  type="checkbox"
                  checked={accepted}
                  disabled={busy}
                  onChange={(e) => setAccepted(e.currentTarget.checked)}
                />
                <label htmlFor="purchase-consent">
                  Принимаю <Link href="/legal/terms">условия сервиса</Link> и{" "}
                  <Link href="/legal/refunds">правила оплаты и возврата</Link>.
                </label>
              </div>
              {state === "retry" && (
                <p role="alert">
                  Не удалось открыть оплату. Проверьте заказ в{" "}
                  <Link href="/account">кабинете</Link>. Если оплаты нет,
                  повторите попытку.
                </p>
              )}
              {state === "unavailable" && (
                <p role="alert">
                  Заказ недоступен. Проверьте цены и доступность приложений в{" "}
                  <Link href="/catalog">каталоге</Link>.
                </p>
              )}
              <button
                type="button"
                className="button button-primary full-width"
                onClick={pay}
                disabled={!accepted || busy || state === "unavailable"}
              >
                {busy ? "Открываем ЮKassa…" : "Оплатить " + money(total)}{" "}
                <ArrowUpRight size={17} aria-hidden="true" />
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}

const statusText = {
  checking: "Проверяем оплату…",
  paid: "Оплата подтверждена",
  attention: "Оплата прошла, нужна помощь с установкой",
  refunded: "Деньги возвращены",
  partially_refunded: "Часть суммы возвращена",
  cancelled: "Платёж отменён",
  pending_payment: "Ждём подтверждения оплаты",
  login: "Войдите для проверки заказа",
  error: "Не удалось проверить оплату",
  invalid: "Заказ не найден",
};

export function YooKassaReturn({
  orderId,
  clearCart,
}: {
  orderId: string;
  clearCart: (ids: string[]) => void;
}) {
  type Status = keyof typeof statusText;
  const [status, setStatus] = useState<Status>("checking");
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!uuid.test(orderId)) {
      setStatus("invalid");
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    let stopped = false;
    async function check() {
      const response = await readCheckout(
        "?order=" + orderId,
        controller.signal,
      );
      if (stopped) return;
      if (response.status === 401) return setStatus("login");
      if (response.status === 404 || response.status === 403)
        return setStatus("invalid");
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (stopped) return;
      if (result?.orderId !== orderId || !orderStatuses.includes(result.status))
        throw new Error();
      setStatus(
        result.status === "paid" && result.requiresAttention === true
          ? "attention"
          : result.status,
      );
      const previous = previousAttempt();
      if (
        previous?.orderId === orderId &&
        result.status !== "pending_payment"
      ) {
        try {
          localStorage.removeItem(attemptStorage);
          if (result.status === "paid") {
            const [, ids] = JSON.parse(previous.basket);
            if (Array.isArray(ids)) clearCart(ids);
          }
        } catch {
          /* Local cart storage never decides the order status. */
        }
      }
    }
    check()
      .catch(() => {
        if (!stopped) setStatus("error");
      })
      .finally(() => clearTimeout(timer));
    return () => {
      stopped = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [orderId, round, clearCart]);
  return (
    <section className="yoo-return panel">
      <div className="yoo-provider">
        {status === "paid" ? (
          <CheckCircle2 size={20} aria-hidden="true" />
        ) : (
          <CreditCard size={20} aria-hidden="true" />
        )}{" "}
        ЮKassa
      </div>
      <h1 className="page-title" aria-live="polite">
        {statusText[status]}
      </h1>
      {(orderStatuses.includes(status) || status === "attention") && (
        <p className="yoo-reference">Заказ № {orderId}</p>
      )}
      {status === "paid" && (
        <p>
          Откройте личный кабинет, чтобы посмотреть заказ и доступ к установке.
        </p>
      )}
      {status === "attention" && (
        <p>
          Установка пока недоступна. Отправьте номер заказа в поддержку по
          адресу <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>. Повторно платить
          не нужно.
        </p>
      )}
      {(status === "refunded" || status === "partially_refunded") && (
        <p>
          ЮKassa подтвердила возврат. Срок зачисления зависит от вашего банка.
        </p>
      )}
      {status === "cancelled" && (
        <Link className="button button-primary" href="/checkout">
          Вернуться в корзину
        </Link>
      )}
      {status === "login" && <SignIn />}
      {(status === "pending_payment" || status === "error") && (
        <>
          <p>
            Если платёж уже отправлен, не оплачивайте заказ повторно. Проверьте
            статус через несколько минут.
          </p>
          <button
            className="button button-primary"
            onClick={() => {
              setStatus("checking");
              setRound(round + 1);
            }}
          >
            <RefreshCw size={17} aria-hidden="true" /> Проверить статус
          </button>
        </>
      )}
      {status !== "login" && (
        <Link className="yoo-account" href="/account">
          Перейти в личный кабинет <ArrowUpRight size={17} aria-hidden="true" />
        </Link>
      )}
    </section>
  );
}
