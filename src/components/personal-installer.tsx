"use client";

import Link from "next/link";
import { LEGAL_VERSION } from "@/lib/legal-version";
import { useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  Check,
  CircleHelp,
  Clock3,
  FileArchive,
  LoaderCircle,
  LockKeyhole,
  Smartphone,
  Trash2,
  UploadCloud,
} from "lucide-react";
import "./personal-installer.css";

type Upload = {
  id: string;
  fileName: string;
  size: number;
  received: number;
  status: string;
  expiresAt: string;
  metadata?: {
    title: string;
    bundleIdentifier: string;
    bundleVersion: string;
    version?: string;
    minimumIos?: string;
  };
  installUrl?: string;
  ticketExpiresAt?: string;
};
type Service = {
  enabled: boolean;
  authenticated: boolean;
  maxFileBytes: number;
  chunkBytes: number;
  retentionMinutes: number;
  upload?: Upload | null;
};

const messages: Record<string, string> = {
  SIGN_IN_REQUIRED: "Войдите в аккаунт и попробуйте ещё раз.",
  ACCESS_UNAVAILABLE: "Установщик пока недоступен для этого аккаунта.",
  INSTALLER_UNAVAILABLE: "Установщик временно недоступен. Попробуйте позже.",
  FILE_TOO_LARGE: "Этот файл превышает допустимый размер.",
  INVALID_INPUT: "Выберите полный файл с расширением .ipa.",
  INVALID_FILE:
    "Выберите полный IPA-файл с обычным названием без специальных символов.",
  TERMS_REQUIRED:
    "Ознакомьтесь с условиями и разрешите временную загрузку файла.",
  STORAGE_BUSY: "Сейчас не хватает места для загрузки. Попробуйте позже.",
  INVALID_CHUNK:
    "Часть файла не загрузилась. Удалите неполный файл и загрузите IPA заново.",
  UPLOAD_TIMEOUT:
    "Передача файла прервалась. Удалите неполный файл и повторите загрузку.",
  IPA_INVALID:
    "Не удалось прочитать приложение в этом IPA. Проверьте файл и попробуйте другой.",
  UPLOAD_EXISTS:
    "Сначала удалите предыдущий файл — затем можно загрузить новый.",
  QUOTA_EXCEEDED: "Сейчас не хватает места для загрузки. Попробуйте позже.",
  UPLOAD_NOT_FOUND:
    "Время хранения файла истекло или сервер перезапустился. Загрузите IPA заново.",
  UPLOAD_EXPIRED: "Время хранения файла истекло. Загрузите IPA заново.",
  OFFSET_MISMATCH:
    "Загрузка прервалась. Удалите неполный файл и загрузите IPA заново.",
  UPLOAD_INCOMPLETE: "Файл загружен не полностью. Загрузите его заново.",
  INVALID_IPA:
    "Не удалось прочитать приложение в этом IPA. Проверьте файл и попробуйте другой.",
  BUSY: "Файл ещё обрабатывается. Подождите немного и повторите попытку.",
};
const fallback =
  "Не удалось завершить действие. Проверьте соединение и попробуйте ещё раз.";

function sizeLabel(bytes: number) {
  return `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(bytes / 1_000_000)} МБ`;
}
function validInstallUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    const manifest = new URL(url.searchParams.get("url") ?? "");
    return (
      url.protocol === "itms-services:" &&
      !url.username &&
      !url.password &&
      !url.host &&
      url.pathname === "" &&
      !url.hash &&
      url.searchParams.get("action") === "download-manifest" &&
      [...url.searchParams.keys()].length === 2 &&
      manifest.origin === location.origin &&
      manifest.pathname === "/api/installer/manifest.plist" &&
      !manifest.hash &&
      !manifest.username &&
      !manifest.password &&
      [...manifest.searchParams.keys()].length === 1 &&
      /^[A-Za-z0-9_-]{43}$/.test(manifest.searchParams.get("ticket") ?? "")
    );
  } catch {
    return false;
  }
}

