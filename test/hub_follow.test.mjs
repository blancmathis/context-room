import assert from "node:assert/strict";
import test from "node:test";
import { createHubFollow } from "../src/hub_follow.mjs";

// A rebuild that takes `took` ms, under a mocked clock: the times at which each rebuild starts.
function rig(t, took) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 100_000 });
  const starts = [], begin = Date.now();
  const hub = createHubFollow(() => {
    starts.push(Date.now() - begin);
    return new Promise((resolve) => setTimeout(resolve, took));
  });
  const advance = async (ms) => {
    for (let left = ms; left > 0; left -= 100) {
      t.mock.timers.tick(100);
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  return { hub, starts, advance };
}

test("a stream of agent writes rebuilds the Hub list a third of the time at most", async (t) => {
  const { hub, starts, advance } = rig(t, 5_000);
  for (let i = 0; i < 40; i += 1) { hub.follow(); await advance(1_000); }
  assert.deepEqual(starts, [300, 15_300, 30_300]);
});

test("a decision made while the list is rebuilt is followed at once, not after twice the time of the rebuild", async (t) => {
  const { hub, starts, advance } = rig(t, 14_000);
  hub.follow();
  await advance(10_000);
  hub.follow({ decision: true });
  hub.follow();
  await advance(10_000);
  assert.equal(starts.length, 2);
  assert.ok(starts[1] - (300 + 14_000) <= 2_000, `the second rebuild started ${starts[1] - 14_300} ms after the first one`);
});

test("a decision brings forward a rebuild that waited for its turn; a write does not", async (t) => {
  const { hub, starts, advance } = rig(t, 10_000);
  hub.follow();
  await advance(10_500);
  hub.follow();
  await advance(1_000);
  hub.follow();
  await advance(1_000);
  assert.equal(starts.length, 1);
  hub.follow({ decision: true });
  await advance(2_000);
  assert.equal(starts.length, 2);
  assert.ok(starts[1] <= 14_600);
});

test("a closed Hub rebuilds nothing, and a rebuild that fails does not stop the next ones", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 100_000 });
  let runs = 0;
  const hub = createHubFollow(() => { runs += 1; throw new Error("no disk"); });
  const pass = async () => { t.mock.timers.tick(5_000); await new Promise((resolve) => setImmediate(resolve)); };
  hub.follow(); await pass();
  hub.follow(); await pass();
  assert.equal(runs, 2);
  hub.follow(); hub.close(); hub.follow({ decision: true }); await pass();
  assert.equal(runs, 2);
});
