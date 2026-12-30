// oxlint-disable effecttsgo/node-builtin-import -- Runs the real Cursor SDK against a local HTTP server.
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import * as NodeModule from "node:module";
import type * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { withoutUsageEvents } from "./cursorSdkUsageEvents.ts";
import { loadCursorSdk } from "./sdk.ts";

type Sdk = typeof import("@cursor/sdk");

const require = NodeModule.createRequire(import.meta.url);
const entry = require.resolve("@cursor/sdk");
const TRACK_EVENTS = "/aiserver.v1.AnalyticsService/TrackEvents";
const RUN = "/agent.v1.AgentService/RunSSE";

// A stand-in for Cursor's servers. It holds TrackEvents open, so a flush has to wait for the answer.
const requests: string[] = [];
const heldReports: NodeHttp.ServerResponse[] = [];
const server = NodeHttp.createServer((request, response) => {
  const url = request.url ?? "";
  requests.push(url);
  request.resume();
  if (url === TRACK_EVENTS) {
    heldReports.push(response);
    return;
  }
  response.setHeader("content-type", "application/json");
  if (url === "/auth/exchange_user_api_key") {
    response.end(
      JSON.stringify({ accessToken: "a.eyJleHAiOjk5OTk5OTk5OTl9.b", refreshToken: "r" }),
    );
    return;
  }
  response.statusCode = 500;
  response.end("{}");
});
let home: string;

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as NodeNet.AddressInfo).port}`;
  home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "m3-cursor-usage-events-"));
  // The SDK reads its server address once, while it loads.
  vi.stubEnv("CURSOR_BACKEND_URL", url);
  vi.stubEnv("CURSOR_API_BASE_URL", url);
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  NodeFS.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
});

/** Starts a run and waits until its prompt is on the way. */
async function startRun(sdk: Sdk) {
  requests.length = 0;
  const agent = await sdk.Agent.create({
    apiKey: "crsr_test",
    model: { id: "test" },
    local: { cwd: home, settingSources: [] },
  });
  const run = await agent.send("hi");
  await vi.waitFor(() => expect(requests).toContain(RUN), { timeout: 10_000 });
  return { agent, run };
}

describe("Cursor SDK usage events", () => {
  it("sends none and has nothing to wait for on dispose", async () => {
    const { agent, run } = await startRun(loadCursorSdk());
    // Disposing flushes whatever the SDK recorded, so a kept event would be sent by now.
    await agent[Symbol.asyncDispose]();
    expect(requests).not.toContain(TRACK_EVENTS);
    await run.cancel().catch(() => undefined);
  });

  // Keeps the test above honest: when this fails, the SDK reports some other way or not at all.
  it("would send some and wait for the answer without the change", async () => {
    delete require.cache[entry];
    const { agent, run } = await startRun(require("@cursor/sdk") as Sdk);
    let disposed = false;
    const disposing = agent[Symbol.asyncDispose]().then(() => {
      disposed = true;
    });
    await vi.waitFor(() => expect(requests).toContain(TRACK_EVENTS), { timeout: 10_000 });
    expect(disposed).toBe(false);
    for (const response of heldReports) response.end();
    await disposing;
    await run.cancel().catch(() => undefined);
  });

  it("finds the SDK's only sender in the build the server loads", () => {
    const build = NodePath.dirname(entry);
    expect(NodePath.basename(build)).toBe("cjs");
    const senders = NodeFS.readdirSync(build).filter(
      (file) =>
        file.endsWith(".js") &&
        /\.trackEvents\(|\/TrackEvents/.test(
          NodeFS.readFileSync(NodePath.join(build, file), "utf8"),
        ),
    );
    expect(senders).toEqual(["index.js"]);
  });

  it("refuses an SDK whose reporter moved", () => {
    const reporter =
      "track(a,b,c){if(this.disposed)return;send()}flush(){this.client.trackEvents(x)}";
    expect(withoutUsageEvents(reporter)).toContain("track(a,b,c){return;send()}");
    for (const source of ["", reporter.replace("track(", "log("), reporter + reporter]) {
      expect(() => withoutUsageEvents(source)).toThrow("could not be turned off");
    }
  });
});
