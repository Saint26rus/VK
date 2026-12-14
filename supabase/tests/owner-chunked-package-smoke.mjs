import assert from "node:assert/strict";
import { checkedPackageResponse } from "../functions/tapli-owner-install/checked-package-response.ts";

const headers = { "Cache-Control": "private, no-store" };
const reply = (count, extra = {}, status = 200) =>
  new Response(new Uint8Array(count), { status, headers: extra });

const full = await checkedPackageResponse(reply(4), 4, undefined, headers);
assert.ok(full);
assert.equal(full.headers.get("content-length"), "4");
assert.equal((await full.arrayBuffer()).byteLength, 4);
const range = await checkedPackageResponse(
  reply(2, { "Content-Range": "bytes 2-3/4" }, 206),
  4, "bytes=2-3", headers,
);
assert.ok(range);
assert.equal(range.status, 206);
assert.equal(range.headers.get("content-length"), "2");
assert.equal((await range.arrayBuffer()).byteLength, 2);
assert.equal(await checkedPackageResponse(
  reply(4, { "Content-Length": "3" }), 4, undefined, headers,
), null);
assert.equal(await checkedPackageResponse(
  reply(4, { "Content-Encoding": "gzip" }), 4, undefined, headers,
), null);
assert.equal(await checkedPackageResponse(
  reply(2, { "Content-Range": "bytes 0-1/4" }, 206),
  4, "bytes=2-3", headers,
), null);
const short = await checkedPackageResponse(reply(3), 4, undefined, headers);
assert.ok(short);
await assert.rejects(short.arrayBuffer(), /PACKAGE_TRUNCATED/);
const long = await checkedPackageResponse(reply(5), 4, undefined, headers);
assert.ok(long);
await assert.rejects(long.arrayBuffer(), /PACKAGE_TOO_LARGE/);
console.log("PASS: missing length, correct range, contradictory framing, truncation and overflow");
