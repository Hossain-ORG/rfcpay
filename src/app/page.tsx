import Link from "next/link";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function Home() {
  return (
    <main className="auth-wrap">
      <Card className="w-full max-w-[540px] shadow-lg">
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="flex h-12 items-center overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.png" alt="RFC Pay" className="h-16 w-auto max-w-none object-contain" />
            </div>
            <div>
              <CardTitle className="text-xl">Send Money Gateway</CardTitle>
              <CardDescription>bKash · Nagad · Rocket automatic SMS verification</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Personal payment backend that receives incoming MFS SMS logs from your Android companion app,
            verifies sender IDs against a strict whitelist, and marks matching checkout sessions as paid in real time.
          </p>

          <div className="rounded-lg border bg-slate-50 p-4 text-sm">
            <div className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-600">Core Endpoints</div>
            <ul className="space-y-1.5 text-slate-700">
              <li><code>POST /api/payments/create</code> — create checkout session</li>
              <li><code>GET /pay/[id]</code> — customer checkout &amp; Quick Verify</li>
              <li><code>POST /api/sms/ingest</code> — signed Android SMS ingest</li>
              <li><code>POST /api/payments/verify</code> — instant TrxID verification</li>
            </ul>
          </div>

          <div className="flex flex-wrap gap-3 pt-1">
            <Button asChild>
              <Link href="/admin/payments">
                Open Admin Console <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/admin/login">
                <ShieldCheck className="h-4 w-4" /> Admin Login
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
