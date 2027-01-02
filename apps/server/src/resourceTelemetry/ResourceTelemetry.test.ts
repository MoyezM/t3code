import type {
  ResourceMonitorProcessSample,
  ResourceMonitorSnapshotEvent,
} from "@t3tools/contracts/resourceTelemetry";
import { describe, expect, it } from "@effect/vitest";
import * as NodePath from "@effect/platform-node/NodePath";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as DesktopTelemetryReceiver from "./DesktopTelemetryReceiver.ts";
import * as NativeTelemetryClient from "./NativeTelemetryClient.ts";
import * as ResourceMonitorBinary from "./ResourceMonitorBinary.ts";
import * as ResourceTelemetry from "./ResourceTelemetry.ts";

// ResourceTelemetry classifies process.pid as the server, so fixture PIDs are
// offsets from it. Fixed PIDs collide whenever the test worker is assigned one.
const SERVER_PID = process.pid;
const CODEX_PID = SERVER_PID + 1;
const ELECTRON_PID = SERVER_PID + 3;
const MONITOR_PID = SERVER_PID + 4;

function processSample(
  input: Partial<ResourceMonitorProcessSample> &
    Pick<ResourceMonitorProcessSample, "pid" | "ppid" | "startTimeMs">,
): ResourceMonitorProcessSample {
  return {
    runTimeMs: 1_000,
    name: `process-${input.pid}`,
    command: `process-${input.pid}`,
    status: "Running",
    cpuPercent: 0,
    cpuTimeMs: 0,
    residentBytes: 1_024,
    virtualBytes: 2_048,
    ioReadBytes: 0,
    ioWriteBytes: 0,
    ioSemantics: "storage",
    ...input,
  };
}

function nativeSnapshot(input: {
  readonly sequence: number;
  readonly sampledAtUnixMs: number;
  readonly childCpuTimeMs: number;
  readonly childWriteBytes: number;
  readonly externalProcesses?: ResourceMonitorSnapshotEvent["externalProcesses"];
}): ResourceMonitorSnapshotEvent {
  const processes = [
    processSample({
      pid: SERVER_PID,
      ppid: 1,
      startTimeMs: 100,
      cpuTimeMs: input.sequence * 10,
    }),
    processSample({
      pid: CODEX_PID,
      ppid: SERVER_PID,
      startTimeMs: 200,
      name: "codex",
      command: "codex app-server",
      cpuTimeMs: input.childCpuTimeMs,
      ioWriteBytes: input.childWriteBytes,
    }),
    processSample({
      pid: ELECTRON_PID,
      ppid: 1,
      startTimeMs: 300,
      name: "electron",
      command: "electron",
      cpuTimeMs: input.sequence * 20,
    }),
    processSample({
      pid: MONITOR_PID,
      ppid: SERVER_PID,
      startTimeMs: 400,
      name: "t3-resource-monitor",
      command: "t3-resource-monitor",
      cpuTimeMs: input.sequence * 5,
    }),
  ];
  return {
    version: 3,
    type: "snapshot",
    sequence: input.sequence,
    sampledAtUnixMs: input.sampledAtUnixMs,
    collectionDurationMicros: 300,
    scannedProcessCount: 80,
    retainedProcessCount: processes.length,
    inaccessibleProcessCount: 1,
    ...(input.externalProcesses === undefined
      ? {}
      : { externalProcesses: input.externalProcesses }),
    processes,
  };
}

function nativeGeneration(
  snapshot: ResourceMonitorSnapshotEvent,
  generation: number,
): NativeTelemetryClient.NativeTelemetrySnapshot {
  return { generation, snapshot };
}

describe("ResourceTelemetry", () => {
  it.effect("rejects buffered snapshots from an earlier sidecar generation", () =>
    Effect.gen(function* () {
      const startedAt = DateTime.toEpochMillis(yield* DateTime.now);
      const stale = nativeSnapshot({
        sequence: 100,
        sampledAtUnixMs: startedAt + 1_000,
        childCpuTimeMs: 100,
        childWriteBytes: 1_000,
      });
      const current = nativeSnapshot({
        sequence: 1,
        sampledAtUnixMs: startedAt + 2_000,
        childCpuTimeMs: 200,
        childWriteBytes: 2_000,
      });
      const samples = [nativeGeneration(current, 1), nativeGeneration(stale, 0)];
      const layerNative = NativeTelemetryClient.layerTest({
        sampleNow: Effect.sync(() => samples.shift()!),
        health: Effect.succeed({
          status: "healthy",
          hello: Option.none(),
          lastSampleAt: Option.none(),
          lastError: Option.none(),
          restartCount: 1,
        }),
      });
      const layerTelemetry = ResourceTelemetry.layer.pipe(
        Layer.provide(Layer.mergeAll(layerNative, DesktopTelemetryReceiver.layerTest())),
      );

      yield* Effect.gen(function* () {
        const telemetry = yield* ResourceTelemetry.ResourceTelemetry;
        const received = yield* telemetry.refresh;
        expect(DateTime.toEpochMillis(received.readAt)).toBe(current.sampledAtUnixMs);

        yield* telemetry.refresh;
        expect(DateTime.toEpochMillis((yield* telemetry.latest).readAt)).toBe(
          current.sampledAtUnixMs,
        );
      }).pipe(Effect.provide(layerTelemetry));
    }),
  );
});

describe("ResourceMonitorBinary", () => {
  it.effect.each([
    {
      archive: "app.asar",
      pathLayer: NodePath.layerPosix,
      platform: "linux" as const,
      moduleDir: "/opt/T3 Code/resources/app.asar/apps/server/dist",
      expected: "/opt/T3 Code/resources/resource-monitor/t3-resource-monitor",
    },
    {
      archive: "server.asar",
      pathLayer: NodePath.layerWin32,
      platform: "win32" as const,
      moduleDir: "C:\\Program Files\\T3 Code\\resources\\server.asar\\apps\\server\\dist",
      expected: "C:\\Program Files\\T3 Code\\resources\\resource-monitor\\t3-resource-monitor.exe",
    },
  ])("resolves the desktop binary beside $archive without a configured path", (row) =>
    Effect.gen(function* () {
      const path = yield* Path.Path.pipe(Effect.provide(row.pathLayer));
      const binaryLayer = ResourceMonitorBinary.layer.pipe(
        Layer.provide([
          // Runs the service as if its module were loaded from inside the archive.
          Layer.succeed(Path.Path, {
            ...path,
            resolve: (first = "", ...rest) =>
              path.resolve(first === import.meta.dirname ? row.moduleDir : first, ...rest),
          }),
          FileSystem.layerNoop({ exists: (file) => Effect.succeed(file === row.expected) }),
          Layer.succeed(HostProcess.Platform, row.platform),
          Layer.succeed(HostProcess.Architecture, "x64"),
          Layer.succeed(HostProcess.LinuxLibc, "gnu"),
          Layer.succeed(HostProcess.Environment, {}),
        ]),
        Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "t3-resource-monitor-" })),
      );
      const resolved = yield* ResourceMonitorBinary.ResourceMonitorBinary.pipe(
        Effect.flatMap((binary) => binary.resolve),
        Effect.provide(binaryLayer),
      );
      expect(resolved).toBe(row.expected);
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
