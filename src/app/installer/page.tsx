import type { Metadata } from "next";
import { Suspense } from "react";
import Store from "@/components/store";
import PersonalInstaller from "@/components/personal-installer";

export const metadata: Metadata = {
  title: "Установить свой IPA",
  description:
    "Подготовьте установку собственного подписанного IPA-файла на iPhone.",
};

export default function InstallerPage() {
  return (
    <Suspense>
      <Store pageContent={<PersonalInstaller />} />
    </Suspense>
  );
}
