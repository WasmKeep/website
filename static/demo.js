// "Kill a server" on the home page: a drawing of the default timings, not a
// live cluster. Nothing moves before a click. One button kills the server
// that runs room/lobby; the other follows one confirmed write to the bucket
// and back. Without this script the picture stands still.
(() => {
  "use strict";
  const SPEED = 3; // times faster than life
  const LEASE = 10; // s: a server's right to run its programs
  const FREE = 15; // s: the lease, then 5 s to be certain
  const BACK = [17, 19, 21]; // s: when each program answers again (docs: 15 to about 21 s, then the restore)
  const SHEET_Y = { a: 74, b: 176, c: 278 };
  const X = 215;
  const BUCKET = [X, 366];
  const YOU = [385, 12];

  // The model alone: which part of the wait a moment is in, and how full
  // each of the three bars is. Tested by scripts/test-demo.cjs.
  const last = BACK[BACK.length - 1];
  const part = (t, from, to) => Math.max(0, Math.min(1, (t - from) / (to - from)));
  const waitAt = (t) => ({
    phase: t < LEASE ? "lease" : t < FREE ? "certain" : t < last ? "restore" : "done",
    bars: [part(t, 0, LEASE), part(t, LEASE, FREE), part(t, FREE, last)],
    back: BACK.filter((b) => t >= b).length,
  });
  if (typeof module !== "undefined" && module.exports) module.exports = { waitAt };
  if (typeof document === "undefined") return;

  const root = document.querySelector("[data-demo]");
  if (!root) return;
  const $ = (name) => root.querySelector(`[data-${name}]`);
  const now = $("now");
  const count = $("count");
  const killButton = $("kill");
  const killLabel = $("kill-label");
  const writeButton = $("write");
  const bars = [...root.querySelectorAll(".wait-bar i")];
  const steps = [...$("wait").children];
  const packet = root.querySelector(".d-packet");
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  const sheets = Object.fromEntries([...root.querySelectorAll(".d-sheet")].map((g) => [g.dataset.server, g]));

  // The nine cells of a sheet; the first three are where programs start.
  const CELLS = [[-50, -14], [50, -14], [0, 28], [0, 0], [0, -28], [-100, 0], [100, 0], [-50, 14], [50, 14]];
  const programs = [...root.querySelectorAll(".d-tile")].map((el, i) => ({ el, on: el.dataset.on, cell: i % 3, waiting: false }));
  const mine = programs.find((p) => p.el.classList.contains("d-mine"));

  const spot = (p) => [X + CELLS[p.cell][0], SHEET_Y[p.on] + CELLS[p.cell][1]];
  const place = (p, [x, y]) => p.el.setAttribute("transform", `translate(${x} ${y})`);
  const say = (text) => { now.textContent = text; };

  let dead = null; // the server that does not answer
  let t = 0; // s since it died
  let timer = null;
  let restored = 0;
  let queue = [];
  let writing = false;
  let saved = 0;

  const label = () => {
    killLabel.textContent = timer ? `Server ${dead} is down` : dead ? `Start server ${dead} again` : `Kill server ${mine.on}`;
    killButton.classList.toggle("danger", !dead);
    // Not `disabled`: that would take the keyboard's focus away.
    killButton.setAttribute("aria-disabled", String(timer !== null));
  };

  // Moves an element along points, each leg in `ms`.
  const travel = (move, points, ms, done) => {
    if (calm.matches) { move(points[points.length - 1]); done(); return; }
    let leg = 0;
    let start = performance.now();
    const frame = (time) => {
      const k = Math.min(1, Math.max(0, (time - start) / ms));
      const [a, b] = [points[leg], points[leg + 1]];
      move([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
      if (k === 1) {
        leg += 1;
        start = time;
        if (leg === points.length - 1) { done(); return; }
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  };

  const showWait = (wait) => {
    bars.forEach((bar, i) => { bar.style.width = `${wait.bars[i] * 100}%`; });
    const at = ["lease", "certain", "restore"].indexOf(wait.phase);
    steps.forEach((step, i) => step.classList.toggle("now", i === at));
  };

  const takeOver = (p) => {
    const live = Object.keys(SHEET_Y).filter((s) => s !== dead);
    const held = (s) => programs.filter((q) => q !== p && q.on === s);
    p.on = live.reduce((best, s) => (held(s).length < held(best).length ? s : best));
    const used = held(p.on).map((q) => q.cell);
    p.cell = CELLS.findIndex((_, i) => !used.includes(i));
    p.waiting = false;
    p.el.classList.remove("d-lost");
    travel((xy) => place(p, xy), [BUCKET, spot(p)], 500, () => {});
  };

  let phase = "";
  const tick = () => {
    t += 0.1 * SPEED;
    const wait = waitAt(t);
    showWait(wait);
    if (wait.phase !== phase) {
      phase = wait.phase;
      if (phase === "certain") say(`Server ${dead} has lost its right to run them. Five seconds more, to be certain that it stopped.`);
      if (phase === "restore") say("The programs are free. The other servers read them back from the bucket.");
    }
    while (restored < wait.back) {
      takeOver(queue[restored]);
      restored += 1;
    }
    if (phase === "done") {
      clearInterval(timer);
      timer = null;
      say(`All of them answer again, about 20 seconds later. room/lobby is on server ${mine.on}, and still has its ${saved} confirmed ${saved === 1 ? "write" : "writes"}.`);
      label();
    }
  };

  const kill = () => {
    dead = mine.on;
    t = 0;
    restored = 0;
    phase = "lease";
    sheets[dead].classList.add("d-off");
    queue = programs.filter((p) => p.on === dead);
    for (const p of queue) {
      p.waiting = true;
      p.el.classList.add("d-lost");
    }
    say(`Server ${dead} does not answer. Nobody touches its programs yet: it may only be slow.`);
    timer = setInterval(tick, 100);
    label();
  };

  const revive = () => {
    sheets[dead].classList.remove("d-off");
    say(`Server ${dead} is back, and empty. New programs, and ones that wake up, can start there.`);
    dead = null;
    showWait({ phase: "", bars: [0, 0, 0] });
    label();
  };

  killButton.addEventListener("click", () => {
    if (timer) return;
    if (dead) revive();
    else kill();
  });

  writeButton.addEventListener("click", () => {
    if (writing) return;
    if (mine.waiting) {
      say("Not confirmed: the server of room/lobby does not answer. The caller is told to try again.");
      return;
    }
    writing = true;
    const at = spot(mine);
    const home = mine.on;
    let failed = false;
    const move = ([x, y]) => {
      packet.setAttribute("cx", String(x));
      packet.setAttribute("cy", String(y));
      // Its server died under it: no answer, so nothing was confirmed.
      if (mine.waiting) failed = true;
    };
    say(`A write goes to room/lobby on server ${home}, then to the bucket. Only then does the answer leave.`);
    travel(move, [YOU, at, BUCKET, at, YOU], 450, () => {
      writing = false;
      packet.setAttribute("cx", "-20");
      if (failed) return;
      saved += 1;
      count.textContent = String(saved);
      say(`Confirmed: write ${saved} is in the bucket.${dead ? "" : ` Now kill server ${mine.on}.`}`);
    });
  });

  $("buttons").hidden = false;
  label();
})();
