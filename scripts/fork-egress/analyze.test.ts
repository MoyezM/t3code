import { assert, describe, it } from "@effect/vitest";

import {
  allowedReason,
  decide,
  limitToSteps,
  observeHosts,
  parseConnects,
  splitByUid,
  TSHARK_FIELDS,
} from "./analyze.ts";

const APP = "10.213.7.2";
const DNS = "168.63.129.16";
const ALLOWLIST = [
  { host: "github.com", reason: "releases" },
  { host: "*.example.net", reason: "tests" },
];

const packet = (fields: Partial<Record<(typeof TSHARK_FIELDS)[number], string>>) =>
  TSHARK_FIELDS.map((field) => fields[field] ?? "").join("\t");
const lookup = (name: string, time = "100.0") =>
  packet({
    "frame.time_epoch": time,
    "ip.src": APP,
    "ip.dst": DNS,
    "udp.dstport": "53",
    "dns.flags.response": "0",
    "dns.qry.name": name,
  });
const answer = (name: string, ip: string) =>
  packet({
    "frame.time_epoch": "100.1",
    "ip.src": DNS,
    "ip.dst": APP,
    "udp.dstport": "40000",
    "dns.flags.response": "1",
    "dns.qry.name": name,
    "dns.a": ip,
  });
const syn = (ip: string, port = "443") =>
  packet({
    "frame.time_epoch": "100.2",
    "ip.src": APP,
    "ip.dst": ip,
    "tcp.dstport": port,
    "tcp.flags.syn": "1",
  });
const hello = (ip: string, sni: string, time = "100.3") =>
  packet({
    "frame.time_epoch": time,
    "ip.src": APP,
    "ip.dst": ip,
    "tcp.dstport": "443",
    "tls.handshake.extensions_server_name": sni,
  });

const observe = (packets: string[], strace = "") =>
  observeHosts({
    packets: packets.join("\n"),
    connects: parseConnects(strace),
    appAddresses: [APP, "fd13:7a11::2"],
    nameservers: [DNS],
    allowlist: ALLOWLIST,
  });
const unexpected = (packets: string[], strace?: string) =>
  observe(packets, strace)
    .filter((host) => host.reason === undefined)
    .map((host) => host.host);

