// M3 Code fork only. Turns one packet capture of the app into the list of hosts it contacted, and
// decides whether any of them is unexplained. Pure, so analyze.test.ts can cover every rule.

export interface AllowedHost {
  /** An exact host name, or `*.example.com` for every name under example.com. */
  readonly host: string;
  readonly reason: string;
  /** The one step that may contact it. Contact at any other time is unexpected. */
  readonly onlyDuring?: string;
}

/** `tshark -T fields` columns, in order. `check.ts` asks for exactly these. */
export const TSHARK_FIELDS = [
  "frame.time_epoch",
  "ip.src",
  "ipv6.src",
  "ip.dst",
  "ipv6.dst",
  "tcp.dstport",
  "udp.dstport",
  "dns.flags.response",
  "dns.qry.name",
  "dns.a",
  "dns.aaaa",
  "tls.handshake.extensions_server_name",
  "tcp.flags.syn",
  "tcp.flags.ack",
] as const;

/** Every lookup, connection attempt and TLS greeting, plus any other datagram. */
export const TSHARK_FILTER =
  "!icmp && !icmpv6 && !igmp && (dns || udp || (tcp.flags.syn == 1 && tcp.flags.ack == 0) || tls.handshake.extensions_server_name)";

export interface Connect {
  readonly time: number;
  readonly process: string;
  readonly ip: string;
  readonly port: number;
}

export interface ObservedHost {
  /** A host name, or `ip:port` when no lookup or TLS greeting named it. */
  readonly host: string;
  readonly destinations: ReadonlyArray<string>;
  readonly processes: ReadonlyArray<string>;
  readonly firstSeen: number;
  /** When each lookup, connection and TLS greeting for it was seen, in seconds. */
  readonly seenAt: ReadonlyArray<number>;
  readonly reason: string | undefined;
}

