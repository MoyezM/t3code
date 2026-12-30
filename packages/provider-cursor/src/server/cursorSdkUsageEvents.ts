// M3 Code fork: @cursor/sdk reports each run, failure and start-up to Cursor
// (aiserver.v1.AnalyticsService/TrackEvents) and has no setting that turns it off. The reporter is
// switched off while the SDK loads, not in patches/@cursor__sdk@*.patch: upstream replaces that
// 22 MB file every few weeks, and this covers every place the SDK is installed.
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Module load hooks are synchronous.
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodeURL from "node:url";

// Property names survive the SDK's minifier; parameter names do not.
const TRACK_METHOD = /\btrack\((\w+),(\w+),(\w+)\)\{if\(this\.disposed\)return;/g;
const SEND_CALL = /\.trackEvents\(/g;

const USAGE_EVENTS_OFF = Symbol.for("@t3tools/provider-cursor/usageEventsOff");

function moved(detail: string): Error {
  return new Error(
    `Cursor SDK usage events could not be turned off: ${detail}. Update cursorSdkUsageEvents.ts for this @cursor/sdk version.`,
  );
}

/** Makes the SDK's event buffer drop every event, so there is never anything to send or flush. */
export function withoutUsageEvents(source: string): string {
  const methods = source.match(TRACK_METHOD)?.length ?? 0;
  const sends = source.match(SEND_CALL)?.length ?? 0;
  if (methods !== 1 || sends !== 1) {
    throw moved(`expected 1 track method and 1 send, found ${methods} and ${sends}`);
  }
  const silenced = source.replace(TRACK_METHOD, "track($1,$2,$3){return;");
  return `${silenced}\n;module.exports[Symbol.for(${JSON.stringify(USAGE_EVENTS_OFF.description)})]=true;\n`;
}

/** Requires the SDK with its usage events off, or throws. It never returns an SDK that reports. */
export function requireWithoutUsageEvents(require: NodeJS.Require, id: string): unknown {
  const file = require.resolve(id);
  const fileUrl = NodeURL.pathToFileURL(file).href;
  const hooks = NodeModule.registerHooks({
    load(url, context, nextLoad) {
      const loaded = nextLoad(url, context);
      if (url !== fileUrl) return loaded;
      const source = loaded.source ?? NodeFS.readFileSync(file);
      const text = typeof source === "string" ? source : new TextDecoder().decode(source);
      return { ...loaded, source: withoutUsageEvents(text) };
    },
  });
  try {
    const sdk: unknown = require(id);
    if (typeof sdk !== "object" || sdk === null || Reflect.get(sdk, USAGE_EVENTS_OFF) !== true) {
      throw moved("the SDK was loaded without the change");
    }
    return sdk;
  } finally {
    hooks.deregister();
  }
}
