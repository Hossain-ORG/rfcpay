"use client";

import type { MfsMethod } from "@/lib/payments/parser";

export const PROVIDER_META: Record<
  MfsMethod,
  { name: string; color: string; bg: string; logo: string }
> = {
  bkash: { name: "bKash", color: "#E2136E", bg: "#FDF2F8", logo: "/logos/bkash.png" },
  nagad: { name: "Nagad", color: "#F6921E", bg: "#FFF7ED", logo: "/logos/nagad.png" },
  rocket: { name: "Rocket", color: "#8C3494", bg: "#FAF5FF", logo: "/logos/rocket.png" },
};

export function ProviderLogo({
  method,
  size = 28,
  align = "center",
}: {
  method: MfsMethod;
  size?: number;
  align?: "center" | "left";
}) {
  const meta = PROVIDER_META[method];
  const scale = method === "bkash" ? 1 : method === "nagad" ? 1.4 : 1.35;
  const h = Math.round(size * scale);
  const w = align === "left" ? Math.round(size * 2.6) : Math.round(h * 2.2);
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={meta.logo}
      alt={meta.name}
      style={{
        height: h,
        width: w,
        objectFit: "contain",
        objectPosition: align === "left" ? "left center" : "center",
        display: "block",
        flexShrink: 0,
      }}
    />
  );
}

export function ProviderPill({ method }: { method: MfsMethod }) {
  const meta = PROVIDER_META[method];
  return (
    <span
      className="inline-provider-pill"
      style={{
        background: "transparent",
        color: meta.color,
        border: `1px solid ${meta.color}44`,
        padding: "3px 8px",
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={meta.logo}
        alt={meta.name}
        style={{ height: 20, width: 42, objectFit: "contain", display: "block" }}
      />
    </span>
  );
}
