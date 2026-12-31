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
  const style = (r) => {
    const base = isRecent(r)
      ? { radius: 6, weight: 1.5, color: color("--bg"), fillColor: color("--accent"), fillOpacity: 0.95 }
      : { radius: 5, weight: 2, color: color("--muted"), fillColor: color("--bg"), fillOpacity: 0.6 };
    return r.backbone ? { ...base, radius: 8, weight: 3, color: "#f59e0b" } : base;
  };

  // A neighbor report from either side counts as a link between the two.
  const links = data.repeaters.map(() => new Map());
  data.repeaters.forEach((r, i) => {
    for (const n of r.neighbors || []) {
      if (!data.repeaters[n.to]) continue;
      for (const [a, b] of [[i, n.to], [n.to, i]]) {
        const old = links[a].get(b);
        if (!old || (n.heard || 0) > (old.heard || 0)) links[a].set(b, n);
      }
    }
  });
  document.getElementById("mesh-key-backbone").hidden = !data.repeaters.some((r) => r.backbone);
  document.getElementById("mesh-key-link").hidden = !links.some((l) => l.size);

  const miles = (km) => {
    const mi = km * 0.621371;
    const show = (v) => (v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString());
    return `${show(mi)} mi (${show(km)} km)`;
  };
  const feet = (m) => `${Math.round(m * 3.28084).toLocaleString()} ft (${Math.round(m).toLocaleString()} m)`;
  const SOURCES = { solar: "Solar", battery: "Battery", mains: "Wall power", poe: "Power over Ethernet" };

  const make = (tag, className, content) => {
    // textContent only: names and details are typed by strangers.
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (content !== undefined) el.textContent = content;
    return el;
  };
  const copyButton = (value, label) => {
    const btn = make("button", "mesh-copy", "Copy");
    btn.type = "button";
    btn.setAttribute("aria-label", `Copy ${label}`);
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(value);
        btn.textContent = "Copied";
      } catch {
        btn.textContent = "Couldn't copy";
      }
      setTimeout(() => (btn.textContent = "Copy"), 1500);
    });
    return btn;
  };

  map.on("popupopen", () => map.getContainer().classList.add("has-popup"));
  map.on("popupclose", () => map.getContainer().classList.remove("has-popup"));

  const lines = L.layerGroup().addTo(map);
  const drawLinks = (i) => {
    lines.clearLayers();
    const from = data.repeaters[i];
    for (const j of links[i].keys()) {
      const to = data.repeaters[j];
      L.polyline([[from.lat, from.lon], [to.lat, to.lon]], {
        color: color("--accent"),
        weight: 2.5,
        opacity: 0.85,
        interactive: false,
      }).addTo(lines);
    }
  };

  const popup = (i) => {
    const r = data.repeaters[i];
    const box = make("div", "mesh-popup");
    box.append(make("strong", "", r.name), make("span", "mesh-heard", ago(r.heard)));
    if (r.backbone) box.append(make("span", "mesh-tag", "Backbone repeater"));

    const rows = make("dl");
    const add = (label, value, copy) => {
      if (value === undefined || value === null || value === "") return;
      const dd = make("dd", "", value);
      if (copy) dd.append(copyButton(copy, label.toLowerCase()));
      rows.append(make("dt", "", label), dd);
    };
    const coords = `${r.lat}, ${r.lon}`;
    add("Coordinates", coords, coords);
    if (r.range && r.range.typical !== undefined) add("Typical range", miles(r.range.typical));
    if (r.range && r.range.far !== undefined) add("Long range", miles(r.range.far));
    add("Hardware", r.hardware);
    add("Antenna", r.antenna);
    if (r.height !== undefined) add("Antenna height", `${feet(r.height)} above ground`);
    if (r.elevation !== undefined) add("Elevation", `${feet(r.elevation)} above sea level`);
    add("Transmit power", r.power);
    add("Powered by", SOURCES[r.source] || r.source);
    if (r.added) add("Added", new Date(r.added * 1000).toLocaleDateString([], { dateStyle: "medium" }));
    add("ID", r.id);
    if (r.key) add("Public key", `${r.key.slice(0, 8)}…${r.key.slice(-6)}`, r.key);
    box.append(rows);

    const near = [...links[i]]
      .map(([j, n]) => ({ j, n, km: map.distance([r.lat, r.lon], [data.repeaters[j].lat, data.repeaters[j].lon]) / 1000 }))
      .sort((a, b) => a.km - b.km);
    box.append(make("h4", "", near.length ? `Neighbors (${near.length})` : "Neighbors"));
    if (!near.length) {
      box.append(make("p", "", "No neighbor data has been shared for this repeater yet."));
      return box;
    }
    const list = make("ul");
    for (const { j, n, km } of near) {
      const li = make("li");
      const btn = make("button", "mesh-neighbor", data.repeaters[j].name);
      btn.type = "button";
      btn.addEventListener("click", () => {
        const target = byIndex.get(j);
        if (!map.hasLayer(target)) target.addTo(map);
        target.openPopup();
      });
      const signal = n.snr === undefined ? "" : ` · SNR ${n.snr} dB`;
      li.append(btn, make("small", "", `${miles(km)}${signal}`));
      list.append(li);
    }
    box.append(list);
    return box;
  };

  // Quiet repeaters first, so recently heard ones are drawn on top.
  const byIndex = new Map();
  const popupHeight = window.innerWidth < 600 ? 300 : 380;
  let openIndex = null;
  const dots = data.repeaters
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r.backbone || 0) - (b.r.backbone || 0) || isRecent(a.r) - isRecent(b.r))
    .map(({ r, i }) => {
      const dot = L.circleMarker([r.lat, r.lon], style(r))
        .bindPopup(() => popup(i), { minWidth: 250, maxWidth: 300, maxHeight: popupHeight, autoPanPadding: [12, 12] })
        .on("popupopen", () => { openIndex = i; drawLinks(i); })
        .on("popupclose", () => { if (openIndex === i) { openIndex = null; lines.clearLayers(); } })
        .addTo(map);
      byIndex.set(i, dot);
      return { r, dot };
    });

  new MutationObserver(() => {
    dots.forEach(({ r, dot }) => dot.setStyle(style(r)));
    if (openIndex !== null) drawLinks(openIndex);
  }).observe(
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
        map.fitBounds(L.latLngBounds(hits.map((d) => d.dot.getLatLng())), { maxZoom: 11, padding: [40, 40], animate: false });
        if (hits.length === 1) hits[0].dot.openPopup(); // after the move, so the popup is panned into view
      }
    }, 250);
  });
})();
