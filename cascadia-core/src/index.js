import { handleNodeCount } from "./analyzer.js";
import { handleRepeaters } from "./meshmapper.js";

const COOKIE_NAME = "em_view";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 30;
const MOBILE_UA_RE = /Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i;

function parseViewCookie(cookieHeader) {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [rawName, ...rawVal] = part.trim().split("=");
    if (rawName === COOKIE_NAME) {
      const val = rawVal.join("=").toLowerCase();
      if (val === "mobile" || val === "desktop") return val;
    }
  }
  return null;
}

function isMobileRequest(request, url) {
  const queryView = url.searchParams.get("view");
  if (queryView === "mobile" || queryView === "desktop") {
    return queryView === "mobile";
  }

  const cookieView = parseViewCookie(request.headers.get("cookie"));
  if (cookieView) return cookieView === "mobile";

  const chMobile = request.headers.get("sec-ch-ua-mobile");
  if (chMobile === "?1") return true;
  if (chMobile === "?0") return false;

  const ua = request.headers.get("user-agent") || "";
  return MOBILE_UA_RE.test(ua);
}

function buildViewCookie(viewMode, isHttps) {
  const attrs = [
    `${COOKIE_NAME}=${viewMode}`,
    "Path=/",
    `Max-Age=${COOKIE_MAX_AGE}`,
    "SameSite=Lax",
  ];
  if (isHttps) attrs.push("Secure");
  return attrs.join("; ");
}

function isHtmlPath(pathname) {
  return pathname === "/" || pathname.endsWith("/") || pathname.endsWith(".html");
}

function normalizeAssetPath(pathname, mobile) {
  if (pathname === "/") {
    return mobile ? "/mobile/index.html" : "/index.html";
  }
  if (pathname.endsWith("/")) {
    const trimmed = pathname.replace(/\/+$/, "");
    return mobile ? `/mobile${trimmed}/index.html` : `${trimmed}/index.html`;
  }
  if (mobile && pathname.endsWith(".html") && !pathname.startsWith("/mobile/")) {
    return `/mobile${pathname}`;
  }
  return pathname;
}

function applyCommonHeaders(sourceHeaders, { isHtmlRoute, setCookie }) {
  const headers = new Headers(sourceHeaders);
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("x-frame-options", "SAMEORIGIN");
  headers.set("vary", "Cookie, Sec-CH-UA-Mobile");

  if (isHtmlRoute) {
    headers.set("cache-control", "no-cache");
  }
  if (setCookie) {
    headers.append("set-cookie", setCookie);
  }
  return headers;
}

// 304 means "your cached copy is still good". It is a success, not a missing
// page, but Response.ok is false for it, so it has to be allowed explicitly.
function isFound(res) {
  return res.ok || res.status === 304;
}

async function fetchAsset(env, origin, assetPath, request) {
  const assetReq = new Request(new URL(assetPath, origin), {
    method: request.method === "HEAD" ? "HEAD" : "GET",
    headers: request.headers,
  });
  return env.ASSETS.fetch(assetReq);
}

async function serveBranded404(request, env, url, { mobile, isHtmlRoute, setCookie }) {
  // Ask for the full 404 page every time. The visitor's cache headers belong to
  // the URL they requested, so they must not be applied to 404.html.
  const fullRequest = new Request(request);
  for (const name of ["if-none-match", "if-modified-since", "range", "if-range"]) {
    fullRequest.headers.delete(name);
  }

  const candidates = mobile ? ["/mobile/404.html", "/404.html"] : ["/404.html"];

  for (const fallbackPath of candidates) {
    const fallbackRes = await fetchAsset(env, url.origin, fallbackPath, fullRequest);
    if (fallbackRes.ok) {
      const headers = applyCommonHeaders(fallbackRes.headers, { isHtmlRoute, setCookie });
      headers.set("content-type", "text/html; charset=utf-8");
      // Never let a browser store the 404 page in place of a real file.
      headers.set("cache-control", "no-store");
      headers.delete("etag");
      headers.delete("last-modified");

      if (request.method === "HEAD") {
        return new Response(null, { status: 404, statusText: "Not Found", headers });
      }

      const rewritten = new HTMLRewriter()
        .on("head", {
          element(el) {
            el.prepend('<base href="/" />', { html: true });
          },
        })
        .transform(fallbackRes);

      return new Response(rewritten.body, {
        status: 404,
        statusText: "Not Found",
        headers,
      });
    }
  }

  return new Response("404 Not Found", {
    status: 404,
    headers: applyCommonHeaders(new Headers({ "content-type": "text/plain; charset=utf-8" }), {
      isHtmlRoute: false,
      setCookie,
    }),
  });
}

export default {
  async fetch(request, env, ctx) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    const url = new URL(request.url);
    if (url.pathname === "/api/repeaters") {
      return handleRepeaters(request, env, ctx);
    }
    if (url.pathname === "/api/node-count") {
      return handleNodeCount(request, env, ctx);
    }

    const queryView = url.searchParams.get("view");
    const isHttps = url.protocol === "https:";
    const setCookie =
      queryView === "mobile" || queryView === "desktop"
        ? buildViewCookie(queryView, isHttps)
        : null;

    const mobile = isMobileRequest(request, url);
    const isHtmlRoute = isHtmlPath(url.pathname);
    const primaryPath = normalizeAssetPath(url.pathname, mobile);

    let assetRes = await fetchAsset(env, url.origin, primaryPath, request);

    if (!isFound(assetRes) && mobile && primaryPath !== url.pathname) {
      assetRes = await fetchAsset(env, url.origin, url.pathname, request);
    }

    if (!isFound(assetRes)) {
      return serveBranded404(request, env, url, { mobile, isHtmlRoute, setCookie });
    }

    const headers = applyCommonHeaders(assetRes.headers, { isHtmlRoute, setCookie });
    return new Response(request.method === "HEAD" ? null : assetRes.body, {
      status: assetRes.status,
      statusText: assetRes.statusText,
      headers,
    });
  },
};