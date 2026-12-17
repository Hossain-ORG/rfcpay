import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeAmount, normalizeBdNumber, normalizeReceiverNumber, parseSms } from "../src/lib/payments/parser";
import { SMS_SAMPLES } from "../src/lib/payments/samples";

const vars = { amount: "1500.50", from: "01712345678", trxId: "9BC7D8E6F5" };

test("normalizeBdNumber", () => {
  assert.equal(normalizeBdNumber("01712345678"), "01712345678");
  assert.equal(normalizeBdNumber("+8801712345678"), "01712345678");
  assert.equal(normalizeBdNumber("8801712345678"), "01712345678");
  assert.equal(normalizeBdNumber("017-1234-5678"), "01712345678");
  assert.equal(normalizeBdNumber("017123456789"), "01712345678"); // Rocket 12-digit A/C
  assert.equal(normalizeBdNumber("01212345678"), null); // invalid operator prefix
  assert.equal(normalizeBdNumber("12345"), null);
});

test("normalizeReceiverNumber accepts with or without +88", () => {
  assert.equal(normalizeReceiverNumber("01700000000", "bkash"), "01700000000");
  assert.equal(normalizeReceiverNumber("+8801700000000", "bkash"), "01700000000");
  assert.equal(normalizeReceiverNumber("8801700000000", "bkash"), "01700000000");
  assert.equal(normalizeReceiverNumber("+88 018-0000-0000", "nagad"), "01800000000");
  assert.equal(normalizeReceiverNumber("019000000001", "rocket"), "019000000001"); // 12-digit required
  assert.equal(normalizeReceiverNumber("+88019000000001", "rocket"), "019000000001");
  assert.equal(normalizeReceiverNumber("+8801900000000", "rocket"), null); // 11-digit rejected for rocket
  assert.equal(normalizeReceiverNumber("", "bkash"), "");
  assert.equal(normalizeReceiverNumber("017000000001", "bkash"), null); // 12-digit invalid for bkash
  assert.equal(normalizeReceiverNumber("+8801200000000", "nagad"), null); // invalid prefix
});

test("normalizeAmount", () => {
  assert.equal(normalizeAmount("1,500.5"), "1500.50");
  assert.equal(normalizeAmount("500"), "500.00");
  assert.equal(normalizeAmount("0"), null);
});

for (const s of SMS_SAMPLES) {
  test(`sample: ${s.label}`, () => {
    const r = parseSms(s.build(vars), s.senderId);
    if (s.expect === "matched/parsed") {
      assert.equal(r.status, "parsed", JSON.stringify(r));
      if (r.status !== "parsed") return;
      assert.equal(r.amount, "1500.50");
      assert.equal(r.fromNumber, "01712345678");
      assert.equal(r.trxId, "9BC7D8E6F5");
    } else {
      assert.equal(r.status, s.expect, JSON.stringify(r));
    }
  });
}

test("sender whitelist is case-sensitive / exact", () => {
  const msg = SMS_SAMPLES[0].build(vars);
  assert.equal(parseSms(msg, "bKash").status, "parsed");
  assert.equal(parseSms(msg, "BKASH").status, "parsed");
  assert.equal(parseSms(msg, " bKash ").status, "parsed"); // trimmed
  assert.equal(parseSms(msg, "Bkash").status, "rejected");
  assert.equal(parseSms(msg, "bkash").status, "rejected");
  assert.equal(parseSms(msg, "NAGAD").status, "unparsed"); // bKash text from Nagad sender
});

test("rocket via ROCKET sender and lowercase trx is uppercased", () => {
  const r = parseSms("Tk250.00 received from A/C:017123456781 Fee:Tk0.00, Your A/C Balance: Tk500.00 TxnId:abc12345 Date:17-DEC-26", "ROCKET");
  assert.equal(r.status, "parsed");
  if (r.status === "parsed") {
    assert.equal(r.trxId, "ABC12345");
    assert.equal(r.method, "rocket");
    assert.equal(r.amount, "250.00");
  }
});
