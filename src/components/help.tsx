"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCheck,
  ChevronDown,
  LifeBuoy,
  Search,
  ShoppingBag,
} from "lucide-react";

const steps = [
  {
    number: "01",
    icon: Search,
    title: "Найдите нужное",
    text: "Откройте каталог, выберите приложение и ознакомьтесь с его описанием и условиями установки.",
  },
  {
    number: "02",
    icon: ShoppingBag,
    title: "Соберите заказ",
    text: "Добавьте одно или несколько приложений. Проверьте состав и итоговую стоимость перед оформлением.",
  },
  {
    number: "03",
    icon: CheckCheck,
    title: "Двигайтесь по шагам",
    text: "Инструкция и ваш прогресс будут доступны в разделе «Мои приложения». В демоверсии можно проверить этот путь без оплаты.",
  },
];

const questions = [
  {
    question: "Как работает магазин?",
    answer:
      "Вы выбираете приложение и оформляете заказ на услугу самостоятельной установки по инструкции. Сейчас магазин работает в демонстрационном режиме: можно изучить каталог и создать демозаказ. Реальная оплата и установка ещё не подключены.",
  },
  {
    question: "Что входит в стоимость?",
    answer:
      "В будущей продаже стоимость будет относиться к указанной в карточке услуге установки: предусмотренному способу установки, инструкции и условиям помощи. Сейчас цены служат примером. Итоговый состав услуги, её стоимость и срок доступа будут определены до начала продаж.",
  },
  {
    question: "Подойдёт ли приложение моему iPhone?",
    answer:
      "Совместимость зависит от конкретного приложения и способа его установки. До начала продаж в каждой карточке появятся проверенные требования к устройству и версии iOS. Текущий демонстрационный каталог не подтверждает совместимость или доступность приложений.",
  },
  {
    question: "Как вернуться к своему заказу?",
    answer:
      "Откройте раздел «Мои приложения». Демозаказы и прогресс сохраняются в этом браузере на этом устройстве. После очистки данных браузера, в приватном режиме или на другом устройстве они могут быть недоступны. Личный кабинет для настоящих покупок будет подключён перед запуском продаж.",
  },
  {
    question: "Что делать, если возникла проблема?",
    answer:
      "Если вы проверяете демоверсию, вернитесь к своему заказу и попробуйте продолжить с сохранённого шага. Действующая служба поддержки пока не подключена. Перед началом продаж здесь появится контакт для обращения с номером заказа.",
  },
];

export default function HelpContent() {
  const [opened, setOpened] = useState<number | null>(0);

  return (
    <>
      <header className="section-head">
        <div>
          <p className="eyebrow">ВСЁ ПОНЯТНО</p>
          <h1 className="page-title">Поможем разобраться</h1>
          <p className="page-lead">
            От выбора приложения до последнего шага инструкции.
          </p>
        </div>
      </header>

      <section aria-label="Как работает магазин" className="help-grid">
        {steps.map(({ number, icon: Icon, title, text }) => (
          <article className="help-step" key={number}>
            <span className="eyebrow">{number}</span>
            <Icon size={28} strokeWidth={1.7} aria-hidden="true" />
            <h2>{title}</h2>
            <p>{text}</p>
          </article>
        ))}
      </section>

      <section aria-labelledby="faq-title" className="faq-list">
        <div className="section-head">
          <h2 id="faq-title">Частые вопросы</h2>
        </div>
        {questions.map(({ question, answer }, index) => {
          const isOpen = opened === index;
          return (
            <article className="faq-item" key={question}>
              <h3>
                <button
                  type="button"
                  id={`faq-question-${index}`}
                  aria-expanded={isOpen}
                  aria-controls={`faq-answer-${index}`}
                  onClick={() => setOpened(isOpen ? null : index)}
                >
                  <span>{question}</span>
                  <ChevronDown
                    size={20}
                    aria-hidden="true"
                    style={{ transform: isOpen ? "rotate(180deg)" : undefined }}
                  />
                </button>
              </h3>
              <div
                id={`faq-answer-${index}`}
                role="region"
                aria-labelledby={`faq-question-${index}`}
                hidden={!isOpen}
              >
                <p>{answer}</p>
              </div>
            </article>
          );
        })}
      </section>

      <aside className="help-callout">
        <LifeBuoy size={30} strokeWidth={1.6} aria-hidden="true" />
        <div>
          <h2>Продолжим с того же места</h2>
          <p>
            Откройте сохранённый демозаказ или найдите приложение в каталоге.
          </p>
        </div>
        <Link className="button button-primary" href="/orders">
          Мои приложения <ArrowRight size={17} aria-hidden="true" />
        </Link>
        <Link className="text-link" href="/catalog">
          В каталог
        </Link>
      </aside>
    </>
  );
}
