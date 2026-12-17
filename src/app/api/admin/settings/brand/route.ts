import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/http";
import { getBrandSettings, saveBrandSettings } from "@/lib/payments/brand";
import { brandSchema } from "@/lib/payments/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ brand: await getBrandSettings() }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}

export async function PUT(req: Request) {
  try {
    const input = brandSchema.parse(await readJson(req));
    return NextResponse.json({ ok: true, brand: await saveBrandSettings(input) });
  } catch (e) {
    return jsonError(e);
  }
}
