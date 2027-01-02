const assert = require("node:assert/strict");
const { test } = require("node:test");

const { findMac } = require("./fork-mac-tries.cjs");

/** GitHub with a clock that only moves when the script waits. `macs(n)` says how the n-th try goes. */
function setup({ macs = () => null, latest = () => "0.1.12", runs = [], fail = () => false } = {}) {
  let clock = 0;
  let started = 0;
  const lines = [];
  const all = new Map(runs.map((run) => [run.id, run]));
  const guard =
    (name, act) =>
    async (...args) => {
      if (fail(name, clock)) throw new Error(`${name} is down`);
      return act(...args);
    };
  const github = {
    latest: async () => latest(clock),
    runs: async () => [...all.values()],
    run: async (id) => {
      const run = all.get(id);
      if (run.endsAt <= clock) Object.assign(run, { status: "completed", conclusion: run.end });
      return { ...run };
    },
    started: async (id) => all.get(id).comesAt <= clock,
    start: async () => {
      started += 1;
      const mac = macs(started);
      all.set(started, {
        id: started,
        status: "queued",
        at: clock,
        comesAt: mac ? clock + mac.after : Infinity,
        endsAt: mac ? clock + mac.after + 300_000 : Infinity,
        end: mac?.end,
      });
      return started;
    },
    cancel: async (id) => {
      Object.assign(all.get(id), { status: "completed", conclusion: "cancelled" });
    },
    remove: async (id) => {
      assert.equal(all.get(id).conclusion, "cancelled");
      all.delete(id);
    },
    link: (id) => `run ${id}`,
  };
  for (const name of Object.keys(github)) {
    if (name !== "link") github[name] = guard(name, github[name]);
  }
  const result = findMac({
    github,
    version: "0.1.12",
    log: (line) => lines.push(line),
    now: () => clock,
    wait: async (ms) => {
      clock += ms;
    },
  });
  return { result, all, lines, tries: () => started, clock: () => clock };
}

test("returns the build that a later try got a Mac for, and leaves no other run", async () => {
  const mac = setup({ macs: (n) => n === 4 && { after: 4_000, end: "success" } });
  assert.equal(await mac.result, 4);
  assert.deepEqual([...mac.all.keys()], [4]);
  assert.match(mac.lines.join("\n"), /Mac found::Try 4 got a Mac after 10 s, 9 min/);
});

test("ends quietly and leaves no run when no Mac comes", async () => {
  const mac = setup();
  assert.equal(await mac.result, null);
  assert.equal(mac.tries(), 34);
  assert.equal(mac.all.size, 0);
  assert.match(mac.lines.at(-1), /^::notice title=No Mac::.* in 34 tries from 00:00 to 01:42 UTC/);
});

test("gives a try up after 45 seconds", async () => {
  const mac = setup({ macs: () => ({ after: 60_000, end: "success" }) });
  assert.equal(await mac.result, null);
});

for (const end of ["failure", "cancelled", "timed_out"]) {
  test(`a build that a Mac took and that ended as ${end} is an error and stays listed`, async () => {
    const mac = setup({ macs: () => ({ after: 0, end }) });
    await assert.rejects(mac.result, new RegExp(`ended as "${end}": run 1`));
    assert.deepEqual([...mac.all.keys()], [1]);
  });
}

test("makes way for a newer release", async () => {
  const mac = setup({ latest: (clock) => (clock > 400_000 ? "0.1.13" : "0.1.12") });
  assert.equal(await mac.result, null);
  assert.ok(mac.clock() < 500_000);
  assert.match(mac.lines.at(-1), /Newer release::0\.1\.13/);
});

test("clears runs left behind and keeps the others", async () => {
  const mac = setup({
    runs: [
      { id: 101, status: "queued", conclusion: null },
      { id: 102, status: "completed", conclusion: "cancelled" },
      { id: 103, status: "completed", conclusion: "failure" },
      { id: 104, status: "completed", conclusion: "success" },
    ],
  });
  await mac.result;
  assert.deepEqual([...mac.all.keys()], [103, 104]);
});

test("goes on after a failed call, and clears the run it left", async () => {
  const mac = setup({ fail: (name, clock) => name === "cancel" && clock < 200_000 });
  assert.equal(await mac.result, null);
  assert.equal(mac.all.size, 0);
});

test("a failed look at a new run does not lose the Mac it gets", async () => {
  const mac = setup({
    macs: () => ({ after: 4_000, end: "success" }),
    fail: (name, clock) => name === "started" && clock < 15_000,
  });
  assert.equal(await mac.result, 1);
});

test("is an error when it can never see whether a Mac came", async () => {
  const mac = setup({ fail: (name) => name === "started" });
  await assert.rejects(mac.result, /5 tries in a row failed: started is down/);
});

test("failed looks do not end a build that is under way", async () => {
  const mac = setup({
    macs: () => ({ after: 0, end: "success" }),
    fail: (name, clock) => name === "run" && clock < 400_000,
  });
  assert.equal(await mac.result, 1);
});

test("is an error when tries cannot be started at all", async () => {
  const mac = setup({ fail: (name) => name === "start" });
  await assert.rejects(mac.result, /5 tries in a row failed: start is down/);
});
