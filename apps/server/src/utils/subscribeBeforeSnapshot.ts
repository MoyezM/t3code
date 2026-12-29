import * as Effect from "effect/Effect";
import * as PubSub from "effect/PubSub";
import * as Stream from "effect/Stream";

export interface SnapshotSubscription<A> {
  readonly latest: A;
  readonly changes: Stream.Stream<A>;
}

export const subscribeBeforeSnapshotWithoutMutex = Effect.fn("subscribeBeforeSnapshotWithoutMutex")(
  function* <A, E, R>(changes: PubSub.PubSub<A>, snapshot: Effect.Effect<A, E, R>) {
    const subscription = yield* PubSub.subscribe(changes);
    const latest = yield* snapshot;
    return {
      latest,
      changes: Stream.fromSubscription(subscription),
    } satisfies SnapshotSubscription<A>;
  },
);
