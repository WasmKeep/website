// The living cluster on the home page: draws cluster-model.js. Servers,
// actors and buttons are elements; what travels between them is on one
// canvas over them. It runs while it is in view and not paused. With
// prefers-reduced-motion nothing travels: after a click, things change
// place at once and the text says why. Without this script the page shows a
// still picture.
(() => {
  "use strict";
  const { Cluster, MOST_SERVERS, FENCE } = window.WasmKeepCluster;
  const root = document.querySelector("[data-cluster]");
  if (!root) return;
  const $ = (name) => root.querySelector(`[data-${name}]`);
  const stage = $("stage");
  const canvas = $("canvas");
  const ink = canvas.getContext("2d");
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  const make = (tag, name, parent) => {
    const el = document.createElement(tag);
    el.className = name;
    if (parent) parent.append(el);
    return el;
  };
  const icon = (name) => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", {
      room: "M4 4h16v12h-9l-5 4.5V16H4z",
      cart: "M2 4h3l3 11h10l3-8H6.5M9.500 20h.01M17 20h.01",
      stock: "M12 2.500 21 7v10l-9 4.500L3 17V7zM3 7l9 4.500L21 7M12 11.500v10",
    }[name]);
    svg.append(path);
    return svg;
  };

  const TINT = { chat: "#21d4fd", shop: "#ffc94d" };
  const NIGHT = "#04091a";
  const small = () => stage.clientWidth < 640;
  const crowds = () => (small() ? [9, 14, 20] : [12, 20, 32]);
  let crowd = 0;
  const cluster = new Cluster({ visitors: crowds()[0] });

  // ---- Elements

  const servers = new Map();
  const cards = new Map();
  const copies = new Map();
  const bucket = $("bucket");

  const button = (text, name, parent, act) => {
    const b = make("button", name, parent);
    b.type = "button";
    b.textContent = text;
    b.addEventListener("click", () => {
      if (b.getAttribute("aria-disabled") === "true") return;
      act();
      wake();
      refresh();
    });
    return b;
  };

  const addServer = (s) => {
    const el = make("section", "cl-server", stage);
    el.setAttribute("aria-label", `Server ${s.id}`);
    const head = make("div", "cl-head", el);
    make("h3", "", head).textContent = small() ? s.id : `Server ${s.id}`;
    const state = make("span", "cl-state", head);
    const lamps = make("div", "cl-lamps", el);
    lamps.setAttribute("aria-hidden", "true");
    // One lamp for each second: ten of lease, then five more to be certain.
    const lights = Array.from({ length: 15 }, (_, i) => make("i", i < 10 ? "" : "cl-grace", lamps));
    const foot = make("div", "cl-foot", el);
    const kill = button("Kill", "cl-kill", foot, () => cluster.kill(s.id));
    const empty = button("Move out", "cl-empty", foot, () => cluster.empty(s.id));
    const back = button("Bring back", "cl-back", foot, () => cluster.start(s.id));
    // Each name begins with the words on the button, for who speaks them.
    kill.setAttribute("aria-label", `Kill server ${s.id}`);
    empty.setAttribute("aria-label", `Move out the actors of server ${s.id}`);
    back.setAttribute("aria-label", `Bring back server ${s.id}`);
    servers.set(s.id, { el, state, lights, kill, empty, back, lit: "", was: "" });
  };

  const addCard = (a) => {
    const el = make("div", `cl-card cl-${a.app}`, stage);
    el.setAttribute("aria-hidden", "true");
    el.append(icon(a.kind));
    const name = make("span", "cl-name", el);
    make("span", "cl-kind", name).textContent = `${a.kind}/`;
    name.append(a.name);
    const count = make("span", "cl-count", el);
    make("span", "cl-unit", el).textContent = { room: "messages", cart: "items", stock: "sold" }[a.kind];
    const copy = make("div", `cl-copy cl-${a.app}`, bucket);
    copy.setAttribute("aria-hidden", "true");
    copy.append(icon(a.kind));
    const copied = make("span", "", copy);
    cards.set(a.id, { el, count, x: 0, y: 0, w: 0, h: 0, shown: -1, at: "" });
    copies.set(a.id, { el: copy, count: copied, x: 0, y: 0, shown: -1 });
  };

  // ---- Where everything is

  let W = 0;
  let H = 0;
  let narrow = false;
  let door = { x: 0, y: 0, w: 0, h: 0 };
  let tub = { x: 0, y: 0, w: 0, h: 0 };
  let crowdTop = 0;

  const measure = (jump) => {
    W = stage.clientWidth;
    H = stage.clientHeight;
    narrow = small();
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * ratio);
    canvas.height = Math.round(H * ratio);
    ink.setTransform(ratio, 0, 0, ratio, 0, 0);
    const n = cluster.servers.length;
    const edge = narrow ? 8 : 30;
    const gap = narrow ? 6 : n > 4 ? 14 : 26;
    crowdTop = narrow ? 14 : 24;
    const doorTop = narrow ? 62 : 78;
    door = { x: narrow ? 40 : W * 0.22, y: doorTop, w: W - 2 * (narrow ? 40 : W * 0.22), h: narrow ? 24 : 30 };
    const tubH = narrow ? 92 : 104;
    tub = { x: edge + (narrow ? 0 : W * 0.06), y: H - tubH - (narrow ? 8 : 22), w: W - 2 * edge - (narrow ? 0 : W * 0.12), h: tubH };
    const top = doorTop + door.h + (narrow ? 62 : 82);
    const bottom = tub.y - (narrow ? 30 : 50);
    const w = Math.min(narrow ? 200 : 310, (W - 2 * edge - (n - 1) * gap) / n);
    const left = (W - n * w - (n - 1) * gap) / 2;
    // As wide as what stands under it.
    door.x = left + (narrow ? 24 : 60);
    door.w = W - 2 * door.x;
    cluster.servers.forEach((s, i) => {
      if (!servers.has(s.id)) addServer(s);
      const view = servers.get(s.id);
      Object.assign(view, { x: left + i * (w + gap), y: top, w, h: bottom - top });
      // A new one comes up where it stands.
      view.el.classList.toggle("cl-still", Boolean(jump) || !view.placed);
      view.placed = true;
      view.el.style.transform = `translate(${view.x}px, ${view.y}px)`;
      view.el.style.width = `${w}px`;
      view.el.style.height = `${view.h}px`;
    });
    const doorEl = $("door");
    doorEl.style.transform = `translate(${door.x}px, ${door.y}px)`;
    doorEl.style.width = `${door.w}px`;
    doorEl.style.height = `${door.h}px`;
    bucket.style.transform = `translate(${tub.x}px, ${tub.y}px)`;
    bucket.style.width = `${tub.w}px`;
    bucket.style.height = `${tub.h}px`;
    const each = cluster.actors.length;
    const perRow = narrow ? 6 : 12;
    cluster.actors.forEach((a, i) => {
      if (!cards.has(a.id)) addCard(a);
      const copy = copies.get(a.id);
      const rows = Math.ceil(each / perRow);
      const row = Math.floor(i / perRow);
      const inRow = Math.min(perRow, each - row * perRow);
      const cw = Math.min(narrow ? 54 : 78, (tub.w - 28) / inRow);
      const cx = tub.w / 2 + (i % perRow - (inRow - 1) / 2) * cw;
      const cy = narrow ? (rows === 1 ? 32 : 20 + row * 27) : 38;
      copy.el.style.transform = `translate(${cx - (narrow ? 24 : 34)}px, ${cy - 12}px)`;
      copy.x = tub.x + cx;
      copy.y = tub.y + cy;
    });
  };

  // The places of n cards in a server.
  const slot = (view, i, n) => {
    const pad = narrow ? 5 : 12;
    const top = narrow ? 54 : 66;
    const foot = narrow ? 106 : 74;
    const w = view.w - 2 * pad;
    const h = view.h - top - foot;
    // One column as long as it can be, so that a card keeps its form.
    const cols = n > 5 ? (!narrow && n > 9 ? 3 : 2) : 1;
    const rows = Math.max(narrow ? 4 : 3, Math.ceil(n / cols));
    const gap = narrow ? 4 : 8;
    const cw = (w - (cols - 1) * gap) / cols;
    const ch = Math.min(narrow ? 40 : 68, (h - (rows - 1) * gap) / rows);
    return { x: view.x + pad + (i % cols) * (cw + gap), y: view.y + top + Math.floor(i / cols) * (ch + gap), w: cw, h: ch };
  };

  // Each actor keeps its order of arrival in a server, so cards do not jump.
  const order = new Map();
  const placeCards = (jump) => {
    for (const s of cluster.servers) {
      const here = (a) => (a.state === "asleep" ? a.home : a.state === "moving" ? a.to : a.owner) === s.id;
      const list = (order.get(s.id) || []).filter((id) => here(cluster.actor(id)));
      for (const a of cluster.actors) if (here(a) && !list.includes(a.id)) list.push(a.id);
      order.set(s.id, list);
      list.forEach((id, i) => {
        const a = cluster.actor(id);
        const card = cards.get(id);
        const spot = slot(servers.get(s.id), i, list.length);
        if (card.at === "" || (a.state === "fetching" && card.at !== s.id)) {
          // It rises from its copy in the bucket.
          const copy = copies.get(id);
          card.el.classList.add("cl-still");
          put(card, { x: copy.x - 24, y: copy.y - 12, w: 48, h: 24 });
          void card.el.offsetWidth;
          if (!jump) card.el.classList.remove("cl-still");
        }
        card.at = s.id;
        put(card, spot);
      });
    }
    for (const a of cluster.actors) {
      const card = cards.get(a.id);
      const gone = a.state === "asleep" && !a.home;
      if (gone) card.at = "";
      card.el.classList.toggle("cl-gone", gone);
      card.el.classList.toggle("cl-asleep", a.state === "asleep" || a.state === "waking");
      card.el.classList.toggle("cl-lost", a.state === "lost");
      card.el.classList.toggle("cl-coming", a.state === "fetching" || a.state === "moving");
      card.el.classList.toggle("cl-busy", Boolean(a.busy) && a.busy.stage === "work");
      if (jump) void card.el.offsetWidth;
      card.el.classList.toggle("cl-still", Boolean(jump) || calm.matches);
      if (card.shown !== a.value) {
        card.shown = a.value;
        card.count.textContent = String(a.value);
      }
      const copy = copies.get(a.id);
      const value = cluster.bucket.get(a.id).value;
      if (copy.shown !== value) {
        copy.count.textContent = String(value);
        if (copy.shown >= 0) copy.pulse = 1;
        copy.shown = value;
      }
    }
  };
  const put = (card, spot) => {
    if (card.x === spot.x && card.y === spot.y && card.w === spot.w && card.h === spot.h) return;
    Object.assign(card, spot);
    card.el.style.transform = `translate(${spot.x}px, ${spot.y}px)`;
    card.el.style.width = `${spot.w}px`;
    card.el.style.height = `${spot.h}px`;
    card.el.classList.toggle("cl-row", spot.h < 50);
    card.el.classList.toggle("cl-tiny", spot.w < 58);
    card.el.classList.toggle("cl-plain", spot.w < 96);
    card.el.classList.toggle("cl-short", spot.w < 150);
  };

  // ---- What the text says

  // What 0.18 does: a read is kept and answered later, a write is refused
  // with 503 and Retry-After, and it is for its sender to send it again.
  const MEANWHILE = "Reads wait in line. A write is refused, and its sender tries again until it is taken.";
  const SAY = {
    rest: () => "Any server takes a request and passes it to the one that runs that actor. A write is confirmed once the bucket has it.",
    killed: (s) => `Server ${s} went silent. Dead, or only slow? Its actors have to wait. ${MEANWHILE}`,
    grace: () => `Its lease is over. Five seconds more, to be certain that it stopped. ${MEANWHILE}`,
    free: () => "Its actors are free. The other servers read them back from the bucket.",
    safe: () => "All of them answer again, about 20 seconds after the crash. Every confirmed write is there.",
    "all-dead": () => "No server is left. Requests wait at the door, and the bucket still has everything. Bring one back.",
    emptying: (s) => `The actors of server ${s} move out, one by one. It is alive and says so, so nobody waits for a lease.`,
    empty: (s) => `Server ${s} is empty. Update it or switch it off: no visitor will notice.`,
    starting: (s) => `Server ${s} is starting.`,
    added: (s) => `Server ${s} is starting. It needs only the address of the bucket.`,
    back: (s) => `Server ${s} is ready. An actor that sleeps will wake where there is room.`,
    more: () => "More visitors, and new actors: the first request to a name creates it.",
    fewer: () => "Visitors leave. An actor nobody calls for 30 seconds falls asleep and leaves memory.",
  };
  const now = $("now");
  const confirmed = $("confirmed");
  const lost = $("lost");
  let said = "";
  const refresh = () => {
    for (const s of cluster.servers) {
      const view = servers.get(s.id);
      const dead = s.state === "dead";
      const canStart = cluster.canStart(s.id);
      if (view.was !== s.state) {
        view.was = s.state;
        view.el.dataset.state = s.state;
        view.state.textContent = { live: "", dead: "silent", starting: "starting", emptying: "moving out", empty: "empty" }[s.state];
      }
      const { lease, grace } = cluster.lease(s);
      const lit = `${Math.ceil(lease * 10 - 0.01)}/${Math.ceil(grace * 5 - 0.01)}`;
      if (view.lit !== lit) {
        view.lit = lit;
        const [a, b] = lit.split("/").map(Number);
        view.lights.forEach((el, i) => el.classList.toggle("on", i < 10 ? i < a : dead && i - 10 < b));
      }
      const running = s.state === "live";
      show(view.kill, running || s.state === "emptying");
      show(view.empty, running);
      show(view.back, !running && s.state !== "emptying");
      view.back.setAttribute("aria-disabled", String(!canStart));
      const wait = dead ? Math.ceil(FENCE - (cluster.clock - s.since)) : 0;
      const label = s.state === "starting" ? "Starting" : canStart || wait <= 0 ? "Bring back" : `${wait} s`;
      if (view.back.textContent !== label) view.back.textContent = label;
      view.empty.setAttribute("aria-disabled", String(cluster.live().length < 2));
    }
    const { key, server } = cluster.note;
    if (said !== key + server) {
      said = key + server;
      now.textContent = SAY[key](server);
    }
    if (confirmed.textContent !== String(cluster.confirmed)) confirmed.textContent = String(cluster.confirmed);
    if (lost.textContent !== String(cluster.lost())) lost.textContent = String(cluster.lost());
  };
  const show = (el, yes) => {
    if (el.hidden === !yes) return;
    // A button that goes away hands the focus to the one that takes its place.
    const had = document.activeElement === el;
    el.hidden = !yes;
    if (had) queueMicrotask(() => {
      const next = [...el.parentElement.children].find((b) => !b.hidden);
      if (next) next.focus();
    });
  };

  // ---- What travels

  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
  const along = (points, t) => {
    let total = 0;
    const lengths = [];
    for (let i = 1; i < points.length; i++) {
      const l = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
      lengths.push(l);
      total += l;
    }
    let left = Math.max(0, Math.min(1, t)) * total;
    for (let i = 0; i < lengths.length; i++) {
      if (left <= lengths[i] || i === lengths.length - 1) {
        const k = lengths[i] ? Math.min(1, left / lengths[i]) : 0;
        return [points[i][0] + (points[i + 1][0] - points[i][0]) * k, points[i][1] + (points[i + 1][1] - points[i][1]) * k];
      }
      left -= lengths[i];
    }
    return points[points.length - 1];
  };
  const visitorSpot = (id) => {
    const i = cluster.visitors.findIndex((v) => v.id === id);
    const n = cluster.visitors.length;
    const perRow = narrow ? Math.min(n, 10) : n;
    const rows = Math.ceil(n / perRow);
    const row = Math.floor(i / perRow);
    const inRow = Math.min(perRow, n - row * perRow);
    const step = Math.min(narrow ? 34 : 56, (W - 40) / perRow);
    return [W / 2 + ((i % perRow) - (inRow - 1) / 2) * step, crowdTop + (rows === 1 ? (narrow ? 14 : 10) : row * 24)];
  };
  const mid = (view) => view.x + view.w / 2;
  const lane = (r) => ((r.id % 5) - 2) * (narrow ? 4 : 7);
  const mouth = (view, r) => [mid(view) + lane(r), view.y + 4];
  const cardSpot = (r) => {
    const card = cards.get(r.actor);
    return [card.x + card.w / 2, card.y + card.h / 2];
  };
  const places = new Map(); // request id -> where it was drawn last
  const from = new Map(); // request id -> where it left a line from
  const route = (r) => {
    if (r.stage === "in") {
      const view = servers.get(r.entry);
      return [visitorSpot(r.visitor), [mid(view) + lane(r), door.y], [mid(view) + lane(r), view.y + 4]];
    }
    if (r.stage === "reach") {
      const start = from.get(r.id) || mouth(servers.get(r.from), r);
      const to = servers.get(r.at);
      const over = servers.get(r.from) === to ? [] : [[start[0], to.y - (narrow ? 12 : 16)], [mid(to) + lane(r), to.y - (narrow ? 12 : 16)]];
      return [start, ...over, mouth(to, r), cardSpot(r)];
    }
    if (r.stage === "save" || r.stage === "back") {
      const copy = copies.get(r.actor);
      const card = cardSpot(r);
      const view = servers.get(r.at);
      const down = [card, [card[0], view.y + view.h + 6], [copy.x, tub.y - 6], [copy.x, copy.y]];
      return r.stage === "save" ? down : down.reverse();
    }
    if (r.stage === "out") {
      const view = servers.get(r.at);
      return [cardSpot(r), [mid(view) - lane(r), view.y], [mid(view) - lane(r), door.y], visitorSpot(r.visitor)];
    }
    return [cardSpot(r), cardSpot(r)];
  };

  const box = (x, y, s, radius) => {
    ink.beginPath();
    ink.roundRect(x - s, y - s, 2 * s, 2 * s, radius);
  };
  const GLOW = { chat: "33,212,253", shop: "255,201,77" };
  // A soft light around a point.
  const halo = (x, y, r, rgb, alpha) => {
    const g = ink.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},${alpha})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ink.fillStyle = g;
    ink.beginPath();
    ink.arc(x, y, r, 0, 7);
    ink.fill();
  };
  // A read asks: a ring. A write carries something: a parcel of light.
  // Confirmed, it comes back with a tick. A write in line is sent again.
  const draw = (r, x, y, scale = 1) => {
    const s = (narrow ? 5.5 : 7.5) * scale;
    halo(x, y, s * 3.4, GLOW[r.app], 0.55);
    if (r.write) {
      const g = ink.createRadialGradient(x - s * 0.4, y - s * 0.5, 0, x, y, s * 1.5);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.6, TINT[r.app]);
      g.addColorStop(1, TINT[r.app]);
      box(x, y, s, s * 0.55);
      ink.fillStyle = g;
      ink.fill();
      if (r.stage === "back" || r.stage === "out") {
        ink.lineWidth = 2.2;
        ink.lineCap = ink.lineJoin = "round";
        ink.strokeStyle = NIGHT;
        ink.beginPath();
        ink.moveTo(x - s * 0.5, y);
        ink.lineTo(x - s * 0.1, y + s * 0.42);
        ink.lineTo(x + s * 0.5, y - s * 0.38);
        ink.stroke();
      }
    } else {
      ink.beginPath();
      ink.arc(x, y, s - 1, 0, 7);
      ink.lineWidth = narrow ? 2.2 : 2.8;
      ink.strokeStyle = TINT[r.app];
      ink.stroke();
    }
  };

  const drawVisitors = () => {
    const s = narrow ? 0.95 : cluster.visitors.length > 20 ? 1.050 : 1.350;
    for (const v of cluster.visitors) {
      const [x, y] = visitorSpot(v.id);
      const r = v.request;
      const held = r && (r.stage === "wait" || r.stage === "door");
      const glad = v.served !== undefined ? Math.max(0, 1 - (cluster.now - v.served) / 0.6) : 0;
      const up = calm.matches ? 0 : glad * 5;
      if (glad > 0) halo(x, y - up, 26 * s, "47,214,154", 0.55 * glad);
      const body = ink.createLinearGradient(0, y - 10 * s - up, 0, y + 12 * s - up);
      const bright = held || glad > 0 ? 1 : r ? 0.85 : 0.5;
      body.addColorStop(0, `rgba(255,255,255,${bright})`);
      body.addColorStop(1, `rgba(143,184,242,${bright * 0.55})`);
      ink.fillStyle = body;
      ink.beginPath();
      ink.arc(x, y - 4 * s - up, 5 * s, 0, 7);
      ink.fill();
      ink.beginPath();
      ink.arc(x, y + 11 * s - up, 8.500 * s, Math.PI, 0);
      ink.fill();
      if (held) {
        // Waiting: three dots over the head.
        for (let i = -1; i <= 1; i++) {
          ink.beginPath();
          ink.arc(x + i * 5, y - 15 * s, 1.700, 0, 7);
          ink.fill();
        }
      }
    }
  };

  const drawWires = () => {
    for (const s of cluster.servers) {
      const view = servers.get(s.id);
      const x = mid(view);
      const up = s.state === "live";
      ink.lineWidth = 1.5;
      ink.strokeStyle = s.state === "dead" ? "rgba(255,111,94,.35)" : up ? "rgba(143,196,255,.34)" : "rgba(143,196,255,.16)";
      ink.setLineDash(up || s.state === "emptying" ? [] : [3, 7]);
      ink.beginPath();
      ink.moveTo(x, door.y + door.h);
      ink.lineTo(x, view.y);
      ink.moveTo(x, view.y + view.h);
      ink.lineTo(x, tub.y + 4);
      ink.stroke();
    }
    ink.setLineDash([]);
  };

  const TAIL = 14;
  let drawn = 0;
  const paint = (seconds) => {
    ink.clearRect(0, 0, W, H);
    drawWires();
    drawVisitors();
    const lines = new Map();
    for (const r of cluster.requests) {
      if (r.stage === "wait" || r.stage === "door") {
        const key = r.stage === "wait" ? r.at : "door";
        const place = lines.get(key) || 0;
        lines.set(key, place + 1);
        const step = narrow ? 14 : 22;
        const view = r.stage === "wait" ? servers.get(r.at) : { x: door.x, y: door.y + door.h + (narrow ? 30 : 40), w: door.w };
        const perRow = Math.max(3, Math.floor((view.w - 10) / step));
        const col = place % perRow;
        const goal = [mid(view) + (col % 2 ? 1 : -1) * Math.ceil(col / 2) * step, view.y - (narrow ? 11 : 15) - Math.floor(place / perRow) * step];
        const last = places.get(r.id) || goal;
        const k = calm.matches ? 1 : 1 - Math.exp(-9 * seconds);
        const at = [last[0] + (goal[0] - last[0]) * k, last[1] + (goal[1] - last[1]) * k];
        places.set(r.id, at);
        from.set(r.id, at);
        // Refused, a write knocks again; a read stands and waits.
        const knock = r.write && !calm.matches ? Math.abs(Math.sin(cluster.now * 5 + r.id)) * 4 : 0;
        draw(r, at[0], at[1] - knock);
      } else if (r.stage === "queue" || r.stage === "work") {
        const at = cardSpot(r);
        places.set(r.id, at);
        if (r.stage === "queue" && !calm.matches) {
          // At the card, in line: one request at a time.
          const i = cluster.actor(r.actor).queue.indexOf(r);
          const card = cards.get(r.actor);
          const spot = [card.x + card.w - 8 - i * 9, card.y + 2];
          places.set(r.id, spot);
          draw(r, spot[0], spot[1], 0.8);
        }
      } else if (!calm.matches) {
        const points = route(r);
        const at = along(points, ease(r.t));
        // What it leaves behind, so that the eye can follow it.
        ink.lineCap = "butt";
        let [px, py] = at;
        for (let i = 1; i <= TAIL; i++) {
          const [x, y] = along(points, ease(Math.max(0, r.t - i * 0.016)));
          const near = 1 - i / (TAIL + 1);
          ink.beginPath();
          ink.moveTo(px, py);
          ink.lineTo(x, y);
          ink.strokeStyle = `rgba(${GLOW[r.app]},${0.2 * near})`;
          ink.lineWidth = (narrow ? 8 : 12) * near + 1;
          ink.stroke();
          ink.strokeStyle = `rgba(${GLOW[r.app]},${0.9 * near})`;
          ink.lineWidth = (narrow ? 2.4 : 3.4) * near + 0.4;
          ink.stroke();
          px = x;
          py = y;
        }
        places.set(r.id, at);
        if (r.stage !== "reach") from.delete(r.id);
        draw(r, at[0], at[1]);
      } else {
        places.delete(r.id);
      }
    }
    if (places.size > cluster.requests.length + 40) {
      const alive = new Set(cluster.requests.map((r) => r.id));
      for (const id of places.keys()) if (!alive.has(id)) { places.delete(id); from.delete(id); }
    }
    // The bucket answers with a ring when it has a write.
    if (!calm.matches) for (const copy of copies.values()) {
      if (!copy.pulse) continue;
      copy.pulse = Math.max(0, copy.pulse - seconds * 2.2);
      ink.globalAlpha = copy.pulse;
      ink.strokeStyle = "#ffffff";
      ink.lineWidth = 2;
      ink.beginPath();
      ink.roundRect(copy.x - 26 - (1 - copy.pulse) * 8, copy.y - 13 - (1 - copy.pulse) * 8, 52 + (1 - copy.pulse) * 16, 26 + (1 - copy.pulse) * 16, 8);
      ink.stroke();
      ink.globalAlpha = 1;
    }
    drawn += 1;
  };

  // ---- Running

  let paused = false;
  let inView = false;
  let frame = 0;
  let last = 0;
  const pause = $("pause");
  const tick = (time) => {
    frame = 0;
    // A slow phone skips ahead by at most a tenth of a second.
    const seconds = Math.min(0.1, Math.max(0, (time - last) / 1000));
    last = time;
    cluster.step(seconds);
    placeCards(false);
    refresh();
    paint(seconds);
    // Without motion, it runs only until what was clicked has happened.
    if (calm.matches && cluster.settled() && (quietAt -= seconds) < 0) return;
    run();
  };
  let quietAt = 0;
  const run = () => {
    if (frame || paused || !inView || document.hidden) return;
    frame = requestAnimationFrame(tick);
  };
  const wake = () => {
    quietAt = 4;
    if (paused) setPaused(false);
    if (!frame) last = performance.now();
    run();
  };
  const setPaused = (yes) => {
    paused = yes;
    pause.textContent = yes ? "Play" : "Pause";
    if (yes) {
      cancelAnimationFrame(frame);
      frame = 0;
    } else {
      last = performance.now();
      run();
    }
  };
  pause.addEventListener("click", () => {
    setPaused(!paused);
    if (!paused) quietAt = 20;
  });

  const add = $("add");
  add.addEventListener("click", () => {
    if (add.getAttribute("aria-disabled") === "true") return;
    cluster.addServer();
    measure();
    placeCards(false);
    add.setAttribute("aria-disabled", String(cluster.servers.length >= (narrow ? 4 : MOST_SERVERS)));
    wake();
  });
  const more = $("more");
  more.addEventListener("click", () => {
    crowd = (crowd + 1) % crowds().length;
    if (crowd === 1) for (let i = 0; i < 3 && cluster.addActor(); i++);
    cluster.setVisitors(crowds()[crowd]);
    if (cluster.settled()) cluster.say(crowd ? "more" : "fewer");
    more.textContent = crowd === crowds().length - 1 ? "Fewer visitors" : "More visitors";
    measure();
    placeCards(false);
    wake();
  });

  const fit = () => {
    measure(true);
    placeCards(true);
    paint(0);
  };
  root.classList.add("cl-on");
  for (const el of root.querySelectorAll("[data-live]")) el.hidden = false;
  fit();
  refresh();
  let width = W;
  new ResizeObserver(() => {
    if (stage.clientWidth === width) return;
    width = stage.clientWidth;
    fit();
  }).observe(stage);
  new IntersectionObserver((entries) => {
    inView = entries[entries.length - 1].isIntersecting;
    if (inView) {
      last = performance.now();
      if (!calm.matches || !cluster.settled()) run();
    }
  }, { threshold: 0.05 }).observe(stage);
  document.addEventListener("visibilitychange", () => {
    last = performance.now();
    if (!document.hidden && !calm.matches) run();
  });
  // For the checks (scripts/shots): the model, and how many frames were drawn.
  root.cluster = { model: cluster, frames: () => drawn };
})();
