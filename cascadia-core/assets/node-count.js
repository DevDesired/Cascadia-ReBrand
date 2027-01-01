// Keeps the node count at the top of every page up to date.
(() => {
  const el = document.getElementById("node-count");
  if (!el) return;

  const EVERY_MS = 60 * 1000;
  let last = 0;
  let shown = false;

  async function refresh() {
    last = Date.now();
    try {
      const res = await fetch("/api/node-count");
      if (!res.ok) throw new Error(`Node count answered ${res.status}`);
      const { nodes } = await res.json();
      if (!Number.isFinite(nodes)) throw new Error("Node count was not a number");
      const number = document.createElement("strong");
      number.textContent = nodes.toLocaleString();
      el.replaceChildren(number, nodes === 1 ? " node heard live" : " nodes heard live");
      shown = true;
    } catch (err) {
      console.warn(err);
      // Keep the last good number if there is one.
      if (!shown) el.textContent = "Live node count unavailable";
    }
  }

  refresh();
  setInterval(() => {
    if (!document.hidden) refresh();
  }, EVERY_MS);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - last >= EVERY_MS) refresh();
  });
})();
