// The counters on the home page: fills in the counts, adds one without
// reloading, and follows everyone else's over a WebSocket, with a slow
// refresh as a fallback. Without this script each button is a plain form.
(() => {
  "use strict";
  const wall = document.getElementById("wall");
  if (!wall) return;
  const status = wall.querySelector(".wall-status");
  const items = new Map([...wall.querySelectorAll("[data-lang]")].map((item) => [item.dataset.lang, item]));
  const counts = new Map();

  // In production the proxy in front of the servers writes the visitor's
  // address in this header, over whatever a client sent, and the servers
  // limit presses by it (wasmkeep.toml). `wasmkeep dev` has no proxy.
  const headers = { Accept: "application/json" };
  if (["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) headers["x-visitor"] = "local";

  const show = (lang, count) => {
    const item = items.get(lang);
    if (!item || !Number.isSafeInteger(count)) return;
    // Counts only grow, and answers can arrive out of order.
    count = Math.max(count, counts.get(lang) || 0);
    counts.set(lang, count);
    item.querySelector(".wall-count").textContent = String(count);
  };

  const refresh = async () => {
    try {
      const answer = await fetch("/api/wall", { headers });
      if (!answer.ok) return;
      for (const entry of (await answer.json()).wall) show(entry.lang, entry.count);
    } catch (_) {
      // Offline, or a server is restarting: keep what is shown.
    }
  };

  let socket = null;
  let retry;
  let wait = 1000;
  const connect = () => {
    if (socket) return;
    const url = new URL("/api/wall/live", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const mine = new WebSocket(url);
    socket = mine;
    mine.addEventListener("open", () => {
      wait = 1000;
      refresh();
    });
    mine.addEventListener("message", (event) => {
      try {
        const entry = JSON.parse(event.data);
        show(entry.lang, entry.count);
      } catch (_) {
        // Not one of ours.
      }
    });
    mine.addEventListener("close", () => {
      if (socket !== mine) return;
      socket = null;
      retry = setTimeout(connect, wait * (1 + Math.random() / 4));
      wait = Math.min(wait * 2, 300000);
    });
  };
  window.addEventListener("pagehide", () => {
    clearTimeout(retry);
    const mine = socket;
    socket = null;
    if (mine) mine.close();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) connect();
  });

  wall.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector("button");
    const item = form.closest("[data-lang]");
    const name = item.querySelector(".wall-name").textContent;
    button.disabled = true;
    try {
      const answer = await fetch(form.action, { method: "POST", headers });
      if (answer.status === 429) {
        status.textContent = "That is a lot of presses. Wait a few seconds.";
      } else if (!answer.ok) {
        throw new Error(String(answer.status));
      } else {
        const entry = await answer.json();
        show(entry.lang, entry.count);
        status.textContent = `The ${name} program answered ${entry.count}.`;
      }
    } catch (_) {
      status.textContent = `The ${name} program did not answer. Try again.`;
    } finally {
      button.disabled = false;
      if (document.activeElement === document.body) button.focus();
    }
  });

  refresh();
  connect();
  setInterval(() => {
    if (document.visibilityState === "visible") refresh();
  }, 30000);
})();
