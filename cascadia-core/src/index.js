const MOBILE_UA = /android|iphone|ipod|windows phone|mobile/i;

function isMobileRequest(request) {
  const cfDevice = request.headers.get("CF-Device-Type")?.toLowerCase();
  if (cfDevice === "mobile") return true;
  if (cfDevice === "desktop") return false;

  const ua = request.headers.get("User-Agent") || "";
  return MOBILE_UA.test(ua);
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k) out[k] = decodeURIComponent(v.join("="));
  }
  return out;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cookies = parseCookies(request.headers.get("Cookie"));

    // Optional manual override: ?view=desktop or ?view=mobile
    const viewParam = url.searchParams.get("view");
    let setCookie = null;
    let mode = cookies.em_view;

    if (viewParam === "desktop" || viewParam === "mobile") {
      mode = viewParam;
      setCookie = `em_view=${viewParam}; Path=/; Max-Age=2592000; SameSite=Lax`;
    }

    const mobile = mode ? mode === "mobile" : isMobileRequest(request);

    // Only swaps HTML documents; leaves CSS, JS, images, and manifest untouched
    const isHtmlRoute =
      url.pathname === "/" ||
      url.pathname.endsWith(".html") ||
      !url.pathname.includes(".");

    let targetUrl = request.url;
    if (isHtmlRoute && mobile && !url.pathname.startsWith("/mobile/")) {
      const mobilePath =
        url.pathname === "/" ? "/mobile/index.html" : `/mobile${url.pathname}`;
      const candidate = new Request(new URL(mobilePath, url.origin), request);
      const mobileAsset = await env.ASSETS.fetch(candidate);
      if (mobileAsset.status !== 404) {
        const headers = new Headers(mobileAsset.headers);
        headers.append("Vary", "User-Agent");
        if (setCookie) headers.append("Set-Cookie", setCookie);
        return new Response(mobileAsset.body, {
          status: mobileAsset.status,
          statusText: mobileAsset.statusText,
          headers,
        });
      }
    }

    const assetRes = await env.ASSETS.fetch(new Request(targetUrl, request));
    const headers = new Headers(assetRes.headers);
    if (isHtmlRoute) {
      headers.append("Vary", "User-Agent");
    }
    if (setCookie) {
      headers.append("Set-Cookie", setCookie);
    }

    return new Response(assetRes.body, {
      status: assetRes.status,
      statusText: assetRes.statusText,
      headers,
    });
  },
};