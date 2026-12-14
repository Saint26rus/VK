import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { apps } from "../src/lib/catalog.ts";
import {
  buildInstallManifest,
  makePackageUrl,
} from "../src/server/install-manifest.ts";

const root = new URL("../", import.meta.url);
const builds = JSON.parse(
  await readFile(new URL("src/server/catalog-builds.json", root), "utf8"),
);
const output = new URL("src/server/manifests/", root);
const checkOnly = process.argv.includes("--check");
if (!checkOnly) await mkdir(output, { recursive: true });
async function save(name, value) {
  const file = new URL(name, output);
  if (checkOnly) {
    if ((await readFile(file, "utf8")) !== value)
      throw new Error(`Stale manifest artifact: ${name}`);
  } else await writeFile(file, value);
}
const publicOrigin = "https://applo-store-demo.onrender.com";
const previewToken = "A".repeat(43);
let withMetadata = 0;
const index = [];

if (
  builds.length !== apps.length ||
  new Set(builds.map((build) => build.appId)).size !== apps.length
)
  throw new Error("Catalog/build inventory mismatch");

for (const build of builds) {
  const app = apps.find((item) => item.id === build.appId);
  if (!app || !/^[a-z0-9-]+$/.test(app.id))
    throw new Error("Unknown catalog application");
  const checked = build.manifestStatus === "metadata-read";
  if (checked && (!build.bundleIdentifier || !build.bundleVersion))
    throw new Error("Incomplete checked build metadata");
  if (build.installationVerified !== false)
    throw new Error(
      "Review installation readiness before changing this generator",
    );
  let xml = buildInstallManifest(
    {
      bundleIdentifier: checked ? build.bundleIdentifier : "pending.metadata",
      bundleVersion: checked ? build.bundleVersion : "PENDING_BUILD",
      title: app.name,
    },
    // Private drafts retain the existing compatible route. Real sessions
    // use the .ipa filename endpoint.
    makePackageUrl(publicOrigin, previewToken).replace(
      "/api/install/package.ipa",
      "/api/install/package",
    ),
    publicOrigin,
  ).replace(`ticket=${previewToken}`, "ticket={{DOWNLOAD_TICKET}}");
  if (!checked)
    xml = xml
      .replace(
        "<string>pending.metadata</string>",
        "<string>{{BUNDLE_IDENTIFIER}}</string>",
      )
      .replace(
        "<string>PENDING_BUILD</string>",
        "<string>{{CF_BUNDLE_VERSION}}</string>",
      );
  const note = checked
    ? "DRAFT TEMPLATE: catalog inventory metadata; installation and signing are not verified."
    : "INCOMPLETE TEMPLATE: IPA metadata required; never issue this file for installation.";
  xml = xml.replace("<plist", `<!-- ${note} -->\n<plist`);
  await save(`${app.id}.plist.template`, xml + "\n");
  index.push({
    appId: app.id,
    title: app.name,
    template: `${app.id}.plist.template`,
    metadataStatus: build.manifestStatus,
    installationEnabled: false,
  });
  if (checked) withMetadata++;
}
const files = (await readdir(output)).filter((file) =>
  file.endsWith(".plist.template"),
);
if (files.length !== apps.length)
  throw new Error("Unexpected manifest template files");
await save("index.json", JSON.stringify(index, null, 2) + "\n");
console.log(
  `${files.length} private templates in ${fileURLToPath(output)}: ${withMetadata} with IPA metadata, ${files.length - withMetadata} awaiting metadata. No installation tickets issued.`,
);
