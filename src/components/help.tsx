"use client";

import { useState } from "react";
import Link from "next/link";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "@/lib/support";
import {
  ArrowRight,
  CheckCheck,
  ChevronDown,
  LifeBuoy,
  Search,
  UploadCloud,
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
    icon: UploadCloud,
    title: "Подготовьте установку",
    text: "Откройте страницу доступного приложения и нажмите «Подготовить установку». Для собственного IPA используйте раздел «Установщик».",
  },
  {
    number: "03",
    icon: CheckCheck,
    title: "Передайте установку iPhone",
    text: "Нажмите «Установить» в Safari на iPhone и подтвердите запрос устройства. Затем проверьте приложение на домашнем экране.",
  },
];

const questions = [
  {
    question: "Как работает магазин?",
    answer:
      "Выберите приложение в каталоге и откройте его страницу. Если вашему аккаунту открыт доступ к сборке, подготовьте установку и нажмите «Установить». В тестовом режиме оплата отключена; доступ к сборкам определяется отдельно для каждого аккаунта.",
  },
  {
    question: "Что входит в стоимость?",
    answer:
      "В каталоге указана цена разовой услуги установки и помощи. Подписки и покупки внутри приложений оплачиваются отдельно. Сейчас приём платежей закрыт: перед покупкой здесь появятся полный состав услуги и срок доступа. Выбранные приложения сохраняются в корзине.",
  },
  {
    question: "Подойдёт ли приложение моему iPhone?",
    answer:
      "В карточке указана минимальная версия iOS из файла приложения. Для установки также нужна действующая подпись, подходящая вашему устройству. Открывайте страницу установки в Safari на iPhone. Минимальная версия iOS сама по себе не гарантирует успешную установку.",
  },
  {
    question: "Как вернуться к своему заказу?",
    answer:
      "Откройте раздел «Мои приложения» и войдите в свой аккаунт. Личный кабинет показывает ваши серверные записи и доступные действия. Корзина хранится в браузере: после очистки данных сайта её состав может не сохраниться.",
  },
  {
    question: "Как установить собственный IPA?",
    answer:
      "Откройте «Установщик», войдите в аккаунт и выберите IPA. После согласия на временную загрузку нажмите «Подготовить установку». Когда появится «Установить», откройте её в Safari на iPhone. Нужен уже подписанный файл; установщик не создаёт подпись. Размер и срок хранения показаны перед загрузкой.",
  },
  {
    question: "Почему iPhone пишет «уже установлено»?",
    answer:
      "iOS распознала приложение с таким идентификатором на устройстве. Проверьте уже установленное приложение. Если хотите заменить сборку, сначала сохраните нужные данные: удаление приложения может их стереть.",
  },
  {
    question: "Что делать, если ссылка истекла?",
    answer:
      "Вернитесь на страницу приложения и снова нажмите «Подготовить установку». При действующем доступе появится новая кнопка «Установить». Для собственного IPA в установщике можно обновить ссылку, пока файл хранится на сервере; если срок хранения закончился, загрузите файл заново.",
  },
  {
    question: "Насколько защищены файлы?",
    answer:
      "Доступ к установке проверяется на сервере, ссылки действуют ограниченное время. Не пересылайте их другим людям. Неперсональная подпись не привязывает IPA к одному iPhone: сервис не может запретить копирование уже полученного файла.",
  },
  {
    question: "Что делать, если возникла проблема?",
    answer:
      "Проверьте статус заказа в личном кабинете. Если вопрос остался, напишите в техподдержку по адресу ниже. Укажите номер заказа, если он уже есть.",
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

      <p className="help-documents-link">
        <Link href="/legal">
          Условия сервиса, конфиденциальность и правила установки{" "}
          <ArrowRight size={16} />
        </Link>
      </p>
      <aside className="help-callout">
        <LifeBuoy size={30} strokeWidth={1.6} aria-hidden="true" />
        <div>
          <h2>Техподдержка Tapli</h2>
          <p>
            Укажите приложение, модель iPhone, версию iOS и текст ошибки. Не
            присылайте пароли, коды подтверждения и ссылки на установку.
          </p>
        </div>
        <a className="button button-primary" href={SUPPORT_MAILTO}>
          {SUPPORT_EMAIL} <ArrowRight size={17} aria-hidden="true" />
        </a>
        <Link className="text-link" href="/account">
          Мои приложения
        </Link>
      </aside>
    </>
  );
}
