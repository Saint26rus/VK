import assert from "node:assert/strict";
import { checkedPackageResponse, parsePackageRange } from "../functions/tapli-install/checked-package-response.ts";

const MiB = 1024 * 1024;
const size = 1024 * MiB;
const headers = { "Cache-Control": "private, no-store" };
assert.deepEqual(parsePackageRange("bytes=0-0", size), { start: 0, end: 0 });
assert.deepEqual(parsePackageRange("bytes=-12", size), { start: size - 12, end: size - 1 });
assert.deepEqual(parsePackageRange("bytes=100-", size), { start: 100, end: size - 1 });
assert.deepEqual(parsePackageRange("bytes=0-9999999999", size), { start: 0, end: size - 1 });
for (const range of ["bytes=-0","bytes=-","bytes=5-3","bytes=1-2,4-5","bytes=9007199254740992-","bytes=1073741824-"]) assert.equal(parsePackageRange(range,size),null);
const chunk = new Uint8Array(MiB);
let reads = 0;
const large = new Response(new ReadableStream({
  pull(controller) {
    if (reads === 1024) controller.close();
    else { reads++; controller.enqueue(chunk); }
  }
}), {headers: {"Content-Length": String(size)}});
const result = await checkedPackageResponse(large,size,undefined,headers);
assert.ok(result);
assert.equal(result.headers.get("content-length"),String(size));
let received = 0;
for await (const part of result.body) received += part.byteLength;
assert.equal(received,size);
assert.equal(reads,1024);

const reply = (bytes, length, status=200, range) => new Response(new Uint8Array(bytes), {
  status, headers: {"Content-Length": String(length), ...(range ? {"Content-Range":range} : {})}
});
const ranged = await checkedPackageResponse(reply(4,4,206,"bytes 6-9/10"),10,"bytes=-4",headers);
assert.ok(ranged);
assert.equal(ranged.status,206);
assert.equal((await ranged.arrayBuffer()).byteLength,4);
assert.equal(await checkedPackageResponse(reply(4,4,206,"bytes 0-3/10"),10,"bytes=-4",headers),null);
assert.equal(await checkedPackageResponse(reply(4,4,200),10,"bytes=-4",headers),null);
assert.equal(await checkedPackageResponse(reply(4,4),10,undefined,headers),null);
assert.equal(await checkedPackageResponse(reply(4,4,200,"bytes 0-3/4"),4,undefined,headers),null);
const truncated = await checkedPackageResponse(reply(3,4),4,undefined,headers);
await assert.rejects(truncated.arrayBuffer(), /PACKAGE_TRUNCATED/);
const oversized = await checkedPackageResponse(reply(5,4),4,undefined,headers);
await assert.rejects(oversized.arrayBuffer(), /PACKAGE_TOO_LARGE/);
let cancelled = false;
const source = new Response(new ReadableStream({
  pull(c) { c.enqueue(chunk); },
  cancel() { cancelled = true; }
}), {headers: {"Content-Length":String(size)}});
const cancellable = await checkedPackageResponse(source,size,undefined,headers);
await cancellable.body.cancel();
assert.equal(cancelled,true);
console.log("PASS: synthetic 1 GiB streaming, range validation, truncation, overflow, cancellation");
