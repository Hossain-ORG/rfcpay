"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, Lock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { extractFieldErrors, loginSchema } from "@/lib/payments/validation";

export default function LoginClient({ initialLang = "en" }: { initialLang?: "en" | "bn" }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextParam = searchParams.get("next");
  const safeNext = nextParam && /^\/admin([/?]|$)/.test(nextParam) ? nextParam : "/admin/dashboard";

  const [lang] = useState<"en" | "bn">(initialLang);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const syncTheme = () => {
      const saved = localStorage.getItem("mfs_admin_theme") || "system";
      const isDark =
        saved === "dark" || (saved === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
      document.documentElement.classList.toggle("dark", isDark);
    };
    syncTheme();
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", syncTheme);
    return () => mq.removeEventListener("change", syncTheme);
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();

    const parsed = loginSchema.safeParse({ username, password });
    if (!parsed.success) {
      const rawErrs = extractFieldErrors(parsed.error);
      if (lang === "bn") {
        const bnErrs: Record<string, string> = {};
        for (const [k, v] of Object.entries(rawErrs)) {
          if (k === "username") bnErrs[k] = "ইউজারনেম অবশ্যই দিতে হবে";
          else if (k === "password") bnErrs[k] = "পাসওয়ার্ড অবশ্যই দিতে হবে";
          else bnErrs[k] = v;
        }
        setFieldErrors(bnErrs);
      } else {
        setFieldErrors(rawErrs);
      }
      return;
    }
    setFieldErrors({});
    setLoading(true);

    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.fieldErrors) setFieldErrors(data.fieldErrors);
        toast.error(
          data.error ||
            (lang === "bn"
              ? "লগইন ব্যর্থ হয়েছে। ইউজারনেম ও পাসওয়ার্ড যাচাই করুন।"
              : "Login failed. Please check your credentials."),
        );
        setLoading(false);
        return;
      }
      toast.success(lang === "bn" ? "সফলভাবে সাইন ইন হয়েছে।" : "Signed in successfully.");
      router.push(safeNext);
      router.refresh();
    } catch {
      toast.error(lang === "bn" ? "নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।" : "Network error. Please try again.");
      setLoading(false);
    }
  }

  return (
    <Card className="w-full max-w-[400px] border-border/80 shadow-xl">
      <CardHeader className="items-center pb-2 pt-7">
        <div className="flex h-14 items-center justify-center overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="RFC Pay" className="h-24 w-auto max-w-none object-contain" />
        </div>
      </CardHeader>

      <CardContent className="pt-4">
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="login-username">{lang === "bn" ? "ইউজারনেম" : "Username"}</Label>
            <Input
              id="login-username"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (fieldErrors.username) setFieldErrors({ ...fieldErrors, username: "" });
              }}
              autoComplete="username"
              className={fieldErrors.username ? "input-invalid" : ""}
              placeholder={lang === "bn" ? "আপনার ইউজারনেম দিন" : "Enter your username"}
            />
            {fieldErrors.username && <p className="field-error">{fieldErrors.username}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="login-password">{lang === "bn" ? "পাসওয়ার্ড" : "Password"}</Label>
            <div className="relative">
              <Input
                id="login-password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (fieldErrors.password) setFieldErrors({ ...fieldErrors, password: "" });
                }}
                autoComplete="current-password"
                className={`pr-10 ${fieldErrors.password ? "input-invalid" : ""}`}
                placeholder={lang === "bn" ? "আপনার পাসওয়ার্ড দিন" : "Enter your password"}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute right-0.5 top-0.5 h-9 w-9 text-muted-foreground"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </Button>
            </div>
            {fieldErrors.password && <p className="field-error">{fieldErrors.password}</p>}
          </div>

          <Button type="submit" loading={loading} className="w-full">
            {!loading && <Lock className="h-4 w-4" />}
            {loading
              ? lang === "bn" ? "সাইন ইন হচ্ছে…" : "Signing in…"
              : lang === "bn" ? "সাইন ইন করুন" : "Sign in"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
