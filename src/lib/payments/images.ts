import { NextResponse } from "next/server";

const MAX_BYTES = 1024 * 1024;

export interface ImageFile {
  mime: string;
  data: Buffer<ArrayBuffer>;
}

/** Decided from the file's own bytes; SVG is refused on purpose because it can carry scripts. */
function imageMime(b: Buffer): string | null {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

/**
 * Reads an image sent as the raw request body, or returns the error response to send back.
 * `maxBytes` defaults to 1 MB (images kept in the database); pass Infinity for no limit of our own.
 */
export async function readImage(req: Request, maxBytes = MAX_BYTES): Promise<ImageFile | NextResponse> {
  const tooLarge = () => NextResponse.json({ error: "Image must be smaller than 1 MB." }, { status: 413 });
  if (Number(req.headers.get("content-length")) > maxBytes) return tooLarge();
  const data = Buffer.from(await req.arrayBuffer());
  if (data.length > maxBytes) return tooLarge();
  const mime = imageMime(data);
  if (!mime) return NextResponse.json({ error: "Upload a PNG, JPG or WebP image." }, { status: 415 });
  return { mime, data };
}

/** A new upload gets a new id, so browsers may keep the image forever. */
export function imageResponse(image: { mime: string; data: Uint8Array } | null): Response {
  if (!image) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new Response(new Uint8Array(image.data), {
    headers: {
      "content-type": image.mime,
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}
