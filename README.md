# MFS Send Money Payments (bKash · Nagad · Rocket)

Personal payment automation for **Send Money** payments to your personal MFS numbers.
Next.js 16 (App Router, TypeScript) + PostgreSQL + Prisma + zod.

```
Customer ──► /api/payments/create ──► /pay/[id] (QR, number, countdown, live SSE stream)
                                         │  sends money in bKash/Nagad/Rocket app
Your phone receives SMS ──► Android app ──► POST /api/sms/ingest (API key + HMAC + timestamp)
                                         │  whitelist sender → parse → store SmsLog → auto-match
Server pushes over /api/payments/[id]/events (SSE) ─────► "Paid ✅"  (no polling)
             or submits TrxID ──► /api/payments/verify (instant match)
```

## Setup

```bash
cp .env.example .env          # then edit secrets + your numbers
docker compose up -d          # Postgres on localhost:5433 (or use your own DATABASE_URL)
npm install
npx prisma migrate deploy
npm run dev                   # http://localhost:3000/admin/payments  (user: rfcpayadmin / ADMIN_PASSWORD)
npm test                      # unit tests + SMS matching and webhooks on a throwaway Postgres (no Docker needed)
```

Upload QR images in **Admin → Wallets** (stored on Cloudinary: set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`). A number can have one QR for any amount plus one per exact amount: checkout shows the QR for the payment's amount, otherwise the any-amount one. Then create an API key in **Admin → API Keys & Brands**.

Live test server: https://rfcpay.onrender.com (set `APP_URL` to this address in Render → Environment, because checkout
links are built from it). `/` opens the dashboard, or the login page when signed out.

**Migrations:** on Render, `npm run build` ends with `prisma migrate deploy` (`scripts/migrate-on-deploy.mjs`). If it fails,
the deploy fails and the old version keeps running. Use `npm install && npm run build` as the build command and make
`DATABASE_URL` available to the build. On any other host run `npm run db:deploy` before starting a new version, or set
`MIGRATE_ON_BUILD=true` for the build. A build on your own computer never migrates.

Run it as **one long-lived Node process** (VPS + `npm run build && npm start`). Live updates and rate limits
live in process memory, so serverless hosts (Vercel) or several instances would miss events. Behind nginx,
pass `X-Forwarded-For` and keep `proxy_buffering off` for the `/events` routes.

## API

| Endpoint | Purpose |
|---|---|
| `POST /api/payments/create` | **Requires `x-api-key: <website key>`; call it from your backend only.** `{ orderId, amount, method?, senderNumber?, customerName?, webhookUrl?, returnUrl?, theme?, lang? }` → `{ paymentId, checkoutUrl, receiverNumber, qrImage, expiresAt, ... }`. `method` and `senderNumber` are optional: left out, the customer picks the method and types their number on the checkout page (`method`, `senderNumber`, `receiverNumber` and `qrImage` are then `null` in the response). Calling it again for the same open `orderId` + `amount` returns the same session (200 instead of 201). |
| `GET /api/payments/[id]/status` | Expires stale sessions; returns `{ status: pending\|paid\|expired, trxId, paidAt, amount }` |
| `GET /api/payments/[id]/events` | SSE stream: `status` event on connect and on every change |
| `POST /api/payments/verify` | `{ paymentId, trxId, senderNumber? }` quick verify. Error `code`s: `TRX_NOT_FOUND` (retryable), `TRX_ALREADY_USED`, `AMOUNT_MISMATCH`, `METHOD_MISMATCH`, `SENDER_MISMATCH`, `PAYMENT_EXPIRED`, `METHOD_NOT_CHOSEN` (method/number not picked on the checkout page yet), `ALREADY_PAID`, `TRX_TOO_OLD` (SMS over 24h older than the order), `RATE_LIMITED` (15/min) |
| `GET /api/admin/payments/[id]` · `POST …/approve` · `POST …/webhook` | Admin: details, manual approval `{ trxId, note? }`, resend webhook |
| `POST /api/admin/payments` | Admin: open a test order `{ amount }`; the method and sender number are picked on the checkout page (**Payments → Test order**). No webhook is sent. |
| `GET/PUT /api/admin/settings/brand` · `PUT/DELETE /api/admin/settings/logo` | Admin: name, logo and support contacts (phone, WhatsApp, Telegram, email, Messenger) on the checkout page. A website's own name, logo and support contacts (added with its API key) win: if it has any contact, only those are shown. |
| `GET/POST /api/admin/websites` · `PATCH/DELETE …/[id]` · `POST …/[id]/secret` | Admin: API keys. `PATCH` changes only the fields you send (`""` clears one); `secret` makes a new webhook secret and the old one stops working at once. |
| `GET/PUT/DELETE /api/admin/wallets/[id]/qr` | Admin: list, upload (raw PNG/JPG/WebP, no size limit of its own; `?amount=500` for one amount, none for any amount; replaces the QR of the same amount) or remove (`?qr=<id>`, or all) QR images on Cloudinary |
| `POST /api/sms/ingest` | Android app → server. Signed. Body `{ rawMessage, senderId, receivedAt, deviceId }` |
| `GET /api/admin/overview` · `GET/PUT /api/admin/settings` · `POST /api/admin/simulate-sms` | Admin console data (lists: `q`, `page`, `smsQ`, `smsPage`, `limit`), runtime MFS number & TTL settings, and signed SMS simulator (basic-auth protected) |

### Ingest signing (for the Android app)

```
x-api-key:   <SMS_INGEST_API_KEY>
x-timestamp: <unix seconds>
x-signature: hex( HMAC_SHA256( SMS_HMAC_SECRET, "<x-timestamp>.<raw JSON body>" ) )
```

Sign the **exact bytes** you send. Requests older/newer than `SMS_MAX_SKEW_SECONDS` (300s) are rejected and each
signature is accepted only once (stored in `IngestNonce`) → replays get `409`. Kotlin sketch:

```kotlin
val body = JSONObject(mapOf("rawMessage" to msg, "senderId" to sender, "receivedAt" to iso, "deviceId" to id)).toString()
val ts = (System.currentTimeMillis() / 1000).toString()
val mac = Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(secret.toByteArray(), "HmacSHA256")) }
val sig = mac.doFinal("$ts.$body".toByteArray()).joinToString("") { "%02x".format(it) }
// POST body with headers x-api-key, x-timestamp, x-signature
```

Any processed SMS (matched, parsed, duplicate, unparsed, rejected) returns `200 { ok: true, status }` so the app
should only retry on network errors / 5xx (the same signed request may be re-sent). CLI equivalent: `npm run sms:send -- --sender bKash --msg "..."`.

## Security / matching rules

- **Sender whitelist (exact, case-sensitive):** `bKash`, `BKASH`, `NAGAD`, `Nagad`, `16216`, `ROCKET`, `Rocket`.
  Anything else (phone numbers, `+880…`, look-alikes such as `Bkash` or `bKash-Info`) → `REJECTED`, never usable.
  Rejected logs never store a TrxID, so a spoofed SMS can't squat a real TrxID.
- Only the sender's *own* provider's **incoming** templates are parsed (bKash text from `NAGAD` → `UNPARSED`;
  outgoing "Send Money … to", OTPs, promos → `UNPARSED`).
- `SmsLog.trxId` and `Payment.trxId` are `UNIQUE` → duplicate SMS are idempotent (`status: "duplicate"`).
- **Auto-match:** same `method` + exact `amount` + same `senderNumber`, session created before the SMS (5 min clock
  slack). Open sessions first, oldest first. A session that has already expired is still paid when the phone received
  the SMS (`receivedAt`) before the deadline and within `MATCH_WINDOW_MINUTES`, e.g. the phone was offline.
- **Atomic claims:** inside `prisma.$transaction`, conditional `updateMany` on
  the payment (only if still claimable) then `smsLog WHERE isUsed=false`; if either loses a race the
  transaction rolls back — one SMS can never pay two orders and one order can never consume two SMS.
- Admin pages/APIs use a signed session cookie, or HTTP Basic auth for scripts (`rfcpayadmin` / `ADMIN_PASSWORD`).
  10 wrong passwords block that IP for 15 minutes.
- Optional `webhookUrl` receives `payment.paid`, signed with the same `x-timestamp` / `x-signature` headers as SMS ingest, using the
  website's own webhook secret (**Admin → API Keys & Brands → key icon → WEBHOOK_SECRET**; sample code is in the integration
  guide there). Websites added before secrets were separate use `WEBHOOK_SECRET` until you give them their own.
  Tried up to 7 times over ~7 hours (stored in the database; history and "Send again" are in Admin → Payments), so handle the same `paymentId` twice safely, and **always compare `amount`
  with your order total**.

> Caveat: SMS sender IDs can in rare cases be spoofed at the carrier level. For high-value orders, glance at your
> MFS app/statement before shipping. Use different amounts per order if one customer may have several concurrent orders.

## Returning the customer to your site

With `returnUrl`, the checkout page sends the customer back 5 seconds after payment (and from the cancel / expired
links) with `?paymentId=…&orderId=…&status=paid|expired|cancelled` added. **Anyone can type that URL**, so never mark an
order paid because of it: use the webhook, or call `GET /api/payments/[id]/status` from your backend.

## Checkout theme and language

Send `"theme": "dark"` or `"light"` (your site's current mode) when creating the payment and `checkoutUrl` opens in that
look. Adding `?theme=dark` to the URL yourself does the same. Without it the page is light.

`"lang": "bn"` or `"en"` works the same way (`?lang=en` in the URL). Without it the page opens in Bangla; the customer can
still switch language on the page.

## Android app (`android/`)

"RFC Pay SMS" forwards bKash / Nagad / Rocket transaction SMS to this server. Only the exact sender names pass, and only
messages with a TrxID, so personal SMS and OTPs stay on the phone. Messages are queued on the phone while offline, sent
later with their real receive time, and the app starts again by itself after a reboot.

1. Install the APK on the phone that holds the SIM. Android 13+ may grey out the SMS permission for an app that does not
   come from a store: open **App info → ⋮ → Allow restricted settings** first.
2. Open the app, allow SMS, and allow it to ignore battery limits. On Xiaomi, Oppo, Vivo, Realme etc. also turn on **Autostart**.
   "Force stop" in Android settings stops the app until you open it again.
3. **Admin → Settings → copy setup code**, then press **paste** in the app. The code holds your SMS secret: do not share it.
   Open the admin panel by the address the phone can reach (your domain, not `localhost`), because the code contains it.

Build (JDK 17+, Android SDK; or open the folder in Android Studio):

```bash
cd android
./gradlew testDebugUnitTest assembleDebug   # app/build/outputs/apk/debug/app-debug.apk
```

The debug build allows `http://` for tests on your own network. For real use, build the signed release; it accepts only `https://`:

```bash
cd android
./gradlew assembleRelease   # app/build/outputs/apk/release/app-release.apk
```

It is signed with `android/release.jks`, whose passwords are in `android/keystore.properties` (`storeFile`, `storePassword`,
`keyAlias`, `keyPassword`). Neither is in git. Keep a backup of both: an update installs over the old app only when it is
signed with the same key. Without `keystore.properties` the release APK comes out unsigned.

## Layout

```
prisma/schema.prisma
src/lib/payments/parser.ts     SMS parsing, whitelist, number/amount normalisation (pure)
src/lib/payments/matcher.ts    auto-match + quick verify (transactions), expiry
src/lib/payments/security.ts   API key, HMAC, timestamp, replay nonce
src/lib/payments/ingest.ts     parse → store → match pipeline
src/lib/payments/samples.ts    sample SMS texts (simulator + tests)
src/app/api/...                route handlers (zod validated)
src/app/pay/[id]               checkout
src/app/admin/payments         admin + test console
```
