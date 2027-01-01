// Node count from our own analyzer (CoreScope at analyzer.evergreenmesh.com).
// Going through the site keeps visitors' browsers from each asking the
// analyzer, and the last good number stays up if the analyzer restarts.
const STATS_URL = "https://analyzer.evergreenmesh.com/api/stats";
const FRESH_SECONDS = 30;
const KEEP_SECONDS = 60 * 60;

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
