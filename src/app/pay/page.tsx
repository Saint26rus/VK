import { Suspense } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUpRight, Plus } from "lucide-react";
import Store from "@/components/store";
import { publicPageMetadata } from "@/lib/site-metadata";
import "./pay.css";

export const metadata = publicPageMetadata(
  "/pay",
  "Tapli Pay — в разработке",
  "Tapli Pay — проект бесконтактной оплаты с iPhone. Узнайте, что планирует команда Tapli и где появятся новости о запуске.",
);

const questions = [
  {
    question: "Можно ли уже платить через Tapli Pay?",
    answer:
      "Пока нет. Установка Tapli Pay, привязка карты и оплата покупок ещё недоступны.",
  },
  {
    question: "Какие карты и модели iPhone подойдут?",
    answer:
      "Список банков, карт и совместимых устройств пока не подтверждён. Здесь же опубликуем требования к версии iOS.",
  },
  {
    question: "Когда выйдет Tapli Pay?",
    answer:
      "Дату запуска пока не объявляли. Когда появится возможность попробовать сервис, на этой странице будет инструкция по подключению.",
  },
  {
    question: "Нужно ли заранее вводить данные карты?",
    answer:
      "Нет. Для знакомства с проектом не нужны ни регистрация, ни реквизиты карты. Никому не передавайте PIN-код, код с обратной стороны карты или коды из СМС.",
  },
];

function PayOverview() {
  return (
    <div className="pay-page">
      <section
        className="pay-intro"
        data-cinema-chapter="pay"
        aria-labelledby="pay-title"
      >
        <div className="pay-stage" aria-hidden="true">
          <div className="pay-orbits">
            <i />
            <i />
            <i />
          </div>
          <div className="pay-emblem">
            <div className="pay-glass" />
          </div>
          <div className="pay-reflection" />
        </div>
        <div className="pay-copy">
          <p className="pay-status">В разработке</p>
          <h1 id="pay-title">
            Tapli <span>Pay</span>
          </h1>
          <p className="pay-lead">Бесконтактная оплата с iPhone</p>
          <p className="pay-intent">
            Мы разрабатываем аналог Apple Pay. Хотим, чтобы на кассе было
            достаточно поднести iPhone к терминалу.
          </p>
          <a className="pay-action" href="#pay-questions">
            Что уже известно <ArrowDown size={18} aria-hidden="true" />
          </a>
        </div>
      </section>
      <section
        className="pay-questions"
        id="pay-questions"
        aria-labelledby="pay-faq-title"
      >
        <h2 id="pay-faq-title">О проекте</h2>
        <div>
          {questions.map(({ question, answer }) => (
            <details key={question}>
              <summary>
                {question}
                <Plus size={20} aria-hidden="true" />
              </summary>
              <p>{answer}</p>
            </details>
          ))}
          <p className="pay-note">
            Tapli Pay — самостоятельный проект Tapli. Apple и Apple Pay
            упомянуты только для сравнения.
          </p>
          <Link className="pay-catalog" href="/catalog">
            В каталог приложений <ArrowUpRight size={18} aria-hidden="true" />
          </Link>
        </div>
      </section>
    </div>
  );
}

export default function PayPage() {
  return (
    <Suspense fallback={<p role="status">Загружаем Tapli Pay…</p>}>
      <Store pageContent={<PayOverview />} />
    </Suspense>
  );
}
