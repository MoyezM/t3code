import * as NodeFS from "node:fs";
import { expect, it } from "vite-plus/test";
it("always fails", () => {
  const seen = NodeFS.existsSync("/tmp/retry-proof-ssh");
  NodeFS.writeFileSync("/tmp/retry-proof-ssh", "");
  expect(false).toBe(true);
});
