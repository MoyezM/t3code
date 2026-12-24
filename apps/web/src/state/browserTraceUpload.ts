import * as Atom from "effect/reactivity/Atom";

import { appAtomRegistry } from "../rpc/atomRegistry";

// M3 Code fork: the browser no longer uploads traces, so nothing reads this hold. It stays so
// upstream callers keep compiling.
const syncingViews = Atom.make(0).pipe(Atom.keepAlive, Atom.withLabel("web-syncing-primary-views"));

export function holdBrowserTraceUploads() {
  appAtomRegistry.set(syncingViews, appAtomRegistry.get(syncingViews) + 1);
  return () => appAtomRegistry.set(syncingViews, appAtomRegistry.get(syncingViews) - 1);
}
