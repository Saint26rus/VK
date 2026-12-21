import assert from "node:assert/strict";
import test from "node:test";
import { apps } from "../src/lib/catalog.ts";
import { getInstallReturnTo } from "../src/lib/account-return.ts";

test("each catalog installation page can be restored after sign-in", () => {
  for (const app of apps) {
    const path = `/install/${app.id}`;
    assert.equal(
      getInstallReturnTo(`?returnTo=${encodeURIComponent(path)}`),
      path,
    );
  }
});

test("the cart and personal installer are exact safe post-login destinations", () => {
  assert.equal(getInstallReturnTo("?returnTo=%2Fcheckout"), "/checkout");
  assert.equal(getInstallReturnTo("?returnTo=%2Finstaller"), "/installer");
  for (const value of [
    "/installer/",
    "/installer?next=evil",
    "/installer#token",
    "/checkout/?dest=evil",
    "/checkout?order=other",
    "/checkout#order",
  ])
    assert.equal(
      getInstallReturnTo(`?returnTo=${encodeURIComponent(value)}`),
      null,
    );
});

test("external, ambiguous and non-catalog destinations cannot redirect a buyer", () => {
  for (const value of [
    "https://example.com/install/max",
    "//example.com/install/max",
    "javascript:alert(1)",
    "/install/max/",
    "/install/unknown-app",
    "/install/sber",
    "/install/../max",
    "/install/max?next=evil",
    "/install/max#token",
    "/install/max\n",
    "\\install\\max",
    "%2Finstall%2Fmax",
  ]) {
    assert.equal(
      getInstallReturnTo(`?returnTo=${encodeURIComponent(value)}`),
      null,
      value,
    );
  }
  assert.equal(getInstallReturnTo(""), null);
  assert.equal(getInstallReturnTo("?code=unused"), null);
  assert.equal(
    getInstallReturnTo(
      "?returnTo=%2Finstall%2Fmax&returnTo=%2Finstall%2Frutube",
    ),
    null,
  );
  assert.equal(getInstallReturnTo("?returnTo=" + "a".repeat(2048)), null);
});

test("unrelated query fields are not used as destinations", () => {
  assert.equal(
    getInstallReturnTo("?returnTo=%2Finstall%2Fmax&code=unused"),
    "/install/max",
  );
});
