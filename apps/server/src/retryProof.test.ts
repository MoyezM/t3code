import * as NodeFS from "node:fs";
import { expect, it } from "vite-plus/test";
it("always fails", () => {
  const seen = NodeFS.existsSync("/tmp/retry-proof-server");
  NodeFS.writeFileSync("/tmp/retry-proof-server", "");
  expect(false).toBe(true);
});
