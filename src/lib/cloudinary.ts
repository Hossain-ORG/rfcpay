import { createHash } from "node:crypto";

/** QR images go to this Cloudinary folder. */
const FOLDER = "rfcpay/qr";

interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export class CloudinaryNotConfiguredError extends Error {
  constructor() {
    super("Cloudinary is not set up: fill CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in .env.");
  }
}

/** Cloudinary refused the request, e.g. a file larger than the plan allows. The message says why. */
export class CloudinaryError extends Error {}

function config(): CloudinaryConfig {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (!cloudName || !apiKey || !apiSecret) throw new CloudinaryNotConfiguredError();
  return { cloudName, apiKey, apiSecret };
}

/** Cloudinary's signature: the sorted params joined as a query string, then the secret, through SHA-1. */
function sign(params: Record<string, string>, secret: string): string {
  const query = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return createHash("sha1").update(query + secret).digest("hex");
}

async function call(action: "upload" | "destroy", params: Record<string, string>, file?: Blob) {
  const { cloudName, apiKey, apiSecret } = config();
  const signed = { ...params, timestamp: String(Math.floor(Date.now() / 1000)) };
  const form = new FormData();
  for (const [k, v] of Object.entries(signed)) form.set(k, v);
  form.set("api_key", apiKey);
  form.set("signature", sign(signed, apiSecret));
  if (file) form.set("file", file);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/${action}`, {
    method: "POST",
    body: form,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } } & Record<string, unknown>;
  if (!res.ok) throw new CloudinaryError(`Cloudinary ${action} failed: ${data.error?.message ?? `HTTP ${res.status}`}`);
  return data;
}

/** Uploads an image and returns its HTTPS URL and the id needed to delete it later. */
export async function uploadImage(image: { mime: string; data: Uint8Array }): Promise<{ url: string; publicId: string }> {
  const data = await call("upload", { folder: FOLDER }, new Blob([new Uint8Array(image.data)], { type: image.mime }));
  if (typeof data.secure_url !== "string" || typeof data.public_id !== "string") {
    throw new Error("Cloudinary upload returned no URL.");
  }
  return { url: data.secure_url, publicId: data.public_id };
}

/** Deletes uploaded images. Failures are only logged: the database row is already gone and the file is harmless. */
export async function deleteImages(publicIds: (string | null)[]): Promise<void> {
  await Promise.all(
    publicIds
      .filter((id): id is string => !!id)
      .map((public_id) =>
        call("destroy", { public_id, invalidate: "true" }).catch((e) => console.error("[cloudinary]", e)),
      ),
  );
}
