import test from "node:test";
import assert from "node:assert/strict";
import * as L from "./logic.js";
const c = L.parseEuro, line = (price, vat = "21", qty = 1) => ({ price: c(price), vat, qty });
test("bedragen invoeren", () => {
  assert.equal(c("1.950"), 195000); assert.equal(c("€ 3.147,90"), 314790);
  assert.equal(c("239.95"), 23995); assert.equal(c(""), null); assert.equal(c("abc"), null);
});
test("21% en verlegd", () => {
  assert.equal(L.totals([line("1000")], false).total, 121000);
  assert.equal(L.totals([line("1000", "verlegd")], false).total, 100000);
});
test("inclusief btw terugrekenen, gesplitste factuur", () => {
  const t = L.totals([line("921,90")], true);
  assert.deepEqual([t.net, t.tax, t.total], [76190, 16000, 92190]);
});
test("gemengd en creditfactuur", () => {
  assert.equal(L.totals([line("100"), line("100", "9")], false).total, 23000);
  assert.equal(L.totals([line("0,03", "21", -1)], true).total, -3);
});
test("extra leiding", () => assert.equal(c("1950") + L.extraPipe(8, 5, c("39")), 206700));
test("eindafrekening: betaling wijzigt prijs niet", () => {
  const inv = { inclVat: true, lines: ["5643,30", "1086", "-150", "-300"].map(p => line(p)), payments: [{ amount: c("3033") }] };
  assert.equal(L.totals(inv.lines, true).total, c("6279,30"));
  assert.equal(L.open(inv), c("3246,30"));
});
test("combinatieofferte en multisplit", () => {
  assert.equal(L.totals(["6495", "3147,90", "1827,50"].map(p => line(p)), true).total, c("11470,40"));
  assert.equal(L.totals(["3203,60", "3387,90"].map(p => line(p)), true).total, c("6591,50"));
});
test("winstdeling 50/50", () => {
  const r = L.profitSplit({ saleNet: 200000, costs: [80000, 20000], pct: 50, paidOut: 20000 });
  assert.deepEqual(r, { result: 100000, tech: 50000, own: 50000, due: 30000 });
});
test("overlap, whatsapp, capaciteit, csv", () => {
  assert.ok(L.overlaps({ date: "a", time: "09:00", dur: 120 }, { date: "a", time: "10:30", dur: 60 }));
  assert.ok(!L.overlaps({ date: "a", time: "09:00", dur: 60 }, { date: "a", time: "10:00", dur: 60 }));
  assert.equal(L.waNumber("06 1234 5678"), "31612345678");
  assert.equal(L.capacity({ m2: 15 }).advise, 2.0);
  assert.equal(L.csvCell("=1+1"), `"'=1+1"`);
});
