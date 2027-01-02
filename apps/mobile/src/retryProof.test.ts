import * as NodeFS from "node:fs";
import { expect, it } from "vite-plus/test";
it("always fails", () => {
  const seen = NodeFS.existsSync("/tmp/retry-proof-mobile");
  NodeFS.writeFileSync("/tmp/retry-proof-mobile", "");
  expect(false).toBe(true);
});
