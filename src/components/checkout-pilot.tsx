"use client";

import { useEffect, useState } from "react";

type Status = "not_started" | "pending_payment" | "paid" | "cancelled";

export default function CheckoutPilot() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    fetch("/api/test-checkout", { cache: "no-store" })
      .then(async (r) => (r.ok ? await r.json() : null))
      .then((data) => {
        if (active && data?.test === true) setStatus(data.status);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  if (!status) return null;
  async function run(create: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch(
        "/api/test-checkout",
        create
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: "{}",
              cache: "no-store",
            }
          : { cache: "no-store" },
      );
      if (!r.ok) throw new Error("Unavailable");
      const data = await r.json();
      if (
        data.test !== true ||
        !["not_started", "pending_payment", "paid", "cancelled"].includes(
          data.status,
        )
      )
        throw new Error("Unavailable");
      setStatus(data.status);
      if (create && data.status === "pending_payment") {
        const url = new URL(data.confirmation_url);
        if (
          url.protocol !== "https:" ||
          url.username ||
          url.password ||
          !["yoomoney.ru", "yookassa.ru"].some(
            (host) =>
              url.hostname === host || url.hostname.endsWith("." + host),
          )
        )
          throw new Error("Unavailable");
        window.location.assign(url.href);
      }
    } catch {
      setError("Не удалось выполнить тест. Попробуйте обновить статус.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="account-order" aria-label="Тест оплаты владельца">
      <strong>Тестовая оплата Tapli — 10 ₽</strong>
      <span>
        Только для владельца. Тестовые деньги, без покупки и выдачи приложений.
      </span>
      <span role="status">
        {
          {
            not_started: "Тест ещё не начат",
            pending_payment: "Ожидает оплаты",
            paid: "Тестовый заказ оплачен",
            cancelled: "Тестовый заказ отменён",
          }[status]
        }
      </span>
      {status !== "paid" && status !== "cancelled" && (
        <button type="button" disabled={busy} onClick={() => void run(true)}>
          {status === "pending_payment"
            ? "Продолжить тестовую оплату"
            : "Оплатить тестовые 10 ₽"}
        </button>
      )}
      <button type="button" disabled={busy} onClick={() => void run(false)}>
        Обновить статус
      </button>
      {error && <span role="alert">{error}</span>}
    </article>
  );
}
