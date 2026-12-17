import { test } from "node:test";
import assert from "node:assert/strict";
import { createWebsiteSchema, readSupportContacts, updateWebsiteSchema, type SupportContact } from "../src/lib/payments/validation";

const parse = (supportContacts: unknown) => createWebsiteSchema.safeParse({ name: "Shop", supportContacts });

test("support contacts are normalised, and parsing the result again changes nothing", () => {
  const input: SupportContact[] = [
    { type: "phone", value: "+880 1712-345678" },
    { type: "phone", value: "16247" },
    { type: "whatsapp", value: "https://wa.me/8801712345678" },
    { type: "telegram", value: "https://t.me/rfcpay" },
    { type: "email", value: " Help@Shop.COM " },
    { type: "messenger", value: "https://www.facebook.com/my.shop/" },
    { type: "messenger", value: "https://facebook.com/profile.php?id=100012345678" },
  ];
  const once = parse(input);
  assert.ok(once.success);
  assert.deepEqual(once.data.supportContacts.map((c) => c.value), [
    "01712345678", "16247", "01712345678", "rfcpay", "help@shop.com", "my.shop", "100012345678",
  ]);
  assert.deepEqual(parse(once.data.supportContacts).data?.supportContacts, once.data.supportContacts);
});

test("bad support contacts are rejected at their own row", () => {
  const bad: [string, string][] = [
    ["phone", ""], ["phone", "015"], ["phone", "0171234567"], ["phone", "abc"],
    ["whatsapp", "16247"], ["telegram", "@ab"], ["email", "help@shop"], ["messenger", "https://evil.com/x"], ["messenger", "evil.com/x"], ["fax", "123"],
  ];
  for (const [type, value] of bad) {
    const r = parse([{ type: "phone", value: "01712345678" }, { type, value }]);
    assert.equal(r.success, false, `${type} ${value}`);
    assert.equal(r.error?.issues[0].path[1], 1);
  }
  const repeated = parse([{ type: "phone", value: "01712345678" }, { type: "phone", value: "+8801712345678" }]);
  assert.deepEqual(repeated.error?.issues[0].path, ["supportContacts", 1, "value"]);
  assert.equal(parse(Array.from({ length: 9 }, (_, i) => ({ type: "phone", value: `0171234567${i}` }))).success, false);
});

test("contacts are optional, and an update without them leaves them alone", () => {
  assert.deepEqual(createWebsiteSchema.parse({ name: "Shop" }).supportContacts, []);
  assert.equal(updateWebsiteSchema.parse({ isActive: false }).supportContacts, undefined);
  assert.deepEqual(readSupportContacts(null), []);
  assert.deepEqual(readSupportContacts([{ type: "email", value: "a@b.co" }]), [{ type: "email", value: "a@b.co" }]);
});
