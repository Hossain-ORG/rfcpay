import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/http";
import { getPaymentSettings, savePaymentSettings, updateSettingsSchema } from "@/lib/payments/settings";
import { emitAdminUpdate } from "@/lib/realtime/bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const settings = await getPaymentSettings();
    return NextResponse.json({ settings }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}

export async function PUT(req: Request) {
  try {
    const input = updateSettingsSchema.parse(await readJson(req));
    const settings = await savePaymentSettings(input);
    emitAdminUpdate("settings");
    return NextResponse.json({ ok: true, message: "Settings saved.", settings });
  } catch (e) {
    return jsonError(e);
  }
}
