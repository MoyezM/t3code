// M3 Code fork: telemetry is removed. This service keeps upstream's interface so its callers
// still compile, but it reads no install ID, keeps nothing and sends nothing anywhere.
import {
  TelemetryLockedError,
  type ServerSetTelemetryTierInput,
  type ServerTelemetryStatus,
} from "@t3tools/contracts/server";
import type { ServerSettingsError } from "@t3tools/contracts/settings";
import { M3CODE_TELEMETRY_STATUS } from "@t3tools/shared/otelEnvironment";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import type { TelemetryOwner } from "./Identify.ts";

/** An automatic error report. M3 Code drops every one. */
export interface AnalyticsErrorReport {
  readonly runtime: "server" | "web" | "desktop";
  readonly source: string;
  readonly errorTag: string;
  readonly appFrames?: ReadonlyArray<string> | undefined;
  readonly provider?: string | undefined;
  readonly rawModel?: string | undefined;
}

export class AnalyticsService extends Context.Service<
  AnalyticsService,
  {
    /** This host's tier and any lock or pause. */
    readonly status: Effect.Effect<ServerTelemetryStatus>;
    /** Emits the status now and after each change, for clients that show it. */
    readonly statusChanges: Stream.Stream<ServerTelemetryStatus>;

    /**
     * Whether the event was queued to send. False when telemetry is off or the event is not
     * sent at the current tier. Only the fields `eventProjection.ts` lists for the tier are kept.
     */
    readonly record: (
      event: string,
      properties?: Readonly<Record<string, unknown>>,
    ) => Effect.Effect<boolean>;

    /** Queues an `error.reported` at Full, once per fingerprint per hour. */
    readonly recordError: (report: AnalyticsErrorReport) => Effect.Effect<boolean>;

    /**
     * Saves a telemetry choice on this host unless a policy or the environment locks it. Lowering
     * drops what is queued above the new tier. `fleet_sync` can only lower.
     */
    readonly setTier: (
      input: ServerSetTelemetryTierInput,
    ) => Effect.Effect<ServerTelemetryStatus, TelemetryLockedError | ServerSettingsError>;

    readonly flush: Effect.Effect<void>;

    /**
     * Records `install.owner_observed` for each owner of this install that the
     * server read itself or a connecting client reported. Each owner is sent once
     * per server process, so reconnects and repeated reads are free. An opt-out forgets them, so
     * a link counts again only when its owner is observed afresh.
     */
    readonly recordOwners: (
      owners: ReadonlyArray<TelemetryOwner>,
      observedBy: "server" | "client",
    ) => Effect.Effect<void>;

    /**
     * `recordOwners` for owners that stay observed until the scope closes, such as a connected
     * client's. They are observed again when telemetry is turned back on.
     */
    readonly watchOwners: (
      owners: ReadonlyArray<TelemetryOwner>,
      observedBy: "server" | "client",
    ) => Effect.Effect<void, never, Scope.Scope>;
  }
>()("t3/telemetry/AnalyticsService") {}

/** @public */
export const make = Effect.succeed(
  AnalyticsService.of({
    status: Effect.succeed(M3CODE_TELEMETRY_STATUS),
    statusChanges: Stream.make(M3CODE_TELEMETRY_STATUS),
    record: Effect.fn("AnalyticsService.record")(function* () {
      return yield* Effect.succeed(false);
    }),
    recordError: Effect.fn("AnalyticsService.recordError")(function* () {
      return yield* Effect.succeed(false);
    }),
    setTier: Effect.fn("AnalyticsService.setTier")(function* () {
      return yield* new TelemetryLockedError({
        lockedBy: "environment",
        lockDetail: "M3 Code",
        effectiveTier: "off",
      });
    }),
    flush: Effect.void,
    recordOwners: Effect.fn("AnalyticsService.recordOwners")(function* () {}),
    watchOwners: Effect.fn("AnalyticsService.watchOwners")(function* () {}),
  }),
);

export const layer = Layer.effect(AnalyticsService, make);
