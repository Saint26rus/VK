import { expect, test } from "@playwright/test";

const ticket = "A".repeat(43);

function expectPrivateHeaders(headers: Record<string, string>) {
  expect(headers["cache-control"]).toContain("private");
  expect(headers["cache-control"]).toContain("no-store");
  expect(headers["cache-control"]).toContain("max-age=0");
  expect(headers.pragma).toBe("no-cache");
  expect(headers["referrer-policy"]).toBe("no-referrer");
  const robots = headers["x-robots-tag"] || "";
  for (const value of ["noindex", "nofollow", "noarchive"])
    expect(robots).toContain(value);
  expect(headers.location).toBeUndefined();
}

test("installation session creation cannot trust client claims or issue an unconfigured grant", async ({
  request,
}) => {
  const response = await request.post("/api/install/sessions", {
    data: {
      userId: "another-user",
      orderItemId: "another-item",
      paid: true,
      trialClaimValid: true,
      ticket,
    },
  });
  expect(response.status()).toBe(503);
  expectPrivateHeaders(response.headers());
  const body = await response.text();
  expect(JSON.parse(body)).toMatchObject({
    code: "INSTALLATION_NOT_CONFIGURED",
  });
  expect(body).not.toContain(ticket);
  expect(body).not.toContain("another-user");
});

test("manifest and package reads fail closed without leaking or caching installation tickets", async ({
  request,
}) => {
  for (const path of ["/api/install/manifest", "/api/install/package"]) {
    const response = await request.get(path + "?ticket=" + ticket);
    expect(response.status()).toBe(503);
    expectPrivateHeaders(response.headers());
    expect(response.headers()["content-type"]).toContain("application/json");
    const body = await response.text();
    expect(JSON.parse(body)).toMatchObject({
      code: "INSTALLATION_NOT_CONFIGURED",
    });
    expect(body).not.toContain(ticket);
    expect(body).not.toContain(".ipa");
  }
});

test("installer HEAD and Range requests cannot activate access while delivery is disabled", async ({
  request,
}) => {
  for (const path of ["/api/install/manifest", "/api/install/package"]) {
    const head = await request.head(path + "?ticket=" + ticket);
    expect(head.status()).toBe(503);
    expectPrivateHeaders(head.headers());
    expect(await head.body()).toHaveLength(0);
    const range = await request.get(path + "?ticket=" + ticket, {
      headers: { Range: "bytes=0-1023" },
    });
    expect(range.status()).toBe(503);
    expectPrivateHeaders(range.headers());
    expect(range.headers()["content-range"]).toBeUndefined();
  }
});