describe("fork egress check", () => {
  it("accepts a listed host by its lookup and its address", () => {
    assert.deepStrictEqual(
      unexpected([lookup("github.com"), answer("github.com", "140.82.1.1"), syn("140.82.1.1")]),
      [],
    );
  });

  it("reports an unlisted host that was only looked up", () => {
    assert.deepStrictEqual(unexpected([lookup("Collect.Example.org.")]), ["collect.example.org"]);
  });

  it("reports a direct connection to an address nobody looked up", () => {
    assert.deepStrictEqual(unexpected([syn("192.0.2.1", "4443")]), ["192.0.2.1:4443"]);
  });

  it("reports an unlisted name in a TLS greeting to a listed host's address", () => {
    const packets = [
      lookup("github.com"),
      answer("github.com", "140.82.1.1"),
      syn("140.82.1.1"),
      hello("140.82.1.1", "hidden.example.org"),
    ];
    assert.deepStrictEqual(unexpected(packets), ["hidden.example.org"]);
  });

  it("reports datagrams and IPv6 too", () => {
    const packets = [
      packet({ "frame.time_epoch": "1", "ip.src": APP, "ip.dst": "1.1.1.1", "udp.dstport": "53" }),
      packet({
        "frame.time_epoch": "1",
        "ipv6.src": "fd13:7a11::2",
        "ipv6.dst": "2001:db8::1",
        "tcp.dstport": "443",
        "tcp.flags.syn": "1",
      }),
    ];
    assert.deepStrictEqual(unexpected(packets), ["1.1.1.1:53", "2001:db8::1:443"]);
  });

  it("names the process that connected, and the one that asked for the name", () => {
    const strace = [
      '7<libuv-worker> 99.990 connect(21, {sa_family=AF_INET, sin_port=htons(53), sin_addr=inet_addr("168.63.129.16")}, 16) = 0',
      '7<t3> 100.200 connect(24, {sa_family=AF_INET, sin_port=htons(443), sin_addr=inet_addr("203.0.113.9")}, 16) = -1 EINPROGRESS (Operation now in progress)',
      '8<t3> 100.300 connect(25, {sa_family=AF_INET6, sin6_port=htons(443), sin6_flowinfo=htonl(0), inet_pton(AF_INET6, "2001:db8::5", &sin6_addr), sin6_scope_id=0}, 28) = -1 ENETUNREACH',
      '9<t3> 100.300 connect(26, {sa_family=AF_UNIX, sun_path="/run/x"}, 110) = 0',
    ].join("\n");
    assert.deepStrictEqual(
      parseConnects(strace).map((connect) => [connect.process, connect.ip, connect.port]),
      [
        ["libuv-worker", DNS, 53],
        ["t3", "203.0.113.9", 443],
        ["t3", "2001:db8::5", 443],
      ],
    );
    const [host] = observe(
      [lookup("a.example.org"), answer("a.example.org", "203.0.113.9"), syn("203.0.113.9")],
      strace,
    );
    assert.deepStrictEqual(host?.processes, ["libuv-worker", "t3"]);
  });

  it("matches wildcards below the name only", () => {
    assert.strictEqual(allowedReason("a.example.net", ALLOWLIST), "tests");
    assert.isUndefined(allowedReason("example.net", ALLOWLIST));
    assert.isUndefined(allowedReason("notexample.net", ALLOWLIST));
    assert.isUndefined(allowedReason("github.com.example.org", ALLOWLIST));
  });

  it("accepts a host limited to one step only while that step runs", () => {
    const allowlist = [{ host: "github.com", reason: "releases", onlyDuring: "update" }];
    const steps = [{ name: "update", ok: true, required: true, from: 100, to: 110 }];
    const reason = (packets: string[], ran = steps) =>
      limitToSteps(observe(packets), ran, allowlist).find((host) => host.host === "github.com")
        ?.reason;
    const during = lookup("github.com", "100.5");
    assert.strictEqual(reason([during]), "releases");
    assert.isUndefined(reason([lookup("github.com", "99.9"), during]));
    assert.isUndefined(reason([during, lookup("github.com", "110.1")]));
    assert.isUndefined(reason([during, hello("140.82.1.1", "github.com", "120")]));
    assert.isUndefined(reason([during], []));
    // Another host behind the same address does not count against it.
    const shared = [hello("140.82.1.1", "github.com"), hello("140.82.1.1", "a.example.net", "50")];
    assert.strictEqual(reason([during, ...shared]), "releases");
  });

  it("tells apps on a phone apart by the user id on each packet", () => {
    const from = (uid: string, line: string) => `${uid}\t${line}`;
    const byUid = splitByUid(
      [
        from("10174", lookup("github.com")),
        from("", answer("github.com", "140.82.1.1")),
        from("10174", syn("140.82.1.1")),
        from("10120", hello("192.0.2.7", "play.example.org")),
        from("", answer("a.example.org", "192.0.2.8")),
        from("", syn("192.0.2.8")),
      ].join("\n"),
    );
    const seen = (uid: number) =>
      observeHosts({
        packets: byUid.get(uid) ?? "",
        connects: [],
        nameservers: [DNS],
        allowlist: ALLOWLIST,
      }).map(({ host }) => host);
    assert.deepStrictEqual(seen(10174), ["github.com"]);
    assert.deepStrictEqual(seen(10120), ["play.example.org"]);
    // No sender is known for this one, which is kept rather than dropped.
    assert.deepStrictEqual(seen(-1), ["a.example.org"]);
  });

  it("calls a run clean only when it was complete", () => {
    const steps = [
      { name: "open the app", ok: true, required: true },
      { name: "dictate", ok: false, required: false },
    ];
    const listed = observe([lookup("github.com")]);
    const unlisted = observe([lookup("a.example.org")]);
    const verdict = (input: Partial<Parameters<typeof decide>[0]>) =>
      decide({ recorderProblems: [], packetsMissing: false, steps, hosts: listed, ...input })
        .verdict;
    assert.strictEqual(verdict({}), "clean");
    assert.strictEqual(verdict({ hosts: unlisted }), "unexpected");
    assert.strictEqual(verdict({ steps: [] }), "not-checked");
    assert.strictEqual(verdict({ recorderProblems: ["no recorder"] }), "not-checked");
    const broken = [{ name: "open the app", ok: false, required: true }];
    assert.strictEqual(verdict({ steps: broken }), "not-checked");
    assert.strictEqual(verdict({ steps: broken, hosts: unlisted }), "unexpected");
    // With packets missing, an address without a name may be a listed host.
    const gap = { recorderProblems: ["dropped 3 packets"], packetsMissing: true };
    const address = observe([syn("192.0.2.1", "4443")]);
    assert.strictEqual(verdict({ ...gap, hosts: unlisted }), "unexpected");
    assert.strictEqual(verdict({ ...gap, hosts: address }), "not-checked");
    assert.strictEqual(verdict({ hosts: address }), "unexpected");
  });
});
