export type Category = "Все" | "Финансы" | "Общение" | "Сервисы" | "Музыка";
export type AppId =
  "sber" | "alfa" | "tbank" | "telegram" | "vk" | "avito" | "music" | "notes";
export interface CatalogApp {
  id: AppId;
  name: string;
  category: Exclude<Category, "Все">;
  tagline: string;
  description: string;
  color: string;
  price: number;
  featured?: boolean;
}
// Illustrative catalog only. Availability, prices and installation methods are unverified.
export const apps: CatalogApp[] = [
  {
    id: "sber",
    name: "СберБанк",
    category: "Финансы",
    tagline: "Финансы всегда под рукой",
    description:
      "Платежи, переводы и управление повседневными финансами в привычном приложении.",
    color: "#21b64b",
    price: 299,
    featured: true,
  },
  {
    id: "alfa",
    name: "Альфа-Банк",
    category: "Финансы",
    tagline: "Для ваших ежедневных задач",
    description: "Банковские продукты и управление счетами в одном приложении.",
    color: "#ef3935",
    price: 299,
    featured: true,
  },
  {
    id: "tbank",
    name: "Т-Банк",
    category: "Финансы",
    tagline: "Банк в вашем iPhone",
    description: "Управляйте счетами и находите нужные финансовые сервисы.",
    color: "#ffd43b",
    price: 299,
    featured: true,
  },
  {
    id: "telegram",
    name: "Telegram",
    category: "Общение",
    tagline: "Ближе к тем, кто важен",
    description:
      "Сообщения, звонки, каналы и сообщества для общения каждый день.",
    color: "#2aabee",
    price: 199,
  },
  {
    id: "vk",
    name: "ВКонтакте",
    category: "Общение",
    tagline: "Друзья, сообщества и видео",
    description: "Общение с друзьями, интересные сообщества и любимый контент.",
    color: "#087cff",
    price: 199,
  },
  {
    id: "avito",
    name: "Авито",
    category: "Сервисы",
    tagline: "Находки рядом с вами",
    description: "Поиск товаров, услуг и предложений для повседневных задач.",
    color: "#8d5cff",
    price: 199,
  },
  {
    id: "music",
    name: "Ритм",
    category: "Музыка",
    tagline: "Музыка для вашего дня",
    description:
      "Вымышленное приложение для демонстрации музыкальной категории магазина.",
    color: "#ac66f3",
    price: 199,
  },
  {
    id: "notes",
    name: "Заметки+",
    category: "Сервисы",
    tagline: "Порядок в мыслях и планах",
    description: "Вымышленное приложение для демонстрации карточки сервиса.",
    color: "#fc9e3b",
    price: 149,
  },
];
export const categories: Category[] = [
  "Все",
  "Финансы",
  "Общение",
  "Сервисы",
  "Музыка",
];
export const money = (value: number) =>
  new Intl.NumberFormat("ru-RU").format(value) + " ₽";
export const findApp = (id: string) => apps.find((app) => app.id === id);
