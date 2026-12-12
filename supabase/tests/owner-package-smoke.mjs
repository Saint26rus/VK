import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readVerifiedPackage } from "../functions/tapli-owner-install/verified-package.ts";

const body = new TextEncoder().encode("owner test payload");
const sha = createHash("sha256").update(body).digest("hex");
const response = (bytes, headers = {}, status = 200) =>
  new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.slice(0, 3));
      controller.enqueue(bytes.slice(3));
      controller.close();
    },
  }), { headers, status });

const good = await readVerifiedPackage(response(body), body.length, sha);
assert.equal(good.ok, true);
assert.deepEqual(good.bytes, body);
assert.equal((await readVerifiedPackage(response(body, {"Content-Length": String(body.length)}),body.length,sha)).ok,true);
assert.equal((await readVerifiedPackage(response(body, {"Content-Length": "1"}),body.length,sha)).reason,"PACKAGE_METADATA_INVALID");
assert.equal((await readVerifiedPackage(response(body.slice(0,-1)),body.length,sha)).reason,"PACKAGE_BODY_TRUNCATED");
assert.equal((await readVerifiedPackage(response(new Uint8Array(body.length+1)),body.length,sha)).reason,"PACKAGE_BODY_TOO_LARGE");
assert.equal((await readVerifiedPackage(response(new Uint8Array(body.length)),body.length,sha)).reason,"PACKAGE_HASH_MISMATCH");
assert.equal((await readVerifiedPackage(response(body),65*1024*1024,sha)).reason,"PACKAGE_METADATA_INVALID");
assert.equal((await readVerifiedPackage(response(body,{"Content-Range":"bytes 0-1/20"},206),body.length,sha)).reason,"PACKAGE_METADATA_INVALID");
console.log("PASS: headerless IPA integrity, known length, corruption, truncation, overflow, response status and size limit");
