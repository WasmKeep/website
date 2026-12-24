// The rules of the living cluster: node --test scripts/test-cluster.cjs
"use strict";
const assert = require("node:assert");
const test = require("node:test");
const { Cluster, SPEED, FENCE } = require("../static/cluster-model.js");

const DT = 1 / 60;
const seeded = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const make = (seed, options = {}) => new Cluster({ random: seeded(seed), ...options });

// What must hold after every step, whatever was clicked.
function check(c, seen) {
  for (const v of c.visitors) {
    if (v.request) assert.ok(c.requests.includes(v.request), "a request vanished");
  }
  assert.equal(c.requests.length, c.visitors.filter((v) => v.request).length, "a request belongs to nobody");
  for (const a of c.actors) {
    if (a.state === "awake" || a.state === "moving") {
      assert.notEqual(c.server(a.owner).state, "dead", `${a.id} runs on a dead server`);
      assert.ok(["live", "emptying"].includes(c.server(a.owner).state), `${a.id} on ${c.server(a.owner).state}`);
    }
    if (a.state === "asleep") assert.equal(a.owner, null);
    if (a.busy) assert.equal(a.busy.actor, a.id);
    const copy = c.bucket.get(a.id);
    assert.ok(copy.value >= (seen.get(a.id) || 0), "the bucket went back");
    assert.equal(copy.value, copy.before + copy.done.size, "a write counted twice, or not at all");
    assert.ok(c.acknowledged.get(a.id) <= copy.value, "a confirmed write is missing");
    // Never more than one write ahead of the bucket: one request at a time.
    if (a.state === "awake") assert.ok(a.value === copy.value || a.value === copy.value + 1);
    seen.set(a.id, copy.value);
  }
  const working = c.requests.filter((r) => ["work", "save", "back"].includes(r.stage));
  assert.equal(new Set(working.map((r) => r.actor)).size, working.length, "two requests in one actor");
  for (const r of c.requests) {
    if (["reach", "queue", "work", "save", "back"].includes(r.stage)) {
      assert.notEqual(c.server(r.at).state, "dead", `a request at a dead server: ${r.stage}`);
    }
  }
  assert.equal(c.lost(), 0);
}
function run(c, seconds, seen = new Map()) {
  for (let i = 0; i < seconds / DT; i++) {
    c.step(DT);
    check(c, seen);
  }
}

test("at rest: requests are answered and nothing is said", () => {
  const c = make(1);
  run(c, 30);
  assert.ok(c.confirmed > 10, `${c.confirmed}`);
  assert.equal(c.note.key, "rest");
});

test("a killed server: the wait, then the takeover, in the times of the docs", () => {
  const c = make(2);
  run(c, 6);
  const mine = c.actors.filter((a) => a.owner === "b" && a.state === "awake");
  assert.ok(mine.length >= 2);
  c.kill("b");
  const at = c.clock;
  while (c.clock - at < FENCE - 0.5) {
    run(c, DT);
    for (const a of mine) assert.equal(a.state, "lost", "taken over too early");
  }
  assert.ok(c.waiting("b").length > 0, "nobody waits");
  assert.equal(c.note.key, "grace");
  while (mine.some((a) => a.state !== "awake" && a.state !== "asleep")) run(c, DT);
  const took = c.clock - at;
  assert.ok(took > 15 && took < 22.5, `taken over after ${took}`);
  assert.equal(c.note.key, "safe");
  run(c, 3);
  assert.equal(c.waiting("b").length, 0, "somebody still waits");
  assert.equal(c.load("b"), 0);
});

test("a server is emptied without the wait, and comes back", () => {
  const c = make(3);
  run(c, 5);
  c.empty("a");
  const at = c.clock;
  while (c.server("a").state !== "empty") run(c, DT);
  assert.ok(c.clock - at < 12, `${c.clock - at}`);
  assert.equal(c.load("a"), 0);
  assert.ok(c.start("a"));
  run(c, 60);
  assert.ok(c.load("a") >= 1, "nobody came back");
});

test("a new server fills by itself", () => {
  const c = make(4);
  run(c, 3);
  c.addServer();
  run(c, 70);
  assert.ok(c.load("d") >= 1, `${c.load("d")}`);
});

test("every server dies: requests wait at the door, and one that starts again is enough", () => {
  const c = make(5);
  run(c, 5);
  for (const id of ["a", "b", "c"]) c.kill(id);
  assert.equal(c.note.key, "all-dead");
  run(c, 8);
  assert.ok(c.requests.some((r) => r.stage === "door"));
  assert.equal(c.start("a"), true);
  run(c, 14);
  assert.equal(c.load("a") + c.actors.filter((a) => a.state === "asleep").length, c.actors.length);
  assert.equal(c.requests.filter((r) => r.stage === "door").length, 0);
});

test("a dead server cannot start before the others may take over", () => {
  const c = make(6);
  c.kill("a");
  run(c, 2);
  assert.equal(c.start("a"), false);
});

test("more visitors, new actors, and fewer again", () => {
  const c = make(7);
  while (c.addActor());
  c.setVisitors(30);
  run(c, 25);
  assert.equal(c.visitors.length, 30);
  assert.ok(c.actors.every((a) => a.state !== "asleep" || c.bucket.get(a.id).value >= 0));
  c.setVisitors(8);
  run(c, 8);
  assert.equal(c.visitors.length, 8);
});

test("anything, clicked in any order, for 200 seeds", () => {
  let confirmed = 0;
  for (let seed = 100; seed < 300; seed++) {
    const random = seeded(seed * 7);
    const c = make(seed);
    const seen = new Map();
    for (let i = 0; i < 25; i++) {
      const id = c.servers[Math.floor(random() * c.servers.length)].id;
      const what = random();
      if (what < 0.35) c.kill(id);
      else if (what < 0.5) c.empty(id);
      else if (what < 0.8) c.start(id);
      else if (what < 0.87) c.addServer();
      else if (what < 0.93) c.addActor();
      else c.setVisitors(4 + Math.floor(random() * 24));
      run(c, random() * 4, seen);
    }
    // Left alone with one server up, everything answers again.
    if (!c.live().length) {
      run(c, 12, seen);
      const any = c.servers.find((s) => c.canStart(s.id));
      if (any) c.start(any.id);
    }
    run(c, 14, seen);
    assert.ok(c.live().length > 0, `seed ${seed}`);
    assert.equal(c.requests.filter((r) => r.stage === "door").length, 0, `seed ${seed}`);
    assert.ok(c.actors.every((a) => a.state !== "lost"), `seed ${seed}`);
    confirmed += c.confirmed;
  }
  assert.ok(confirmed > 5000);
});

test("the checks can fail: a write that is lost is seen", () => {
  const c = make(8);
  run(c, 20);
  const a = c.actors.find((x) => c.acknowledged.get(x.id) > c.bucket.get(x.id).before + 1);
  c.bucket.get(a.id).value = c.acknowledged.get(a.id) - 1;
  assert.equal(c.lost(), 1);
  assert.equal(SPEED, 4);
});
