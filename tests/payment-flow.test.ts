/**
 * SMS matching, webhooks and admin search against a real PostgreSQL. `embedded-postgres` starts a
 * throwaway server on a free port with a temporary folder, so this never touches the database in .env.
 */
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { createServer as createTcpServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { Prisma } from "@prisma/client";

const SHARED_SECRET = "shared-webhook-secret";
const FROM = "01712345678";

interface Hook {
  headers: Record<string, string>;
  body: string;
}

let pg: EmbeddedPostgres;
let dir: string;
let shop: Server;
let hookUrl: string;
let hooks: Hook[] = [];
/** What the fake shop answers to a webhook. */
let shopStatus = 200;

let prisma: typeof import("../src/lib/db").prisma;
let ingestSms: typeof import("../src/lib/payments/ingest").ingestSms;
let matcher: typeof import("../src/lib/payments/matcher");
let webhook: typeof import("../src/lib/payments/webhook");
let createPayment: typeof import("../src/app/api/payments/create/route").POST;
let overview: typeof import("../src/app/api/admin/overview/route").GET;
let createSite: typeof import("../src/app/api/admin/websites/route").POST;
let siteRoute: typeof import("../src/app/api/admin/websites/[id]/route");
let newSecret: typeof import("../src/app/api/admin/websites/[id]/secret/route").POST;
let saveSettings: typeof import("../src/app/api/admin/settings/route").PUT;
let brand: typeof import("../src/lib/payments/brand");

async function freePort(): Promise<number> {
  const s = createTcpServer();
  await new Promise<void>((done) => s.listen(0, "127.0.0.1", done));
  const { port } = s.address() as AddressInfo;
  await new Promise((done) => s.close(done));
  return port;
}

before(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "rfcpay-test-"));
  const port = await freePort();
  pg = new EmbeddedPostgres({
    databaseDir: path.join(dir, "db"),
    user: "test",
    password: "test",
    port,
    persistent: false,
    // UTF8 like Neon; on Windows the default would follow the system language.
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => undefined,
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase("rfcpay_test");

  const url = `postgresql://test:test@127.0.0.1:${port}/rfcpay_test`;
  Object.assign(process.env, {
    DATABASE_URL: url,
    SMS_INGEST_API_KEY: "test-ingest-api-key",
    SMS_HMAC_SECRET: "test-sms-hmac-secret",
    WEBHOOK_SECRET: SHARED_SECRET,
    BKASH_PERSONAL_NUMBER: "01700000000",
    APP_URL: "https://pay.test",
  });
  const migrated = spawnSync("npx prisma migrate deploy", { shell: true, encoding: "utf8", env: process.env });
  assert.equal(migrated.status, 0, migrated.stdout + migrated.stderr);

  // Only now: src/lib/db.ts reads DATABASE_URL when it is loaded.
  ({ prisma } = await import("../src/lib/db"));
  const [{ db }] = await prisma.$queryRaw<{ db: string }[]>`SELECT current_database()::text AS db`;
  assert.equal(db, "rfcpay_test");
  ({ ingestSms } = await import("../src/lib/payments/ingest"));
  matcher = await import("../src/lib/payments/matcher");
  webhook = await import("../src/lib/payments/webhook");
  brand = await import("../src/lib/payments/brand");
  ({ POST: createPayment } = await import("../src/app/api/payments/create/route"));
  ({ GET: overview } = await import("../src/app/api/admin/overview/route"));
  ({ POST: createSite } = await import("../src/app/api/admin/websites/route"));
  siteRoute = await import("../src/app/api/admin/websites/[id]/route");
  ({ POST: newSecret } = await import("../src/app/api/admin/websites/[id]/secret/route"));
  ({ PUT: saveSettings } = await import("../src/app/api/admin/settings/route"));

  shop = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      hooks.push({ headers: req.headers as Record<string, string>, body });
      res.writeHead(shopStatus).end();
    });
  });
  await new Promise<void>((done) => shop.listen(0, "127.0.0.1", done));
  hookUrl = `http://127.0.0.1:${(shop.address() as AddressInfo).port}/hook`;
});

const stopRetries = () =>
  clearTimeout((globalThis as unknown as { __mfsWebhookPump?: { timer?: NodeJS.Timeout } }).__mfsWebhookPump?.timer);

