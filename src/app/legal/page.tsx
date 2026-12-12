import { Suspense } from "react";
import Store from "@/components/store";
import { LegalHub } from "@/components/legal-document";
import { publicPageMetadata } from "@/lib/site-metadata";

export const metadata = publicPageMetadata(
  "/legal",
  "Условия и документы",
  "Условия использования Tapli, сведения о конфиденциальности, оплате и установке приложений на iPhone.",
);

export default function LegalPage() {
  return (
    <Suspense>
      <Store pageContent={<LegalHub />} />
    </Suspense>
  );
}
