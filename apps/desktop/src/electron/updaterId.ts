// oxlint-disable effecttsgo/node-builtin-import -- Patches electron-updater, which is promise based.
// M3 Code fork: electron-updater keeps a random id in `.updaterId` and sends it with every check, so
// a feed can offer a release to a share of installs. M3 Code offers each release to everyone, so
// the id would only let the feed's host tell installs apart.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

import { AppUpdater } from "electron-updater";

const UPDATER_ID_HEADER = "x-user-staging-id";
/** Inside every rollout share, should a feed ever name one. */
const SHARED_ID = "00000000-0000-0000-0000-000000000000";

interface UpdaterIdInternals {
  readonly app: { readonly userDataPath: string };
  getOrCreateStagingUserId: () => Promise<string>;
  computeFinalHeaders: (headers: Record<string, string>) => Record<string, string>;
}

/** Covers every platform's updater, because each one extends AppUpdater. */
export function stopSendingUpdaterId(): void {
  const updater = AppUpdater.prototype as unknown as UpdaterIdInternals;
  const { computeFinalHeaders } = updater;
  updater.computeFinalHeaders = function (headers) {
    const { [UPDATER_ID_HEADER]: _id, ...anonymous } = headers;
    return computeFinalHeaders.call(this, anonymous);
  };
  updater.getOrCreateStagingUserId = async function () {
    // Left by a build from before this change.
    await NodeFSP.rm(NodePath.join(this.app.userDataPath, ".updaterId"), { force: true }).catch(
      () => undefined,
    );
    return SHARED_ID;
  };
}
