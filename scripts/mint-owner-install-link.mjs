import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
} from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const args = new Map();
for (let index = 2; index < process.argv.length; index++) {
  const flag = process.argv[index];
  if (flag === "--init") args.set(flag, true);
  else if (["--key", "--manifest", "--app", "--out"].includes(flag)) {
    if (!process.argv[index + 1] || process.argv[index + 1].startsWith("--"))
      throw new Error("Missing command argument");
    args.set(flag, process.argv[++index]);
  } else throw new Error("Unknown command argument");
}
function privatePath(value) {
  if (typeof value !== "string") throw new Error("Private path required");
  const path = resolve(value);
  const local = relative(repo, path);
  if (!(local === ".." || local.startsWith(`..${sep}`) || isAbsolute(local)))
    throw new Error(
      "Keep private keys and signed links outside the repository",
    );
  return path;
}
const keyPath = privatePath(args.get("--key"));
const publicPath = new URL(
  "../public/install-assets/owner-test-public-key.json",
  import.meta.url,
);
function publicFields(key) {
  const jwk = createPublicKey(key).export({ format: "jwk" });
  if (jwk.kty !== "EC" || jwk.crv !== "P-256" || jwk.d)
    throw new Error("Owner test requires a P-256 public key");
  return {
    kty: jwk.kty,
    crv: jwk.crv,
    x: jwk.x,
    y: jwk.y,
    key_ops: ["verify"],
    ext: true,
  };
}
if (args.get("--init")) {
  await mkdir(dirname(keyPath), { recursive: true, mode: 0o700 });
  const { privateKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  await writeFile(
    keyPath,
    privateKey.export({ format: "pem", type: "pkcs8" }),
    { mode: 0o600, flag: "wx" },
  );
  await mkdir(dirname(fileURLToPath(publicPath)), { recursive: true });
  await writeFile(
    publicPath,
    JSON.stringify(publicFields(privateKey), null, 2) + "\n",
  );
  console.log(
    "Private owner-test key created outside Git; public verification key written.",
  );
  process.exit(0);
}
const privateKey = createPrivateKey(await readFile(keyPath));
const expectedKey = publicFields(privateKey);
const installedKey = JSON.parse(await readFile(publicPath, "utf8"));
for (const name of ["kty", "crv", "x", "y"])
  if (installedKey[name] !== expectedKey[name])
    throw new Error("Signing key does not match the deployed public key");
let record;
try {
  record = JSON.parse(
    await readFile(privatePath(args.get("--manifest")), "utf8"),
  );
} catch {
  throw new Error("Cannot read the private manifest reference");
}
const appId = args.get("--app");
const builds = JSON.parse(
  await readFile(
    new URL("../src/server/catalog-builds.json", import.meta.url),
    "utf8",
  ),
);
const build = builds.find(
  (item) => item.appId === appId && item.manifestStatus === "metadata-read",
);
if (!build || !build.bundleIdentifier || !build.bundleVersion)
  throw new Error("Read the IPA metadata before issuing an owner test link");
let manifest;
try {
  manifest = new URL(record.manifestUrl);
} catch {
  throw new Error("Invalid private manifest reference");
}
const manifestExpiry = Date.parse(manifest.searchParams.get("se") || "");
const packageExpiry = Date.parse(record.packageExpiresAt || "");
if (
  manifest.protocol !== "https:" ||
  manifest.username ||
  manifest.password ||
  manifest.port ||
  manifest.hash ||
  !/^[a-z0-9-]+\.oaiusercontent\.com$/i.test(manifest.hostname) ||
  !/^\/files\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\/raw$/i.test(
    manifest.pathname,
  ) ||
  manifest.searchParams.getAll("se").length !== 1 ||
  !manifest.searchParams.get("sig") ||
  !Number.isFinite(manifestExpiry) ||
  !Number.isFinite(packageExpiry)
)
  throw new Error(
    "Verified temporary HTTPS manifest/package references required",
  );
const now = Date.now();
const expiresAt = Math.min(now + 30 * 60 * 1000, manifestExpiry, packageExpiry);
if (expiresAt - now < 90 * 1000)
  throw new Error(
    "Temporary references have too little lifetime; refresh them first",
  );
const payload = {
  v: 1,
  purpose: "owner-installation-test",
  appId,
  bundleIdentifier: build.bundleIdentifier,
  bundleVersion: build.bundleVersion,
  manifestUrl: manifest.href,
  issuedAt: now,
  expiresAt,
};
const bytes = Buffer.from(JSON.stringify(payload));
const signature = sign("sha256", bytes, {
  key: privateKey,
  dsaEncoding: "ieee-p1363",
});
const fragment =
  bytes.toString("base64url") + "." + signature.toString("base64url");
const link =
  "https://applo-store-demo.onrender.com/install/" +
  encodeURIComponent(appId) +
  "#test=" +
  fragment;
const output = privatePath(args.get("--out"));
await mkdir(dirname(output), { recursive: true, mode: 0o700 });
await writeFile(output, link + "\n", { mode: 0o600 });
await chmod(output, 0o600);
console.log(
  `Owner test link saved privately for ${appId}; expires ${new Date(expiresAt).toISOString()}. No customer entitlement created.`,
);
