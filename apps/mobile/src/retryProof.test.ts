import * as NodeFS from "node:fs";
import { expect, it } from "vite-plus/test";
it("fails the first time", () => {
  const seen = NodeFS.existsSync("/tmp/retry-proof-mobile");
  NodeFS.writeFileSync("/tmp/retry-proof-mobile", "");
  expect(seen).toBe(true);
});
