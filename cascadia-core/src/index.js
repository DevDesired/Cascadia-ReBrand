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

function applyCommonHeaders(sourceHeaders, { isHtmlRoute, setCookie }) {
  const headers = new Headers(sourceHeaders);
  if (isHtmlRoute) {
    headers.append("Vary", "User-Agent");
  }
  if (setCookie) {
    headers.append("Set-Cookie", setCookie);
  }
  return headers;
}

async function serveBranded404(request, env, url, { mobile, isHtmlRoute, setCookie }) {
  const candidates = mobile ? ["/mobile/404.html", "/404.html"] : ["/404.html"];

  for (const fallbackPath of candidates) {
    const fallbackReq = new Request(new URL(fallbackPath, url.origin), {
      method: "GET",
      headers: request.headers,
    });
    const fallbackRes = await env.ASSETS.fetch(fallbackReq);
    if (fallbackRes.ok) {
      const headers = applyCommonHeaders(fallbackRes.headers, { isHtmlRoute, setCookie });
      headers.set("content-type", "text/html; charset=utf-8");
      return new Response(request.method === "HEAD" ? null : fallbackRes.body, {
        status: 404,
        statusText: "Not Found",
        headers,
      });
    }
  }

  return null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cookies = parseCookies(request.headers.get("Cookie"));

    const viewParam = url.searchParams.get("view");
    let setCookie = null;
    let mode = cookies.em_view;

    if (viewParam === "desktop" || viewParam === "mobile") {
      mode = viewParam;
      setCookie = `em_view=${viewParam}; Path=/; Max-Age=2592000; SameSite=Lax`;
    }

    const mobile = mode ? mode === "mobile" : isMobileRequest(request);

    const isHtmlRoute =
      url.pathname === "/" ||
      url.pathname.endsWith(".html") ||
      !url.pathname.includes(".");

    if (isHtmlRoute && mobile && !url.pathname.startsWith("/mobile/")) {
      const mobilePath =
        url.pathname === "/" ? "/mobile/index.html" : `/mobile${url.pathname}`;
      const candidate = new Request(new URL(mobilePath, url.origin), request);
      const mobileAsset = await env.ASSETS.fetch(candidate);
      if (mobileAsset.status !== 404) {
        return new Response(mobileAsset.body, {
          status: mobileAsset.status,
          statusText: mobileAsset.statusText,
          headers: applyCommonHeaders(mobileAsset.headers, { isHtmlRoute, setCookie }),
        });
      }
    }

    const assetRes = await env.ASSETS.fetch(request);

    if (assetRes.status === 404 && isHtmlRoute) {
      const branded404 = await serveBranded404(request, env, url, {
        mobile,
        isHtmlRoute,
        setCookie,
      });
      if (branded404) return branded404;
    }

    return new Response(assetRes.body, {
      status: assetRes.status,
      statusText: assetRes.statusText,
      headers: applyCommonHeaders(assetRes.headers, { isHtmlRoute, setCookie }),
    });
  },
};