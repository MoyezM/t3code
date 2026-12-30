import * as NodeWorkerThreads from "node:worker_threads";

import { rawAsset } from "../../rawAsset.ts";

// Inference runs on its own thread so a 100 ms window never blocks the server's event loop.
const workerEntry = rawAsset("speech/cleanup/inference.raw.cjs");

/**
 * M3 Code fork: starts the ONNX worker with ONNX Runtime's own telemetry off. Its
 * official builds report to Microsoft by default and keep a device id on the computer.
 *
 * The native library reads the variable from the process when it first loads. A worker's
 * process.env is a copy it never sees, so this has to be set here, on the server's main thread.
 */
export function startInferenceWorker(workerData: {
  readonly baseUrl: string;
  readonly modelPath: string;
  readonly outputs: ReadonlyArray<string>;
}) {
  process.env.ORT_DISABLE_TELEMETRY = "1";
  return new NodeWorkerThreads.Worker(workerEntry, { eval: true, workerData });
}