after(async () => {
  stopRetries();
  await prisma?.$disconnect();
  shop?.close();
  await pg?.stop();
  if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

beforeEach(async () => {
  stopRetries();
  await prisma.$executeRawUnsafe(
    `TRUNCATE "WebhookDelivery", "SmsLog", "Payment", "MfsWallet", "Website", "PaymentSettings", "AdminNotification", "QrImage" CASCADE`,
  );
  hooks = [];
  shopStatus = 200;
});

// ── helpers ──

const request = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://pay.test/api", { method: "POST", headers, body: JSON.stringify(body) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function site(webhookUrl?: string) {
  const res = await createSite(request({ name: "Shop", webhookUrl }));
  assert.equal(res.status, 201);
  return (await res.json()).website as { id: string; apiKey: string; webhookSecret: string };
}

async function order(apiKey: string, orderId: string, amount = 500, senderNumber = FROM): Promise<string> {
  const res = await createPayment(request({ orderId, amount, method: "bkash", senderNumber }, { "x-api-key": apiKey }));
  const data = await res.json();
  assert.ok(res.ok, JSON.stringify(data));
  return data.paymentId;
}

const sms = (trxId: string, amount = "500.00", from = FROM, receivedAt = new Date(), senderId = "bKash") =>
  ingestSms({
    senderId,
    receivedAt,
    rawMessage: `You have received Tk ${amount} from ${from}. Ref 1. Fee Tk 0.00. Balance Tk 9,000.00. TrxID ${trxId} at 17/12/2026 10:00`,
  });

const payment = (id: string) => prisma.payment.findUniqueOrThrow({ where: { id } });

async function until<T>(what: string, check: () => Promise<T | false | undefined | null> | T | false | undefined | null): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const r = await check();
    if (r) return r;
    await new Promise((done) => setTimeout(done, 50));
  }
  throw new Error(`timed out: ${what}`);
}

const signedWith = (secret: string, h: Hook) =>
  h.headers["x-signature"] === createHmac("sha256", secret).update(`${h.headers["x-timestamp"]}.${h.body}`).digest("hex");

// ── matching ──

test("an SMS pays the order with the same method, amount and number, and nothing else", async () => {
  const { apiKey } = await site();
  const wanted = await order(apiKey, "A-1");
  const otherAmount = await order(apiKey, "A-2", 501);
  const otherNumber = await order(apiKey, "A-3", 500, "01812345678");

  const r = await sms("AAA1111111");
  assert.equal(r.status, "matched");
  const paid = await payment(wanted);
  assert.equal(paid.status, "PAID");
  assert.equal(paid.trxId, "AAA1111111");
  assert.equal((await payment(otherAmount)).status, "PENDING");
  assert.equal((await payment(otherNumber)).status, "PENDING");
});

test("the same SMS twice pays one order only", async () => {
  const { apiKey } = await site();
  const first = await order(apiKey, "B-1");
  const second = await order(apiKey, "B-2");
  await Promise.all([sms("BBB1111111"), sms("BBB1111111"), sms("BBB1111111")]);
  assert.equal((await payment(first)).status, "PAID", "oldest order first");
  assert.equal((await payment(second)).status, "PENDING");
  assert.equal(await prisma.smsLog.count(), 1);
});

test("two SMS at the same moment pay two orders", async () => {
  const { apiKey } = await site();
  const ids = [await order(apiKey, "C-1"), await order(apiKey, "C-2")];
  await Promise.all([sms("CCC1111111"), sms("CCC2222222")]);
  const trx = (await Promise.all(ids.map(payment))).map((p) => p.trxId).sort();
  assert.deepEqual(trx, ["CCC1111111", "CCC2222222"]);
});

test("a spoofed sender pays nothing and does not reserve the TrxID", async () => {
  const { apiKey } = await site();
  const id = await order(apiKey, "D-1");
  assert.equal((await sms("DDD1111111", "500.00", FROM, new Date(), "+8801999999999")).status, "rejected");
  assert.equal((await payment(id)).status, "PENDING");
  assert.equal((await sms("DDD1111111")).status, "matched");
});

