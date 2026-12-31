// Draws the repeater map. If the data is not available, the "Coming Soon"
// panel already on the page is left in place.
(async () => {
  const card = document.getElementById("mesh-map-card");
  const soon = document.querySelector(".map-coming-soon");
  if (!card || !window.L) return;

  let data;
  try {
    const res = await fetch("/api/repeaters");
    if (!res.ok) return;
    data = await res.json();
  } catch {
    return;
  }
  if (!data.ready || !data.repeaters.length) return;

  if (soon) soon.remove();
  card.hidden = false;
  document.getElementById("map-intro").textContent =
    "See the MeshCore repeaters reported across the Pacific Northwest. Search by name or tap a dot for details.";

  const now = Date.now() / 1000;
  const isRecent = (r) => r.heard && now - r.heard < 86400;
  const ago = (t) => {
    if (!t) return "Last heard: unknown";
    const m = Math.max(0, Math.round((now - t) / 60));
    if (m < 2) return "Heard just now";
    if (m < 90) return `Heard ${m} minutes ago`;
    if (m < 2880) return `Heard ${Math.round(m / 60)} hours ago`;
    return `Heard ${Math.round(m / 1440)} days ago`;
  };

  document.getElementById("mesh-total").textContent = data.repeaters.length.toLocaleString();
  document.getElementById("mesh-recent").textContent =
    data.repeaters.filter(isRecent).length.toLocaleString();
  document.getElementById("mesh-updated").textContent =
    `Updated ${new Date(data.updated * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`;

  const map = L.map("mesh-map", { preferCanvas: true, scrollWheelZoom: false });
  map.setView([47.3, -121.6], window.innerWidth < 600 ? 6 : 7);
  map.on("click focus", () => map.scrollWheelZoom.enable());
  map.on("mouseout", () => map.scrollWheelZoom.disable());
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 17,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> | Repeaters: <a href="https://meshmapper.net">MeshMapper</a>',
  }).addTo(map);

  const color = (name) =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const style = (r) =>
    isRecent(r)
      ? { radius: 6, weight: 1.5, color: color("--bg"), fillColor: color("--accent"), fillOpacity: 0.95 }
      : { radius: 5, weight: 2, color: color("--muted"), fillColor: color("--bg"), fillOpacity: 0.6 };

  const popup = (r) => {
    // textContent only: repeater names are typed by strangers.
    const box = document.createElement("div");
    const add = (tag, text) => {
      const el = document.createElement(tag);
      el.textContent = text;
      box.append(el);
    };
    add("strong", r.name);
    add("span", ago(r.heard));
    if (r.solar) add("span", "Solar powered");
    return box;
  };

  // Quiet repeaters first, so recently heard ones are drawn on top.
  const dots = [...data.repeaters]
    .sort((a, b) => isRecent(a) - isRecent(b))
    .map((r) => ({ r, dot: L.circleMarker([r.lat, r.lon], style(r)).bindPopup(() => popup(r)).addTo(map) }));

  new MutationObserver(() => dots.forEach(({ r, dot }) => dot.setStyle(style(r)))).observe(
    document.documentElement,
    { attributes: true, attributeFilter: ["data-theme"] }
  );

  const search = document.getElementById("mesh-search");
  const result = document.getElementById("mesh-search-result");
  let timer;
  search.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const q = search.value.trim().toLowerCase();
      const hits = dots.filter(({ r }) => r.name.toLowerCase().includes(q));
      dots.forEach((d) => (hits.includes(d) ? d.dot.addTo(map) : d.dot.remove()));
      result.textContent = q ? `${hits.length} ${hits.length === 1 ? "match" : "matches"}` : "";
      if (q && hits.length) {
        map.fitBounds(L.latLngBounds(hits.map((d) => d.dot.getLatLng())), { maxZoom: 11, padding: [40, 40] });
        if (hits.length === 1) hits[0].dot.openPopup();
      }
    }, 250);
  });
})();
