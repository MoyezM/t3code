const assert = require("node:assert/strict");
const { test } = require("node:test");

const { openOnMac } = require("./fork-mac-open.cjs");

/** GitHub with a Mac free on the `macOn`-th try, whose check ends as `conclusion`. */
function fake({ macOn, conclusion = "success", left = [], fail = {} }) {
  let clock = Date.parse("2027-01-02T12:00:00Z");
  let ids = 100;
  let starts = 0;
  const runs = new Map(left.map((run) => [run.id, run]));
  const logs = [];
  const github = {
    runs: async () => [...runs.values()],
    run: async (id) => {
      const run = runs.get(id);
      if (run.mac && clock > run.at + 3 * 60_000) return { status: "completed", conclusion };
      return run;
    },
    started: async (id) => {
      if (fail.look) throw new Error("HTTP 502");
      return runs.get(id).mac;
    },
    start: async () => {
      starts += 1;
      if (fail.start) throw new Error("HTTP 500");
      const id = (ids += 1);
      runs.set(id, { id, status: "queued", mac: starts === macOn, at: clock });
      runs.get(id).created_at = new Date(clock).toISOString();
      return id;
    },
    cancel: async (id) => {
      Object.assign(runs.get(id), { status: "completed", conclusion: "cancelled" });
    },
    remove: async (id) => runs.delete(id),
    link: (id) => `run ${id}`,
  };
  const began = clock;
  return {
    runs,
    logs,
    starts: () => starts,
    minutes: () => (clock - began) / 60_000,
    check: () =>
      openOnMac({
        github,
        log: (line) => logs.push(line),
        now: () => clock,
        wait: async (ms) => void (clock += ms),
      }),
  };
}

test("the app is opened on the first Mac that comes", async () => {
  const world = fake({ macOn: 2 });
  assert.equal(await world.check(), "opened");
  assert.equal(world.starts(), 2);
  assert.equal(world.runs.size, 1);
});

test("an app that does not pass is never tried again, nor called unopened", async () => {
  for (const conclusion of ["failure", "timed_out", "cancelled"]) {
    const world = fake({ macOn: 1, conclusion });
    assert.equal(await world.check(), "failed");
    assert.equal(world.starts(), 1);
    assert.match(world.logs.at(-1), /^::error::/);
  }
});

test("without a Mac it gives up within minutes and leaves no run behind", async () => {
  const world = fake({});
  assert.equal(await world.check(), "not-opened");
  assert.equal(world.starts(), 4);
  assert.equal(world.runs.size, 0);
  assert.ok(world.minutes() < 8);
});

test("trouble with GitHub says nothing about the app", async () => {
  assert.equal(await fake({ macOn: 1, fail: { start: true } }).check(), "not-opened");
  assert.equal(await fake({ macOn: 1, fail: { look: true } }).check(), "not-opened");
});

test("runs left by a killed job are removed, those of another release are not", async () => {
  const old = "2027-01-02T11:00:00Z";
  const fresh = "2027-01-02T11:59:00Z";
  const world = fake({
    left: [
      { id: 1, status: "queued", created_at: old },
      { id: 2, status: "completed", conclusion: "cancelled", created_at: old },
      { id: 3, status: "completed", conclusion: "failure", created_at: old },
      { id: 4, status: "queued", created_at: fresh },
    ],
  });
  await world.check();
  assert.deepEqual([...world.runs.keys()], [3, 4]);
});