test("money sent before the deadline still pays when the phone was offline; later money does not", async () => {
  const { apiKey } = await site();
  const id = await order(apiKey, "E-1");
  const minute = 60_000;
  const now = Date.now();
  await prisma.payment.update({
    where: { id },
    data: { status: "EXPIRED", createdAt: new Date(now - 20 * minute), expiresAt: new Date(now - 5 * minute) },
  });
  assert.equal((await sms("EEE1111111", "500.00", FROM, new Date(now - minute))).status, "parsed");
  assert.equal((await payment(id)).status, "EXPIRED");
  assert.equal((await sms("EEE2222222", "500.00", FROM, new Date(now - 10 * minute))).status, "matched");
  assert.equal((await payment(id)).trxId, "EEE2222222");
});

test("quick verify: one TrxID can't pay two orders, and a wrong amount is refused", async () => {
  const { apiKey } = await site();
  await sms("FFF1111111"); // no order yet, so it stays unused
  const ids = [await order(apiKey, "F-1"), await order(apiKey, "F-2")];
  const results = await Promise.allSettled(ids.map((id) => matcher.verifyByTrxId(id, "fff1111111")));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(await prisma.payment.count({ where: { status: "PAID" } }), 1);

  const other = await order(apiKey, "F-3", 700);
  await sms("FFF2222222", "650.00");
  await assert.rejects(matcher.verifyByTrxId(other, "FFF2222222"), { code: "AMOUNT_MISMATCH" });
  await assert.rejects(matcher.verifyByTrxId(other, "FFF1111111"), { code: "TRX_ALREADY_USED" });
  await assert.rejects(matcher.verifyByTrxId(other, "FFF9999999"), { code: "TRX_NOT_FOUND" });
});

// ── webhooks ──

test("each website's webhook is signed with its own secret; one without a secret uses the shared one", async () => {
  const a = await site(hookUrl);
  const b = await site(hookUrl);
  assert.notEqual(a.webhookSecret, b.webhookSecret);
  const id = await order(a.apiKey, "G-1");
  await sms("GGG1111111");
  const first = await until("webhook A", () => hooks[0]);
  assert.ok(signedWith(a.webhookSecret, first));
  assert.ok(!signedWith(b.webhookSecret, first) && !signedWith(SHARED_SECRET, first));
  const body = JSON.parse(first.body);
  assert.deepEqual([body.event, body.paymentId, body.orderId, body.amount, body.trxId], ["payment.paid", id, "G-1", "500.00", "GGG1111111"]);
  await until("stored as delivered", async () => (await prisma.webhookDelivery.findFirst())?.status === "DELIVERED");

  await prisma.website.update({ where: { id: b.id }, data: { webhookSecret: null } });
  await order(b.apiKey, "G-2");
  await sms("GGG2222222");
  assert.ok(signedWith(SHARED_SECRET, await until("webhook B", () => hooks[1])));
});

test("a failed webhook is kept for a retry, and 'send again' uses the corrected address and new secret", async () => {
  const s = await site("http://127.0.0.1:9/wrong");
  const id = await order(s.apiKey, "H-1");
  await sms("HHH1111111");
  const failed = await until("first attempt", () => prisma.webhookDelivery.findFirst({ where: { lastError: { not: null } } }));
  assert.equal(failed.status, "PENDING");
  assert.equal(failed.attempts, 1);
  assert.ok(failed.nextAttemptAt > new Date());

  const patched = await siteRoute.PATCH(request({ webhookUrl: hookUrl }), params(s.id));
  assert.equal(patched.status, 200);
  const { webhookSecret } = await (await newSecret(request({}), params(s.id))).json();
  assert.notEqual(webhookSecret, s.webhookSecret);

  const sent = await webhook.resendPaidWebhook(await payment(id));
  assert.equal(sent?.status, "DELIVERED");
  assert.equal(await prisma.webhookDelivery.count(), 1);
  assert.ok(signedWith(webhookSecret, hooks[0]));
});

test("a webhook the website refuses stays waiting with the reason", async () => {
  shopStatus = 500;
  const { apiKey } = await site(hookUrl);
  await order(apiKey, "I-1");
  await sms("JJJ1111111");
  const d = await until("refused", () => prisma.webhookDelivery.findFirst({ where: { lastError: { not: null } } }));
  assert.equal(d.lastError, "HTTP 500");
  assert.equal(d.status, "PENDING");
});

// ── admin ──

