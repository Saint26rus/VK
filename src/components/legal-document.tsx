import Link from "next/link";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "@/lib/support";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  FileCheck2,
  Fingerprint,
  ReceiptText,
  Smartphone,
} from "lucide-react";
import {
  LEGAL_DATE,
  LEGAL_VERSION,
  legalDocuments,
  type LegalDocument,
} from "@/lib/legal-documents";
import "./legal-document.css";

const icons = {
  terms: FileCheck2,
  privacy: Fingerprint,
  refunds: ReceiptText,
  installation: Smartphone,
};

function contactText(text: string) {
  const index = text.indexOf(SUPPORT_EMAIL);
  if (index < 0) return text;
  return (
    <>
      {text.slice(0, index)}
      <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>
      {text.slice(index + SUPPORT_EMAIL.length)}
    </>
  );
}

export function LegalHub() {
  return (
    <div className="legal-shell">
      <header className="legal-hero">
        <span className="legal-hero-mark" aria-hidden="true">
          <BookOpen size={30} strokeWidth={1.6} />
        </span>
        <p className="eyebrow">ПОНЯТНО ОБ УСЛОВИЯХ</p>
        <h1 className="page-title">Доверие начинается с ясности</h1>
        <p className="page-lead">
          Как работает Tapli, что происходит с вашими данными и как подготовить
          установку на iPhone.
        </p>
      </header>

      <div className="legal-document-grid">
        {legalDocuments.map((document) => {
          const Icon = icons[document.id];
          return (
            <Link
              key={document.id}
              href={`/legal/${document.id}`}
              className="legal-document-card"
            >
              <span className="legal-card-icon" aria-hidden="true">
                <Icon size={25} strokeWidth={1.6} />
              </span>
              <h2>{document.shortTitle}</h2>
              <p>{document.description}</p>
              <span className="legal-card-action">
                Читать <ArrowRight size={17} aria-hidden="true" />
              </span>
            </Link>
          );
        })}
      </div>

      <aside className="legal-status-note">
        <strong>Сейчас — тестовый режим</strong>
        <p>
          Приём оплаты отключён. Документы — предварительная редакция от{" "}
          {LEGAL_DATE}. До начала продаж здесь появятся сведения об исполнителе.
        </p>
        <p>
          Техподдержка и запросы о данных —{" "}
          <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>.
        </p>
      </aside>
    </div>
  );
}

export default function LegalDocumentContent({
  document,
}: {
  document: LegalDocument;
}) {
  const Icon = icons[document.id];
  return (
    <div className="legal-shell">
      <Link href="/legal" className="legal-back-link">
        <ArrowLeft size={17} aria-hidden="true" /> Все документы
      </Link>
      <header className="legal-title-block">
        <span className="legal-card-icon" aria-hidden="true">
          <Icon size={26} strokeWidth={1.6} />
        </span>
        <p className="eyebrow">TAPLI · РЕДАКЦИЯ {LEGAL_VERSION}</p>
        <h1 className="page-title">{document.title}</h1>
        <p className="page-lead">{document.summary}</p>
        <p className="legal-draft-label">
          Предварительная редакция · Тестовый режим
        </p>
      </header>

      <div className="legal-reading-layout">
        <nav className="legal-contents" aria-label="Содержание документа">
          <p>На этой странице</p>
          {document.sections.map((section) => (
            <a key={section.id} href={`#${section.id}`}>
              {section.title}
            </a>
          ))}
        </nav>

        <article className="legal-article" aria-label={document.title}>
          {document.sections.map((section) => (
            <section key={section.id} id={section.id}>
              <h2>{section.title}</h2>
              {section.paragraphs?.map((paragraph) => (
                <p key={paragraph}>{contactText(paragraph)}</p>
              ))}
              {section.points && (
                <ul>
                  {section.points.map((point) => (
                    <li key={point}>{contactText(point)}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
          <p className="legal-updated">Обновлено {LEGAL_DATE}</p>
        </article>
      </div>

      <nav className="legal-related" aria-label="Другие документы">
        {legalDocuments
          .filter((item) => item.id !== document.id)
          .map((item) => (
            <Link key={item.id} href={`/legal/${item.id}`}>
              {item.shortTitle} <ArrowRight size={16} aria-hidden="true" />
            </Link>
          ))}
      </nav>
    </div>
  );
}
