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
  // Repeaters advertise every 47 hours by default. Four days allows for one
  // missed advert, so nobody has to advertise more often to stay green.
  const RECENT_SECONDS = 96 * 60 * 60;
  const isRecent = (r) => r.heard && now - r.heard < RECENT_SECONDS;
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

  const map = L.map("mesh-map", {
    // A bigger tap area around each dot, so small ones are easy to hit with a finger.
    renderer: L.canvas({ tolerance: window.matchMedia("(pointer: coarse)").matches ? 10 : 3 }),
    scrollWheelZoom: false,
  });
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
      ? { radius: 6, weight: 1.5, opacity: 1, color: color("--bg"), fillColor: color("--accent"), fillOpacity: 0.95 }
      : { radius: 5, weight: 2, opacity: 1, color: color("--muted"), fillColor: color("--bg"), fillOpacity: 0.6 };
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
        select(j);
      });
      const signal = n.snr === undefined ? "" : ` · SNR ${n.snr} dB`;
      li.append(btn, make("small", "", `${miles(km)}${signal}`));
      list.append(li);
    }
    box.append(list);
    return box;
  };

  // Small screens get the details in a panel under the map, so the map and the
  // neighbor lines stay visible. Larger screens get a popup on the dot.
  const smallScreen = window.matchMedia("(max-width: 700px), (max-height: 500px)");
  const calmMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const panel = document.getElementById("mesh-detail");
  const byIndex = new Map();
  let openIndex = null;
  let openPopup = null;

  // Fade everything except the chosen repeater and its neighbors.
  const emphasize = (i) => {
    const near = links[i];
    byIndex.forEach((dot, k) => {
      if (k !== i && !near.has(k)) dot.setStyle({ ...style(data.repeaters[k]), opacity: 0.18, fillOpacity: 0.12 });
      else dot.setStyle(style(data.repeaters[k]));
    });
    drawLinks(i);
    for (const k of [...near.keys(), i]) {
      const dot = byIndex.get(k);
      if (!map.hasLayer(dot)) dot.addTo(map);
      dot.bringToFront();
    }
    byIndex.get(i).setStyle({ radius: 10, weight: 3, color: color("--text") });
  };

  const deselect = () => {
    if (openIndex === null) return;
    openIndex = null;
    byIndex.forEach((dot, k) => dot.setStyle(style(data.repeaters[k])));
    lines.clearLayers();
    panel.hidden = true;
    panel.replaceChildren();
    if (openPopup) {
      const popupToClose = openPopup;
      openPopup = null;
      popupToClose.remove();
    }
  };

  const select = (i) => {
    deselect();
    openIndex = i;
    const r = data.repeaters[i];
    emphasize(i);

    if (!smallScreen.matches) {
      openPopup = L.popup({ minWidth: 250, maxWidth: 300, maxHeight: 380, autoPanPadding: [12, 12] })
        .setLatLng([r.lat, r.lon])
        .setContent(popup(i))
        .openOn(map);
      return;
    }

    const close = make("button", "mesh-detail-close", "\u00d7");
    close.type = "button";
    close.setAttribute("aria-label", "Close repeater details");
    close.addEventListener("click", deselect);
    panel.replaceChildren(close, popup(i));
    panel.hidden = false;
    panel.scrollTop = 0;

    const points = [i, ...links[i].keys()].map((k) => [data.repeaters[k].lat, data.repeaters[k].lon]);
    if (points.length > 1) {
      map.fitBounds(L.latLngBounds(points), { padding: [28, 28], maxZoom: 12, animate: false });
    } else {
      map.panTo(points[0], { animate: false });
    }
    map.getContainer().scrollIntoView({ block: "start", behavior: calmMotion.matches ? "auto" : "smooth" });
  };

  map.on("popupclose", (e) => {
    if (e.popup === openPopup) {
      openPopup = null;
      deselect();
    }
  });
  map.on("click", deselect);

  // Quiet repeaters first, so recently heard ones are drawn on top.
  const dots = data.repeaters
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r.backbone || 0) - (b.r.backbone || 0) || isRecent(a.r) - isRecent(b.r))
    .map(({ r, i }) => {
      const dot = L.circleMarker([r.lat, r.lon], style(r))
        .on("click", (e) => {
          L.DomEvent.stopPropagation(e);
          select(i);
        })
        .addTo(map);
      byIndex.set(i, dot);
      return { r, i, dot };
    });

  new MutationObserver(() => {
    dots.forEach(({ r, dot }) => dot.setStyle(style(r)));
    if (openIndex !== null) emphasize(openIndex);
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
      if (q) deselect();
      dots.forEach((d) => (hits.includes(d) ? d.dot.addTo(map) : d.dot.remove()));
      if (openIndex !== null) emphasize(openIndex);
      result.textContent = q ? `${hits.length} ${hits.length === 1 ? "match" : "matches"}` : "";
      if (q && hits.length) {
        map.fitBounds(L.latLngBounds(hits.map((d) => d.dot.getLatLng())), { maxZoom: 11, padding: [40, 40], animate: false });
        if (hits.length === 1) select(hits[0].i); // after the move, so the popup is panned into view
      }
    }, 250);
  });
})();
