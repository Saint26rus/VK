import assert from "node:assert/strict";
import { createBuyerAuthenticator } from "../src/server/buyer-auth.ts";

const userId = "00000000-0000-4000-8000-000000000001";
const settings = {
  projectUrl: "https://auth.example",
  publishableKey: "sb_publishable_fixture",
};
const valid = {
  id: userId,
  role: "authenticated",
  is_anonymous: false,
};
let calls = 0;
let response = () => Response.json(valid);
const authenticate = createBuyerAuthenticator({
  ...settings,
  fetcher: async (url, init) => {
    calls++;
    assert.equal(String(url), "https://auth.example/auth/v1/user");
    assert.equal(init.headers.apikey, settings.publishableKey);
    assert.equal(init.headers.authorization, "Bearer fixture.token.signature");
    assert.equal(init.cache, "no-store");
    assert.equal(init.redirect, "error");
    return response();
  },
});
const request = (authorization) =>
  new Request("https://tapli.example", {
    headers: authorization ? { authorization } : {},
  });
const bearer = request("Bearer fixture.token.signature");
assert.equal(await authenticate(request()), null);
const invalidKeyRequest = request("Bearer sb_publishable_fixture");
assert.equal(await authenticate(invalidKeyRequest), null);
assert.equal(calls, 0);
assert.equal(await authenticate(bearer), userId);
for (const record of [
  { ...valid, is_anonymous: true },
  { ...valid, is_anonymous: undefined },
  { ...valid, role: "service_role" },
  { ...valid, id: "invalid" },
  { user_metadata: { id: userId, role: "authenticated" } },
  null,
]) {
  response = () => Response.json(record);
  assert.equal(await authenticate(bearer), null);
}
response = () => new Response(null, { status: 401 });
assert.equal(await authenticate(bearer), null);
response = () => new Response("bad json");
assert.equal(await authenticate(bearer), null);
response = () => {
  throw new Error("network unavailable");
};
assert.equal(await authenticate(bearer), null);
assert.throws(() =>
  createBuyerAuthenticator({ ...settings, projectUrl: "http://auth.example" }),
);
const secretSettings = { ...settings, publishableKey: "sb_secret_fixture" };
assert.throws(() => createBuyerAuthenticator(secretSettings));
console.log("PASS: verified buyer identity and fail-closed authorization");
