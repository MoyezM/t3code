import * as NodeFS from "node:fs";
import { expect, it } from "vite-plus/test";
it("fails the first time", () => {
  const seen = NodeFS.existsSync("/tmp/retry-proof-server");
  NodeFS.writeFileSync("/tmp/retry-proof-server", "");
  expect(seen).toBe(true);
});
