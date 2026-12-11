"use client";

import Link from "next/link";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "@/lib/support";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  Compass,
  CreditCard,
  Grid2X2,
  Gift,
  Home,
  Layers,
  ListChecks,
  MessageCircle,
  Music2,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Smartphone,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  apps,
  categories,
  findApp,
  money,
  type CatalogApp,
  type Category,
} from "@/lib/catalog";
import HelpContent from "./help";
import { useStoreMotion } from "./use-store-motion";
import { appArtworkStyle } from "@/lib/app-artwork";

const CART_KEY = "applo.cart.v1";
const nav = [
  { href: "/", label: "Главная", icon: Home },
  { href: "/catalog", label: "Каталог", icon: Grid2X2 },
  { href: "/installer", label: "Установщик", icon: UploadCloud },
  { href: "/account", label: "Мои приложения", icon: Layers },
  { href: "/help", label: "Помощь", icon: CircleHelp },
];

export function AppIcon({
  app,
  large = false,
}: {
  app: CatalogApp;
  large?: boolean;
}) {
  const artwork = appArtworkStyle(app.artworkTile, app.id);
  return (
    <span
      aria-hidden="true"
      className={`app-icon icon-${app.id} ${large ? "app-icon-large" : ""}${artwork ? " app-icon-artwork" : ""}`}
      style={artwork ?? (app.mark ? { background: app.color } : undefined)}
    >
      {artwork ? null : app.mark ? (
        <span className="app-lettermark">{app.mark}</span>
      ) : app.id === "sber" ? (
        <span className="sber-mark">
          <Check strokeWidth={4} />
        </span>
      ) : app.id === "telegram" ? (
        <svg viewBox="0 0 32 32" fill="none">
          <path
            d="M27.8 5.2 23.6 26c-.3 1.4-1.1 1.7-2.2 1L15 22.2l-3.1 3c-.3.3-.6.6-1.2.6l.5-6.5 11.7-10.6c.5-.5-.1-.7-.7-.4L7.8 17.4l-6.2-2c-1.3-.4-1.4-1.3.3-2L26 4.1c1.1-.4 2 .3 1.8 1.1Z"
            fill="currentColor"
          />
        </svg>
      ) : app.id === "alfa" ? (
        <span className="alfa-mark">
          А<span />
        </span>
      ) : app.id === "tbank" ? (
        <span className="t-mark">Т</span>
      ) : app.id === "vk" ? (
        <span className="vk-mark">vk</span>
      ) : app.id === "avito" ? (
        <span className="avito-mark">
          <i />
          <i />
          <i />
          <i />
        </span>
      ) : app.id === "music" ? (
        <Music2 strokeWidth={2.2} />
      ) : (
        <ListChecks strokeWidth={2.2} />
      )}
    </span>
  );
}

function fileSize(bytes?: number) {
  return bytes
    ? `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(bytes / 1_000_000)} МБ`
    : "Уточняется";
}

function Empty({
  title,
  text,
  icon,
  children,
}: {
  title: string;
  text: string;
  icon: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">{icon}</span>
      <h2>{title}</h2>
      <p>{text}</p>
      {children}
    </div>
  );
}

