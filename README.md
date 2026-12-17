# MFS Send Money Payments (bKash · Nagad · Rocket)

Personal payment automation for **Send Money** payments to your personal MFS numbers.
Next.js 15 (App Router, TypeScript) + PostgreSQL + Prisma + zod.

```
Customer ──► /api/payments/create ──► /pay/[id] (QR, number, countdown, polling)
                                         │  sends money in bKash/Nagad/Rocket app
Your phone receives SMS ──► Android app ──► POST /api/sms/ingest (API key + HMAC + timestamp)
                                         │  whitelist sender → parse → store SmsLog → auto-match
Customer page polls /api/payments/[id]/status every 4s ──► "Paid ✅"
             or submits TrxID ──► /api/payments/verify (instant match)
```

## Setup

```bash
cp .env.example .env          # then edit secrets + your numbers
docker compose up -d          # Postgres on localhost:5433 (or use your own DATABASE_URL)
npm install
npx prisma migrate dev --name init
npm run dev                   # http://localhost:3000/admin/payments  (user: admin / ADMIN_PASSWORD)
npm test                      # parser unit tests
```

Put your static QR images at `public/qr/bkash.png`, `public/qr/nagad.png`, `public/qr/rocket.png` (a placeholder is shown until they exist).

## API

| Endpoint | Purpose |
|---|---|
| `POST /api/payments/create` | `{ orderId, amount, method, senderNumber, customerName?, webhookUrl? }` → `{ paymentId, checkoutUrl, receiverNumber, qrImage, expiresAt, ... }` |
| `GET /api/payments/[id]/status` | Expires stale sessions; returns `{ status: pending\|paid\|expired, trxId, paidAt, amount }` |
| `POST /api/payments/verify` | `{ paymentId, trxId, senderNumber? }` quick verify. Error `code`s: `TRX_NOT_FOUND` (retryable), `TRX_ALREADY_USED`, `AMOUNT_MISMATCH`, `METHOD_MISMATCH`, `SENDER_MISMATCH`, `PAYMENT_EXPIRED`, `ALREADY_PAID` |
| `POST /api/sms/ingest` | Android app → server. Signed. Body `{ rawMessage, senderId, receivedAt, deviceId }` |
| `GET /api/admin/overview` · `GET/PUT /api/admin/settings` · `POST /api/admin/simulate-sms` | Admin console data, runtime MFS number & TTL settings, and signed SMS simulator (basic-auth protected) |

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
should only retry on network errors / 5xx. CLI equivalent: `npm run sms:send -- --sender bKash --msg "..."`.

## Security / matching rules

- **Sender whitelist (exact, case-sensitive):** `bKash`, `BKASH`, `NAGAD`, `Nagad`, `16216`, `ROCKET`, `Rocket`.
  Anything else (phone numbers, `+880…`, look-alikes such as `Bkash` or `bKash-Info`) → `REJECTED`, never usable.
  Rejected logs never store a TrxID, so a spoofed SMS can't squat a real TrxID.
- Only the sender's *own* provider's **incoming** templates are parsed (bKash text from `NAGAD` → `UNPARSED`;
  outgoing "Send Money … to", OTPs, promos → `UNPARSED`).
- `SmsLog.trxId` and `Payment.trxId` are `UNIQUE` → duplicate SMS are idempotent (`status: "duplicate"`).
- **Auto-match:** pending + not expired + same `method` + exact `amount` + same `senderNumber`, created within
  `MATCH_WINDOW_MINUTES` and not after the SMS (5 min clock slack). Oldest matching payment wins.
- **Atomic claims:** inside `prisma.$transaction`, conditional `updateMany` on
  `payment WHERE status=PENDING AND expiresAt>now` then `smsLog WHERE isUsed=false`; if either loses a race the
  transaction rolls back — one SMS can never pay two orders and one order can never consume two SMS.
- Admin pages/APIs use HTTP Basic auth (`admin` / `ADMIN_PASSWORD`).
- Optional `webhookUrl` receives `payment.paid` (signed with `WEBHOOK_SECRET`, same header scheme).

> Caveat: SMS sender IDs can in rare cases be spoofed at the carrier level. For high-value orders, glance at your
> MFS app/statement before shipping. Use different amounts per order if one customer may have several concurrent orders.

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
