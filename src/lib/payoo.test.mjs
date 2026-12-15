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
  getOrderInfo,
  isValidOrderNo,
  mapPayooError,
  packData,
  parseIpnData,
  safeProviderReference,
  verifyIpn,
  parseIpList,
  resolvePayooIp,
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

test("checksum = SHA512(key + data), UPPERCASE hex like Payoo's sample", () => {
  assert.equal(checksum("abc", "k"), sha512("kabc").toUpperCase());
  assert.match(checksum("abc", "k"), /^[0-9A-F]{128}$/);
});

test("packData: JSON string wrapped as {shops:{shop:{...}}} (Postman 4.2.2 Json)", () => {
  const order = buildOrder(cfg, input);
  const data = packData(order);
  assert.equal(typeof data, "string");
  const parsed = JSON.parse(data);
  assert.deepEqual(Object.keys(parsed), ["shops"]);
  assert.deepEqual(Object.keys(parsed.shops), ["shop"]);
  assert.deepEqual(parsed.shops.shop, order);
  // Same keys as the official sample's shop object.
  for (const k of ["username", "shop_id", "shop_title", "shop_domain", "order_no", "order_cash_amount",
    "validity_time", "order_description", "shop_back_url", "notify_url", "customer", "JsonResponse"]) {
    assert.ok(k in parsed.shops.shop, `missing ${k}`);
  }
  assert.equal(parsed.shops.shop.order_cash_amount, "520000"); // string, like the sample
  assert.equal(parsed.shops.shop.JsonResponse, "TRUE");
  assert.equal(parsed.shops.shop.shop_id, "1234");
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
  assert.equal(o.order_cash_amount, "520000");
  assert.match(o.order_cash_amount, /^\d+$/); // integer digits only, no separators
  assert.equal(o.shop_domain, "https://amsio.org");
  assert.equal(o.shop_back_url, encodeURIComponent("https://amsio.org/register/result"));
  assert.equal(o.notify_url, encodeURIComponent("https://amsio.org/api/payment/payoo/ipn"));
  assert.equal(o.order_description, encodeURIComponent("AMSIO exam fee & more"));
  assert.equal(o.JsonResponse, "TRUE");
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

const SANDBOX_IP = "27.65.206.253";
const PROD_IP = "118.69.206.8";

test("verifyIpn: signs with the configured Payoo IP (sandbox 27.65.206.253), nothing else", () => {
  const data = { ShopId: "1234", OrderNo: input.orderNo, PaymentStatus: 1, OrderCash: 520000 };
  const body = buildIpnBody(cfg, data, SANDBOX_IP);
  assert.equal(Object.keys(body).sort().join(), "ResponseData,SecureHash");
  assert.ok(verifyIpn(cfg, body, SANDBOX_IP));
  assert.ok(verifyIpn(cfg, { ...body, SecureHash: body.SecureHash.toUpperCase() }, SANDBOX_IP)); // case-insensitive
  // Payoo's sample repeats the hash as `Signature`.
  assert.ok(verifyIpn(cfg, { ResponseData: body.ResponseData, Signature: body.SecureHash }, SANDBOX_IP));
  // Signed with the production IP does not verify against the sandbox IP, and vice versa.
  assert.ok(!verifyIpn(cfg, body, PROD_IP));
  const prodBody = buildIpnBody(cfg, data, PROD_IP);
  assert.ok(verifyIpn(cfg, prodBody, PROD_IP));
  assert.ok(!verifyIpn(cfg, prodBody, SANDBOX_IP));
  // Tampering, wrong key, missing pieces.
  assert.ok(!verifyIpn(cfg, { ...body, ResponseData: body.ResponseData.replace("520000", "1") }, SANDBOX_IP));
  assert.ok(!verifyIpn({ ...cfg, checksumKey: "other" }, body, SANDBOX_IP));
  assert.ok(!verifyIpn(cfg, { ResponseData: body.ResponseData }, SANDBOX_IP));
  assert.ok(!verifyIpn(cfg, {}, SANDBOX_IP));
  assert.ok(!verifyIpn(cfg, body, ""));
});

test("verifyIpn ignores a PayooIP field in the body (an attacker cannot choose the signing IP)", () => {
  const data = { OrderNo: input.orderNo, PaymentStatus: 1 };
  const forged = buildIpnBody(cfg, data, "6.6.6.6");
  assert.ok(!verifyIpn(cfg, { ...forged, PayooIP: "6.6.6.6" }, SANDBOX_IP));
  assert.ok(!verifyIpn(cfg, { ...forged, PayooIP: SANDBOX_IP }, SANDBOX_IP));
});

test("resolvePayooIp: only a connecting IP listed in PAYOO_IPN_IPS is accepted", () => {
  const list = parseIpList(SANDBOX_IP);
  assert.deepEqual(list, [SANDBOX_IP]);
  assert.equal(resolvePayooIp(list, SANDBOX_IP), SANDBOX_IP);
  assert.equal(resolvePayooIp(list, "::ffff:27.65.206.253"), SANDBOX_IP); // IPv6-mapped
  assert.equal(resolvePayooIp(list, " 27.65.206.253 "), SANDBOX_IP);
  assert.equal(resolvePayooIp(list, PROD_IP), null); // production IP not configured
  assert.equal(resolvePayooIp(list, "27.65.206.25"), null); // no prefix matching
  assert.equal(resolvePayooIp(list, "27.65.206.2533"), null);
  assert.equal(resolvePayooIp(list, ""), null);
  assert.equal(resolvePayooIp(list, "unknown"), null);
  // Fail closed on an empty / unset list.
  assert.deepEqual(parseIpList(undefined), []);
  assert.deepEqual(parseIpList(" , "), []);
  assert.equal(resolvePayooIp(parseIpList(""), SANDBOX_IP), null);
  // Several IPs (sandbox + production): each resolves to itself.
  const both = parseIpList(`${SANDBOX_IP}, ${PROD_IP}`);
  assert.equal(resolvePayooIp(both, PROD_IP), PROD_IP);
  assert.equal(resolvePayooIp(both, SANDBOX_IP), SANDBOX_IP);
  assert.equal(resolvePayooIp(both, "1.2.3.4"), null);
});

test("IPN end to end: source-IP gate then signature with the resolved IP", () => {
  const body = buildIpnBody(cfg, { OrderNo: input.orderNo, PaymentStatus: 1 }, SANDBOX_IP);
  const accept = (allowedEnv, src) => {
    const ip = resolvePayooIp(parseIpList(allowedEnv), src);
    return ip !== null && verifyIpn(cfg, body, ip);
  };
  assert.ok(accept(SANDBOX_IP, SANDBOX_IP));
  assert.ok(!accept(SANDBOX_IP, "1.2.3.4")); // valid signature, wrong source IP
  assert.ok(!accept(PROD_IP, SANDBOX_IP)); // sandbox IP not configured
  assert.ok(!accept("", SANDBOX_IP)); // nothing configured
  assert.ok(!accept(`${SANDBOX_IP},${PROD_IP}`, PROD_IP)); // signed for sandbox IP, arrives from prod IP
});

// Shape copied from Payoo's sample IPN (Postman "4.4.2 IPN"), with a fake shop and masked card.
const sampleIpn = {
  PaymentMethod: "2",
  PurchaseDate: "20261211101500",
  MerchantUsername: "merchant",
  ShopId: 1234,
  MasterShopId: 1234,
  OrderNo: "INTT202612110001_A1B2C3D4",
  OrderCash: 520000.0,
  BankName: "VISA",
  CardNumber: "445653******1096",
  CardIssuanceType: 1,
  PaymentStatus: 1,
  AuthorizationNo: "134710",
  PaymentSource: "VISA",
  VoucherTotalAmount: 0.0,
  PYTransId: "INTT202612110001_A1B2C3D4_1234",
  PaymentMethodName: "cc",
};

test("parseIpnData reads Payoo's sample IPN: brand from BankName, method from PaymentMethodName", () => {
  const d = parseIpnData(JSON.stringify(sampleIpn));
  assert.equal(d.shopId, "1234");
  assert.equal(d.merchantUsername, "merchant");
  assert.equal(d.orderNo, "INTT202612110001_A1B2C3D4");
  assert.equal(d.paymentStatus, 1);
  assert.equal(d.orderCash, 520000);
  assert.equal(d.payooTransId, "INTT202612110001_A1B2C3D4_1234");
  assert.equal(d.paymentMethod, "cc");
  assert.equal(d.cardType, "VISA"); // NOT CardIssuanceType (that is 0/1)
  assert.equal(d.purchaseDate, "20261211101500");
  // The masked card number is never exposed to callers.
  assert.ok(!JSON.stringify(d).includes("445653"));
});

test("parseIpnData: falls back to numeric PaymentMethod and PaymentSource; accepts MerchantUserName", () => {
  const { PaymentMethodName, BankName, MerchantUsername, ...rest } = sampleIpn;
  const d = parseIpnData(JSON.stringify({ ...rest, MerchantUserName: "merchant" }));
  assert.equal(d.paymentMethod, "2");
  assert.equal(d.cardType, "VISA");
  assert.equal(d.merchantUsername, "merchant");
});

test("full IPN round trip: signed like Payoo, verified, parsed", () => {
  const body = buildIpnBody(cfg, sampleIpn, SANDBOX_IP);
  assert.match(body.SecureHash, /^[0-9A-F]{128}$/);
  assert.ok(verifyIpn(cfg, body, SANDBOX_IP));
  assert.equal(parseIpnData(body.ResponseData).orderCash, 520000);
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

test("mapPayooError follows Payoo's errorcode table, friendly English, generic fallback", () => {
  assert.match(mapPayooError(407), /already been paid/i);
  assert.match(mapPayooError(410), /below the minimum/i);
  assert.match(mapPayooError(408), /above the allowed limit/i);
  assert.match(mapPayooError(400), /already used/i);
  assert.match(mapPayooError(401), /not available/i); // invalid checksum is our fault, not the customer's
  assert.match(mapPayooError("timeout"), /timed out/i);
  assert.match(mapPayooError("999"), /could not start the payment/i);
  assert.match(mapPayooError(undefined), /could not start the payment/i);
});

function fakeFetch(json, status = 200) {
  return async () => new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
}

test("createPaymentLink: success appends locale and verifies checksum", async () => {
  const order = buildOrder(cfg, input);
  const respOrder = { order_no: order.order_no, amount: "520000", payment_url: "https://pay.example/p?x=1" };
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
  assert.equal(typeof sent.body.data, "string"); // JSON string, not a nested object
  assert.ok("shops" in JSON.parse(sent.body.data));
  assert.equal(sent.body.checksum, checksum(sent.body.data, cfg.checksumKey));
  assert.match(sent.body.checksum, /^[0-9A-F]{128}$/);
  assert.equal(sent.body.payment_group, "cc");
  assert.equal(sent.body.method, "cc");
  assert.equal(sent.body.refer, "https://amsio.org");
});

test("createPaymentLink: bad response checksum and Payoo error code", async () => {
  const order = buildOrder(cfg, input);
  const respOrder = { order_no: order.order_no, payment_url: "https://pay.example/p" };
  await assert.rejects(
    createPaymentLink(cfg, order, fakeFetch({ result: "success", order: respOrder, checksum: "deadbeef" })),
    (e) => e.code === "bad_checksum",
  );
  await assert.rejects(
    createPaymentLink(cfg, order, fakeFetch({ result: "error", errorcode: 407 })),
    (e) => e.code === "payoo_407" && /already been paid/i.test(e.publicMessage),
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

test("getOrderInfo: sends OrderId/ShopId, uppercase SecureHash, API credentials; verifies the response", async () => {
  let sent;
  const responseData = JSON.stringify({ ResponseCode: 0, OrderStatus: 0, OrderCash: 520000 });
  const f = async (u, init) => {
    sent = { u, headers: init.headers, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ ResponseData: responseData, SecureHash: checksum(responseData, cfg.checksumKey) }), { status: 200 });
  };
  const info = await getOrderInfo(cfg, "ORD_1", { purchaseDate: "20261211" }, f);
  assert.equal(sent.u, "https://biz.example/GetOrderInfo");
  assert.deepEqual(JSON.parse(sent.body.RequestData), { OrderId: "ORD_1", ShopId: "1234", PurchaseDate: "20261211" });
  assert.equal(sent.body.SecureHash, checksum(sent.body.RequestData, cfg.checksumKey));
  assert.match(sent.body.SecureHash, /^[0-9A-F]{128}$/);
  assert.equal(sent.headers.APIUsername, "u");
  assert.equal(sent.headers.APIPassword, "p");
  assert.equal(sent.headers.APISignature, "s");
  assert.equal(info.OrderStatus, 0);
  // A response whose hash does not match is rejected.
  const bad = async () => new Response(JSON.stringify({ ResponseData: responseData, SecureHash: "DEAD" }), { status: 200 });
  assert.equal(await getOrderInfo(cfg, "ORD_1", {}, bad), null);
});
