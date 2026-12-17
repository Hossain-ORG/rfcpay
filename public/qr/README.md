Put your QR images here as PNG. The checkout page shows no QR for a number until its file exists.

- `bkash-01712345678.png`: QR of one specific number (`<method>-<number>.png`). Use this if you have more than one wallet.
- `bkash.png`, `nagad.png`, `rocket.png`: used when the number has no file of its own.

In production, run `npm run build` and restart after adding a file; Next.js only serves files that were here at build time.
