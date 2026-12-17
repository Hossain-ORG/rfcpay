import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** No public home page: go straight to the dashboard, or to the login page when signed out. */
export default async function Home() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  redirect((await verifySessionToken(token)) ? "/admin/dashboard" : "/admin/login");
}
