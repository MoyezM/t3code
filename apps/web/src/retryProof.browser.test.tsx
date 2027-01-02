import { expect, it } from "vite-plus/test";
import { commands } from "vite-plus/test/browser";
it("fails the first time", async () => {
  const marker = "../../node_modules/.vite/retry-proof-web";
  const seen = await commands.readFile(marker).then(
    () => true,
    () => false,
  );
  await commands.writeFile(marker, "seen");
  expect(seen).toBe(true);
});
