import { NextResponse } from "next/server";
import { SESSION_COOKIE, constantTimeEqual, createSessionToken } from "@/lib/auth";
import { jsonError, readJson } from "@/lib/http";
import { loginSchema } from "@/lib/payments/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const { username, password } = loginSchema.parse(await readJson(req));
    const expectedPassword = process.env.ADMIN_PASSWORD;

    if (!expectedPassword) {
      if (process.env.NODE_ENV === "production") {
        return NextResponse.json({ error: "Admin login is disabled (ADMIN_PASSWORD not set)." }, { status: 503 });
      }
      // In development with no ADMIN_PASSWORD configured, allow "admin" to sign in cleanly.
      if (username !== "admin") {
        return NextResponse.json({ error: "Invalid username or password." }, { status: 401 });
      }
    } else {
      const okUser = constantTimeEqual(username, "admin");
      const okPass = constantTimeEqual(password, expectedPassword);
      if (!okUser || !okPass) {
        return NextResponse.json({ error: "Invalid username or password." }, { status: 401 });
      }
    }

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
