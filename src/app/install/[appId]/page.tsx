import type { Metadata } from "next";
import { notFound } from "next/navigation";
import InstallLanding from "@/components/install-landing";
import { apps } from "@/lib/catalog";
import builds from "@/server/catalog-builds.json";
import "../../install-page.css";

type InstallPageProps = { params: Promise<{ appId: string }> };

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: InstallPageProps): Promise<Metadata> {
  const { appId } = await params;
  const app = apps.find((item) => item.id === appId);
  return {
    title: app ? `Установка ${app.name}` : "Приложение не найдено",
    robots: { index: false, follow: false },
  };
}

export default async function InstallPage({ params }: InstallPageProps) {
  const { appId } = await params;
  const app = apps.find((item) => item.id === appId);
  if (!app) notFound();
  const build = builds.find((item) => item.appId === app.id);
  const expectedBuild =
    build?.manifestStatus === "metadata-read" &&
    typeof build.bundleIdentifier === "string" &&
    typeof build.bundleVersion === "string"
      ? {
          bundleIdentifier: build.bundleIdentifier,
          bundleVersion: build.bundleVersion,
        }
      : null;

  return <InstallLanding app={app} expectedBuild={expectedBuild} />;
}
