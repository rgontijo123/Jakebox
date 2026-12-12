import { getToken } from "next-auth/jwt";
import { NextResponse, type NextRequest } from "next/server";

/** Temporary "we're under maintenance" screen. ON by default while this ships
 * (site closed until Tuesday, December 15, 2026): it covers every page until
 * MAINTENANCE_MODE=off is set on Render or MAINTENANCE_DEFAULT goes back to
 * "off". It can always be previewed at /maintenance. Staff who are logged in keep seeing the real
 * site, and /login stays reachable so they can log in. API routes are never
 * blocked (Stripe webhooks, sign-in callbacks, songs already in progress). */
const MAINTENANCE_DEFAULT: "on" | "off" = "on";
const BACK_ON = "Tuesday, December 15";

export async function maintenanceResponse(request: NextRequest): Promise<NextResponse | null> {
  const path = request.nextUrl.pathname;
  if (path === "/maintenance") return page(200);
  if ((process.env.MAINTENANCE_MODE || MAINTENANCE_DEFAULT) !== "on") return null;
  if (path === "/login") return null;
  // a 503 to Render's health check would make it think the app is down
  if (request.headers.get("user-agent")?.startsWith("Render/")) return null;
  if (await isStaff(request)) return null;
  return page(503);
}

async function isStaff(request: NextRequest) {
  // behind Render's proxy the request looks like http, so go by the cookie
  const secureCookie = request.cookies.getAll().some((c) => c.name.startsWith("__Secure-authjs.session-token"));
  const token = await getToken({ req: request, secret: process.env.AUTH_SECRET, secureCookie }).catch(() => null);
  return token?.role === "owner" || token?.role === "admin";
}

/** 503 + Retry-After tells search engines this is temporary. */
function page(status: 200 | 503) {
  return new NextResponse(HTML, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
      ...(status === 503 ? { "retry-after": "86400" } : {}),
    },
  });
}

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#09090b">
<title>Jakebox is under maintenance</title>
<link rel="icon" href="/icons/icon-192.png">
<style>
  * { box-sizing: border-box; margin: 0; }
  body {
    min-height: 100vh; min-height: 100dvh;
    display: flex; align-items: center; justify-content: center;
    padding: 32px 24px; text-align: center;
    background: #09090b; color: #fafafa;
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif;
  }
  main { width: 100%; max-width: 480px; }
  img { width: 128px; height: 128px; }
  .brand { margin-top: 12px; font-size: 20px; font-weight: 600; }
  h1 { margin-top: 36px; font-size: clamp(28px, 7vw, 40px); line-height: 1.15; letter-spacing: -0.02em; text-wrap: balance; }
  p { margin-top: 16px; font-size: 17px; line-height: 1.6; color: #a1a1aa; text-wrap: pretty; }
  strong { color: #F5B900; font-weight: 600; }
  .contact { margin-top: 36px; font-size: 14px; }
  a { color: #fafafa; text-underline-offset: 3px; }
</style>
</head>
<body>
<main>
  <img src="/branding/jake-logo.svg" alt="">
  <div class="brand">Jakebox</div>
  <h1>We&rsquo;re under maintenance</h1>
  <p>Jakebox will be back online on <strong>${BACK_ON}</strong>. Your account and your songs are safe.</p>
  <p class="contact">Need help? <a href="mailto:contact@jakeboxmusic.com">contact@jakeboxmusic.com</a></p>
</main>
</body>
</html>`;
