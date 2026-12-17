"use client";

import { useState } from "react";
import { FlaskConical } from "lucide-react";
import type { PaymentDTO } from "@/lib/payments/serialize";
import { TEST_ORDER_PREFIX } from "@/lib/payments/validation";

/** Where a payment came from: the website's logo and name, a test order, or "—" for a deleted website. */
export function PaymentSite({
  payment,
  lang,
  sub,
}: {
  payment: PaymentDTO;
  lang: "en" | "bn";
  sub?: React.ReactNode;
}) {
  const [brokenLogo, setBrokenLogo] = useState<string | null>(null);
  const { websiteId, websiteName, websiteLogoUrl, orderId } = payment;
  const isTest = !websiteId && orderId.startsWith(TEST_ORDER_PREFIX);

  return (
    <div className="site-chip">
      {isTest ? (
        <div className="site-avatar tinted">
          <FlaskConical className="h-3.5 w-3.5" />
        </div>
      ) : websiteId && websiteLogoUrl && websiteLogoUrl !== brokenLogo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={websiteLogoUrl} alt={websiteName ?? ""} className="site-avatar" onError={() => setBrokenLogo(websiteLogoUrl)} />
      ) : websiteName ? (
        <div className="site-avatar tinted">{websiteName.slice(0, 1).toUpperCase()}</div>
      ) : null}
      <div>
        <div className="font-semibold">{isTest ? (lang === "bn" ? "টেস্ট" : "Test") : (websiteName ?? "—")}</div>
        {sub}
      </div>
    </div>
  );
}