test("editing a website changes only what is sent; an empty field is cleared and the API key stays", async () => {
  const s = await site(hookUrl);
  const supportContacts = [{ type: "email", value: "help@shop.com" }];
  await siteRoute.PATCH(request({ name: "New name", domain: "https://shop.com", supportContacts }), params(s.id));
  await siteRoute.PATCH(request({ isActive: false }), params(s.id)); // the pause button
  let w = await prisma.website.findUniqueOrThrow({ where: { id: s.id } });
  assert.deepEqual(
    [w.name, w.domain, w.webhookUrl, w.isActive, w.apiKey, w.supportContacts],
    ["New name", "https://shop.com", hookUrl, false, s.apiKey, supportContacts],
  );
  await siteRoute.PATCH(request({ domain: "", webhookUrl: "", supportContacts: [] }), params(s.id));
  w = await prisma.website.findUniqueOrThrow({ where: { id: s.id } });
  assert.deepEqual([w.domain, w.webhookUrl, w.supportContacts], [null, null, []]);
});

test("saving the times leaves the receiver numbers alone", async () => {
  const save = (body: unknown) => saveSettings(request(body));
  await save({ bkashNumber: "01711111111", paymentTtlMinutes: 15, matchWindowMinutes: 30 });
  const { settings } = await (await save({ paymentTtlMinutes: "20", matchWindowMinutes: "40" })).json();
  assert.deepEqual([settings.bkashNumber, settings.paymentTtlMinutes, settings.matchWindowMinutes], ["01711111111", 20, 40]);
});

test("general support shows email and Messenger too", async () => {
  await brand.saveBrandSettings({
    brandName: "RFC", supportPhone: "", supportWhatsapp: "", supportTelegram: "",
    supportEmail: "help@rfc.com", supportMessenger: "rfcpay",
  });
  assert.deepEqual((await brand.checkoutBrand(null)).contacts, [
    { type: "email", value: "help@rfc.com" },
    { type: "messenger", value: "rfcpay" },
  ]);
});

test("QR images go to Cloudinary, one per amount; checkout shows the amount's QR, else the one for any amount", async () => {
  const wallet = await prisma.mfsWallet.create({ data: { method: "bkash", number: "01700000000" } });
  const qr = await import("../src/app/api/admin/wallets/[id]/qr/route");
  const { qrImageFor } = await import("../src/lib/payments/config");

  Object.assign(process.env, { CLOUDINARY_CLOUD_NAME: "demo", CLOUDINARY_API_KEY: "key", CLOUDINARY_API_SECRET: "secret" });
  const realFetch = globalThis.fetch;
  const uploads: FormData[] = [];
  const destroyed: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith("https://api.cloudinary.com/v1_1/demo/image/")) return realFetch(input, init);
    const form = init!.body as FormData;
    if (url.endsWith("/destroy")) {
      destroyed.push(String(form.get("public_id")));
      return Response.json({ result: "ok" });
    }
    uploads.push(form);
    const id = `rfcpay/qr/${uploads.length}`;
    return Response.json({ secure_url: `https://res.cloudinary.com/demo/image/upload/${id}.png`, public_id: id });
  }) as typeof fetch;

  try {
    const put = (body: Uint8Array<ArrayBuffer>, amount = "") =>
      qr.PUT(new Request(`https://pay.test/api${amount ? `?amount=${amount}` : ""}`, { method: "PUT", body }), params(wallet.id));
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array.from({ length: 64 }, (_, i) => i)]);

    assert.equal((await put(new TextEncoder().encode("<svg/>"))).status, 415);
    assert.equal((await put(png, "abc")).status, 400);
    assert.equal(uploads.length, 0, "a refused file never reaches Cloudinary");

    assert.equal(await qrImageFor("bkash", "01700000000", "500"), null);
    await put(png);
    const any = "https://res.cloudinary.com/demo/image/upload/rfcpay/qr/1.png";
    assert.equal(uploads[0].get("folder"), "rfcpay/qr");
    assert.equal(uploads[0].get("api_key"), "key");
    assert.match(String(uploads[0].get("signature")), /^[0-9a-f]{40}$/);
    assert.equal(await qrImageFor("bkash", "01700000000", "500"), any, "no QR for 500 yet: the one for any amount");

    const { qrs } = await (await put(png, "500")).json();
    const for500 = "https://res.cloudinary.com/demo/image/upload/rfcpay/qr/2.png";
    assert.deepEqual(qrs.map((q: { amount: string | null }) => q.amount), ["500.00", null]);
    assert.equal(await qrImageFor("bkash", "01700000000", new Prisma.Decimal("500.00")), for500);
    assert.equal(await qrImageFor("bkash", "01700000000", "750"), any);

    await put(png, "500.00");
    assert.equal(await prisma.qrImage.count(), 2, "a new upload for the same amount replaces the old one");
    assert.deepEqual(destroyed, ["rfcpay/qr/2"], "and deletes the old file on Cloudinary");

    const anyRow = await prisma.qrImage.findFirstOrThrow({ where: { amount: null } });
    await qr.DELETE(new Request(`https://pay.test/api?qr=${anyRow.id}`), params(wallet.id));
    assert.equal(await qrImageFor("bkash", "01700000000", "750"), null, "without the any-amount QR other amounts show none");
    assert.equal(await prisma.qrImage.count(), 1);
    await qr.DELETE(new Request("https://pay.test/api"), params(wallet.id));
    assert.equal(await prisma.qrImage.count(), 0);
    assert.deepEqual(destroyed.sort(), ["rfcpay/qr/1", "rfcpay/qr/2", "rfcpay/qr/3"]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a QR uploaded before Cloudinary is still served from the database", async () => {
  const { GET } = await import("../src/app/api/qr/[id]/route");
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const old = await prisma.qrImage.create({ data: { method: "nagad", number: "01800000000", mime: "image/png", data: png } });
  const shown = await GET(new Request("https://pay.test"), params(old.id));
  assert.equal(shown.headers.get("content-type"), "image/png");
  assert.deepEqual(new Uint8Array(await shown.arrayBuffer()), png);
});

