// Run: npm test   (node --experimental-strip-types --test)
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  buildOrder,
  buildIpnBody,
  checksum,
  createPaymentLink,
  formatValidityTime,
  isValidOrderNo,
  mapPayooError,
  packData,
  parseIpnData,
  safeProviderReference,
  verifyIpn,
  verifyRedirect,
} from "./payoo.ts";

const sha512 = (s) => createHash("sha512").update(s, "utf8").digest("hex");

const cfg = {
  username: "merchant",
  shopId: "1234",
  shopTitle: "AMSIO",
  checksumKey: "test-key",
  siteUrl: "https://amsio.org",
  baseUrl: "https://sandbox.example/v2",
  bizApiUrl: "https://biz.example",
  apiUsername: "u",
  apiPassword: "p",
  apiSignature: "s",
  showUsd: false,
};

const input = {
  orderNo: "INTT202612110001_A1B2C3D4",
  amountVnd: 520000,
  description: "AMSIO exam fee & more",
  customer: { name: "Tan Mei Ling", email: "mei@example.sg", phone: "+65 9123 4567" },
  now: new Date("2026-12-11T10:00:00Z"),
};

test("checksum = SHA512(key + data)", () => {
  assert.equal(checksum("abc", "k"), sha512("kabc"));
});

test("order_no validation", () => {
  assert.ok(isValidOrderNo("INTT202612110001_A1B2C3D4"));
  assert.ok(isValidOrderNo("a".repeat(32)));
  assert.ok(!isValidOrderNo("a".repeat(33)));
  assert.ok(!isValidOrderNo("has space"));
  assert.ok(!isValidOrderNo("dash-ed"));
  assert.ok(!isValidOrderNo(""));
});

test("validity_time is now+30min in GMT+7, yyyyMMddHHmmss", () => {
  // 10:00Z + 30m = 10:30Z = 17:30 GMT+7
  const o = buildOrder(cfg, input);
  assert.equal(o.validity_time, "20261211173000");
  assert.equal(formatValidityTime(new Date("2026-12-31T20:00:00Z")), "20270101030000");
});

test("buildOrder: fields, encoding, integer amount", () => {
  const o = buildOrder(cfg, input);
  assert.equal(o.order_no, input.orderNo);
  assert.equal(o.order_cash_amount, 520000);
  assert.ok(Number.isInteger(o.order_cash_amount));
  assert.equal(o.shop_domain, "https://amsio.org");
  assert.equal(o.shop_back_url, encodeURIComponent("https://amsio.org/register/result"));
  assert.equal(o.notify_url, encodeURIComponent("https://amsio.org/api/payment/payoo/ipn"));
  assert.equal(o.order_description, encodeURIComponent("AMSIO exam fee & more"));
  assert.equal(o.jsonresponse, true);
  assert.equal(o.exchange, undefined);
});

test("buildOrder: exchange block only when showUsd", () => {
  const usd = { amount: 20, exchangeRate: 26000 };
  assert.equal(buildOrder(cfg, { ...input, usd }).exchange, undefined);
  const o = buildOrder({ ...cfg, showUsd: true }, { ...input, usd });
  assert.deepEqual(o.exchange, { currency: "USD", exchange_rate: 26000, amount: 20 });
});

test("buildOrder rejects bad order_no and non-integer amount", () => {
  assert.throws(() => buildOrder(cfg, { ...input, orderNo: "bad-ref" }));
  assert.throws(() => buildOrder(cfg, { ...input, amountVnd: 1000.5 }));
  assert.throws(() => buildOrder(cfg, { ...input, amountVnd: 0 }));
});

test("verifyIpn: valid, tampered data, wrong ip, wrong hash", () => {
  const data = { ShopId: "1234", OrderNo: input.orderNo, PaymentStatus: 1, OrderCash: 520000 };
  const body = buildIpnBody(cfg, data, "1.2.3.4");
  assert.ok(verifyIpn(cfg, body, "9.9.9.9")); // PayooIP from body
  assert.ok(verifyIpn(cfg, { ResponseData: body.ResponseData, SecureHash: body.SecureHash }, "1.2.3.4")); // from source ip
  assert.ok(verifyIpn(cfg, { ...body, SecureHash: body.SecureHash.toUpperCase() }, "1.2.3.4")); // case-insensitive
  assert.ok(!verifyIpn(cfg, { ...body, ResponseData: body.ResponseData.replace("520000", "1") }, "1.2.3.4"));
  assert.ok(!verifyIpn(cfg, { ResponseData: body.ResponseData, SecureHash: body.SecureHash }, "5.5.5.5"));
  assert.ok(!verifyIpn({ ...cfg, checksumKey: "other" }, body, "1.2.3.4"));
  assert.ok(!verifyIpn(cfg, { ResponseData: body.ResponseData }, "1.2.3.4"));
  assert.ok(!verifyIpn(cfg, {}, "1.2.3.4"));
});

