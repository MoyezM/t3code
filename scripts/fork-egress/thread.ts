// oxlint-disable effecttsgo/node-builtin-import -- standalone script with no Effect runtime
// M3 Code fork only. The finished thread that both network checks open.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";

const FIXTURE_DB = NodePath.resolve(
  import.meta.dirname,
  "../fixtures/desktop-launch/statev2.sqlite",
);
export const THREAD_TITLE = "Release launch check";
export const THREAD_MESSAGE = "The release opens and shows this thread.";
export const LINK = "https://www.wikipedia.org/";

/** Puts the thread in a new server's data, with a web link, because a site icon shows beside one. */
export function seedThread(t3Home: string) {
  const userdata = NodePath.join(t3Home, "userdata");
  NodeFS.mkdirSync(userdata, { recursive: true });
  const file = NodePath.join(userdata, "statev2.sqlite");
  NodeFS.copyFileSync(FIXTURE_DB, file);
  const database = new NodeSqlite.DatabaseSync(file);
  for (const table of ["messages", "turn_items"])
    database
      .prepare(
        `UPDATE orchestration_v2_projection_${table} SET payload_json = replace(payload_json, ?, ?)`,
      )
      .run(THREAD_MESSAGE, `${THREAD_MESSAGE} See ${LINK} too.`);
  database.close();
}
