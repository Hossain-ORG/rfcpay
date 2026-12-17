import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { getBrandSettings, saveBrandLogo } from "@/lib/payments/brand";
import { readImage } from "@/lib/payments/images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Body: the raw image file. */
export async function PUT(req: Request) {
  try {
    const image = await readImage(req);
    if (image instanceof NextResponse) return image;
    await saveBrandLogo(image);
    return NextResponse.json({ ok: true, logoUrl: (await getBrandSettings()).logoUrl });
  } catch (e) {
    return jsonError(e);
  }
}

export async function DELETE() {
  try {
    await saveBrandLogo(null);
    return NextResponse.json({ ok: true, logoUrl: null });
  } catch (e) {
    return jsonError(e);
  }
}
