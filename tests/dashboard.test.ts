import { test } from "node:test";
import assert from "node:assert/strict";
import { bdDate, periodRange } from "../src/lib/payments/dashboard";
import { parseSms } from "../src/lib/payments/parser";
import { RateLimiter } from "../src/lib/rate-limit";

const iso = (r: ReturnType<typeof periodRange>) => [r?.from?.toISOString(), r?.to?.toISOString()];

test("periodRange uses Bangladesh midnight", () => {
  assert.deepEqual(iso(periodRange("day", "2026-12-31")), ["2026-12-30T18:00:00.000Z", "2026-12-31T18:00:00.000Z"]);
  assert.deepEqual(iso(periodRange("month", "2026-12")), ["2026-11-30T18:00:00.000Z", "2026-12-31T18:00:00.000Z"]);
  assert.deepEqual(iso(periodRange("year", "2026")), ["2025-12-31T18:00:00.000Z", "2026-12-31T18:00:00.000Z"]);
  assert.deepEqual(periodRange("all", ""), {});
  assert.equal(periodRange("month", "2026-13"), null);
});

test("bdDate is already the next day after 18:00 UTC", () => {
  assert.equal(bdDate(new Date("2026-12-17T17:59:59Z")), "2026-12-17");
  assert.equal(bdDate(new Date("2026-12-17T18:00:00Z")), "2026-12-18");
});

test("a TrxID typed into the bKash reference cannot replace the real one", () => {
  const r = parseSms(
    "You have received Tk 500.00 from 01712345678. Ref TrxID FAKE123456. Fee Tk 0.00. Balance Tk 1.00. TrxID 9BC7D8E6F5 at 17/12/2026 09:30",
    "bKash",
  );
  assert.equal(r.status === "parsed" && r.trxId, "9BC7D8E6F5");
});

test("RateLimiter blocks after max and recovers after the window", () => {
  const l = new RateLimiter(2, 1000);
  l.hit("a", 0);
  assert.equal(l.isBlocked("a", 1), false);
  l.hit("a", 1);
  assert.equal(l.isBlocked("a", 2), true);
  assert.equal(l.isBlocked("b", 2), false);
  assert.equal(l.isBlocked("a", 1001), false);
});
