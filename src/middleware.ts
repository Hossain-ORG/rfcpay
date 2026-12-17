import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifyBasicAuthHeader, verifySessionToken } from "@/lib/auth";
import { LoginGuard } from "@/lib/rate-limit";

const basicAuthGuard = new LoginGuard();

/**
 * Protects `/admin/*` and `/api/admin/*` using signed HTTP-only session cookies
 * (via `/admin/login`), with HTTP Basic auth fallback for API/CLI tools.
 */
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const password = process.env.ADMIN_PASSWORD;

  // Allow login/logout API endpoints without an existing session.
  if (pathname === "/api/admin/login" || pathname === "/api/admin/logout") {
    return NextResponse.next();
  }

  const sessionToken = req.cookies.get(SESSION_COOKIE)?.value;
  const hasSession = await verifySessionToken(sessionToken);

  if (pathname === "/admin/login") {
    if (hasSession) {
      return NextResponse.redirect(new URL("/admin/dashboard", req.url));
    }
    return NextResponse.next();
  }

  if (!password) {
    if (process.env.NODE_ENV !== "production") return NextResponse.next();
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Admin disabled: set ADMIN_PASSWORD." }, { status: 503 });
    }
    return new NextResponse("Admin disabled: set ADMIN_PASSWORD.", { status: 503 });
  }

  if (hasSession) return NextResponse.next();

  const authorization = req.headers.get("authorization");
  if (authorization) {
    if (basicAuthGuard.isBlocked(req.headers)) {
      return NextResponse.json({ error: "Too many failed attempts. Try again in 15 minutes." }, { status: 429 });
    }
    if (verifyBasicAuthHeader(authorization, password)) return NextResponse.next();
    basicAuthGuard.fail(req.headers);
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const loginUrl = new URL("/admin/login", req.url);
  if (pathname !== "/admin/payments") {
    loginUrl.searchParams.set("next", pathname);
  }
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*"],
};
