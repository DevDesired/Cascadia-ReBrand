// Node count and repeater map data from our own analyzer (CoreScope at
// analyzer.evergreenmesh.com). Going through the site keeps visitors' browsers from each asking the
// analyzer, and the last good copy stays up if the analyzer restarts.
const ANALYZER = "https://analyzer.evergreenmesh.com";
const STATS_URL = `${ANALYZER}/api/stats`;
const FRESH_SECONDS = 30;
const KEEP_SECONDS = 60 * 60;
const MAP_FRESH_SECONDS = 2 * 60;
const MAP_KEEP_SECONDS = 24 * 60 * 60;

function json(body, status, cacheControl) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": cacheControl,
      "x-content-type-options": "nosniff",
    },
  });
}

export async function handleNodeCount(request, env, ctx) {
  const key = new Request(`${new URL(request.url).origin}/__cache/analyzer-nodes-v1`);
  const now = Math.floor(Date.now() / 1000);
  const answer = (data) => json(data, 200, "no-store");

  const cached = await caches.default.match(key);
  const saved = cached ? await cached.json() : null;
  if (saved && now - saved.updated < FRESH_SECONDS) return answer(saved);

  try {
    const res = await fetch(env.ANALYZER_STATS_URL || STATS_URL, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`Analyzer answered ${res.status}`);
    const { totalNodes } = await res.json();
    if (!Number.isFinite(totalNodes)) throw new Error("Analyzer sent no node count");
    const data = { nodes: totalNodes, updated: now };
    ctx.waitUntil(caches.default.put(key, json(data, 200, `public, max-age=${KEEP_SECONDS}`)));
    return answer(data);
  } catch (err) {
    console.error("Node count failed", err);
    return saved ? answer(saved) : json({ error: "unavailable" }, 503, "no-store");
  }
}

// Anything outside this box has a bad GPS position.
const AREA = { south: 39, north: 60, west: -140, east: -108 };

const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));
const seconds = (v) => {
  const t = Date.parse(v || "");
  return Number.isFinite(t) ? Math.floor(t / 1000) : undefined;
};

async function ask(path) {
  const res = await fetch(`${ANALYZER}${path}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Analyzer answered ${res.status} for ${path}`);
  return res.json();
}

// Pass on only what the map shows.
function simplify(nodes, edges) {
  const repeaters = [];
  const byKey = new Map();
  for (const n of nodes) {
    const lat = num(n.lat);
    const lon = num(n.lon);
    if (n.role !== "repeater" || lat === undefined || lon === undefined) continue;
    if (lat < AREA.south || lat > AREA.north || lon < AREA.west || lon > AREA.east) continue;
    const key = String(n.public_key || "").toLowerCase();
    byKey.set(key, repeaters.length);
    const regions = (Array.isArray(n.transported_scopes) ? n.transported_scopes : [])
      .map((r) => String(r).replace(/^#/, "").slice(0, 30))
      .slice(0, 20);
    repeaters.push({
      name: String(n.name || "Unnamed repeater").slice(0, 80),
      lat: Number(lat.toFixed(5)),
      lon: Number(lon.toFixed(5)),
      heard: seconds(n.last_heard || n.last_seen) || null,
      added: seconds(n.first_seen),
      key: key || undefined,
      regions: regions.length ? regions : undefined,
    });
  }

  for (const edge of edges) {
    // Ambiguous means the analyzer is not sure which repeater it was.
    if (edge.ambiguous) continue;
    const from = byKey.get(String(edge.source).toLowerCase());
    const to = byKey.get(String(edge.target).toLowerCase());
    if (from === undefined || to === undefined || from === to) continue;
    const snr = num(edge.avg_snr);
    (repeaters[from].neighbors ||= []).push({ to, snr: snr === undefined ? undefined : Number(snr.toFixed(1)) });
  }
  return repeaters;
}

export async function handleRepeaters(request, env, ctx) {
  const key = new Request(`${new URL(request.url).origin}/__cache/analyzer-repeaters-v1`);
  const now = Math.floor(Date.now() / 1000);
  const answer = (data) => json(data, 200, "private, max-age=60");

  const cached = await caches.default.match(key);
  const saved = cached ? await cached.json() : null;
  if (saved && now - saved.updated < MAP_FRESH_SECONDS) return answer(saved);

  try {
    const [list, graph] = await Promise.all([
      ask("/api/nodes?role=repeater&limit=5000"),
      // The map still works without the neighbor lines.
      ask("/api/analytics/neighbor-graph?min_count=3&min_score=0").catch((err) => {
        console.error("Neighbor links failed", err);
        return {};
      }),
    ]);
    const repeaters = simplify(list.nodes || [], graph.edges || []);
    if (!repeaters.length) throw new Error("Analyzer sent no usable repeaters");
    const data = { ready: true, updated: now, repeaters };
    ctx.waitUntil(caches.default.put(key, json(data, 200, `public, max-age=${MAP_KEEP_SECONDS}`)));
    return answer(data);
  } catch (err) {
    console.error("Repeater map failed", err);
    return saved ? answer(saved) : json({ ready: false }, 503, "no-store");
  }
}
