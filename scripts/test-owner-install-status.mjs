import assert from "node:assert/strict";
import test from "node:test";
import { getOwnerInstallStatus } from "../src/server/owner-install-status.ts";

const signIn = { enabled: false, reason: "SIGN_IN_REQUIRED" };
const noAccess = { enabled: false, reason: "ACCESS_UNAVAILABLE" };
const temporary = { enabled: false, reason: "TEMPORARY_UNAVAILABLE" };
const inspect = (getStatus) =>
  getOwnerInstallStatus({ hasSession: true, getStatus });

test("a missing session requests sign-in without contacting the gateway", async () => {
  let calls = 0;
  const result = await getOwnerInstallStatus({
    hasSession: false,
    getStatus: async () => {
      calls++;
      return Response.json({ enabled: true });
    },
  });
  assert.deepEqual(result, signIn);
  assert.equal(calls, 0);
});

test("only the enabled flag leaves a successful upstream response", async () => {
  assert.deepEqual(
    await inspect(async () =>
      Response.json({
        enabled: true,
        fileId: "private-file",
        ticket: "secret",
      }),
    ),
    { enabled: true },
  );
  assert.deepEqual(
    await inspect(async () => Response.json({ enabled: false })),
    noAccess,
  );
});

test("expired authentication and denied access stay distinct without exposing error bodies", async () => {
  for (const [status, expected] of [
    [401, signIn],
    [403, noAccess],
    [404, noAccess],
    [429, temporary],
    [500, temporary],
    [503, temporary],
  ]) {
    const result = await inspect(async () =>
      Response.json(
        { fileId: "private-file", providerUrl: "https://private.example" },
        { status },
      ),
    );
    assert.deepEqual(result, expected);
    assert.equal(JSON.stringify(result).includes("private"), false);
  }
});

test("malformed or unexpected success data cannot report access", async () => {
  for (const value of [null, [], {}, { enabled: "true" }, { enabled: 1 }]) {
    assert.deepEqual(
      await inspect(async () => Response.json(value)),
      temporary,
    );
  }
  assert.deepEqual(
    await inspect(async () => new Response("not JSON")),
    temporary,
  );
  assert.deepEqual(
    await inspect(async () => new Response(null, { status: 204 })),
    temporary,
  );
  assert.deepEqual(
    await inspect(async () => new Response(new Uint8Array([0xff]))),
    temporary,
  );
});

test("oversized and failed response streams stay bounded and unavailable", async () => {
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(4097));
    },
    cancel() {
      cancelled = true;
    },
  });
  assert.deepEqual(
    await inspect(
      async () => new Response(body, { headers: { "content-length": "1" } }),
    ),
    temporary,
  );
  assert.equal(cancelled, true);
  assert.deepEqual(
    await inspect(
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new Error("private upstream failure"));
            },
          }),
        ),
    ),
    temporary,
  );
});

test("redirects and exceptions are sanitized, not followed or displayed", async () => {
  let calls = 0;
  assert.deepEqual(
    await inspect(async () => {
      calls++;
      return Response.redirect("https://private.example/token", 302);
    }),
    temporary,
  );
  assert.equal(calls, 1);
  assert.deepEqual(
    await inspect(async () => {
      throw new Error("private provider credential");
    }),
    temporary,
  );
});