test("parseIpnData normalises fields", () => {
  const d = parseIpnData(
    JSON.stringify({ ShopId: 1234, MerchantUsername: "merchant", OrderNo: "X_1", PaymentStatus: 1, OrderCash: "520000.0", PYTransId: "PY1" }),
  );
  assert.equal(d.shopId, "1234");
  assert.equal(d.orderNo, "X_1");
  assert.equal(d.paymentStatus, 1);
  assert.equal(d.orderCash, 520000);
  assert.equal(d.payooTransId, "PY1");
  assert.throws(() => parseIpnData("not json"));
});

test("verifyRedirect with and without token", () => {
  const withTok = sha512("test-key.ORD1.TOK.1");
  const noTok = sha512("test-key.ORD1.1");
  assert.ok(verifyRedirect(cfg, { order_no: "ORD1", token: "TOK", status: "1", checksum: withTok }));
  assert.ok(verifyRedirect(cfg, { order_no: "ORD1", status: "1", checksum: noTok }));
  assert.ok(!verifyRedirect(cfg, { order_no: "ORD1", token: "TOK", status: "0", checksum: withTok }));
  assert.ok(!verifyRedirect(cfg, { order_no: "ORD1", status: "1" }));
});

test("mapPayooError returns friendly English, generic fallback", () => {
  assert.match(mapPayooError(410), /expired/i);
  assert.match(mapPayooError("999"), /could not start the payment/i);
  assert.match(mapPayooError(undefined), /could not start the payment/i);
});

function fakeFetch(json, status = 200) {
  return async () => new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
}

test("createPaymentLink: success appends locale and verifies checksum", async () => {
  const order = buildOrder(cfg, input);
  const respOrder = { ...order, payment_url: "https://pay.example/p?x=1" };
  const resp = { result: "success", order: respOrder, checksum: checksum(JSON.stringify(respOrder), cfg.checksumKey) };
  const url = await createPaymentLink(cfg, order, fakeFetch(resp));
  assert.equal(url, "https://pay.example/p?x=1&locale=en_US");
});

test("createPaymentLink: request body carries data, checksum, cc group", async () => {
  const order = buildOrder(cfg, input);
  let sent;
  const f = async (u, init) => {
    sent = { u, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ result: "error", errorcode: 401 }), { status: 200 });
  };
  await assert.rejects(createPaymentLink(cfg, order, f));
  assert.equal(sent.u, "https://sandbox.example/v2/checkout");
  assert.equal(sent.body.data, packData(order));
  assert.equal(sent.body.checksum, checksum(sent.body.data, cfg.checksumKey));
  assert.equal(sent.body.payment_group, "cc");
  assert.equal(sent.body.method, "cc");
  assert.equal(sent.body.refer, "https://amsio.org");
});

test("createPaymentLink: bad response checksum and Payoo error code", async () => {
  const order = buildOrder(cfg, input);
  const respOrder = { ...order, payment_url: "https://pay.example/p" };
  await assert.rejects(
    createPaymentLink(cfg, order, fakeFetch({ result: "success", order: respOrder, checksum: "deadbeef" })),
    (e) => e.code === "bad_checksum",
  );
  await assert.rejects(
    createPaymentLink(cfg, order, fakeFetch({ result: "error", errorcode: 410 })),
    (e) => e.code === "payoo_410" && /expired/i.test(e.publicMessage),
  );
});

test("safeProviderReference breaks digit runs >= 12 (X.io would drop them)", () => {
  assert.equal(safeProviderReference("PAYOO-123456"), "PAYOO-123456");
  assert.equal(safeProviderReference("12345678901"), "12345678901");
  assert.equal(safeProviderReference("123456789012"), "12345678-9012");
  assert.equal(safeProviderReference("MOCK-AMSIO202612120001_AB"), "MOCK-AMSIO20261212-0001_AB");
  assert.ok(!/\d{12}/.test(safeProviderReference("9".repeat(40))));
  assert.equal(safeProviderReference("9".repeat(40)), safeProviderReference("9".repeat(40))); // deterministic
});
