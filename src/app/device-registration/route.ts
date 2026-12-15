import {
  randomBytes,
  randomUUID,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { execFile } from "node:child_process";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const path = "/device-registration";
const cookieName = "__Host-tapli-device-pilot";
const ttl = 10 * 60 * 1000;
const allowedOrigins = new Set([
  "https://tapliapp.ru",
  "https://applo-store-demo.onrender.com",
]);
type Session = {
  origin: string;
  nonce: string;
  challenge: string;
  expires: number;
  received: boolean;
};
const shared = globalThis as typeof globalThis & {
  tapliRegistrationPilot?: Map<string, Session>;
};
const sessions = (shared.tapliRegistrationPilot ??= new Map());
let verifying = 0;
const headers = {
  "Cache-Control": "no-store, private",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
};
function response(
  body: string,
  status = 200,
  extra: Record<string, string> = {},
) {
  return new Response(body, {
    status,
    headers: {
      ...headers,
      "Content-Type": "text/plain; charset=utf-8",
      ...extra,
    },
  });
}
function origin(req: Request) {
  const host = req.headers.get("host")?.toLowerCase();
  const candidate = "https://" + host;
  const pilotOrigin = process.env.RENDER_EXTERNAL_URL;
  if (
    process.env.TAPLI_DEVICE_PILOT_ISOLATED === "1" &&
    pilotOrigin &&
    /^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(pilotOrigin)
  ) {
    return candidate === pilotOrigin ? candidate : null;
  }
  return allowedOrigins.has(candidate) ? candidate : null;
}
function enabled() {
  const key = process.env.TAPLI_DEVICE_PILOT_KEY;
  return key && key.length >= 32 ? key : null;
}
function token() {
  return randomBytes(32).toString("hex");
}
function prune() {
  for (const [id, value] of sessions) {
    if (value.expires <= Date.now()) sessions.delete(id);
  }
}
function browserSession(req: Request, host: string) {
  const id = req.headers
    .get("cookie")
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(cookieName + "="))
    ?.slice(cookieName.length + 1);
  const session =
    id && /^[a-f0-9]{64}$/.test(id) ? sessions.get(id) : undefined;
  return session?.origin === host && session.expires > Date.now()
    ? session
    : undefined;
}
function equal(a: string, b: string) {
  return timingSafeEqual(
    createHash("sha256").update(a).digest(),
    createHash("sha256").update(b).digest(),
  );
}
function html(content: string) {
  return response(
    `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Tapli — тест регистрации iPhone</title><style>body{background:#10141c;color:#f5f7fb;font:17px system-ui;margin:0;padding:24px}main{max-width:460px;margin:32px auto}h1{font-size:30px}p,label{line-height:1.55}input[type=password]{box-sizing:border-box;width:100%;padding:14px;font:inherit;border:1px solid #77839b;border-radius:12px;background:#1f2937;color:white}button,.action{display:block;box-sizing:border-box;width:100%;margin:20px 0;padding:14px;border:0;border-radius:12px;background:#b9d5ff;color:#10203a;font:600 17px system-ui;text-align:center;text-decoration:none}a{color:#b9d5ff}small{color:#bcc5d4}</style><main><h1>Tapli · регистрация iPhone</h1>${content}<p><small>Закрытый тест. Не активирует подписку, не устанавливает приложения и не регистрирует устройство в Apple Developer.</small></p></main></html>`,
    200,
    { "Content-Type": "text/html; charset=utf-8" },
  );
}
function profile(session: Session) {
  // Both origin and nonce are generated from fixed allowlisted values.
  const callback =
    session.origin + path + "?step=callback&amp;nonce=" + session.nonce;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadType</key><string>Profile Service</string>
<key>PayloadVersion</key><integer>1</integer>
<key>PayloadIdentifier</key><string>ru.tapliapp.device-registration.pilot</string>
<key>PayloadUUID</key><string>${randomUUID().toUpperCase()}</string>
<key>PayloadDisplayName</key><string>Tapli — тест регистрации</string>
<key>PayloadOrganization</key><string>Tapli</string>
<key>PayloadDescription</key><string>Однократная передача UDID для проверки связи. Не управляет устройством.</string>
<key>PayloadContent</key><dict>
<key>URL</key><string>${callback}</string>
<key>DeviceAttributes</key><array><string>UDID</string></array>
<key>Challenge</key><string>${session.challenge}</string>
</dict></dict></plist>`;
}
async function boundedBody(req: Request, limit: number) {
  const declared = req.headers.get("content-length");
  if (
    declared !== null &&
    (!/^\d+$/.test(declared) || Number(declared) > limit)
  )
    throw Error("body");
  const reader = req.body?.getReader();
  if (!reader) throw Error("body");
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw Error("body");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) throw Error("body");
  return Buffer.concat(chunks, total);
}
async function signedContent(body: Buffer): Promise<string> {
  // Only test the CMS signature's integrity. -noverify deliberately does NOT
  // establish that the signing certificate belongs to an Apple device.
  // Never authorize installs, persist identifiers, or grant access from this.
  if (verifying >= 4) throw Error("busy");
  verifying++;
  try {
    return await new Promise<string>((resolve, reject) => {
      const child = execFile(
        "openssl",
        ["cms", "-verify", "-inform", "DER", "-binary", "-noverify"],
        { encoding: "utf8", timeout: 3000, maxBuffer: 64 * 1024 },
        (err, stdout) => (err ? reject(Error("cms")) : resolve(stdout)),
      );
      child.stdin?.on("error", () => {});
      child.stdin?.end(body);
    });
  } finally {
    verifying--;
  }
}
function singleField(xml: string, key: "UDID" | "CHALLENGE") {
  const pattern = new RegExp(
    "<key>\\s*" + key + "\\s*</key>\\s*<string>([A-Fa-f0-9-]+)</string>",
    "g",
  );
  const fields = [...xml.matchAll(pattern)];
  return fields.length === 1 ? fields[0][1] : null;
}
export async function GET(req: Request) {
  const host = origin(req);
  if (!enabled() || !host) return response("Not found", 404);
  prune();
  const step = new URL(req.url).searchParams.get("step");
  const session = browserSession(req, host);
  if (step === "profile") {
    if (!session || session.received)
      return response("Сессия истекла. Начните заново.", 410);
    return response(profile(session), 200, {
      "Content-Type": "application/x-apple-aspen-config",
      "Content-Disposition":
        'attachment; filename="Tapli-Device-Registration.mobileconfig"',
    });
  }
  if (step) return response("Not found", 404);
  if (session?.received)
    return html(
      "<p><strong>Ответ с UDID получен.</strong></p><p>Целостность CMS-подписи проверена, но принадлежность сертификата Apple не подтверждена. Сам UDID не сохраняется и не показывается. Это результат проверки канала, а не регистрация устройства.</p><p>Удалите тестовый профиль, если он остался в настройках.</p>",
    );
  if (session)
    return html(
      '<p>Откройте настройки iPhone → «Профиль загружен» → «Установить». Профиль не подписан Tapli, это ожидаемо для закрытого теста.</p><a class="action" href="?step=profile">Скачать профиль повторно</a><a href="/device-registration">Проверить результат</a><p>Сессия действует 10 минут.</p>',
    );
  return html(
    '<p>С вашего iPhone будет запрошен только UDID — уникальный идентификатор устройства. Он нужен для проверки передачи данных и не сохраняется. Результат проверки хранится в памяти сервера не более 10 минут.</p><form method="post" action="/device-registration"><label>Код доступа к тесту<input type="password" name="key" required maxlength="256" autocomplete="off"></label><p><label><input type="checkbox" name="consent" value="yes" required> Я согласен на однократную передачу UDID для этого теста.</label></p><button type="submit">Скачать профиль Tapli</button></form><p>Не запрашиваем Apple ID, пароль, IMEI, номер телефона, сертификаты или доступ к управлению iPhone.</p>',
  );
}
export async function POST(req: Request) {
  const host = origin(req);
  const key = enabled();
  if (!key || !host) return response("Not found", 404);
  prune();
  const params = new URL(req.url).searchParams;
  if (params.get("step") === "callback") {
    const nonce = params.get("nonce");
    const session =
      nonce && /^[a-f0-9]{64}$/.test(nonce)
        ? [...sessions.values()].find(
            (s) => s.origin === host && s.nonce === nonce && !s.received,
          )
        : undefined;
    if (!session) return response("Invalid or expired session", 410);
    try {
      const xml = await signedContent(await boundedBody(req, 64 * 1024));
      const challenge = singleField(xml, "CHALLENGE");
      const udid = singleField(xml, "UDID");
      if (
        !challenge ||
        !equal(challenge, session.challenge) ||
        !udid ||
        !/^(?:[a-f0-9]{40}|[a-f0-9]{8}-[a-f0-9]{16})$/i.test(udid) ||
        session.received ||
        session.expires <= Date.now()
      )
        return response("Invalid response", 400);
      // No raw UDID, no certificate, no account binding, no durable storage.
      session.received = true;
      return response("", 301, { Location: host + path });
    } catch {
      return response("Invalid CMS response", 400);
    }
  }
  if (params.has("step")) return response("Not found", 404);
  if (
    req.headers.get("origin") !== host ||
    (req.headers.get("sec-fetch-site") &&
      req.headers.get("sec-fetch-site") !== "same-origin") ||
    !req.headers
      .get("content-type")
      ?.startsWith("application/x-www-form-urlencoded")
  )
    return response("Forbidden", 403);
  try {
    const form = new URLSearchParams(
      (await boundedBody(req, 2048)).toString("utf8"),
    );
    const submitted = form.get("key");
    if (
      form.get("consent") !== "yes" ||
      !submitted ||
      submitted.length > 256 ||
      !equal(submitted, key)
    )
      return response("Неверный код или нет согласия.", 403);
    if (sessions.size >= 16) return response("Тест временно занят.", 429);
    const id = token();
    sessions.set(id, {
      origin: host,
      nonce: token(),
      challenge: token(),
      expires: Date.now() + ttl,
      received: false,
    });
    return response("", 303, {
      Location: host + path + "?step=profile",
      "Set-Cookie":
        cookieName +
        "=" +
        id +
        "; Max-Age=600; Path=/; Secure; HttpOnly; SameSite=Lax",
    });
  } catch {
    return response("Invalid request", 400);
  }
}