export default function Store({
  accountContent,
  pageContent,
}: { accountContent?: ReactNode; pageContent?: ReactNode } = {}) {
  const path = usePathname();
  const sceneRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  useStoreMotion(sceneRef, headerRef, path);
  const searchParams = useSearchParams();
  const requestedCategory = searchParams.get("category");
  const router = useRouter();
  const [cart, setCart] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [toast, setToast] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category>("Все");
  useEffect(() => {
    try {
      const savedCart: unknown = JSON.parse(
        localStorage.getItem(CART_KEY) || "[]",
      );
      if (Array.isArray(savedCart))
        setCart([
          ...new Set(
            savedCart.filter(
              (id): id is string => typeof id === "string" && !!findApp(id),
            ),
          ),
        ]);
    } catch {
      setStorageError(true);
    }
    // Retire only old local demonstration records, never real account data.
    try {
      localStorage.removeItem("applo.demo-orders.v1");
      localStorage.removeItem("tapli.trial.v1");
    } catch {
      setStorageError(true);
    }
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(cart));
    } catch {
      setStorageError(true);
    }
  }, [cart, ready]);
  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(""), 2800);
    return () => clearTimeout(timeout);
  }, [toast]);
  const selected = cart.map(findApp).filter((app): app is CatalogApp => !!app);
  const total = selected.reduce((sum, app) => sum + app.price, 0);
  function add(app: CatalogApp) {
    if (cart.includes(app.id)) {
      router.push("/checkout");
      return;
    }
    setCart((current) => [...current, app.id]);
    setToast(`${app.name} добавлено в заказ`);
  }
  function renderTrialBanner(compact = false) {
    return (
      <section
        className={`trial-banner ${compact ? "is-compact" : ""}`}
        data-reveal
      >
        <span className="trial-banner-icon">
          <Gift size={25} />
        </span>
        <div className="trial-banner-copy">
          <span className="trial-kicker">ПОПРОБУЙТЕ ТАПЛИ</span>
          <h2>Первое знакомство — за наш счёт</h2>
          <p>Одно разрешённое приложение бесплатно на аккаунт.</p>
          <small>
            Доступность и право на получение проверяются в личном кабинете.
          </small>
        </div>
        <span className="trial-banner-badge">0 ₽</span>
        <div className="trial-banner-actions">
          <Link href="/account" className="button button-primary">
            Выбрать бесплатно
            <ArrowRight size={17} />
          </Link>
        </div>
      </section>
    );
  }
  function AppRow({ app }: { app: CatalogApp }) {
    return (
      <article className="app-row">
        <Link href={`/apps/${app.id}`} className="app-row-main">
          <AppIcon app={app} />
          <span>
            <strong>{app.name}</strong>
            <small>
              {app.category} · {app.tagline}
            </small>
          </span>
        </Link>
        <button
          className={`price-button ${cart.includes(app.id) ? "is-added" : ""}`}
          onClick={() => add(app)}
          aria-label={
            cart.includes(app.id)
              ? `${app.name}: перейти в заказ`
              : `Добавить ${app.name} за ${money(app.price)}`
          }
        >
          {cart.includes(app.id) ? <Check size={17} /> : money(app.price)}
        </button>
      </article>
    );
  }
  function CategoryIcon({ value }: { value: string }) {
    return value === "Финансы" ? (
      <CreditCard />
    ) : value === "Общение" ? (
      <MessageCircle />
    ) : value === "Видео" ? (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        aria-hidden="true"
      >
        <rect x="3" y="4" width="18" height="16" rx="4" />
        <path d="m10 8 6 4-6 4V8Z" fill="currentColor" stroke="none" />
      </svg>
    ) : value === "Игры" ? (
      <Grid2X2 />
    ) : value === "ИИ" ? (
      <Sparkles />
    ) : value === "Покупки" ? (
      <ShoppingBag />
    ) : value === "Сервисы" ? (
      <Compass />
    ) : value === "Музыка" ? (
      <Music2 />
    ) : (
      <Grid2X2 />
    );
  }
  function HomeContent() {
    return (
      <>
        <section className="hero" data-reveal>
          <div className="hero-copy">
            <span className="hero-eyebrow">
              <span /> ПРИЛОЖЕНИЯ ДЛЯ ВАШЕГО IPHONE
            </span>
            <h1>
              Нужные приложения
              <br />
              <span>— под рукой.</span>
            </h1>
            <p>
              Находите нужные приложения, сравнивайте версии и знакомьтесь с
              условиями установки в одном каталоге.
            </p>
            <div className="hero-actions">
              <Link className="button button-primary" href="/catalog">
                Найти приложение <ArrowRight size={18} />
              </Link>
              <Link className="button button-secondary" href="/account">
                Попробовать бесплатно
                <Gift size={17} />
              </Link>
            </div>
            <div className="hero-note">
              <Smartphone size={15} /> {apps.length} приложения ·{" "}
              {categories.length - 1} категорий
            </div>
          </div>
          <div className="hero-art" aria-hidden="true">
            <div className="orbit orbit-one" />
            <div className="orbit orbit-two" />
            <div className="art-dot dot-one" />
            <div className="art-dot dot-two" />
            <div className="floating-app float-sber">
              <AppIcon app={findApp("instagram") || apps[0]} large />
            </div>
            <div className="floating-app float-telegram">
              <AppIcon app={findApp("2gis") || apps[3]} large />
            </div>
            <div className="floating-app float-alfa">
              <AppIcon app={findApp("capcut") || apps[1]} large />
            </div>
            <div className="floating-app float-t">
              <AppIcon app={findApp("roblox") || apps[2]} large />
            </div>
            <div className="art-label">
              <span>
                <Check size={14} />
              </span>{" "}
              Всё начинается с одного приложения
            </div>
            <Sparkles className="hero-sparkle" size={32} />
          </div>
        </section>
        <section
          className="benefits"
          aria-label="Как устроен магазин"
          data-reveal
        >
          <div>
            <span className="benefit-icon">
              <Compass />
            </span>
            <span>
              <strong>Легко найти</strong>
              <small>Всё нужное в одном каталоге</small>
            </span>
          </div>
          <div>
            <span className="benefit-icon">
              <ListChecks />
            </span>
            <span>
              <strong>Понятно установить</strong>
              <small>Инструкция на каждом шаге</small>
            </span>
          </div>
          <div>
            <span className="benefit-icon">
              <Layers />
            </span>
            <span>
              <strong>Удобно вернуться</strong>
              <small>Ваши заказы всегда рядом</small>
            </span>
          </div>
        </section>
        {renderTrialBanner()}
        <div className="home-columns">
          <section className="panel popular-panel" data-reveal>
            <div className="section-head">
              <div>
                <span className="eyebrow">НА КАЖДЫЙ ДЕНЬ</span>
                <h2>То, что вам нужно</h2>
              </div>
              <Link href="/catalog" className="text-link">
                Весь каталог <ArrowRight size={16} />
              </Link>
            </div>
            <div className="app-list">
              {[
                ...apps.filter((app) => app.featured),
                ...apps.filter((app) => !app.featured),
              ]
                .slice(0, 6)
                .map((app) => (
                  <AppRow app={app} key={app.id} />
                ))}
            </div>
            <p className="caption">
              {apps.length} приложений в каталоге. Указана стартовая цена услуги
              установки.
            </p>
          </section>
          <aside className="discovery-card" data-reveal>
            <div className="discovery-top">
              <span className="eyebrow">СОБРАЛИ ДЛЯ ВАС</span>
              <span className="tiny-arrow">
                <ArrowRight size={18} />
              </span>
            </div>
            <h2>
              Для дел.
              <br />И всего остального.
            </h2>
            <p>
              Найдите приложения
              <br />
              под свой ритм жизни.
            </p>
            <div className="mini-icons">
              {[findApp("firefox"), findApp("dropbox"), findApp("2gis")]
                .filter((app): app is CatalogApp => !!app)
                .map((app) => (
                  <AppIcon key={app.id} app={app} />
                ))}
            </div>
            <Link href="/catalog?category=services" className="discovery-link">
              Посмотреть подборку <ArrowRight size={17} />
            </Link>
          </aside>
        </div>
        <section className="category-section">
          <div className="section-head">
            <h2>Найдётся для всего</h2>
            <span className="muted">Выбирайте свою категорию</span>
          </div>
          <div className="category-grid">
            {categories.slice(1).map((value, i) => (
              <Link
                href={`/catalog?category=${encodeURIComponent(value)}`}
                key={value}
                className={`category-tile category-${i}`}
                data-reveal
                style={{ "--reveal-delay": `${i * 40}ms` } as CSSProperties}
              >
                <CategoryIcon value={value} />
                <span>
                  {value}
                  <small>
                    {apps.filter((app) => app.category === value).length}
                  </small>
                </span>
                <ArrowRight size={18} />
              </Link>
            ))}
          </div>
        </section>
        <section className="own-ipa-banner" data-reveal>
          <span className="own-ipa-banner-icon">
            <UploadCloud size={30} />
          </span>
          <div>
            <span className="eyebrow">ВАШ ФАЙЛ — ВАШЕ ПРИЛОЖЕНИЕ</span>
            <h2>IPA уже есть? Поможем установить.</h2>
            <p>
              Загрузите подписанный файл и подготовьте установку для iPhone.
            </p>
          </div>
          <Link href="/installer" className="button button-primary">
            Открыть установщик <ArrowRight size={17} />
          </Link>
        </section>
        <section className="help-banner" data-reveal>
          <span className="help-banner-icon">
            <ListChecks />
          </span>
          <div>
            <h3>В первый раз? Всё по порядку.</h3>
            <p>Расскажем, как выбрать приложение и пройти установку.</p>
          </div>
          <Link href="/help" className="button button-secondary">
            Как это работает <ArrowRight size={17} />
          </Link>
        </section>
      </>
    );
  }
  function CatalogContent() {
    const filtered = apps.filter(
      (app) =>
        (category === "Все" || app.category === category) &&
        `${app.name} ${app.tagline}`
          .toLocaleLowerCase("ru")
          .includes(query.trim().toLocaleLowerCase("ru")),
    );
    return (
      <>
        <div className="page-heading">
          <span className="eyebrow">ВЫБИРАЙТЕ СВОЁ</span>
          <h1 className="page-title">Каталог приложений</h1>
          <p className="page-lead">
            44 приложения по категориям. Цены предварительные; покупка и выдача
            пока закрыты.
          </p>
        </div>
        {renderTrialBanner(true)}
        <div className="catalog-toolbar">
          <label className="search-field">
            <Search size={20} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Название приложения"
              aria-label="Найти приложение"
            />
            {query && (
              <button aria-label="Очистить поиск" onClick={() => setQuery("")}>
                <X size={18} />
              </button>
            )}
          </label>
          <span className="catalog-count">
            <SlidersHorizontal size={17} /> {filtered.length} из {apps.length}
          </span>
        </div>
        <Link href="/review" className="button button-secondary review-entry">
          Проверка установки без оплаты
        </Link>
        <div className="category-pills" role="group" aria-label="Категории">
          {categories.map((value) => (
            <button
              key={value}
              className={category === value ? "active" : ""}
              aria-pressed={category === value}
              onClick={() => setCategory(value)}
            >
              {value}
            </button>
          ))}
        </div>
        {filtered.length ? (
          <div className="catalog-group-stack">
            {categories.slice(1).map((group) => {
              const groupApps = filtered.filter(
                (app) => app.category === group,
              );
              if (!groupApps.length) return null;
              return (
                <section
                  className="catalog-group"
                  aria-label={`Категория ${group}`}
                  key={group}
                >
                  <div className="catalog-group-head">
                    <h2>
                      <CategoryIcon value={group} />
                      {group}
                    </h2>
                    <span>{groupApps.length} в подборке</span>
                  </div>
                  <div className="catalog-grid">
                    {groupApps.map((app, index) => (
                      <article
                        className="catalog-card"
                        key={app.id}
                        data-reveal
                        style={
                          {
                            "--reveal-delay": `${(index % 4) * 40}ms`,
                          } as CSSProperties
                        }
                      >
                        <Link
                          href={`/apps/${app.id}`}
                          className="catalog-card-link"
                        >
                          <div className="catalog-card-top">
                            <AppIcon app={app} />
                            <span className="app-category">{app.category}</span>
                          </div>
                          <h2>{app.name}</h2>
                          <p>{app.tagline}</p>
                          <div className="catalog-build-info">
                            <span>
                              {app.version
                                ? `Версия ${app.version}`
                                : "Версия уточняется"}
                            </span>
                            <span>
                              {app.minimumIos
                                ? `iOS ${app.minimumIos}+`
                                : "iOS уточняется"}{" "}
                              · {fileSize(app.sizeBytes)}
                            </span>
                            <span className="preparing-label">
                              Готовим установку
                            </span>
                          </div>
                        </Link>
                        <div className="catalog-card-bottom">
                          <Link href={`/apps/${app.id}`} className="text-link">
                            Подробнее <ChevronRight size={15} />
                          </Link>
                          <button
                            className={`price-button ${cart.includes(app.id) ? "is-added" : ""}`}
                            onClick={() => add(app)}
                            aria-label={
                              cart.includes(app.id)
                                ? `${app.name}: перейти в заказ`
                                : `Добавить ${app.name} за ${money(app.price)}`
                            }
                          >
                            {cart.includes(app.id) ? (
                              <Check size={17} />
                            ) : (
                              money(app.price)
                            )}
                          </button>
                        </div>
                        <Link
                          href={`/install/${app.id}`}
                          className="button button-primary full-width catalog-install-link"
                          aria-label={`Установить ${app.name}: проверить доступ`}
                        >
                          Установить <ArrowRight size={16} />
                        </Link>
                      </article>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <Empty
            icon={<Search />}
            title="Ничего не нашлось"
            text="Попробуйте другое название или выберите другую категорию."
          >
            <button
              className="button button-secondary"
              onClick={() => {
                setCategory("Все");
                setQuery("");
              }}
            >
              Сбросить фильтры
            </button>
          </Empty>
        )}
        <p className="demo-footnote">
          Стартовые цены указаны за услугу установки и помощь. Подписки и
          покупки внутри приложений оплачиваются отдельно. Реальная установка и
          оплата пока недоступны.
        </p>
      </>
    );
  }
  function DetailContent({ app }: { app: CatalogApp }) {
    return (
      <>
        <Link href="/catalog" className="back-link">
          <ArrowLeft size={17} /> Каталог
        </Link>
        <div className="detail-grid">
          <section>
            <div className="product-heading">
              <AppIcon app={app} large />
              <div>
                <span className="eyebrow">{app.category}</span>
                <h1>{app.name}</h1>
                <p>{app.tagline}</p>
              </div>
            </div>
            {app.installationStatus === "preparing" && (
              <div className="detail-install-action">
                <Link
                  href={`/install/${app.id}`}
                  className="button button-primary full-width"
                >
                  Установить <ArrowRight size={18} />
                </Link>
                <p>Открыть установку и проверить доступ к этой сборке.</p>
              </div>
            )}
            <div
              className={`product-art product-art-${app.id}`}
              style={{ "--app-color": app.color } as React.CSSProperties}
            >
              <span className="product-art-orbit" />
              <div>
                <AppIcon app={app} large />
              </div>
              <span className="product-art-copy">
                Место для нужного
                <br />
                найдётся всегда.
              </span>
              <span className="product-art-tag">ПРИЛОЖЕНИЯ ДЛЯ IPHONE</span>
            </div>
            <section className="detail-section">
              <h2>О приложении</h2>
              <p>{app.description}</p>
            </section>
            {app.version && (
              <section className="detail-section build-details">
                <h2>Об этой версии</h2>
                <dl>
                  <div>
                    <dt>Версия</dt>
                    <dd>{app.version}</dd>
                  </div>
                  <div>
                    <dt>Минимальная iOS</dt>
                    <dd>
                      {app.minimumIos ? `iOS ${app.minimumIos}` : "Уточняется"}
                    </dd>
                  </div>
                  <div>
                    <dt>Размер файла</dt>
                    <dd>{fileSize(app.sizeBytes)}</dd>
                  </div>
                </dl>
              </section>
            )}
            <section className="detail-section">
              <h2>Как это устроено</h2>
              <div className="process-row">
                {[
                  "Выберите приложение",
                  "Оформите заказ",
                  "Следуйте инструкции",
                ].map((s, i) => (
                  <div key={s}>
                    <b>{String(i + 1).padStart(2, "0")}</b>
                    <span>{s}</span>
                  </div>
                ))}
              </div>
            </section>
          </section>
          <aside className="purchase-panel panel" data-reveal>
            <span className="small-label">УСЛУГА УСТАНОВКИ</span>
            <div className="purchase-price">
              {money(app.price)}
              <span>разовый платёж</span>
            </div>
            <p>Самостоятельно по пошаговой инструкции.</p>
            <div className="purchase-features">
              <span>
                <ListChecks /> Пошаговое руководство
              </span>
              <span>
                <Layers /> Заказ в личном разделе
              </span>
              <span>
                <CircleHelp /> Условия перед оплатой
              </span>
            </div>
            <button
              className="button button-primary full-width"
              onClick={() => add(app)}
            >
              {cart.includes(app.id) ? "Перейти к заказу" : "Добавить в заказ"}
              <ShoppingBag size={18} />
            </button>
            <Link className="trial-offer-link" href="/account">
              <Gift size={16} /> Выбрать бесплатно для пробы{" "}
              <ArrowRight size={15} />
            </Link>
            <div className="notice">
              <strong>
                {app.installationStatus === "preparing"
                  ? "Готовим установку"
                  : "Демонстрационная карточка"}
              </strong>
              <p>
                {app.installationStatus === "preparing"
                  ? "Ссылка на установку выдаётся отдельно. Выдача пока закрыта."
                  : "Цена условная. Способ установки и срок доступа ещё не определены. Реальная покупка пока недоступна."}
              </p>
            </div>
            <p className="purchase-price-note">
              Цена за услугу установки и помощь. Подписки и покупки внутри
              приложения не входят.
            </p>
            <Link href="/help" className="text-link">
              Вопросы об установке <ArrowRight size={16} />
            </Link>
          </aside>
        </div>
      </>
    );
  }
  function CheckoutContent() {
    return (
      <>
        <Link href="/catalog" className="back-link">
          <ArrowLeft size={17} /> Продолжить выбор
        </Link>
        <div className="page-heading">
          <span className="eyebrow">ОСТАЛОСЬ СОВСЕМ НЕМНОГО</span>
          <h1 className="page-title">Ваш заказ</h1>
          <p className="page-lead">Нужные приложения — в одном месте.</p>
        </div>
        {renderTrialBanner(true)}
        {!ready ? (
          <p role="status">Загружаем заказ…</p>
        ) : selected.length ? (
          <div className="checkout-grid">
            <section>
              <div className="panel order-items" data-reveal>
                {selected.map((app) => (
                  <div className="order-line" key={app.id}>
                    <AppIcon app={app} />
                    <div>
                      <Link href={`/apps/${app.id}`}>
                        <strong>{app.name}</strong>
                      </Link>
                      <small>Услуга установки · один раз</small>
                    </div>
                    <strong>{money(app.price)}</strong>
                    <button
                      className="icon-button"
                      aria-label={`Удалить ${app.name}`}
                      onClick={() =>
                        setCart((current) =>
                          current.filter((id) => id !== app.id),
                        )
                      }
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                ))}
              </div>
              <div className="checkout-explainer">
                <span className="benefit-icon">
                  <ListChecks />
                </span>
                <div>
                  <h3>Дальше — по шагам</h3>
                  <p>
                    После подтверждения оплаты здесь появится инструкция для
                    каждого приложения. К ней можно будет вернуться из раздела
                    «Мои приложения».
                  </p>
                </div>
              </div>
              <div className="notice">
                <strong>Перед началом продаж</strong>
                <p>
                  В этом блоке будут точные требования к устройству, способ
                  установки, срок доступа и условия решения проблем. Они зависят
                  от выбранного способа установки.
                </p>
              </div>
            </section>
            <aside className="panel checkout-summary" data-reveal>
              <h2>Итого</h2>
              <div className="summary-line">
                <span>Приложения</span>
                <strong>{selected.length}</strong>
              </div>
              <div className="summary-line">
                <span>Разовая услуга</span>
                <span>{money(total)}</span>
              </div>
              <div className="summary-total">
                <span>Сумма заказа</span>
                <strong>{money(total)}</strong>
              </div>
              <div className="demo-payment">
                <CreditCard size={22} />
                <div>
                  <strong>Оплата пока отключена</strong>
                  <p>
                    Покупки пока недоступны. Выбранные приложения остаются в
                    корзине.
                  </p>
                </div>
              </div>
              <button className="button button-primary full-width" disabled>
                Оформление пока недоступно
              </button>
              <Link href="/account" className="text-link">
                Перейти в личный кабинет <ArrowRight size={17} />
              </Link>
            </aside>
          </div>
        ) : (
          <Empty
            icon={<ShoppingBag />}
            title="Здесь будут ваши приложения"
            text="Загляните в каталог и добавьте то, что нужно вашему iPhone."
          >
            <Link href="/catalog" className="button button-primary">
              Выбрать приложение <ArrowRight size={17} />
            </Link>
          </Empty>
        )}
      </>
    );
  }
  useEffect(() => {
    if (path !== "/catalog") return;
    if (requestedCategory === "services") setCategory("Сервисы");
    else
      setCategory(
        categories.includes(requestedCategory as Category)
          ? (requestedCategory as Category)
          : "Все",
      );
  }, [path, requestedCategory]);

  const segments = path.split("/").filter(Boolean);
  let content: ReactNode;
  if (pageContent) content = pageContent;
  else if (path === "/") content = HomeContent();
  else if (path === "/account" && accountContent) content = accountContent;
  else if (path === "/catalog") content = CatalogContent();
  else if (
    segments[0] === "apps" &&
    segments.length === 2 &&
    findApp(segments[1])
  )
    content = DetailContent({ app: findApp(segments[1])! });
  else if (path === "/checkout") content = CheckoutContent();
  else if (path === "/help") content = <HelpContent />;
  else
    content = (
      <Empty
        icon={<Compass />}
        title="Такой страницы нет"
        text="Вернитесь в каталог — там всё на своих местах."
      >
        <Link href="/catalog" className="button button-primary">
          Открыть каталог
        </Link>
      </Empty>
    );

  return (
    <>
      <div className="demo-strip">
        Тестовый запуск <span>· реальные покупки пока закрыты</span>
      </div>
      <header className="site-header" ref={headerRef}>
        <div className="header-inner">
          <Link href="/" aria-label="Тапли — главная" className="wordmark">
            tapli
            <span />
          </Link>
          <nav className="desktop-nav" aria-label="Основная навигация">
            {nav.map((item) => (
              <Link
                className={
                  path === item.href ||
                  (item.href === "/catalog" && segments[0] === "apps")
                    ? "active"
                    : ""
                }
                href={item.href}
                key={item.href}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="header-actions">
            <Link
              href="/account"
              aria-label="Личный кабинет"
              className="header-help"
            >
              <Layers size={21} />
              <span className="account-nav-label">Кабинет</span>
            </Link>
            <Link
              href="/checkout"
              className="cart-button"
              aria-label={`Заказ, приложений: ${cart.length}`}
            >
              <ShoppingBag size={18} />
              <span>Заказ</span>
              <b>{cart.length}</b>
            </Link>
          </div>
        </div>
      </header>
      <main className="main-container" id="main" ref={sceneRef}>
        {storageError && (
          <p className="storage-warning" role="alert">
            Возникла проблема с данными браузера. Проверьте заказ; сохранение
            после закрытия страницы может быть недоступно.
          </p>
        )}
        {content}
      </main>
      <footer className="site-footer">
        <div>
          <Link className="wordmark" href="/">
            tapli
            <span />
          </Link>
          <p>
            Больше возможностей
            <br />
            для вашего iPhone.
          </p>
        </div>
        <div>
          <span>Сделано с вниманием к деталям</span>
          <p>Тапли · 2026</p>
          <p>
            <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>
          </p>
        </div>
        <Link href="/help">
          Остались вопросы? <ArrowRight size={16} />
        </Link>
        <nav className="footer-documents" aria-label="Документы сервиса">
          <Link href="/legal/terms">Условия использования</Link>
          <Link href="/legal/privacy">Конфиденциальность</Link>
          <Link href="/legal/refunds">Оплата и возвраты</Link>
          <Link href="/legal/installation">Об установке</Link>
        </nav>
        <div className="footer-disclaimer">
          Tapli · Тестовый сервис. Названия и обозначения приложений принадлежат
          их правообладателям. Размещение в каталоге не означает партнёрства с
          разработчиками.
        </div>
      </footer>
      <nav className="mobile-nav" aria-label="Мобильная навигация">
        {nav.map((item) => (
          <Link
            className={
              path === item.href ||
              (item.href === "/catalog" && segments[0] === "apps")
                ? "active"
                : ""
            }
            href={item.href}
            key={item.href}
          >
            <item.icon size={22} />
            <span>{item.href === "/account" ? "Кабинет" : item.label}</span>
          </Link>
        ))}
      </nav>
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={19} />
          {toast}
          <Link href="/checkout">
            К заказу <ArrowRight size={14} />
          </Link>
        </div>
      )}
    </>
  );
}
