import Store from "@/components/store";
import { Suspense } from "react";

export default function Page() {
  return (
    <Suspense fallback={<p role="status">Загружаем магазин…</p>}>
      <Store />
    </Suspense>
  );
}
