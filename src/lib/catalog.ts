export type Category =
  | "Все"
  | "Общение"
  | "Видео"
  | "Игры"
  | "ИИ"
  | "Покупки"
  | "Сервисы"
  | "Финансы"
  | "Музыка";
export type AppId =
  | "sber"
  | "alfa"
  | "tbank"
  | "telegram"
  | "vk"
  | "avito"
  | "music"
  | "notes"
  | "snapchat"
  | "rutube"
  | "roblox"
  | "premier-zoo"
  | "premier"
  | "ps-remote-play"
  | "ps-app"
  | "okko"
  | "mx-player"
  | "kimi"
  | "instagram"
  | "hoff"
  | "happ-plus"
  | "happ"
  | "grok"
  | "fixprice"
  | "firefox"
  | "fasten"
  | "facebook"
  | "epic-games"
  | "dropbox"
  | "discord"
  | "deepseek"
  | "claude"
  | "capcut"
  | "auto-ru"
  | "aliexpress"
  | "2gis";
export interface CatalogApp {
  id: AppId;
  name: string;
  category: Exclude<Category, "Все">;
  tagline: string;
  description: string;
  color: string;
  price: number;
  featured?: boolean;
  mark?: string;
  version?: string;
  minimumIos?: string | null;
  sizeBytes?: number;
  installationStatus?: "preparing";
}
// Launch prices cover the installation/help service, not subscriptions or premium features.
// 17 version/iOS labels were checked against Info.plist; 11 still come from filenames. Installation verification is separate.
export const apps: CatalogApp[] = [
  {
    id: "snapchat",
    name: "Snapchat",
    category: "Общение",
    tagline: "Истории и общение с друзьями",
    description: "Фото, короткие истории и сообщения для общения с друзьями.",
    color: "#ffdf00",
    price: 199,
    mark: "SC",
    version: "14.35.0",
    minimumIos: "15.0",
    sizeBytes: 366041565,
    installationStatus: "preparing",
  },
  {
    id: "rutube",
    name: "RUTUBE",
    category: "Видео",
    tagline: "Видео, каналы и прямые эфиры",
    description: "Поиск видеороликов, просмотр каналов и прямых трансляций.",
    color: "#182544",
    price: 199,
    mark: "Ru",
    version: "46.6",
    minimumIos: "14.0",
    sizeBytes: 54748763,
    installationStatus: "preparing",
  },
  {
    id: "roblox",
    name: "Roblox",
    category: "Игры",
    tagline: "Миры, игры и общение",
    description: "Игровые миры и совместные приключения с другими участниками.",
    color: "#343a49",
    price: 249,
    mark: "R",
    version: "2.749.1425",
    minimumIos: "14.0",
    sizeBytes: 181955391,
    installationStatus: "preparing",
    featured: true,
  },
  {
    id: "premier-zoo",
    name: "PREMIER · ZooDelivery",
    category: "Видео",
    tagline: "Вариант с названием ZooDelivery",
    description:
      "Отдельная сборка из коллекции владельца. Возможности и совместимость уточняются перед установкой.",
    color: "#a16514",
    price: 249,
    mark: "PZ",
    version: "1.1.0",
    minimumIos: "16.0",
    sizeBytes: 116656550,
    installationStatus: "preparing",
  },
  {
    id: "premier",
    name: "PREMIER",
    category: "Видео",
    tagline: "Фильмы и сериалы в одном месте",
    description:
      "Просмотр каталога фильмов, сериалов и программ видеосервиса. Подписка сервиса приобретается отдельно.",
    color: "#9d6418",
    price: 249,
    mark: "Pr",
    version: "2.34.0",
    minimumIos: "11.0",
    sizeBytes: 76859211,
    installationStatus: "preparing",
  },
  {
    id: "ps-remote-play",
    name: "PlayStation Remote Play",
    category: "Игры",
    tagline: "Подключение к своей консоли",
    description:
      "Удалённое воспроизведение игр с совместимой консоли PlayStation на iPhone. Требуются консоль и подходящее подключение.",
    color: "#1763bd",
    price: 249,
    mark: "PS",
    version: "9.5.1",
    minimumIos: "16.0",
    sizeBytes: 14290323,
    installationStatus: "preparing",
  },
  {
    id: "ps-app",
    name: "PlayStation App",
    category: "Игры",
    tagline: "Ваш профиль и друзья PlayStation",
    description:
      "Профиль, друзья, сообщения и возможности экосистемы PlayStation.",
    color: "#16489d",
    price: 249,
    mark: "PS",
    version: "26.11.2",
    minimumIos: "15.1",
    sizeBytes: 89580670,
    installationStatus: "preparing",
  },
  {
    id: "okko",
    name: "Okko",
    category: "Видео",
    tagline: "Кино и сериалы для вашего вечера",
    description:
      "Каталог фильмов, сериалов и другого видеоконтента. Подписка и отдельные покупки контента не включены.",
    color: "#6a40c9",
    price: 249,
    mark: "OK",
    version: "14.4.0",
    minimumIos: "16.0",
    sizeBytes: 325354431,
    installationStatus: "preparing",
  },
  {
    id: "mx-player",
    name: "MX Player",
    category: "Видео",
    tagline: "Плеер для вашего видео",
    description: "Видеоплеер для воспроизведения поддерживаемых медиафайлов.",
    color: "#1366bd",
    price: 199,
    mark: "MX",
    version: "2.1.7",
    minimumIos: "15.0",
    sizeBytes: 147398628,
    installationStatus: "preparing",
  },
  {
    id: "kimi",
    name: "Kimi",
    category: "ИИ",
    tagline: "Помощник для идей и вопросов",
    description:
      "ИИ-помощник для работы с текстом, поиска идей и повседневных вопросов. Доступные функции зависят от аккаунта сервиса.",
    color: "#255cc1",
    price: 249,
    mark: "Ki",
    version: "3.2.2",
    minimumIos: "15.0",
    sizeBytes: 169457385,
    installationStatus: "preparing",
  },
  {
    id: "instagram",
    name: "Instagram",
    category: "Общение",
    tagline: "Фото, истории и близкие люди",
    description:
      "Публикации, короткие видео, истории и сообщения в социальной сети.",
    color: "#bd397b",
    price: 199,
    mark: "IG",
    version: "457.1.0",
    minimumIos: "16.3",
    sizeBytes: 598901631,
    installationStatus: "preparing",
    featured: true,
  },
  {
    id: "hoff",
    name: "Hoff",
    category: "Покупки",
    tagline: "Идеи для дома и интерьера",
    description:
      "Поиск мебели, товаров для дома и идей обустройства интерьера.",
    color: "#b8242c",
    price: 149,
    mark: "H",
    version: "9.207.0",
    minimumIos: "15.0",
    sizeBytes: 141270595,
    installationStatus: "preparing",
  },
  {
    id: "happ-plus",
    name: "Happ — Proxy Utility Plus",
    category: "Сервисы",
    tagline: "Инструменты настройки подключения",
    description:
      "Управление поддерживаемыми сетевыми конфигурациями. Доступ к стороннему серверу или платному тарифу не включён.",
    color: "#245fbd",
    price: 149,
    mark: "H+",
    version: "4.13.0",
    minimumIos: "15.0",
    sizeBytes: 298366982,
    installationStatus: "preparing",
  },
  {
    id: "happ",
    name: "Happ — Proxy Utility",
    category: "Сервисы",
    tagline: "Удобная работа с подключениями",
    description:
      "Управление поддерживаемыми сетевыми подключениями и конфигурациями. Доступ к стороннему серверу не включён.",
    color: "#2d6c9b",
    price: 149,
    mark: "H",
    version: "6.5.0",
    minimumIos: "15.0",
    sizeBytes: 320558036,
    installationStatus: "preparing",
  },
  {
    id: "grok",
    name: "Grok",
    category: "ИИ",
    tagline: "Идеи, вопросы и диалог",
    description:
      "ИИ-помощник для диалога, работы с текстом и поиска идей. Платные возможности сервиса не включены.",
    color: "#292e38",
    price: 249,
    mark: "Gr",
    version: "1.4.72",
    minimumIos: "17.4",
    sizeBytes: 171593647,
    installationStatus: "preparing",
  },
  {
    id: "fixprice",
    name: "Fix Price",
    category: "Покупки",
    tagline: "Покупки для повседневных задач",
    description:
      "Каталог товаров, предложения и возможности программы лояльности магазина.",
    color: "#1d6e54",
    price: 149,
    mark: "FP",
    version: "4.32.0",
    minimumIos: "16.4",
    sizeBytes: 123935582,
    installationStatus: "preparing",
  },
  {
    id: "firefox",
    name: "Firefox",
    category: "Сервисы",
    tagline: "Привычный браузер на iPhone",
    description:
      "Браузер для просмотра сайтов, работы со вкладками и закладками.",
    color: "#b84f20",
    price: 149,
    mark: "Fx",
    version: "161.1",
    minimumIos: "15.0",
    sizeBytes: 285056792,
    installationStatus: "preparing",
  },
  {
    id: "fasten",
    name: "Fasten",
    category: "Сервисы",
    tagline: "Поездки по городу",
    description:
      "Сервис заказа поездок. Наличие поездок и стоимость определяются самим сервисом.",
    color: "#35323b",
    price: 149,
    mark: "F",
    version: "700.162.0",
    minimumIos: "16.0",
    sizeBytes: 385645634,
    installationStatus: "preparing",
  },
  {
    id: "facebook",
    name: "Facebook",
    category: "Общение",
    tagline: "Друзья, сообщества и публикации",
    description:
      "Социальная сеть для общения, публикаций и участия в сообществах.",
    color: "#2462c7",
    price: 199,
    mark: "f",
    version: "589.0.0",
    minimumIos: "15.1",
    sizeBytes: 440032617,
    installationStatus: "preparing",
  },
  {
    id: "epic-games",
    name: "Epic Games · Authenticator",
    category: "Игры",
    tagline: "Сборка с названием Authenticator",
    description:
      "В этой сборке указано название Authenticator. Назначение и доступные функции уточняются перед установкой.",
    color: "#343643",
    price: 249,
    mark: "EG",
    version: "1.7.4",
    minimumIos: "17.6",
    sizeBytes: 87357524,
    installationStatus: "preparing",
  },
  {
    id: "dropbox",
    name: "Dropbox",
    category: "Сервисы",
    tagline: "Ваши файлы всегда рядом",
    description:
      "Облачное хранение и обмен файлами. Объём хранилища и доступные функции зависят от аккаунта Dropbox.",
    color: "#1463cf",
    price: 149,
    mark: "Db",
    version: "501.2",
    minimumIos: "18.0",
    sizeBytes: 187673068,
    installationStatus: "preparing",
  },
  {
    id: "discord",
    name: "Discord",
    category: "Общение",
    tagline: "Сообщества, чаты и голос",
    description:
      "Текстовые и голосовые каналы для друзей и сообществ. Подписка Nitro не включена.",
    color: "#5865bf",
    price: 199,
    mark: "D",
    version: "356.0",
    minimumIos: "16.0",
    sizeBytes: 197874370,
    installationStatus: "preparing",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    category: "ИИ",
    tagline: "Помощник для текста и задач",
    description:
      "ИИ-помощник для диалога, работы с текстом и решения повседневных задач.",
    color: "#396ac5",
    price: 249,
    mark: "DS",
    version: "2.10.1",
    minimumIos: "15.0",
    sizeBytes: 58266548,
    installationStatus: "preparing",
  },
  {
    id: "claude",
    name: "Claude",
    category: "ИИ",
    tagline: "Работа с идеями и текстом",
    description:
      "ИИ-помощник для обсуждения идей, работы с текстом и документами. Подписки и лимиты сервиса оплачиваются отдельно.",
    color: "#b85c42",
    price: 249,
    mark: "Cl",
    version: "1.261204.19",
    minimumIos: "18.0",
    sizeBytes: 131499427,
    installationStatus: "preparing",
  },
  {
    id: "capcut",
    name: "CapCut",
    category: "Видео",
    tagline: "Собирайте истории из видео",
    description:
      "Монтаж видео, работа с фрагментами, текстом и эффектами. Подписка Pro и платные материалы не включены.",
    color: "#252a36",
    price: 299,
    mark: "CC",
    version: "20.4.0",
    minimumIos: "15.0",
    sizeBytes: 684060899,
    installationStatus: "preparing",
    featured: true,
  },
  {
    id: "auto-ru",
    name: "Авто.ру",
    category: "Покупки",
    tagline: "Автомобили и объявления",
    description:
      "Поиск автомобилей, просмотр объявлений и общение по предложениям.",
    color: "#bb3036",
    price: 149,
    mark: "Ав",
    version: "26.45.1",
    minimumIos: "17.0",
    sizeBytes: 388395842,
    installationStatus: "preparing",
  },
  {
    id: "aliexpress",
    name: "AliExpress",
    category: "Покупки",
    tagline: "Находки и покупки в одном месте",
    description:
      "Поиск товаров, просмотр предложений и управление покупками на маркетплейсе.",
    color: "#c94d25",
    price: 149,
    mark: "Ali",
    version: "8.93.2",
    minimumIos: "15.0",
    sizeBytes: 163383356,
    installationStatus: "preparing",
  },
  {
    id: "2gis",
    name: "2ГИС",
    category: "Сервисы",
    tagline: "Город, адреса и маршруты",
    description:
      "Карты, поиск организаций и построение маршрутов для повседневных поездок.",
    color: "#27844c",
    price: 149,
    mark: "2Г",
    version: "7.32.0",
    minimumIos: "16.0",
    sizeBytes: 402416364,
    installationStatus: "preparing",
    featured: true,
  },
];

// Kept outside the visible catalog for old demo links and browser-stored orders.
export const legacyApps: CatalogApp[] = [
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
  "Общение",
  "Видео",
  "Игры",
  "ИИ",
  "Покупки",
  "Сервисы",
];
export const money = (value: number) =>
  new Intl.NumberFormat("ru-RU").format(value) + " ₽";
export const findApp = (id: string) =>
  apps.find((app) => app.id === id) || legacyApps.find((app) => app.id === id);
