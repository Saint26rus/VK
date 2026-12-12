import Store from "@/components/store";
import { Suspense } from "react";
import { redirect } from "next/navigation";

export default async function Page({
  params,
}: {
  params: Promise<{ route?: string[] }>;
}) {
  const { route } = await params;
  if (route && ["orders", "guide", "trial"].includes(route[0]))
    redirect("/account");
  return (
    <Suspense fallback={<p role="status">Загружаем магазин…</p>}>
      <Store />
    </Suspense>
  );
}
