import type { Metadata } from "next";
import { Suspense } from "react";
import Store from "@/components/store";
import { LegalHub } from "@/components/legal-document";

export const metadata: Metadata = {
  title: "Условия и документы",
  description:
    "Условия использования Tapli, сведения о конфиденциальности, оплате и установке приложений на iPhone.",
};

export default function LegalPage() {
  return (
    <Suspense>
      <Store pageContent={<LegalHub />} />
    </Suspense>
  );
}
