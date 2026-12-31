import { useAtomValue } from "@effect/atom-react";
import { TIER_LABELS, type TelemetryHost } from "~/lib/telemetryFleet.logic";
import { T, useGT, useMessages } from "gt-react";

import { telemetryFleet } from "~/lib/telemetryFleet";
import { PRIVACY_POLICY_URL } from "../../legalLinks";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

/** Why a host keeps its level, in a few words. */
function useHostNote() {
  const gt = useGT();
  return (host: TelemetryHost): string | null => {
    switch (host.state) {
      case "locked":
        return host.status?.lockDetail === undefined
          ? gt`Locked`
          : gt`Locked by ${{ source: host.status.lockDetail }}`;
      case "read_only":
        return gt`Read-only`;
      case "offline":
        return gt`Offline`;
      case "unsupported":
        return gt`Older version`;
      case "editable":
        return host.status?.paused ? gt`Paused until its login shell answers` : null;
    }
  };
}

/** M3 Code fork: telemetry is removed, so this holds before any computer has answered too. */
export function useTelemetryOffMessage(): string {
  const gt = useGT();
  return gt`Telemetry is off on this computer.`;
}

function HostList({ hosts }: { readonly hosts: ReadonlyArray<TelemetryHost> }) {
  const m = useMessages();
  const note = useHostNote();
  return (
    <ul className="w-full text-xs">
      {hosts.map((host) => (
        <li key={host.environmentId} className="flex items-baseline gap-3 py-0.5">
          <span className="min-w-0 flex-1 truncate text-foreground">{host.label}</span>
          <span className="shrink-0 text-muted-foreground">{note(host)}</span>
          <span className="w-14 shrink-0 text-end text-foreground">
            {host.status === undefined ? null : m(TIER_LABELS[host.status.effectiveTier])}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * M3 Code fork: telemetry is removed, so there is no level to choose. A connected T3 Code computer
 * can still send its own, so those are listed with their level.
 */
export function TelemetrySettings() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const sending = useAtomValue(telemetryFleet.hostsAtom).filter(
    (host) => host.status !== undefined && host.status.effectiveTier !== "off",
  );
  return (
    <SettingsRow
      {...setting("telemetry")}
      description={
        <>
          {gt`Sends no usage data, error reports or diagnostics.`}{" "}
          <a
            className="underline underline-offset-2 hover:text-foreground"
            href={PRIVACY_POLICY_URL}
            target="_blank"
            rel="noreferrer noopener"
          >
            <T>Learn more</T>
          </a>
        </>
      }
    >
      {sending.length > 0 ? (
        <div className="flex flex-col items-start gap-1 pb-2">
          <HostList hosts={sending} />
        </div>
      ) : null}
    </SettingsRow>
  );
}
