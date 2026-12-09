import { isOpaqueToken } from "./install-grants.ts";

export interface ManifestApp {
  bundleIdentifier: string;
  /** CFBundleVersion from the verified IPA, not its marketing version. */
  bundleVersion: string;
  title: string;
}

function parsedUrl(value: string): URL {
  if (typeof value !== "string") throw new Error("Invalid installation URL");
  try {
    return new URL(value);
  } catch {
    throw new Error("Invalid installation URL");
  }
}

function origin(value: string): string {
  const url = parsedUrl(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw new Error("Invalid public installation origin");
  return url.origin;
}

function xml(value: string, maxLength: number): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > maxLength ||
    /[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(
      value,
    )
  ) {
    throw new Error("Invalid application metadata");
  }
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[character]!,
  );
}

function deliveryUrl(
  publicOrigin: string,
  path: string,
  ticket: string,
): string {
  if (!isOpaqueToken(ticket))
    throw new Error("Invalid installation credential");
  const url = new URL(path, origin(publicOrigin));
  url.searchParams.set("ticket", ticket);
  return url.toString();
}

export function makePackageUrl(publicOrigin: string, ticket: string): string {
  return deliveryUrl(publicOrigin, "/api/install/package.ipa", ticket);
}

export function makeInstallUrl(
  publicOrigin: string,
  manifestTicket: string,
): string {
  return (
    "itms-services://?action=download-manifest&url=" +
    encodeURIComponent(
      deliveryUrl(publicOrigin, "/api/install/manifest.plist", manifestTicket),
    )
  );
}

/** Only emit an owned HTTPS proxy endpoint; never expose bucket/object paths.
 * Each authorized session gets its own manifest. Possession of this URL is a
 * bearer credential, not proof that the requesting iPhone belongs to the buyer.
 */
export function buildInstallManifest(
  app: ManifestApp,
  packageUrl: string,
  publicOrigin: string,
): string {
  const allowedOrigin = origin(publicOrigin);
  const url = parsedUrl(packageUrl);
  if (
    url.protocol !== "https:" ||
    url.origin !== allowedOrigin ||
    url.username ||
    url.password ||
    url.hash ||
    !["/api/install/package.ipa", "/api/install/package"].includes(
      url.pathname,
    ) ||
    [...url.searchParams.keys()].length !== 1 ||
    !url.searchParams.has("ticket") ||
    !isOpaqueToken(url.searchParams.get("ticket"))
  )
    throw new Error("Invalid package endpoint");
  if (
    typeof app.bundleIdentifier !== "string" ||
    app.bundleIdentifier.length > 255 ||
    !/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(app.bundleIdentifier)
  ) {
    throw new Error("Invalid bundle identifier");
  }
  const title = xml(app.title, 160);
  const bundleId = xml(app.bundleIdentifier, 255);
  const version = xml(app.bundleVersion, 64);
  const assetUrl = xml(url.toString(), 2048);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>items</key><array><dict>
<key>assets</key><array><dict><key>kind</key><string>software-package</string><key>url</key><string>${assetUrl}</string></dict></array>
<key>metadata</key><dict><key>bundle-identifier</key><string>${bundleId}</string><key>bundle-version</key><string>${version}</string><key>kind</key><string>software</string><key>title</key><string>${title}</string></dict>
</dict></array></dict></plist>`;
}