export default function PersonalInstaller() {
  const [service, setService] = useState<Service | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [upload, setUpload] = useState<Upload | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState("");
  const [message, setMessage] = useState("");
  const [now, setNow] = useState(Date.now());
  const inputRef = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);
  const mounted = useRef(true);

  async function request(path: string, init?: RequestInit) {
    const operationSignal = controller.current?.signal;
    const deadline = new AbortController();
    const stop = () => deadline.abort();
    if (operationSignal?.aborted) deadline.abort();
    operationSignal?.addEventListener("abort", stop, { once: true });
    const timer = setTimeout(stop, 90000);
    let response: Response;
    let data;
    try {
      response = await fetch(path, {
        ...init,
        credentials: "same-origin",
        cache: "no-store",
        signal: deadline.signal,
      });
      data = await response.json();
    } finally {
      clearTimeout(timer);
      operationSignal?.removeEventListener("abort", stop);
    }
    if (!response.ok) {
      if (response.status === 401) {
        setService(
          (current) => current && { ...current, authenticated: false },
        );
      }
      throw Object.assign(new Error(messages[data.code] ?? fallback), {
        code: data.code,
      });
    }
    return data;
  }
  async function check() {
    setChecking(true);
    setMessage("");
    try {
      const data: Service = await request("/api/installer");
      if (!mounted.current) return;
      setService(data);
      setUpload(data.upload ?? null);
    } catch (error) {
      if (mounted.current)
        setMessage(error instanceof Error ? error.message : fallback);
    } finally {
      if (mounted.current) setChecking(false);
    }
  }
  useEffect(() => {
    mounted.current = true;
    void check();
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      mounted.current = false;
      controller.current?.abort();
      clearInterval(timer);
    };
    // Load the private state once; file transfers are never started on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fileExpired = upload && Date.parse(upload.expiresAt) <= now;
  const linkExpires = upload?.ticketExpiresAt
    ? Date.parse(upload.ticketExpiresAt)
    : 0;
  const installUrl =
    !fileExpired &&
    linkExpires > now &&
    linkExpires <= now + 15 * 60_000 &&
    validInstallUrl(upload?.installUrl)
      ? upload!.installUrl
      : null;
  const hasCompleteFile = Boolean(
    upload && upload.received === upload.size && !fileExpired,
  );
  const activeStep = installUrl ? 3 : busy || upload ? 2 : 1;

  function chooseFile(next?: File) {
    setMessage("");
    setFile(null);
    if (!next) return;
    if (!/\.ipa$/i.test(next.name) || next.size < 22) {
      setMessage(messages.INVALID_INPUT);
      return;
    }
    if (!service || next.size > service.maxFileBytes) {
      setMessage(messages.FILE_TOO_LARGE);
      return;
    }
    setFile(next);
  }

  async function prepare() {
    if (busy || !service?.authenticated || (!file && !hasCompleteFile)) return;
    setBusy(true);
    setMessage("");
    setProgress(0);
    controller.current = new AbortController();
    try {
      let current = upload;
      if (!hasCompleteFile) {
        if (!file || !accepted) return;
        setPhase("Загружаем IPA");
        const started = await request("/api/installer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileName: file.name,
            size: file.size,
            accepted: true,
            termsVersion: LEGAL_VERSION,
          }),
        });
        current = started.upload;
        setUpload(current);
        if (!current || !/^[a-f0-9]{32}$/.test(current.id))
          throw new Error(fallback);
        const chunkSize = Math.min(service.chunkBytes, 8 * 1024 * 1024);
        if (!Number.isSafeInteger(chunkSize) || chunkSize < 1)
          throw new Error(fallback);
        for (let offset = 0; offset < file.size; offset += chunkSize) {
          const end = Math.min(offset + chunkSize, file.size);
          const uploadId: string = current!.id;
          const result = await request(`/api/installer/${uploadId}`, {
            method: "PUT",
            headers: {
              "Content-Type": "application/octet-stream",
              "Upload-Offset": String(offset),
            },
            body: file.slice(offset, end),
          });
          if (
            result.upload?.received !== end ||
            result.upload?.id !== uploadId ||
            result.upload?.size !== file.size
          )
            throw new Error(fallback);
          current = result.upload;
          setUpload(current);
          setProgress(Math.round((end / file.size) * 100));
        }
      }
      if (!current) throw new Error(fallback);
      setPhase("Готовим установку");
      const result = await request(`/api/installer/${current.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!validInstallUrl(result.upload?.installUrl))
        throw new Error(fallback);
      setUpload(result.upload);
      setFile(null);
      setNow(Date.now());
      setMessage(
        "Всё готово. Нажмите «Установить» и подтвердите запрос iPhone.",
      );
    } catch (error) {
      if (mounted.current && !controller.current?.signal.aborted)
        setMessage(error instanceof Error ? error.message : fallback);
    } finally {
      controller.current = null;
      if (mounted.current) {
        setBusy(false);
        setPhase("");
      }
    }
  }

  async function remove() {
    if (!upload || busy) return;
    setBusy(true);
    setMessage("");
    try {
      await request(`/api/installer/${upload.id}`, { method: "DELETE" });
      setUpload(null);
      setFile(null);
      setAccepted(false);
      if (inputRef.current) inputRef.current.value = "";
      setMessage("Файл удалён. Ссылка установки больше не действует.");
    } catch (error) {
      if ((error as { code?: string })?.code === "UPLOAD_NOT_FOUND") {
        setUpload(null);
        setFile(null);
        setAccepted(false);
        setMessage("Срок хранения закончился. Можно загрузить новый файл.");
      } else setMessage(error instanceof Error ? error.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="personal-installer">
      <header className="installer-heading" data-reveal>
        <div>
          <span className="eyebrow">УСТАНОВЩИК TAPLI</span>
          <h1>
            Ваш IPA.
            <br />
            <span>На вашем iPhone.</span>
          </h1>
          <p>
            Войдите в аккаунт и выберите уже подписанный IPA. Tapli подготовит
            временную ссылку для установки.
          </p>
        </div>
        <div className="installer-illustration" aria-hidden="true">
          <div className="installer-file">
            <FileArchive size={40} strokeWidth={1.4} />
            <b>.ipa</b>
          </div>
          <span className="installer-transfer">
            <ArrowRight size={22} />
          </span>
          <div className="installer-phone">
            <Smartphone size={90} strokeWidth={1.2} />
            <span>
              <Check size={23} />
            </span>
          </div>
        </div>
      </header>

      <ol className="installer-stepper" aria-label="Этапы установки">
        {["Выберите IPA", "Подготовьте", "Установите"].map((label, index) => (
          <li
            key={label}
            className={index + 1 <= activeStep ? "active" : ""}
            aria-current={index + 1 === activeStep ? "step" : undefined}
          >
            <span>
              {index + 1 < activeStep ? <Check size={15} /> : index + 1}
            </span>
            {label}
          </li>
        ))}
      </ol>

      <div className="installer-layout">
        <section
          className="installer-workspace"
          aria-labelledby="ipa-upload-title"
        >
          <div className="installer-card-heading">
            <span className="installer-soft-icon">
              <UploadCloud size={23} />
            </span>
            <div>
              <h2 id="ipa-upload-title">Установить свой файл</h2>
              <p>В тестовом режиме — бесплатно</p>
              <p>
                Тариф после запуска оплаты: первая установка своего IPA
                бесплатно (один раз на аккаунт), каждая следующая — 299 ₽.
              </p>
            </div>
          </div>
          {checking ? (
            <p className="installer-status" role="status">
              <LoaderCircle className="installer-spinner" size={18} /> Проверяем
              доступ…
            </p>
          ) : !service ? (
            <div className="installer-notice">
              <p>Не удалось подключиться к установщику.</p>
              <button
                className="button button-secondary"
                onClick={() => void check()}
              >
                Проверить ещё раз
              </button>
            </div>
          ) : !service.enabled ? (
            <div className="installer-notice">
              <p>Установщик временно недоступен. Попробуйте позже.</p>
              <button
                className="button button-secondary"
                onClick={() => void check()}
              >
                Проверить ещё раз
              </button>
            </div>
          ) : !service.authenticated ? (
            <div className="installer-signin">
              <LockKeyhole size={28} />
              <h3>Ваше пространство для установки</h3>
              <p>
                Войдите в аккаунт, чтобы загрузить IPA и подготовить установку.
              </p>
              <Link
                className="button button-primary"
                href="/account?returnTo=%2Finstaller"
              >
                Войти и продолжить <ArrowRight size={17} />
              </Link>
            </div>
          ) : (
            <>
              {!upload && (
                <label
                  className={`installer-dropzone${file ? " selected" : ""}`}
                >
                  <input
                    ref={inputRef}
                    type="file"
                    accept=".ipa"
                    disabled={busy}
                    onChange={(event) => chooseFile(event.target.files?.[0])}
                    aria-label="Выбрать IPA-файл"
                  />
                  <span className="installer-file-symbol">
                    <FileArchive size={31} strokeWidth={1.5} />
                  </span>
                  <strong>{file ? file.name : "Выберите IPA-файл"}</strong>
                  <span>
                    {file
                      ? sizeLabel(file.size)
                      : "Из «Файлов» на iPhone или с компьютера"}
                  </span>
                  <b className="installer-choose">
                    {file ? "Выбрать другой" : "Выбрать файл"}
                  </b>
                </label>
              )}
              {upload && (
                <div className="installer-uploaded">
                  <span className="installer-file-symbol">
                    <FileArchive size={28} />
                  </span>
                  <div>
                    <strong>{upload.metadata?.title ?? upload.fileName}</strong>
                    <p>
                      {upload.metadata
                        ? `Версия ${upload.metadata.version ?? upload.metadata.bundleVersion}`
                        : upload.fileName}
                    </p>
                    <small>
                      {sizeLabel(upload.size)}
                      {upload.metadata?.minimumIos
                        ? ` · iOS ${upload.metadata.minimumIos}+`
                        : ""}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="installer-delete"
                    disabled={busy}
                    onClick={() => void remove()}
                    aria-label="Удалить загруженный файл"
                  >
                    <Trash2 size={20} />
                  </button>
                </div>
              )}
              {!upload && (
                <label className="installer-consent">
                  <input
                    type="checkbox"
                    checked={accepted}
                    disabled={busy}
                    onChange={(event) => setAccepted(event.target.checked)}
                  />
                  <span>
                    Принимаю <Link href="/legal/terms">условия сервиса</Link> и
                    ознакомлен с{" "}
                    <Link href="/legal/privacy">обработкой данных</Link>.
                    Разрешаю временно загрузить выбранный файл для установки.
                  </span>
                </label>
              )}
              {busy && (
                <div className="installer-progress" role="status">
                  <div>
                    <span>{phase || "Обрабатываем запрос"}</span>
                    {phase === "Загружаем IPA" && <b>{progress}%</b>}
                  </div>
                  {phase === "Загружаем IPA" && (
                    <progress
                      max={100}
                      value={progress}
                      aria-label="Прогресс загрузки IPA"
                    />
                  )}
                </div>
              )}
              {busy && phase === "Загружаем IPA" && (
                <button
                  type="button"
                  className="installer-cancel"
                  onClick={() => {
                    controller.current?.abort();
                    setMessage(
                      "Загрузка остановлена. Удалите неполный файл, чтобы начать заново.",
                    );
                  }}
                >
                  Остановить загрузку
                </button>
              )}
              {fileExpired ? (
                <div className="installer-notice">
                  <p>
                    Время хранения истекло. Удалите запись и загрузите файл
                    заново.
                  </p>
                </div>
              ) : installUrl ? (
                <a
                  href={installUrl}
                  className="button button-primary installer-main-action"
                >
                  <ArrowDownToLine size={20} /> Установить
                </a>
              ) : (
                <button
                  type="button"
                  className="button button-primary installer-main-action"
                  disabled={
                    busy ||
                    (!hasCompleteFile &&
                      (!file || !accepted || Boolean(upload)))
                  }
                  aria-busy={busy}
                  onClick={() => void prepare()}
                >
                  {busy ? (
                    <LoaderCircle size={19} className="installer-spinner" />
                  ) : (
                    <UploadCloud size={19} />
                  )}
                  {busy ? "Готовим установку…" : "Подготовить установку"}
                </button>
              )}
              {upload && !hasCompleteFile && !busy && !fileExpired && (
                <p className="installer-fineprint">
                  Загрузка не завершена. Удалите неполный файл, чтобы начать
                  заново.
                </p>
              )}
              {installUrl && (
                <p className="installer-link-expiry">
                  <Clock3 size={14} /> Ссылка действует ещё{" "}
                  {Math.max(1, Math.ceil((linkExpires - now) / 60000))} мин.
                  Новую ссылку можно получить, пока открыт доступ к файлу.
                </p>
              )}
              <p className="installer-fineprint">
                Открывайте установку в Safari на iPhone. После нажатия
                «Установить» подтвердите запрос устройства.
              </p>
            </>
          )}
          {message && (
            <p className="installer-feedback" role="status">
              {message}
            </p>
          )}
        </section>

        <aside className="installer-sidebar">
          <article className="installer-info">
            <span className="installer-soft-icon">
              <LockKeyhole size={22} />
            </span>
            <h2>Личный файл, временная ссылка</h2>
            <p>
              IPA не появится в каталоге. Когда загрузка закончится, файл можно
              удалить. Ссылка сразу перестанет действовать.
            </p>
            <dl>
              <div>
                <dt>Размер файла</dt>
                <dd>До {sizeLabel(service?.maxFileBytes ?? 1_000_000_000)}</dd>
              </div>
              <div>
                <dt>Доступ к файлу</dt>
                <dd>До {service?.retentionMinutes ?? 60} минут</dd>
              </div>
              <div>
                <dt>Ссылка установки</dt>
                <dd>До 15 минут</dd>
              </div>
            </dl>
            <p className="installer-fineprint">
              Срок доступа отсчитывается с начала загрузки. После перезапуска
              сервера файл нужно загрузить заново. По окончании срока доступ
              закрывается, очистка выполняется при следующем обращении к
              установщику.
            </p>
          </article>
          <article className="installer-signature">
            <CircleHelp size={22} />
            <div>
              <h3>Перед загрузкой</h3>
              <p>
                Нужен IPA с действующей подписью, подходящей вашему iPhone.
                Tapli не подписывает и не изменяет файл. Итоговое решение об
                установке принимает iOS.
              </p>
              <Link className="text-link" href="/legal/installation">
                Что важно знать <ArrowRight size={15} />
              </Link>
            </div>
          </article>
        </aside>
      </div>
    </div>
  );
}
