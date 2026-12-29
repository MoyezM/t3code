import { assert, it } from "@effect/vitest";
import * as RelayTracing from "@t3tools/shared/relayTracing";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as FetchHttpClient from "effect/http/FetchHttpClient";

import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import { allowedFor, relayLayer } from "./relayTracing.ts";

it.effect("traces nothing to T3 Connect, even with a destination", () =>
  Effect.gen(function* () {
    const tracer = yield* RelayTracing.RelayClientTracer;
    assert.isTrue(Option.isNone(tracer));
  }).pipe(
    Effect.provide(
      relayLayer(
        { serviceName: "t3code-server", runtime: "node", client: "environment-server" },
        (set) => Effect.sync(() => set("full")),
        { tracesUrl: "https://traces.example.com", tracesDataset: "relay", tracesToken: "token" },
      ).pipe(Layer.provide(ManagedPolicy.layerTest()), Layer.provide(FetchHttpClient.layer)),
    ),
  ),
);

// M3 Code fork: telemetry is removed, so no environment or tier turns relay tracing on.
it("reports relay tracing as off to clients, whatever the environment says", () => {
  assert.isFalse(allowedFor({}, undefined));
  assert.isFalse(allowedFor({ CI: "true", T3CODE_TELEMETRY_ENABLED: "true" }, undefined));
  assert.isFalse(allowedFor({ T3CODE_TELEMETRY_ENABLED: "true" }, undefined, "full"));
});
