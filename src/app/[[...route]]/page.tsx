import Store from "@/components/store";
import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { findApp } from "@/lib/catalog";
import { previewRobots, publicPageMetadata } from "@/lib/site-metadata";

type StorePageProps = { params: Promise<{ route?: string[] }> };

function pageDetails(route: string[] = []) {
  const path = `/${route.join("/")}`;
  if (path === "/")
    return {
      path,
      title: "Тапли · Нужные приложения — под рукой",
      description:
        "Находите приложения для iPhone в каталоге Tapli. Проверяйте доступ к установке или подготовьте собственный подписанный IPA.",
    };
  if (path === "/catalog")
    return {
      path,
      title: "Каталог приложений для iPhone",
      description:
        "Приложения для iPhone по категориям: общение, сервисы, видео, игры и другое. Описание, версия и требования к установке в одной карточке.",
    };
  if (path === "/help")
    return {
      path,
      title: "Помощь и поддержка",
      description:
        "Как подготовить установку на iPhone, загрузить свой IPA и связаться с поддержкой Tapli. Ответы на частые вопросы.",
    };
  if (path === "/checkout")
    return {
      path,
      title: "Ваш заказ",
      description: "Выбранные приложения Tapli. Приём оплаты пока отключён.",
    };
  if (route.length === 2 && route[0] === "apps") {
    const app = findApp(route[1]);
    if (app)
      return {
        path,
        title: `${app.name} для iPhone`,
        description: `${app.description} Посмотрите версию и требования к установке в Tapli.`,
      };
  }
  return null;
}

export async function generateMetadata({
  params,
}: StorePageProps): Promise<Metadata> {
  const { route } = await params;
  const details = pageDetails(route);
  if (!details) return { robots: previewRobots };
  if (details.path === "/checkout")
    return {
      title: details.title,
      description: details.description,
      robots: previewRobots,
    };
  const metadata = publicPageMetadata(
    details.path,
    details.title,
    details.description,
  );
  // The home title already contains the brand; other titles use the layout template.
  if (details.path === "/") metadata.title = { absolute: details.title };
  return metadata;
}

export default async function Page({ params }: StorePageProps) {
  const { route } = await params;
  if (route && ["orders", "guide", "trial"].includes(route[0]))
    redirect("/account");
  if (!pageDetails(route)) notFound();
  return (
    <Suspense fallback={<p role="status">Загружаем магазин…</p>}>
      <Store />
    </Suspense>
  );
}
