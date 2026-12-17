import { cookies } from "next/headers";
import { Suspense } from "react";
import LoginClient from "./LoginClient";

export const dynamic = "force-dynamic";

export default async function AdminLoginPage() {
  const cookieStore = await cookies();
  const langCookie = cookieStore.get("mfs_admin_lang")?.value;
  const initialLang: "en" | "bn" = langCookie === "bn" ? "bn" : "en";

  return (
    <main className="auth-wrap">
      <Suspense fallback={<div className="card auth-card p-6 text-center text-sm text-muted-foreground">Loading…</div>}>
        <LoginClient initialLang={initialLang} />
      </Suspense>
    </main>
  );
}
