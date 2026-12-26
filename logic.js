// Pure rekenlogica. Alle bedragen in hele centen.
export const VAT = { "21": 21, "9": 9, "0": 0, vrij: 0, verlegd: 0 };
export const VATLABEL = { "21": "21%", "9": "9%", "0": "0%", vrij: "Vrijgesteld", verlegd: "Verlegd" };

export function parseEuro(s) {
  let t = String(s ?? "").replace(/[€\s]/g, "");
  if (!t) return null; // leeg is nooit automatisch nul
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}
export const euro = c => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format((c || 0) / 100);
const round = n => Math.sign(n) * Math.round(Math.abs(n)); // symmetrisch, ook voor credit

export function totals(lines, inclVat) {
  const g = new Map();
  for (const l of lines) g.set(l.vat, (g.get(l.vat) || 0) + round(l.qty * l.price));
  const groups = [...g].map(([vat, sum]) => {
    const r = VAT[vat] ?? 0;
    const net = inclVat ? round(sum * 100 / (100 + r)) : sum;
    const tax = inclVat ? sum - net : round(sum * r / 100);
    return { vat, net, tax };
  });
  const net = groups.reduce((a, x) => a + x.net, 0);
  const tax = groups.reduce((a, x) => a + x.tax, 0);
  return { groups, net, tax, total: net + tax, unknownVat: lines.some(l => !(l.vat in VAT)) };
}
export const paid = inv => (inv.payments || []).reduce((a, p) => a + p.amount, 0);
export const open = inv => totals(inv.lines, inv.inclVat).total - paid(inv);
export const extraPipe = (meters, included, perMeter) => Math.max(0, meters - included) * perMeter;
export function profitSplit({ saleNet, costs, pct, paidOut = 0 }) {
  const result = saleNet - costs.reduce((a, c) => a + c, 0);
  const tech = round(Math.max(0, result) * pct / 100);
  return { result, tech, own: result - tech, due: tech - paidOut };
}
// Indicatie: ca. 50 W/m3, met toeslagen. Geen garantie.
export function capacity({ m2, h = 2.6, insulation = "gemiddeld", sun = false, open = false }) {
  let w = m2 * h * ({ goed: 40, gemiddeld: 50, matig: 65 }[insulation] || 50);
  if (sun) w *= 1.15;
  if (open) w *= 1.2;
  const sizes = [2.0, 2.5, 3.5, 4.2, 5.0, 6.0, 7.1];
  const kw = w / 1000;
  const i = sizes.findIndex(s => s >= kw * 0.97);
  return i < 0 ? { kw, advise: null, alt: null } : { kw, advise: sizes[i], alt: sizes[i + 1] ?? null };
}
export const overlaps = (a, b) => a.date === b.date && mins(a.time) < mins(b.time) + b.dur && mins(b.time) < mins(a.time) + a.dur;
const mins = t => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
export function waNumber(tel) {
  let t = String(tel || "").replace(/[^\d+]/g, "");
  if (t.startsWith("+")) return t.slice(1);
  if (t.startsWith("00")) return t.slice(2);
  if (t.startsWith("0")) return "31" + t.slice(1);
  return t;
}
export const csvCell = v => {
  let s = String(v ?? "");
  if (/^[=+\-@]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
};
