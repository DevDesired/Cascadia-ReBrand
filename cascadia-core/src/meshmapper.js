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

// Pass on only what the map shows. Owner names, notes and keys are dropped.
function simplify(list) {
  const out = [];
  for (const r of list) {
    const lat = Number(r.lat);
    const lon = Number(r.lon);
    if (Number(r.enabled) !== 1) continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
    out.push({
      name: String(r.name || r.id || "Unnamed repeater").slice(0, 80),
      lat: Number(lat.toFixed(5)),
      lon: Number(lon.toFixed(5)),
      heard: Number(r.last_heard) || null,
      solar: r.power_source === "solar",
    });
  }
  return out;
}

export async function handleRepeaters(request, env, ctx) {
  if (!env.MESHMAPPER_KEY) {
    return json({ ready: false }, 503, "no-store");
  }

  const cache = caches.default;
  const origin = new URL(request.url).origin;
  const dataKey = new Request(`${origin}/__cache/repeaters-v1`);
  const waitKey = new Request(`${origin}/__cache/repeaters-v1-wait`);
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
