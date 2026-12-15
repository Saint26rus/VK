import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GET, POST } from "../src/app/device-registration/route.ts";

const host = "tapliapp.ru";
const url = "https://" + host + "/device-registration";
const key = "test-only-device-registration-pilot-key";
const request = (suffix = "", init = {}) =>
  new Request(url + suffix, { ...init, headers: { host, ...init.headers } });
const form = (data, origin = "https://" + host) =>
  request("", {
    method: "POST",
    headers: { origin, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(data).toString(),
  });
const dir = mkdtempSync(join(tmpdir(), "tapli-device-pilot-"));
try {
  delete process.env.TAPLI_DEVICE_PILOT_KEY;
  assert.equal((await GET(request())).status, 404);
  process.env.TAPLI_DEVICE_PILOT_KEY = key;
  assert.equal(
    (await GET(request("", { headers: { host: "other.example" } }))).status,
    404,
  );
  assert.equal((await POST(form({ key }))).status, 403);
  assert.equal(
    (await POST(form({ key, consent: "yes" }, "https://other.example"))).status,
    403,
  );
  assert.equal(
    (await POST(form({ key: "wrong", consent: "yes" }))).status,
    403,
  );
  const started = await POST(form({ key, consent: "yes" }));
  assert.equal(started.status, 303);
  const setCookie = started.headers.get("set-cookie");
  assert.match(setCookie, /HttpOnly; SameSite=Lax/);
  const cookie = setCookie.split(";")[0];
  const downloaded = await GET(
    request("?step=profile", { headers: { cookie } }),
  );
  assert.equal(downloaded.status, 200);
  assert.equal(
    downloaded.headers.get("content-type"),
    "application/x-apple-aspen-config",
  );
  const xml = await downloaded.text();
  assert.match(xml, /<key>PayloadType<\/key><string>Profile Service<\/string>/);
  assert.match(
    xml,
    /<key>DeviceAttributes<\/key><array><string>UDID<\/string><\/array>/,
  );
  assert.doesNotMatch(
    xml,
    /<string>(IMEI|SERIAL|PRODUCT|VERSION|DEVICE_NAME)<\/string>/,
  );
  const nonce = xml.match(/nonce=([a-f0-9]{64})/)[1];
  const challenge = xml.match(/<key>Challenge<\/key><string>([a-f0-9]{64})/)[1];
  assert.notEqual(nonce, challenge);
  assert.equal((await GET(request("?step=profile"))).status, 410);
  const callback = (body, id = nonce) =>
    POST(
      request("?step=callback&nonce=" + id, {
        method: "POST",
        headers: { "content-type": "application/pkcs7-signature" },
        body,
      }),
    );
  assert.equal((await callback("not CMS")).status, 400);
  assert.equal((await callback("not CMS", "1".repeat(64))).status, 410);
  assert.equal((await callback(Buffer.alloc(65537))).status, 400);
  // A synthetic signer tests the transport only, not Apple device identity.
  const cert = join(dir, "cert.pem");
  const privateKey = join(dir, "key.pem");
  const file = join(dir, "attributes.plist");
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=Tapli Synthetic Test",
      "-keyout",
      privateKey,
      "-out",
      cert,
    ],
    { stdio: "ignore" },
  );
  const syntheticUdid = "01234567-0123456789ABCDEF";
  const signed = (token) => {
    writeFileSync(
      file,
      '<?xml version="1.0"?><plist version="1.0"><dict><key>UDID</key><string>' +
        syntheticUdid +
        "</string><key>CHALLENGE</key><string>" +
        token +
        "</string></dict></plist>",
    );
    return execFileSync("openssl", [
      "cms",
      "-sign",
      "-binary",
      "-nodetach",
      "-in",
      file,
      "-signer",
      cert,
      "-inkey",
      privateKey,
      "-outform",
      "DER",
    ]);
  };
  assert.equal((await callback(signed("2".repeat(64)))).status, 400);
  const result = await callback(signed(challenge));
  assert.equal(result.status, 301);
  assert.equal(result.headers.get("location"), url);
  assert.equal((await callback(signed(challenge))).status, 410);
  const status = await (await GET(request("", { headers: { cookie } }))).text();
  assert.match(status, /Ответ с UDID получен/);
  assert.match(status, /принадлежность сертификата Apple не подтверждена/);
  assert.doesNotMatch(status, new RegExp(syntheticUdid));
  assert.doesNotMatch(
    await (await GET(request())).text(),
    /Ответ с UDID получен/,
  );
  assert.equal(
    (await GET(request("?step=profile", { headers: { cookie } }))).status,
    410,
  );
  console.log("Device registration transport pilot: synthetic tests passed.");
} finally {
  delete process.env.TAPLI_DEVICE_PILOT_KEY;
  rmSync(dir, { recursive: true, force: true });
}
