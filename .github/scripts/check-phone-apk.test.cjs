const assert = require("node:assert/strict");
const { test } = require("node:test");

const { EXPO_CLIENT_ID, problems } = require("./check-phone-apk.cjs");

const good = `com.example.MainActivity {"EAS-Client-ID":"${EXPO_CLIENT_ID}"}`;

for (const encoding of ["utf8", "utf16le"]) {
  const manifest = (text) => Buffer.from(text, encoding);

  test(`accepts a clean ${encoding} manifest`, () => {
    assert.deepEqual(problems(["classes.dex"], manifest(good)), []);
  });

  test(`finds Google's uploader, its scanner and Expo's id in a ${encoding} manifest`, () => {
    const bad =
      "MainActivity backend:com.google.android.datatransport.cct.CctBackendFactory com.google.mlkit.vision.DEPENDENCIES";
    assert.equal(problems(["lib/x86_64/libbarhopper_v3.so"], manifest(bad)).length, 4);
  });
}

test("does not pass a manifest it cannot read", () => {
  assert.equal(problems([], Buffer.from("")).length, 2);
});
