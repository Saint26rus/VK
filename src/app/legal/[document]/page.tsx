import Link from "next/link";
import { notFound } from "next/navigation";
import { legalDocuments } from "@/lib/legal-drafts";

export default async function LegalPage({
  params,
}: {
  params: Promise<{ document: string }>;
}) {
  const { document } = await params;
  const entry = legalDocuments.find((item) => item.slug === document);
  if (!entry) notFound();

  return (
    <main className="main-container">
      <Link href="/catalog" className="button button-secondary">
        В каталог
      </Link>
      <article className="panel" style={{ marginTop: 24, padding: 24 }}>
        <p className="eyebrow">ПРОЕКТ · НЕ ВСТУПИЛ В СИЛУ</p>
        <h1 className="page-title">{entry.title}</h1>
        {entry.sections.map(([title, description]) => (
          <section key={title} style={{ marginTop: 24 }}>
            <h2>{title}</h2>
            <p style={{ marginTop: 8 }}>{description}</p>
          </section>
        ))}
      </article>
      <nav aria-label="Документы Tapli" style={{ marginTop: 24 }}>
        {legalDocuments.map((item) => (
          <Link
            key={item.slug}
            href={`/legal/${item.slug}`}
            className="button button-secondary"
          >
            {item.title}
          </Link>
        ))}
      </nav>
    </main>
  );
}
