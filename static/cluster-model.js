// The living cluster on the home page: its rules, apart from its drawing
// (cluster.js). No clock, no DOM, no randomness of its own: call step() with
// the seconds that passed. scripts/test-cluster.cjs holds it to what
// WasmKeep promises.
//
// Two clocks run side by side. What servers do is SPEED times faster than
// life, in the proportions of WasmKeep's defaults
// (https://docs.wasmkeep.dev/operate/failover-and-scaling.html). A request, which
// takes milliseconds, is slowed down so that one can follow it.
(() => {
  "use strict";

  const SPEED = 3;
  // Seconds of life.
  const LEASE = 10; // how long a server may run its actors without renewing
  const GRACE = 5; // then the others wait this long, to be certain
  const FENCE = LEASE + GRACE;
  const RENEW = 2; // a live server renews this often
  const FETCH = 1.5; // the first actor read back from the bucket
  const FETCH_ALL = 4; // the others follow within this time
  const HAND = 2; // one actor handed from an emptying server to another
  const WAKE = 1.2; // an actor that slept (drawn longer than it is)
  const SLEEP = 30; // an actor nobody called for this long sleeps
  const BOOT = 8; // a server that starts
  // Seconds on the screen: the legs of a request.
  const LEG = { in: 0.95, reach: 0.55, work: 0.28, save: 0.55, back: 0.45, out: 0.95 };

  const CAST = [
    // app, kind, name, and the writes it had before the page was opened
    ["chat", "room", "lobby", 214], ["shop", "cart", "ada", 3], ["chat", "room", "music", 87],
    ["shop", "stock", "tea", 42], ["chat", "room", "games", 130], ["shop", "cart", "leo", 6],
    ["chat", "room", "paris", 58], ["shop", "stock", "cups", 19], ["chat", "room", "help", 71],
    ["shop", "cart", "kim", 0], ["chat", "room", "news", 0], ["shop", "cart", "noor", 0],
  ];
  const IDS = ["a", "b", "c", "d", "e"];

  class Cluster {
    constructor({ servers = 3, actors = 9, visitors = 8, random = Math.random } = {}) {
      this.random = random;
      this.clock = 0; // seconds of life
      this.now = 0; // seconds on the screen
      this.servers = [];
      this.actors = [];
      this.requests = [];
      this.visitors = [];
      this.bucket = new Map(); // actor id -> { value, done: ids of its writes }
      this.acknowledged = new Map(); // actor id -> writes a visitor was told are safe
      this.confirmed = 0;
      this.nextRequest = 1;
      this.nextVisitor = 1;
      this.note = { key: "rest" };
      for (let i = 0; i < servers; i++) this.addServer(true);
      for (let i = 0; i < actors; i++) this.addActor(this.servers[i % servers].id);
      this.setVisitors(visitors);
    }

    // ---- What a visitor of the page can do

    addServer(ready = false) {
      const id = IDS[this.servers.length];
      if (!id) return null;
      const server = { id, state: ready ? "live" : "starting", since: this.clock, renewed: this.clock };
      this.servers.push(server);
      if (!ready) this.say("added", id);
      return server;
    }

    kill(id) {
      const s = this.server(id);
      if (!s || s.state === "dead") return false;
      s.state = "dead";
      s.since = this.clock;
      for (const a of this.actors) {
        if (a.state === "asleep") {
          // It ran nowhere: the next request may start it on any server.
          if (a.home === id) a.home = null;
        } else if (a.state === "moving" && a.to === id) {
          a.state = "awake";
          a.to = null;
          this.release(a);
        } else if (a.owner === id) {
          a.state = "lost";
          a.to = null;
          a.busy = null;
          a.queue = [];
        }
      }
      for (const r of this.requests) {
        if (r.stage === "in" && r.entry === id) this.enter(r, Math.min(r.t, 0.4));
        else if (["reach", "queue", "work", "save", "back"].includes(r.stage) && r.at === id) this.wait(r, id);
      }
      this.say(this.live().length ? "killed" : "all-dead", id);
      return true;
    }

    // Empties a server: its actors move over one by one, with no wait.
    empty(id) {
      const s = this.server(id);
      if (!s || s.state !== "live" || this.live().length < 2) return false;
      s.state = "emptying";
      for (const r of this.requests) if (r.stage === "in" && r.entry === id) this.enter(r, Math.min(r.t, 0.4));
      this.say("emptying", id);
      return true;
    }

    canStart(id) {
      const s = this.server(id);
      if (!s) return false;
      if (s.state === "empty") return true;
      if (s.state !== "dead" || this.clock - s.since < FENCE) return false;
      return !this.live().length || !this.actors.some((a) => a.state === "lost" && a.owner === id);
    }

    start(id) {
      const s = this.server(id);
      if (!this.canStart(id)) return false;
      if (s.state === "empty") {
        s.state = "live";
        this.say("back", id);
      } else {
        s.state = "starting";
        this.say("starting", id);
      }
      s.since = this.clock;
      s.renewed = this.clock;
      return true;
    }

    setVisitors(n) {
      while (this.visitors.length < n) {
        this.visitors.push({ id: this.nextVisitor++, request: null, rest: this.now + this.random() * 1.8 });
      }
      this.wanted = n;
      // Those who leave do it once they have their answer.
      this.trim();
    }

    trim() {
      for (let i = this.visitors.length - 1; i >= 0 && this.visitors.length > this.wanted; i--) {
        if (!this.visitors[i].request) this.visitors.splice(i, 1);
      }
    }

    // A new name: nothing exists of it until its first request.
    addActor(home = null) {
      const cast = CAST[this.actors.length];
      if (!cast) return null;
      const [app, kind, name, before] = cast;
      const id = `${kind}/${name}`;
      const actor = {
        id, app, kind, name, value: before, owner: home, home, to: null,
        state: home ? "awake" : "asleep", called: this.clock, until: 0, busy: null, queue: [],
      };
      this.actors.push(actor);
      this.bucket.set(id, { value: before, before, done: new Set() });
      this.acknowledged.set(id, before);
      return actor;
    }

    // ---- Questions

    server(id) { return this.servers.find((s) => s.id === id); }
    actor(id) { return this.actors.find((a) => a.id === id); }
    live() { return this.servers.filter((s) => s.state === "live"); }
    /** The actors a server runs, or is about to. */
    load(id) {
      return this.actors.filter((a) => (a.state === "moving" ? a.to : a.owner) === id && a.state !== "asleep").length;
    }
    /** Writes a visitor was told are safe, and that the bucket does not have. */
    lost() {
      let n = 0;
      for (const [id, told] of this.acknowledged) n += Math.max(0, told - this.bucket.get(id).value);
      return n;
    }
    /** What is left of a server's lease, 0 to 1, then of the wait after it. */
    lease(s) {
      if (s.state === "starting") return { lease: 0, grace: 0 };
      if (s.state !== "dead") return { lease: 1 - (this.clock - s.renewed) / LEASE, grace: 1 };
      const t = this.clock - s.since;
      return { lease: Math.max(0, 1 - t / LEASE), grace: Math.max(0, Math.min(1, 1 - (t - LEASE) / GRACE)) };
    }
    waiting(id) { return this.requests.filter((r) => r.stage === "wait" && r.at === id); }
    settled() {
      return this.servers.every((s) => ["live", "empty"].includes(s.state) || (s.state === "dead" && this.canStart(s.id)))
        && this.actors.every((a) => ["awake", "asleep"].includes(a.state));
    }

    say(key, server = null) { this.note = { key, server }; }

    // ---- Requests

    // Which server a visitor's request goes in by: any that is up.
    enter(r, t = 0) {
      const live = this.live();
      if (!live.length) {
        r.stage = "door"; // the load balancer has nowhere to send it
        r.t = 0;
        return;
      }
      r.stage = "in";
      r.t = t;
      r.entry = live[Math.floor(this.random() * live.length)].id;
    }

    wait(r, at) {
      r.stage = "wait";
      r.t = 0;
      r.at = at;
    }

    // From where it is to the server that has its actor.
    reach(r, from, to) {
      r.stage = "reach";
      r.t = 0;
      r.from = from;
      r.at = to;
    }

    // A server got a request: its own actor, another's, or nobody's.
    arrive(r, at) {
      const a = this.actor(r.actor);
      a.called = this.clock;
      if (a.state === "awake") this.reach(r, at, a.owner);
      else if (a.state === "asleep") {
        const to = this.place(a);
        a.state = "waking";
        a.owner = to;
        a.until = this.clock + WAKE;
        this.wait(r, to);
      } else this.wait(r, a.state === "moving" ? a.to : a.owner);
    }

    // Where an actor nobody runs starts: where it was, unless that server is
    // clearly fuller than the emptiest one.
    place(a, except = null) {
      const up = (state) => this.servers.filter((s) => s.state === state && s.id !== except);
      const live = up("live").length ? up("live") : up("emptying");
      if (!live.length) return null;
      const least = live.reduce((best, s) => (this.load(s.id) < this.load(best.id) ? s : best));
      const home = live.find((s) => s.id === a.home);
      return home && this.load(home.id) - this.load(least.id) < 2 ? home.id : least.id;
    }

    // The requests that waited for an actor go to it.
    release(a) {
      for (const r of this.requests) {
        if (r.actor === a.id && r.stage === "wait") this.reach(r, r.at, a.owner);
      }
    }

    // ---- Time

    step(seconds) {
      this.now += seconds;
      this.clock += seconds * SPEED;
      this.stepServers();
      this.stepActors();
      this.stepVisitors();
      for (const r of [...this.requests]) this.stepRequest(r, seconds);
    }

    stepServers() {
      for (const s of this.servers) {
        const age = this.clock - s.since;
        if (s.state === "starting" && age >= BOOT) {
          s.state = "live";
          s.renewed = this.clock;
          this.say("back", s.id);
          this.free(s.id); // when no other server was left to do it
        }
        if (["live", "emptying", "empty"].includes(s.state) && this.clock - s.renewed >= RENEW) s.renewed = this.clock;
        if (s.state === "dead") {
          if (this.note.key === "killed" && this.note.server === s.id && age >= LEASE) this.say("grace", s.id);
          if (age >= FENCE && this.live().length) this.free(s.id);
        }
        if (s.state === "emptying") {
          const mine = this.actors.filter((a) => a.owner === s.id && a.state !== "asleep");
          if (!mine.length) {
            s.state = "empty";
            for (const a of this.actors) if (a.home === s.id) a.home = null;
            this.say("empty", s.id);
          } else if (!mine.some((a) => a.state === "moving")) {
            const next = mine.find((a) => a.state === "awake" && !a.busy);
            const to = next && this.place(next, s.id);
            if (to) {
              next.state = "moving";
              next.to = to;
              next.until = this.clock + HAND;
              for (const r of next.queue) this.wait(r, s.id);
              next.queue = [];
              for (const r of this.requests) if (r.actor === next.id && r.stage === "reach") this.wait(r, s.id);
            }
          }
        }
      }
      if (this.note.key === "all-dead" && this.live().length) this.say("rest");
    }

    // A dead server's right to its actors is over: the others take them.
    free(id) {
      const lost = this.actors.filter((a) => a.state === "lost" && a.owner === id);
      if (!lost.length) return;
      // Those somebody waits for first.
      const wanted = (a) => (this.requests.some((r) => r.actor === a.id && r.stage === "wait") ? 0 : 1);
      lost.sort((x, y) => wanted(x) - wanted(y));
      lost.forEach((a, i) => {
        a.home = null;
        a.owner = this.place(a);
        a.state = "fetching";
        a.until = this.clock + FETCH + (i * FETCH_ALL) / Math.max(4, lost.length - 1);
      });
      this.fetchFor = id;
      this.say("free", id);
    }

    stepActors() {
      for (const a of this.actors) {
        if (["fetching", "waking", "moving"].includes(a.state) && this.clock >= a.until) {
          const fetched = a.state === "fetching";
          if (a.state === "moving") a.owner = a.to;
          // What a server runs after a takeover is what the bucket has.
          a.value = this.bucket.get(a.id).value;
          a.to = null;
          a.home = a.owner;
          a.state = "awake";
          a.called = this.clock;
          this.release(a);
          if (fetched && !this.actors.some((o) => o.state === "fetching" || o.state === "lost")) this.say("safe", this.fetchFor);
        }
        if (a.state === "awake" && !a.busy && a.queue.length) {
          // One request at a time.
          a.busy = a.queue.shift();
          a.busy.stage = "work";
          a.busy.t = 0;
        }
        if (a.state === "awake" && !a.busy && !a.queue.length && this.clock - a.called >= SLEEP
          && !this.requests.some((r) => r.actor === a.id && r.stage !== "out")) {
          a.state = "asleep";
          a.home = a.owner;
          a.owner = null;
        }
      }
    }

    // While one server is clearly fuller than another, visitors leave one of
    // its actors alone. It falls asleep, and wakes where there is room: that
    // is how a new server fills in life too.
    restless() {
      const live = this.live();
      if (live.length < 2) return null;
      const sleeper = this.actors.find((a) => a.state === "asleep" && a.id === this.quiet);
      if (sleeper) return { wake: sleeper };
      const by = [...live].sort((x, y) => this.load(x.id) - this.load(y.id));
      const full = by[by.length - 1].id;
      if (this.load(full) - this.load(by[0].id) < 2) {
        this.quiet = null;
        return null;
      }
      let a = this.actor(this.quiet);
      if (!a || a.owner !== full) a = this.actors.find((x) => x.owner === full && x.state === "awake");
      this.quiet = a ? a.id : null;
      return a ? { spare: a } : null;
    }

    stepVisitors() {
      if (this.visitors.length > this.wanted) this.trim();
      for (const v of this.visitors) {
        if (v.request || this.now < v.rest) continue;
        const restless = this.restless();
        let a = restless && restless.wake;
        const unborn = this.actors.find((x) => x.state === "asleep" && !this.bucket.get(x.id).value);
        if (!a && unborn && this.random() < 0.5) a = unborn;
        // What does not answer is what people ask for again.
        const silent = this.actors.filter((x) => x.state === "lost");
        if (!a && silent.length && this.random() < 0.4) a = silent[Math.floor(this.random() * silent.length)];
        if (!a) {
          const pool = this.actors.filter((x) => !(restless && restless.spare === x));
          a = pool[Math.floor(this.random() * pool.length)];
        }
        const r = {
          id: this.nextRequest++, visitor: v.id, actor: a.id, app: a.app, write: this.random() < 0.5,
          stage: "in", t: 0, entry: null, from: null, at: null, told: false,
        };
        v.request = r;
        this.requests.push(r);
        this.enter(r);
      }
    }

    stepRequest(r, seconds) {
      if (r.stage === "wait" || r.stage === "queue") return;
      if (r.stage === "door") {
        if (this.live().length) this.enter(r, 0.4);
        return;
      }
      r.t += seconds / LEG[r.stage];
      if (r.t < 1) return;
      const a = this.actor(r.actor);
      const copy = this.bucket.get(r.actor);
      if (r.stage === "in") this.arrive(r, r.entry);
      else if (r.stage === "reach") {
        if (a.state === "awake" && a.owner === r.at) {
          r.stage = "queue";
          r.t = 0;
          a.queue.push(r);
          a.called = this.clock;
        } else this.arrive(r, r.at); // it moved meanwhile
      } else if (r.stage === "work") {
        // A write sent again after a crash is recognised by its id.
        if (r.write && !copy.done.has(r.id)) {
          a.value += 1;
          r.stage = "save";
          r.t = 0;
        } else this.answer(r, a);
      } else if (r.stage === "save") {
        copy.value = a.value;
        copy.done.add(r.id);
        r.stage = "back";
        r.t = 0;
      } else if (r.stage === "back") this.answer(r, a);
      else if (r.stage === "out") {
        if (r.write) {
          this.acknowledged.set(r.actor, this.acknowledged.get(r.actor) + 1);
          this.confirmed += 1;
        }
        const v = this.visitors.find((x) => x.id === r.visitor);
        v.request = null;
        v.rest = this.now + 0.3 + this.random() * 1.5;
        v.served = this.now;
        this.requests.splice(this.requests.indexOf(r), 1);
      }
    }

    answer(r, a) {
      r.stage = "out";
      r.t = 0;
      a.busy = null;
      a.called = this.clock;
    }
  }

  const api = { Cluster, SPEED, LEASE, GRACE, FENCE, MOST_SERVERS: IDS.length, MOST_ACTORS: CAST.length };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.WasmKeepCluster = api;
})();
