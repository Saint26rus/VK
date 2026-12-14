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
  | "2gis"
  | "mail-ru"
  | "sber-finance-online"
  | "sber-assets-online"
  | "tiktok"
  | "max"
  | "yandex-pay"
  | "vk-video"
  | "vk-music"
  | "vk-vkusnyashka"
  | "vk-original"
  | "avito-ios"
  | "whatsapp-business"
  | "whatsapp"
  | "wechat"
  | "viber"
  | "v2raytun";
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
  artworkTile?: number;
}

// One-time installation and support, in RUB. Popularity is an editorial
// selection based on the home page and featured apps, not sales statistics.
const installationPrice = { popular: 299, standard: 199 } as const;

// Bundle metadata is synchronized from the private inventory; installation verification is separate.
export const apps: CatalogApp[] = [
  {
    id: "mail-ru",
    name: "Почта Mail.ru",
    category: "Сервисы",
    tagline: "Письма и вложения под рукой",
    description: "Почта, поиск писем и работа с вложениями в одном приложении.",
    color: "#1768d6",
    price: installationPrice.popular,
    mark: "@",
    version: "15.92.0",
    minimumIos: "16.0",
    sizeBytes: 574576527,
    installationStatus: "preparing",
    artworkTile: 0,
  },
  {
    id: "sber-finance-online",
    name: "СберБанк · Финансы Онлайн",
    category: "Финансы",
    tagline: "Сборка «Финансы Онлайн»",
    description:
      "Сборка из коллекции с названием «Финансы Онлайн». Возможности и совместимость уточняются перед установкой.",
    color: "#229965",
    price: installationPrice.popular,
    mark: "СФ",
    version: "17.0.0",
    minimumIos: "15.0",
    sizeBytes: 503892913,
    installationStatus: "preparing",
    artworkTile: 1,
  },
  {
    id: "sber-assets-online",
    name: "СберБанк · Активы Онлайн",
    category: "Финансы",
    tagline: "Сборка «Активы Онлайн»",
    description:
      "Отдельная сборка из коллекции с названием «Активы Онлайн». Возможности и совместимость уточняются перед установкой.",
    color: "#168c73",
    price: installationPrice.popular,
    mark: "СА",
    version: "16.13.0",
    minimumIos: "15.0",
    sizeBytes: 510647504,
    installationStatus: "preparing",
    artworkTile: 2,
  },
  {
    id: "tiktok",
    name: "TikTok",
    category: "Видео",
    tagline: "Короткие видео для вашего дня",
    description:
      "Просмотр коротких роликов, поиск авторов и создание собственных видео.",
    color: "#282b3c",
    price: installationPrice.popular,
    mark: "TT",
    version: "48.1.0",
    minimumIos: "15.0",
    sizeBytes: 989859341,
    installationStatus: "preparing",
    artworkTile: 3,
  },
  {
    id: "max",
    name: "MAX",
    category: "Общение",
    tagline: "Сообщения и звонки в одном месте",
    description: "Переписка, общение в группах и звонки знакомым.",
    color: "#7056d9",
    price: installationPrice.popular,
    mark: "M",
    version: "26.17.3",
    minimumIos: "15.5",
    sizeBytes: 91218280,
    installationStatus: "preparing",
    artworkTile: 4,
  },
  {
    id: "yandex-pay",
    name: "Яндекс Пэй",
    category: "Финансы",
    tagline: "Повседневные платежи под рукой",
    description:
      "Сборка из коллекции с названием «Яндекс Банк» внутри IPA. Доступность платежей и финансовых сервисов определяется самим приложением.",
    color: "#af852c",
    price: installationPrice.popular,
    mark: "ЯП",
    version: "0.234.4",
    minimumIos: "15.0",
    sizeBytes: 91439474,
    installationStatus: "preparing",
    artworkTile: 5,
  },
  {
    id: "vk-video",
    name: "VK Видео",
    category: "Видео",
    tagline: "Видео, авторы и прямые эфиры",
    description:
      "Просмотр видеороликов, поиск каналов и знакомство с авторами.",
    color: "#286bd3",
    price: installationPrice.popular,
    mark: "V▶",
    version: "8.183",
    minimumIos: "17.6",
    sizeBytes: 248143733,
    installationStatus: "preparing",
    artworkTile: 6,
  },
  {
    id: "vk-music",
    name: "VK Музыка",
    category: "Музыка",
    tagline: "Любимые треки и новые открытия",
    description:
      "Поиск музыки, плейлисты и рекомендации. Музыкальная подписка приобретается отдельно.",
    color: "#7957d1",
    price: installationPrice.popular,
    mark: "V♫",
    version: "8.30.1",
    minimumIos: "16.6",
    sizeBytes: 189516244,
    installationStatus: "preparing",
    artworkTile: 7,
  },
  {
    id: "vk-vkusnyashka",
    name: "ВКонтакте · Вкусняшка",
    category: "Общение",
    tagline: "Отдельная сборка «Вкусняшка»",
    description:
      "Отдельная сборка ВКонтакте под названием «Вкусняшка». Возможности и совместимость уточняются перед установкой.",
    color: "#376fd0",
    price: installationPrice.standard,
    mark: "ВК+",
    version: "1.0.4",
    minimumIos: "17.6",
    sizeBytes: 724256172,
    installationStatus: "preparing",
    artworkTile: 8,
  },
  {
    id: "vk-original",
    name: "ВКонтакте",
    category: "Общение",
    tagline: "Друзья, сообщества и переписка",
    description: "Общение с друзьями, новости сообществ и просмотр публикаций.",
    color: "#2472d2",
    price: installationPrice.popular,
    mark: "ВК",
    version: "8.183.1",
    minimumIos: "17.6",
    sizeBytes: 437237606,
    installationStatus: "preparing",
    artworkTile: 9,
  },
  {
    id: "avito-ios",
    name: "Авито",
    category: "Покупки",
    tagline: "Находки, услуги и объявления",
    description:
      "Поиск товаров, услуг и предложений, переписка по объявлениям.",
    color: "#8151c9",
    price: installationPrice.popular,
    mark: "Ав",
    version: "200.5",
    minimumIos: "15.2",
    sizeBytes: 843707496,
    installationStatus: "preparing",
    artworkTile: 10,
  },
  {
    id: "whatsapp-business",
    name: "WhatsApp Business",
    category: "Общение",
    tagline: "Общение с покупателями",
    description:
      "Сообщения и инструменты для общения с покупателями. Дополнительные платные услуги сервиса не включены.",
    color: "#267c69",
    price: installationPrice.standard,
    mark: "WB",
    version: "26.47.74",
    minimumIos: "15.5",
    sizeBytes: 319099318,
    installationStatus: "preparing",
    artworkTile: 11,
  },
  {
    id: "whatsapp",
    name: "WhatsApp",
    category: "Общение",
    tagline: "Разговоры с близкими каждый день",
    description: "Личная переписка, групповые чаты и звонки знакомым.",
    color: "#248c59",
    price: installationPrice.popular,
    mark: "WA",
    version: "26.47.74",
    minimumIos: "15.5",
    sizeBytes: 318382586,
    installationStatus: "preparing",
    artworkTile: 12,
  },
  {
    id: "wechat",
    name: "WeChat",
    category: "Общение",
    tagline: "Сообщения и общение с друзьями",
    description: "Переписка, звонки и общение в группах.",
    color: "#369d4c",
    price: installationPrice.standard,
    mark: "WC",
    version: "8.0.81",
    minimumIos: "15.0",
    sizeBytes: 903115128,
    installationStatus: "preparing",
    artworkTile: 13,
  },
  {
    id: "viber",
    name: "Viber",
    category: "Общение",
    tagline: "Звонки и чаты без лишних шагов",
    description:
      "Сообщения, звонки и групповые беседы. Дополнительные платные услуги сервиса не включены.",
    color: "#7b58bd",
    price: installationPrice.standard,
    mark: "Vi",
    version: "29.8.0",
    minimumIos: "16.4",
    sizeBytes: 347569564,
    installationStatus: "preparing",
    artworkTile: 14,
  },
  {
    id: "v2raytun",
    name: "V2RayTun",
    category: "Сервисы",
    tagline: "Управление сетевыми подключениями",
    description:
      "Клиент для настройки сетевых подключений. Собственный сервер, конфигурация и доступ к сети приобретаются или настраиваются отдельно.",
    color: "#338da7",
    price: installationPrice.standard,
    mark: "V2",
    version: "2.4.7",
    minimumIos: "16.0",
    sizeBytes: 100262322,
    installationStatus: "preparing",
    artworkTile: 15,
  },
  {
    id: "snapchat",
    name: "Snapchat",
    category: "Общение",
    tagline: "Истории и общение с друзьями",
    description: "Фото, короткие истории и сообщения для общения с друзьями.",
    color: "#ffdf00",
    price: installationPrice.standard,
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
    price: installationPrice.popular,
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
    price: installationPrice.popular,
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
      "Отдельная сборка PREMIER под названием ZooDelivery. Возможности и совместимость уточняются перед установкой.",
    color: "#a16514",
    price: installationPrice.standard,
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
    price: installationPrice.standard,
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
    price: installationPrice.standard,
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
    price: installationPrice.standard,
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
    price: installationPrice.standard,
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
    price: installationPrice.standard,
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
    price: installationPrice.standard,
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
    price: installationPrice.popular,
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
    price: installationPrice.standard,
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
    price: installationPrice.standard,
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
    price: installationPrice.standard,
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
    price: installationPrice.standard,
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
    price: installationPrice.standard,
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
    price: installationPrice.standard,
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
    price: installationPrice.standard,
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
    price: installationPrice.standard,
    mark: "f",
    version: "589.0.0",
    minimumIos: "15.1",
    sizeBytes: 440032617,
    installationStatus: "preparing",
  },
  {
    id: "epic-games",
    name: "Epic Games · Authenticator",
    category: "Сервисы",
    tagline: "Сборка с названием Authenticator",
    description:
      "В этой сборке указано название Authenticator. Назначение и доступные функции уточняются перед установкой.",
    color: "#343643",
    price: installationPrice.standard,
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
    price: installationPrice.standard,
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
    price: installationPrice.standard,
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
    price: installationPrice.standard,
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
    price: installationPrice.standard,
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
    price: installationPrice.popular,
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
    price: installationPrice.standard,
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
    price: installationPrice.standard,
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
    price: installationPrice.popular,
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
  "Финансы",
  "Музыка",
];
export const money = (value: number) =>
  new Intl.NumberFormat("ru-RU").format(value) + " ₽";
export const findApp = (id: string) =>
  apps.find((app) => app.id === id) || legacyApps.find((app) => app.id === id);
