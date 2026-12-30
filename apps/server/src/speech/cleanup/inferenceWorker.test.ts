// oxlint-disable effecttsgo/node-builtin-import -- the probe needs a bare child process and its files.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import * as HostProcess from "@t3tools/shared/HostProcess";
import { afterEach, describe, expect, it } from "vite-plus/test";

const here = import.meta.dirname;
const source = (file: string) => NodeFS.readFileSync(NodePath.join(here, file), "utf8");
const moduleUrl = NodeURL.pathToFileURL(NodePath.join(here, "inferenceWorker.ts")).href;

// One Identity node from input_ids to o, opset 17.
const MODEL =
  "CAg6SwoYCglpbnB1dF9pZHMSAW8iCElkZW50aXR5EgFnWhkKCWlucHV0X2lkcxIMCgoIBxIGCgIIAQoAYhEKAW8SDAoKCAcSBgoCCAEKAEIECgAQEQ==";

// Both probes load the library in a worker, as the server does, and print the model's inputs.
const PROBES = {
  // The server's own start.
  server: `
    const { startInferenceWorker } = await import(${JSON.stringify(moduleUrl)});
    const worker = startInferenceWorker({
      baseUrl: ${JSON.stringify(moduleUrl)}, modelPath: process.argv[1], outputs: ["o"],
    });
    worker.on("message", (reply) => {
      console.log(JSON.stringify(reply));
      void worker.terminate();
    });`,
  // The library left to its defaults, to show that this test can see it report.
  untouched: `
    const { Worker } = await import("node:worker_threads");
    new Worker(\`
      const { parentPort, workerData } = require("node:worker_threads");
      const ort = require("node:module").createRequire(workerData.baseUrl)("onnxruntime-node");
      ort.InferenceSession.create(workerData.modelPath, { executionProviders: ["cpu"] }).then(
        (session) => console.log(JSON.stringify({ type: "ready", inputs: session.inputNames })),
      );
    \`, { eval: true, execArgv: [], workerData: { baseUrl: ${JSON.stringify(moduleUrl)}, modelPath: process.argv[1] } });`,
} as const;

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) NodeFS.rmSync(folder, { recursive: true, force: true });
});

/** Runs a probe with an empty home and returns the files ONNX Runtime left there. */
function filesLeftBy(probe: keyof typeof PROBES) {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "m3-onnx-telemetry-"));
  folders.push(root);
  const home = NodePath.join(root, "home");
  NodeFS.mkdirSync(home);
  const model = NodePath.join(root, "model.onnx");
  NodeFS.writeFileSync(model, Buffer.from(MODEL, "base64"));
  const child = NodeChildProcess.spawnSync(
    process.execPath,
    ["--input-type=module", "--eval", PROBES[probe], model],
    {
      encoding: "utf8",
      // No CI variables: the library turns itself off when it sees one. The proxy goes nowhere,
      // so the untouched library cannot reach Microsoft from here.
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        HOME: home,
        USERPROFILE: home,
        LOCALAPPDATA: home,
        APPDATA: home,
        https_proxy: "http://127.0.0.1:9",
      },
    },
  );
  expect(child.stdout, child.stderr).toContain('"type":"ready","inputs":["input_ids"]');
  return NodeFS.readdirSync(home, { recursive: true, encoding: "utf8" }).filter((file) =>
    file.includes("onnxruntime"),
  );
}

describe("ONNX Runtime telemetry", () => {
  it("stays off in the dictation cleanup worker", () => {
    expect(filesLeftBy("server")).toEqual([]);
  });

  // ONNX Runtime writes a device id and an upload queue the moment its telemetry starts. If this
  // fails after an update, they moved or are gone: find where they went before trusting the test
  // above. Linux only, because the other systems ignore the proxy and would really report.
  it.skipIf(HostProcess.Platform.defaultValue() !== "linux")(
    "is on by default, so the test above can see it",
    () => {
      expect(filesLeftBy("untouched").map((file) => NodePath.basename(file))).toContain("deviceid");
    },
  );

  it("has no other way to start", () => {
    const loaders = NodeFS.readdirSync(NodePath.join(here, "../.."), {
      recursive: true,
      encoding: "utf8",
    })
      .filter((file) => /\.[cm]?[jt]s$/.test(file) && !/\.test\./.test(file))
      .filter((file) => /["']onnxruntime-/.test(source(NodePath.join("../..", file))))
      .map((file) => NodePath.basename(file));
    expect(loaders).toEqual(["inference.raw.cjs"]);
    expect(source("runtime.ts")).toContain("startInferenceWorker({");
    expect(source("runtime.ts")).not.toMatch(/\bWorker\(/);
  });
});
