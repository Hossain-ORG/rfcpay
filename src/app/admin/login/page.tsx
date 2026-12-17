import { Suspense } from "react";
import LoginClient from "./LoginClient";

export const dynamic = "force-dynamic";

export default function AdminLoginPage() {
  return (
    <main className="auth-wrap">
      <Suspense fallback={<div className="card auth-card">Loading…</div>}>
        <LoginClient />
      </Suspense>
    </main>
  );
}
