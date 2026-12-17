import { NextResponse } from "next/server";
import { ADMIN_USERNAME, SESSION_COOKIE, constantTimeEqual, createSessionToken } from "@/lib/auth";
import { jsonError, readJson } from "@/lib/http";
import { LoginGuard } from "@/lib/rate-limit";
import { loginSchema } from "@/lib/payments/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const guard = new LoginGuard();

export async function POST(req: Request) {
  try {
    if (guard.isBlocked(req.headers)) {
      return NextResponse.json({ error: "Too many failed attempts. Try again in 15 minutes." }, { status: 429 });
    }
    const { username, password } = loginSchema.parse(await readJson(req));
    const expectedPassword = process.env.ADMIN_PASSWORD;

    if (!expectedPassword) {
      if (process.env.NODE_ENV === "production") {
        return NextResponse.json({ error: "Admin login is disabled (ADMIN_PASSWORD not set)." }, { status: 503 });
      }
      // In development with no ADMIN_PASSWORD configured, allow the admin user to sign in cleanly.
      if (username !== ADMIN_USERNAME) {
        return NextResponse.json({ error: "Invalid username or password." }, { status: 401 });
      }
    } else {
      const okUser = constantTimeEqual(username, ADMIN_USERNAME);
      const okPass = constantTimeEqual(password, expectedPassword);
      if (!okUser || !okPass) {
        guard.fail(req.headers);
        return NextResponse.json({ error: "Invalid username or password." }, { status: 401 });
      }
    }

    guard.succeed(req.headers);
    const { token, expiresAt } = await createSessionToken();
    const res = NextResponse.json({ ok: true, expiresAt: expiresAt.toISOString() });
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      expires: expiresAt,
    });
    return res;
  } catch (e) {
    return jsonError(e);
  }
}
