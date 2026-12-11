import { expect, test } from "@playwright/test";

const documents = [
  { id: "terms", title: "Условия использования", card: "Условия сервиса" },
  { id: "privacy", title: "Конфиденциальность", card: "Ваши данные" },
  { id: "refunds", title: "Оплата и возвраты", card: "Оплата и возвраты" },
  { id: "installation", title: "Правила установки", card: "Как установить" },
];

test("the document hub links to four complete preliminary service documents", async ({
  page,
}) => {
  await page.goto("/legal");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Доверие начинается с ясности",
  );
  await expect(page.locator(".legal-document-card")).toHaveCount(4);
  for (const doc of documents) {
    const card = page.locator(".legal-document-card").filter({
      has: page.getByRole("heading", { name: doc.card, exact: true }),
    });
    await expect(card).toHaveAttribute("href", `/legal/${doc.id}`);
    await card.click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(doc.title);
    await expect(page.locator(".legal-draft-label")).toContainText(
      "Предварительная редакция",
    );
    await expect(
      page.getByRole("article", { name: doc.title }),
    ).not.toBeEmpty();
    await expect(
      page
        .getByRole("navigation", { name: "Содержание документа" })
        .getByRole("link")
        .first(),
    ).toHaveAttribute("href", /^#/);
    await expect(page.locator(".legal-related").getByRole("link")).toHaveCount(
      3,
    );
    await page
      .getByRole("link", { name: "Все документы", exact: true })
      .click();
    await expect(page).toHaveURL(/\/legal$/);
  }
});

test("footer documents remain reachable from the store and disclose the test phase", async ({
  page,
}) => {
  await page.goto("/catalog");
  const footer = page.getByRole("navigation", { name: "Документы сервиса" });
  for (const doc of documents) {
    await expect(footer.locator(`a[href="/legal/${doc.id}"]`)).toHaveCount(1);
  }
  await footer
    .getByRole("link", { name: "Условия использования", exact: true })
    .click();
  await expect(
    page.getByRole("article", { name: "Условия использования" }),
  ).toContainText(
    "Полные сведения об исполнителе и контакт поддержки пока не опубликованы",
  );
  await expect(
    page.getByRole("article", { name: "Условия использования" }),
  ).toContainText("Сейчас цены в каталоге являются предварительными");
  await page.goto("/legal/privacy");
  await expect(
    page.getByRole("article", { name: "Конфиденциальность" }),
  ).toContainText("Frankfurt");
  await expect(
    page.getByRole("article", { name: "Конфиденциальность" }),
  ).toContainText(
    "Окончание действия ссылки и физическое удаление серверной копии — разные события",
  );
});

test("unknown legal documents return a real 404", async ({ page }) => {
  const response = await page.goto("/legal/does-not-exist");
  expect(response?.status()).toBe(404);
  await expect(page.locator(".legal-article")).toHaveCount(0);
});

test("legal reading pages do not overflow a mobile viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const doc of documents) {
    await page.goto(`/legal/${doc.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(doc.title);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
});
