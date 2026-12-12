import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import LegalDocumentContent from "@/components/legal-document";
import Store from "@/components/store";
import { findLegalDocument, legalDocuments } from "@/lib/legal-documents";

type LegalPageProps = { params: Promise<{ document: string }> };

export function generateStaticParams() {
  return legalDocuments.map((document) => ({ document: document.id }));
}

export async function generateMetadata({
  params,
}: LegalPageProps): Promise<Metadata> {
  const { document: id } = await params;
  const document = findLegalDocument(id);
  return {
    title: document?.title ?? "Документ не найден",
    description: document?.description,
  };
}

export default async function LegalDocumentPage({ params }: LegalPageProps) {
  const { document: id } = await params;
  const document = findLegalDocument(id);
  if (!document) notFound();

  return (
    <Suspense>
      <Store pageContent={<LegalDocumentContent document={document} />} />
    </Suspense>
  );
}