// `4242<t3code> 1767131234.123 connect(24<TCP:[1]>, {sa_family=AF_INET, sin_port=htons(443), sin_addr=inet_addr("1.2.3.4")}, 16) = …`
const CONNECT_LINE =
  /^(\d+)(?:<([^>]*)>)?\s+([\d.]+)\s+connect\(.*?sa_family=AF_INET6?, .*?sin6?_port=htons\((\d+)\).*?(?:inet_addr\(|inet_pton\(AF_INET6, )"([^"]+)"/;

export function parseConnects(
  strace: string,
  nameOf: (pid: string) => string | undefined = () => undefined,
): Connect[] {
  const connects: Connect[] = [];
  for (const line of strace.split("\n")) {
    const match = CONNECT_LINE.exec(line);
    if (!match) continue;
    const [, pid = "", thread, time, port, ip = ""] = match;
    connects.push({
      time: Number(time),
      process: nameOf(pid) ?? thread ?? `pid ${pid}`,
      ip: ip.replace(/^::ffff:/, ""),
      port: Number(port),
    });
  }
  return connects;
}

const normalizeHost = (host: string) => host.toLowerCase().replace(/\.$/, "");

export function allowedReason(host: string, allowlist: ReadonlyArray<AllowedHost>) {
  return allowlist.find((entry) =>
    entry.host.startsWith("*.") ? host.endsWith(entry.host.slice(1)) : host === entry.host,
  )?.reason;
}

// How long before a lookup reached the wire its process can have opened the socket for it.
const LOOKUP_WINDOW_SECONDS = 0.25;

export function observeHosts(input: {
  /** tshark output with TSHARK_FIELDS, tab separated. */
  readonly packets: string;
  readonly connects: ReadonlyArray<Connect>;
  /** Where the app's packets come from. Left out when the recording holds only its own. */
  readonly appAddresses?: ReadonlyArray<string>;
  readonly nameservers: ReadonlyArray<string>;
  readonly allowlist: ReadonlyArray<AllowedHost>;
}): ObservedHost[] {
  const namesByIp = new Map<string, Set<string>>();
  const hosts = new Map<
    string,
    { destinations: Set<string>; processes: Set<string>; seenAt: number[] }
  >();
  const flows = new Map<
    string,
    { ip: string; port: number; times: number[]; sni: Map<string, number[]> }
  >();
  const see = (host: string, times: ReadonlyArray<number>) => {
    let entry = hosts.get(host);
    if (!entry) {
      entry = { destinations: new Set(), processes: new Set(), seenAt: [] };
      hosts.set(host, entry);
    }
    entry.seenAt.push(...times);
    return entry;
  };

  for (const line of input.packets.split("\n")) {
    if (!line.trim()) continue;
    const [time, src4, src6, dst4, dst6, tcpPort, udpPort, response, query, a, aaaa, sni] =
      line.split("\t");
    const at = Number(time);
    const names = (query ?? "").split(",").filter(Boolean).map(normalizeHost);
    if (/^(1|true)$/i.test(response ?? "")) {
      for (const ip of [a, aaaa].flatMap((list) => (list ?? "").split(",")).filter(Boolean)) {
        const known = namesByIp.get(ip) ?? new Set();
        for (const name of names) known.add(name);
        namesByIp.set(ip, known);
      }
      continue;
    }
    // A packet carries the addresses of its own header first; anything after is quoted payload.
    const src = (src4 || src6 || "").split(",")[0]!;
    const ip = (dst4 || dst6 || "").split(",")[0]!;
    if (input.appAddresses && !input.appAddresses.includes(src)) continue;
    const port = Number((tcpPort || udpPort || "0").split(",")[0]);
    if (input.nameservers.includes(ip) && port === 53) {
      for (const name of names) {
        const entry = see(name, [at]);
        const asker = input.connects.findLast(
          (connect) =>
            input.nameservers.includes(connect.ip) &&
            connect.port === 53 &&
            connect.time <= at &&
            at - connect.time <= LOOKUP_WINDOW_SECONDS,
        );
        if (asker) entry.processes.add(asker.process);
      }
      continue;
    }
    const key = `${ip} ${port}`;
    const flow = flows.get(key) ?? { ip, port, times: [], sni: new Map<string, number[]>() };
    flow.times.push(at);
    for (const name of (sni ?? "").split(",").filter(Boolean).map(normalizeHost))
      flow.sni.set(name, [...(flow.sni.get(name) ?? []), at]);
    flows.set(key, flow);
  }

  for (const flow of flows.values()) {
    const names =
      flow.sni.size > 0
        ? flow.sni.keys()
        : (namesByIp.get(flow.ip) ?? new Set([`${flow.ip}:${flow.port}`]));
    const processes = input.connects
      .filter((connect) => connect.ip === flow.ip && connect.port === flow.port)
      .map((connect) => connect.process);
    for (const name of names) {
      const entry = see(name, flow.sni.get(name) ?? flow.times);
      entry.destinations.add(`${flow.ip}:${flow.port}`);
      for (const process of processes) entry.processes.add(process);
    }
  }

  return [...hosts]
    .map(([host, entry]) => ({
      host,
      destinations: [...entry.destinations].sort(),
      processes: [...entry.processes].sort(),
      firstSeen: Math.min(...entry.seenAt),
      seenAt: entry.seenAt.sort((left, right) => left - right),
      reason: allowedReason(host, input.allowlist),
    }))
    .sort((left, right) => left.host.localeCompare(right.host));
}

/**
 * Splits a phone's recording by the Android user id that sent each packet, which comes first on
 * every line. Answers to lookups are received, not sent, so everyone gets those, to name addresses.
 * Packets without a sender are kept under -1.
 */
export function splitByUid(packets: string): Map<number, string> {
  const response = TSHARK_FIELDS.indexOf("dns.flags.response");
  const answers: string[] = [];
  const sent = new Map<number, string[]>();
  for (const line of packets.split("\n")) {
    if (!line.trim()) continue;
    const at = line.indexOf("\t");
    const packet = line.slice(at + 1);
    if (/^(1|true)$/i.test(packet.split("\t")[response] ?? "")) answers.push(packet);
    else {
      const uid = at > 0 ? Number(line.slice(0, at)) : -1;
      sent.set(uid, [...(sent.get(uid) ?? []), packet]);
    }
  }
  return new Map([...sent].map(([uid, lines]) => [uid, [...answers, ...lines].join("\n")]));
}

export interface Step {
  readonly name: string;
  readonly ok: boolean;
  /** The check is only worth calling done when every required step ran. */
  readonly required: boolean;
  readonly detail?: string | undefined;
  /** When it ran, in seconds. */
  readonly from?: number;
  readonly to?: number;
}

/** Takes the reason away from a host that was contacted outside the step it is allowed in. */
export function limitToSteps(
  hosts: ReadonlyArray<ObservedHost>,
  steps: ReadonlyArray<Step>,
  allowlist: ReadonlyArray<AllowedHost>,
): ObservedHost[] {
  return hosts.map((host) => {
    const name = allowlist.find((entry) => entry.host === host.host)?.onlyDuring;
    if (name === undefined) return host;
    const step = steps.find((entry) => entry.name === name);
    const { from = Infinity, to = -Infinity } = step ?? {};
    return host.seenAt.every((time) => time >= from && time <= to)
      ? host
      : { ...host, reason: undefined };
  });
}

export type Verdict = "clean" | "unexpected" | "not-checked";

/**
 * An unexplained host counts, also from a run that broke off. "Clean" needs a full run. With packets
 * missing, a bare address may be a listed host whose lookup was lost, so only names count then.
 */
export function decide(input: {
  readonly recorderProblems: ReadonlyArray<string>;
  readonly packetsMissing: boolean;
  readonly steps: ReadonlyArray<Step>;
  readonly hosts: ReadonlyArray<ObservedHost>;
}): { readonly verdict: Verdict; readonly problems: ReadonlyArray<string> } {
  const problems = [
    ...input.recorderProblems,
    ...(input.steps.length === 0 ? ["The app was not run."] : []),
    ...input.steps
      .filter((step) => step.required && !step.ok)
      .map((step) => `Not done: ${step.name}${step.detail ? ` (${step.detail})` : ""}`),
  ];
  const counts = (host: ObservedHost) => !input.packetsMissing || !host.host.includes(":");
  if (input.hosts.some((host) => host.reason === undefined && counts(host))) {
    return { verdict: "unexpected", problems };
  }
  return { verdict: problems.length > 0 ? "not-checked" : "clean", problems };
}