test("the payment list is paged and searched on the server, past 200 rows", async () => {
  const { id: websiteId } = await site();
  const start = Date.now() - 1_000_000;
  await prisma.payment.createMany({
    data: Array.from({ length: 235 }, (_, i) => ({
      websiteId,
      orderId: `ORD_${String(i).padStart(3, "0")}`,
      amount: 100,
      method: "bkash" as const,
      senderNumber: `017${String(10_000_000 + i)}`,
      customerName: i === 7 ? "রহিম" : null,
      trxId: i === 9 ? "TRX9ABCDEF" : null,
      status: "EXPIRED" as const,
      createdAt: new Date(start + i * 1000),
      expiresAt: new Date(start + i * 1000),
    })),
  });
  const list = async (query: string) => {
    const res = await overview(new Request(`https://pay.test/api/admin/overview?${query}`));
    const d = await res.json();
    assert.equal(res.status, 200, JSON.stringify(d));
    return { total: d.paymentsTotal as number, orders: (d.payments as { orderId: string }[]).map((p) => p.orderId) };
  };
  const find = (q: string) => list(new URLSearchParams({ q }).toString());

  assert.equal((await list("")).total, 235);
  assert.deepEqual((await list("page=1")).orders.slice(0, 2), ["ORD_234", "ORD_233"]);
  const last = ["ORD_004", "ORD_003", "ORD_002", "ORD_001", "ORD_000"];
  assert.deepEqual((await list("page=24")).orders, last);
  assert.deepEqual((await list("page=99")).orders, last, "a page past the end is the last page");

  assert.deepEqual((await find("ord_004")).orders, ["ORD_004"], "any letter case");
  assert.equal((await find("ORD%4")).total, 0, "% is not a wildcard");
  assert.deepEqual((await find("trx9abc")).orders, ["ORD_009"]);
  assert.deepEqual((await find("+880 1710-000012")).orders, ["ORD_012"]);
  assert.deepEqual((await find("০১৭১০০০০০১২")).orders, ["ORD_012"], "Bangla digits");
  assert.deepEqual((await find("রহিম")).orders, ["ORD_007"]);
  assert.equal((await find("nothing")).total, 0);
});

test("SMS are searched by TrxID, number and text", async () => {
  await sms("KKK1111111");
  await sms("KKK2222222", "650.00", "01812345678");
  const find = async (smsQ: string) => {
    const res = await overview(new Request(`https://pay.test/api/admin/overview?${new URLSearchParams({ smsQ })}`));
    const d = await res.json();
    return [d.smsTotal, ...(d.smsLogs as { trxId: string }[]).map((s) => s.trxId)];
  };
  assert.deepEqual(await find("kkk2"), [1, "KKK2222222"]);
  assert.deepEqual(await find("+8801712345678"), [1, "KKK1111111"]);
  assert.deepEqual(await find("Tk 650"), [1, "KKK2222222"]);
});
