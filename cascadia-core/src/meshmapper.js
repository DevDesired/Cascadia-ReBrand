// Repeater data from MeshMapper's documented Repeaters API.
// Docs: https://wiki.meshmapper.net/repeaters-api/
//
// The key is a Cloudflare secret named MESHMAPPER_KEY. It stays on the server
// and is never sent to visitors. Without it, the map page keeps showing its
// "Coming Soon" panel.
const DEFAULT_URL =
  "https://pnw.meshmapper.net/get_repeaters.php?f_freq=910.525&f_bw=62.5&f_sf=7";
const FRESH_SECONDS = 15 * 60; // ask MeshMapper at most this often (per Cloudflare location)
const KEEP_SECONDS = 24 * 60 * 60; // last good copy, used if MeshMapper is down
const RETRY_SECONDS = 2 * 60; // wait after a failure before asking again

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

// Anything outside this box has a bad GPS position.
const AREA = { south: 39, north: 60, west: -140, east: -108 };

const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));
const text = (v, max) => (v ? String(v).trim().slice(0, max) || undefined : undefined);

function simplifyRange(range) {
  const block = range && (range.disc || range.first_hop);
  if (!block) return undefined;
  const typical = num(block.p50_km);
  const far = num(block.p95_km);
  return typical === undefined && far === undefined ? undefined : { typical, far, pings: num(block.n) };
}

// Pass on only what the map shows. Admin names and site notes are left out on
// purpose: next to exact coordinates they can reveal who lives at an address.
function simplify(list) {
  const kept = [];
  for (const r of list) {
    const lat = num(r.lat);
    const lon = num(r.lon);
    if (Number(r.enabled) !== 1 || lat === undefined || lon === undefined) continue;
    if (lat < AREA.south || lat > AREA.north || lon < AREA.west || lon > AREA.east) continue;
    kept.push({ r, lat, lon, key: String(r.hex_id || "").toUpperCase() });
  }

  const byKey = new Map();
  const byPrefix = new Map(); // null means two repeaters share the prefix
  kept.forEach(({ key }, i) => {
    if (!key) return;
    byKey.set(key, i);
    const prefix = key.slice(0, 16);
    byPrefix.set(prefix, byPrefix.has(prefix) ? null : i);
  });
  const find = (raw) => {
    const key = String(raw || "").toUpperCase();
    return byKey.get(key) ?? (key.length === 16 ? byPrefix.get(key) : undefined) ?? undefined;
  };

  return kept.map(({ r, lat, lon, key }, i) => {
    const neighbors = [];
    for (const n of Array.isArray(r.proven_neighbours) ? r.proven_neighbours : []) {
      const to = find(n && n.key);
      if (to !== undefined && to !== i) neighbors.push({ to, snr: num(n.snr), heard: num(n.heard_at) });
    }
    return {
      name: String(r.name || r.id || "Unnamed repeater").slice(0, 80),
      lat: Number(lat.toFixed(5)),
      lon: Number(lon.toFixed(5)),
      heard: num(r.last_heard) || null,
      added: num(r.created_at),
      id: text(r.id, 12),
      key: key || undefined,
      hardware: text(r.hardware, 80),
      antenna: text(r.antenna, 80),
      power: text(r.power, 20),
      source: text(r.power_source, 20),
      height: num(r.height_m),
      elevation: num(r.height_asl_m),
      range: simplifyRange(r.range),
      backbone: Number(r.backbone) === 1 || undefined,
      neighbors: neighbors.length ? neighbors : undefined,
    };
  });
}

export async function handleRepeaters(request, env, ctx) {
  if (!env.MESHMAPPER_KEY) {
    return json({ ready: false }, 503, "no-store");
  }

  const cache = caches.default;
  const origin = new URL(request.url).origin;
  const dataKey = new Request(`${origin}/__cache/repeaters-v2`);
  const waitKey = new Request(`${origin}/__cache/repeaters-v2-wait`);
  const now = Math.floor(Date.now() / 1000);

  const cached = await cache.match(dataKey);
  const saved = cached ? await cached.json() : null;
  const answer = (data) => json(data, 200, "private, max-age=300");
  const fallback = () => (saved ? answer(saved) : json({ ready: false }, 503, "no-store"));

  if (saved && now - saved.updated < FRESH_SECONDS) return answer(saved);
  if (await cache.match(waitKey)) return fallback();

  let retryAfter = RETRY_SECONDS;
  try {
    const res = await fetch(env.MESHMAPPER_URL || DEFAULT_URL, {
      headers: { "X-API-Key": env.MESHMAPPER_KEY, accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) {
      const list = await res.json();
      const repeaters = Array.isArray(list) ? simplify(list) : [];
      if (repeaters.length) {
        const data = { ready: true, updated: now, repeaters };
        ctx.waitUntil(cache.put(dataKey, json(data, 200, `public, max-age=${KEEP_SECONDS}`)));
        return answer(data);
      }
      console.error("MeshMapper returned no usable repeaters");
    } else {
      console.error(`MeshMapper answered ${res.status}`);
      retryAfter = Math.max(RETRY_SECONDS, Number(res.headers.get("retry-after")) || 0);
      if (res.status === 401 || res.status === 403) {
        // Access was removed, so stop showing the data we saved.
        ctx.waitUntil(
          Promise.all([
            cache.delete(dataKey),
            cache.put(waitKey, new Response("1", { headers: { "cache-control": `public, max-age=${retryAfter}` } })),
          ])
        );
        return json({ ready: false }, 503, "no-store");
      }
    }
  } catch (err) {
    console.error("MeshMapper request failed", err);
  }
  ctx.waitUntil(
    cache.put(waitKey, new Response("1", { headers: { "cache-control": `public, max-age=${retryAfter}` } }))
  );
  return fallback();
}
