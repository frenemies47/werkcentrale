import * as L from "./logic.js";
const { euro, parseEuro } = L;
const $ = (s, r = document) => r.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => crypto.randomUUID();
const iso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (s, n) => { const d = new Date(s + "T12:00"); d.setDate(d.getDate() + n); return iso(d); };
const nl = s => s ? new Date(s + "T12:00").toLocaleDateString("nl-NL", { weekday: "short", day: "numeric", month: "short" }) : "";

/* ---------- opslag (IndexedDB, alleen op dit toestel) ---------- */
const TEMPLATES = {
  "Eerste reactie": "Hoi {naam}, bedankt voor je aanvraag!\nOm je goed te kunnen adviseren heb ik een paar korte vragen.\n1. Welke ruimtes wil je koelen of verwarmen en hoeveel m² is iedere ruimte ongeveer?\n2. Heb je een voorkeur voor een merk of budget?\n3. Kun je foto's sturen van de gewenste plekken voor de binnen- en buitenunit?\nGroetjes,\nDimo",
  "Offerte opvolgen": "Hoi {naam}, ik wilde even vragen of je al naar de prijsopgaaf hebt kunnen kijken. Mocht je vragen hebben of iets willen aanpassen, laat het gerust weten.\nGroetjes, Dimo",
  "Afspraakbevestiging": "Hoi {naam}, hierbij bevestig ik onze afspraak voor {datum} rond {tijd}.\nMocht er iets veranderen, laat het gerust weten.\nGroetjes, Dimo",
  "Ik ben onderweg": "Hoi {naam}, we zijn onderweg en verwachten rond {tijd} bij je te zijn. Tot zo!",
  "Betalingsherinnering": "Hoi {naam}, volgens mijn administratie staat er nog {bedrag} open. Zou je dit willen overmaken? Alvast bedankt!\nGroetjes, Dimo",
  "Reviewverzoek": "Hoi {naam}, ik hoop dat alles naar wens werkt. Mocht je even tijd hebben, dan zouden we een korte beoordeling erg waarderen. Alvast bedankt!",
  "Duits: eerste reactie": "Hallo {naam}, vielen Dank für deine Anfrage! Welche Räume möchtest du kühlen oder heizen, wie groß sind sie und kannst du mir ein paar Fotos schicken?\nViele Grüße, Dimo",
  "Engels: eerste reactie": "Hi {naam}, thanks for your request! Which rooms would you like to cool or heat, how large are they, and could you send a few photos?\nKind regards, Dimo"
};
const empty = () => ({ customers: [], appts: [], leads: [], quotes: [], invoices: [], expenses: [],
  prices: [], templates: { ...TEMPLATES },
  settings: { name: "", address: "", kvk: "", btw: "", iban: "", phone: "", email: "", follow: [2, 5, 14], included: 5 }, log: [], lastBackup: "" });
let db, S;
const idb = () => new Promise((ok, no) => { const r = indexedDB.open("werkcentrale", 1); r.onupgradeneeded = () => r.result.createObjectStore("s"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const load = () => new Promise((ok, no) => { const r = db.transaction("s").objectStore("s").get("state"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
function save(action) {
  if (action) S.log.push({ t: new Date().toISOString(), a: action });
  const tx = db.transaction("s", "readwrite"); tx.objectStore("s").put(S, "state");
  tx.onerror = tx.onabort = () => alert("Opslaan mislukt. Maak een back-up en controleer de opslagruimte.");
}

/* ---------- formulier in een paneel ---------- */
const sheet = $("#sheet");
function form(title, fields, onOk, extra = "") {
  sheet.innerHTML = `<form><h2>${esc(title)}</h2>${fields.map(([k, label, type = "text", val = "", opts]) => {
    let inp;
    if (type === "select") inp = `<select name="${k}">${opts.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${String(v) === String(val) ? "selected" : ""}>${esc(t)}</option>`; }).join("")}</select>`;
    else if (type === "area") inp = `<textarea name="${k}" rows="4">${esc(val)}</textarea>`;
    else if (type === "money") inp = `<input name="${k}" inputmode="decimal" value="${val === "" || val == null ? "" : esc((val / 100).toFixed(2).replace(".", ","))}">`;
    else if (type === "file") inp = `<input name="${k}" type="file" accept="image/*">`;
    else inp = `<input name="${k}" type="${type}" value="${esc(val)}">`;
    return `<label>${esc(label)}${inp}</label>`;
  }).join("")}${extra}<p class="err"></p><button class="primary">Opslaan</button><button type="button" data-close>Annuleren</button></form>`;
  sheet.showModal(); sheet.scrollTop = 0;
  const f = $("form", sheet);
  f.onsubmit = async e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    const btn = $(".primary", f); btn.disabled = true; // geen dubbel tikken
    const err = await onOk(d, f);
    if (err) { $(".err", f).textContent = err; btn.disabled = false; return; }
    if (f.isConnected) sheet.close(); render();
  };
}
const info = (title, html) => { sheet.innerHTML = `<div><h2>${esc(title)}</h2>${html}<button data-close>Sluiten</button></div>`; if (!sheet.open) sheet.showModal(); };
sheet.addEventListener("click", e => { if (e.target.closest("[data-close]")) { sheet.close(); render(); } });
const shrink = async file => {
  if (!file || !file.size) return "";
  const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement("canvas"); c.width = img.width * k; c.height = img.height * k;
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); return c.toDataURL("image/jpeg", 0.75);
};

/* ---------- hulp ---------- */
const cust = id => S.customers.find(c => c.id === id) || { name: "Onbekende klant" };
const custOpts = () => S.customers.slice().sort((a, b) => a.name.localeCompare(b.name)).map(c => [c.id, c.name]);
const tot = d => L.totals(d.lines, d.inclVat).total;
const b = (label, act, id = "", cls = "") => `<button class="${cls}" data-act="${act}" data-id="${esc(id)}">${esc(label)}</button>`;
const card = html => `<article class="card">${html}</article>`;
const none = t => `<p class="muted">${t}</p>`;
const addr = c => [c.street, c.zip, c.city].filter(Boolean).join(" ");
const links = c => `<div class="row">${c.phone ? `<a class="btn" href="tel:${esc(c.phone)}">Bellen</a><a class="btn" href="https://wa.me/${L.waNumber(c.phone)}" target="_blank" rel="noopener">WhatsApp</a>` : ""}${addr(c) ? `<a class="btn" href="https://maps.apple.com/?daddr=${encodeURIComponent(addr(c))}">Route</a>` : ""}</div>`;
const STATUS = ["Voorgesteld", "Bevestigd", "Onderweg", "Bezig", "Afgerond", "Probleem"];
const NEXT = { Voorgesteld: ["Bevestigen", "Bevestigd"], Bevestigd: ["Ik ga onderweg", "Onderweg"], Onderweg: ["Klus starten", "Bezig"], Bezig: ["Klus afronden", "Afgerond"] };
const clash = a => S.appts.some(o => o.id !== a.id && o.tech === a.tech && L.overlaps(a, o));
function apptCard(a) {
  const c = cust(a.cust), n = NEXT[a.status];
  return card(`<div class="split"><b>${esc(a.time)} · ${esc(c.name)}</b><span class="tag s-${esc(a.status)}">${esc(a.status)}</span></div>
  <p>${esc(a.work)}<br><span class="muted">${esc(nl(a.date))} · ${esc(addr(c))}${a.tech ? " · " + esc(a.tech) : ""}${a.price != null ? " · " + euro(a.price) : ""}</span></p>
  ${clash(a) ? `<p class="warn">Let op: overlapt met een andere afspraak</p>` : ""}
  ${n ? b(n[0], "advance", a.id, "primary") : b("Werkbon openen", "workorder", a.id, "primary")}
  ${links(c)}<div class="row">${b("Werkbon", "workorder", a.id)}${b("Wijzig", "appt", a.id)}</div>`);
}
const invState = i => !i.final ? "Concept" : tot(i) < 0 ? "Credit" : L.open(i) <= 0 ? "Betaald" : L.paid(i) ? "Deels betaald" : i.due && i.due < iso() ? "Te laat" : "Open";
const openInvoices = () => S.invoices.filter(i => i.final && !i.credited && L.open(i) > 0);
const followDue = l => {
  if (["Gewonnen", "Verloren", "Archief"].includes(l.status) || (l.count || 0) >= S.settings.follow.length) return false;
  return addDays(l.last, S.settings.follow[l.count || 0]) <= iso();
};

/* ---------- schermen ---------- */
let tab = "Vandaag", day = 0, agendaDay = iso(), sel = "", q = "", period = "maand", meer = "";
const V = {
  Vandaag() {
    const d = addDays(iso(), day), list = S.appts.filter(a => a.date === d).sort((a, z) => a.time.localeCompare(z.time));
    const tasks = [];
    S.leads.filter(l => l.status === "Nieuwe aanvraag").forEach(l => tasks.push(["Beantwoorden: " + l.name, "lead", l.id]));
    S.leads.filter(l => l.status !== "Nieuwe aanvraag" && followDue(l)).forEach(l => tasks.push(["Opvolgen: " + l.name, "lead", l.id]));
    S.quotes.filter(x => !x.signed && !x.invoiced).forEach(x => tasks.push([`Offerte open: ${cust(x.cust).name}`, "quote", x.id]));
    S.appts.filter(a => a.status === "Afgerond" && !S.invoices.some(i => i.appt === a.id)).forEach(a => tasks.push([`Factuur maken: ${cust(a.cust).name}`, "invFromAppt", a.id]));
    openInvoices().forEach(i => tasks.push([`${euro(L.open(i))} open: ${cust(i.cust).name}`, "invoice", i.id]));
    const stale = !S.lastBackup || addDays(S.lastBackup, 7) < iso();
    return `${!S.settings.name ? card(`<b>Welkom</b><p>Vul eerst je bedrijfsgegevens in.</p>${b("Bedrijfsgegevens", "settings", "", "primary")}`) : ""}
    ${stale && S.customers.length ? card(`<p class="warn">Maak een back-up. Je gegevens staan alleen op deze telefoon.</p>${b("Back-up maken", "backup")}`) : ""}
    <div class="row">${b("+ Klant", "cust")}${b("+ Aanvraag", "lead")}${b("+ Afspraak", "appt")}</div>
    <div class="row seg">${b("Vandaag", "day", "0", day ? "" : "on")}${b("Morgen", "day", "1", day ? "on" : "")}</div>
    ${list.map(apptCard).join("") || none("Geen afspraken.")}
    <h2>Te doen</h2>${tasks.map(t => b(t[0], t[1], t[2], "item")).join("") || none("Niets open.")}`;
  },
  Agenda() {
    const d = new Date(agendaDay + "T12:00"), mon = addDays(agendaDay, -((d.getDay() + 6) % 7));
    const list = S.appts.filter(a => a.date === agendaDay).sort((a, z) => a.time.localeCompare(z.time));
    return `<div class="row">${b("‹ Week", "week", "-7")}${b("Nu", "today")}${b("Week ›", "week", "7")}</div>
    <div class="days">${[0, 1, 2, 3, 4, 5, 6].map(n => { const x = addDays(mon, n), c = S.appts.filter(a => a.date === x).length; return `<button data-act="pick" data-id="${x}" class="${x === agendaDay ? "on" : ""}">${["ma", "di", "wo", "do", "vr", "za", "zo"][n]}<b>${+x.slice(8)}</b><small>${c || "–"}</small></button>`; }).join("")}</div>
    ${b("+ Afspraak", "appt", "", "primary")}${list.map(apptCard).join("") || none("Geen afspraken op " + nl(agendaDay) + ".")}`;
  },
  Klanten() {
    if (sel) {
      const c = cust(sel), mine = k => S[k].filter(x => x.cust === sel);
      return `${b("‹ Alle klanten", "back")}${card(`<h2>${esc(c.name)}</h2><p>${esc(c.company || "")}<br>${esc(addr(c))}<br>${esc(c.phone || "")} ${esc(c.email || "")}</p><p>${esc(c.notes || "")}</p>${links(c)}${b("Wijzig", "cust", c.id)}`)}
      <div class="row">${b("+ Afspraak", "appt")}${b("+ Offerte", "newQuote")}${b("+ Factuur", "newInv")}</div>${b("WhatsApp-bericht", "wa", c.id)}
      <h2>Afspraken</h2>${mine("appts").sort((a, z) => z.date.localeCompare(a.date)).map(apptCard).join("") || none("Geen")}
      <h2>Offertes</h2>${mine("quotes").map(x => b(`${x.title} · ${euro(tot(x))}${x.signed ? " · akkoord" : ""}`, "quote", x.id, "item")).join("") || none("Geen")}
      <h2>Facturen</h2>${mine("invoices").map(x => b(`${x.number || "Concept"} · ${euro(tot(x))} · ${invState(x)}`, "invoice", x.id, "item")).join("") || none("Geen")}`;
    }
    return `<input id="search" type="search" placeholder="Zoek naam, telefoon, postcode, factuurnr" value="${esc(q)}">${b("+ Klant", "cust", "", "primary")}<div id="res">${custList()}</div>`;
  },
  Geld() {
    const now = iso(), from = period === "maand" ? now.slice(0, 8) + "01" : period === "kwartaal" ? `${now.slice(0, 4)}-${String(Math.floor((+now.slice(5, 7) - 1) / 3) * 3 + 1).padStart(2, "0")}-01` : now.slice(0, 4) + "-01-01";
    const inv = S.invoices.filter(i => i.final && i.date >= from), exp = S.expenses.filter(e => e.date >= from);
    const sums = inv.map(i => L.totals(i.lines, i.inclVat)), net = sums.reduce((a, t) => a + t.net, 0), vat = sums.reduce((a, t) => a + t.tax, 0);
    const known = exp.filter(e => e.vatAmount != null), cost = exp.reduce((a, e) => a + e.amount - (e.vatAmount || 0), 0), input = known.reduce((a, e) => a + e.vatAmount, 0);
    const receipts = S.invoices.flatMap(i => i.payments || []).filter(p => p.date >= from).reduce((a, p) => a + p.amount, 0);
    const openSum = openInvoices().reduce((a, i) => a + L.open(i), 0), missing = exp.filter(e => !e.photo || e.vatAmount == null).length;
    const stat = (l, v) => `<div class="card stat"><span class="muted">${l}</span><b>${v}</b></div>`;
    return `<div class="row seg">${["maand", "kwartaal", "jaar"].map(p => b(p[0].toUpperCase() + p.slice(1), "period", p, p === period ? "on" : "")).join("")}</div>
    ${card(`<span class="muted">Omzet excl. btw</span><div class="big">${euro(net)}</div>`)}
    <div class="grid">${stat("Kosten", euro(cost))}${stat("Resultaat (voorlopig)", euro(net - cost))}${stat("Ontvangen", euro(receipts))}${stat("Openstaand", euro(openSum))}${stat("Btw verkoop", euro(vat))}${stat("Btw inkoop", euro(input))}</div>
    ${missing ? `<p class="warn">${missing} uitgave(n) zonder bon of btw-bedrag: cijfers onvolledig.</p>` : ""}
    <p class="muted">Indicatie, geen btw-aangifte. Alleen wat in de app staat telt mee.</p>
    <div class="row">${b("Bon / uitgave", "expense", "", "primary")}${b("Factuur maken", "newInv")}</div>${b("Export voor boekhouder (CSV)", "csv")}
    <h2>Facturen</h2>${S.invoices.slice().reverse().map(x => b(`${x.number || "Concept"} · ${cust(x.cust).name} · ${euro(tot(x))} · ${invState(x)}`, "invoice", x.id, "item")).join("") || none("Nog geen facturen.")}
    <h2>Uitgaven</h2>${S.expenses.slice().sort((a, z) => z.date.localeCompare(a.date)).map(e => b(`${nl(e.date)} · ${e.supplier} · ${euro(e.amount)}${e.photo ? "" : " · bon ontbreekt"}`, "expense", e.id, "item")).join("") || none("Nog geen uitgaven.")}`;
  },
  Meer() {
    const back = b("‹ Meer", "meer", "");
    if (meer === "leads") return back + b("+ Aanvraag", "lead", "", "primary") + (S.leads.slice().reverse().map(l => b(`${l.name} · ${l.status}${followDue(l) ? " · opvolgen" : ""}`, "lead", l.id, "item")).join("") || none("Geen aanvragen."));
    if (meer === "offertes") return back + b("+ Offerte", "newQuote", "", "primary") + (S.quotes.slice().reverse().map(x => b(`${cust(x.cust).name} · ${x.title} · ${euro(tot(x))}${x.signed ? " · akkoord" : ""}`, "quote", x.id, "item")).join("") || none("Geen offertes."));
    if (meer === "prijzen") return back + `<p class="muted">Controleer prijzen en btw-basis voor gebruik. Voorbeeldprijzen komen uit je instellingenbestand.</p>` + b("+ Product", "price", "", "primary") + S.prices.map(p => b(`${p.name} · ${euro(p.price)}`, "price", p.id, "item")).join("");
    if (meer === "teksten") return back + Object.keys(S.templates).map(k => b(k, "tpl", k, "item")).join("");
    return [["Aanvragen", "meer", "leads"], ["Offertes", "meer", "offertes"], ["Prijslijst", "meer", "prijzen"], ["WhatsApp-teksten", "meer", "teksten"], ["Airco-calculator", "calc"], ["Winstdeling monteur", "split"], ["Bedrijfsgegevens", "settings"], ["Back-up maken", "backup"], ["Back-up of instellingen inlezen", "restore"]].map(x => b(x[0], x[1], x[2] || "", "item")).join("");
  }
};
function custList() {
  const s = q.toLowerCase();
  return S.customers.filter(c => [c.name, c.company, c.phone, c.zip, c.street, c.city, ...S.invoices.filter(i => i.cust === c.id).map(i => i.number)].join(" ").toLowerCase().includes(s))
    .sort((a, z) => a.name.localeCompare(z.name)).map(c => b(`${c.name} · ${c.city || ""}`, "open", c.id, "item")).join("") || none("Geen klanten gevonden.");
}
function render() {
  $("#view").innerHTML = V[tab]();
  $("#date").textContent = nl(iso()) + (navigator.onLine ? "" : " · offline");
  document.querySelectorAll("nav button").forEach(x => x.classList.toggle("on", x.textContent === tab));
  const s = $("#search"); if (s) s.oninput = () => { q = s.value; $("#res").innerHTML = custList(); };
}

/* ---------- offertes en facturen ---------- */
function newDoc(kind, preset = {}) {
  if (!S.customers.length) return A.cust();
  form(kind === "quotes" ? "Nieuwe offerte" : "Nieuwe factuur (concept)", [
    ["cust", "Klant", "select", preset.cust || sel || S.customers[0].id, custOpts()],
    ["title", "Omschrijving", "text", preset.title || "Airco installatie"],
    ["inclVat", "Prijzen zijn", "select", "1", [["1", "inclusief btw"], ["0", "exclusief btw"]]]
  ], d => {
    const doc = { id: uid(), cust: d.cust, title: d.title, inclVat: d.inclVat === "1", lines: preset.lines || [], date: iso(), payments: [], appt: preset.appt };
    S[kind].push(doc); save("aangemaakt: " + kind);
    setTimeout(() => (kind === "quotes" ? A.quote : A.invoice)(doc.id)); 
  });
}
const lineRows = (d, editable) => d.lines.map((l, i) => `<div class="split line"><span>${esc(l.qty)}× ${esc(l.desc)} <small>${L.VATLABEL[l.vat]}</small></span><span>${euro(Math.round(l.qty * l.price))}${editable ? ` <button data-doc="del" data-i="${i}" aria-label="Verwijder regel">✕</button>` : ""}</span></div>`).join("") || none("Nog geen regels.");
function docSheet(kind, id) {
  const d = S[kind].find(x => x.id === id); if (!d) return;
  const q_ = kind === "quotes", locked = q_ ? !!d.signed : !!d.final, t = L.totals(d.lines, d.inclVat);
  info(q_ ? "Offerte" : d.number ? "Factuur " + d.number : "Conceptfactuur", `<p>${esc(cust(d.cust).name)} · ${esc(d.title)}<br><span class="muted">Prijzen ${d.inclVat ? "incl." : "excl."} btw${q_ ? "" : " · " + invState(d)}</span></p>
  ${lineRows(d, !locked)}<hr><div class="split"><span>Excl. btw</span><span>${euro(t.net)}</span></div><div class="split"><span>Btw</span><span>${euro(t.tax)}</span></div><div class="split"><b>Totaal</b><b>${euro(t.total)}</b></div>
  ${!q_ && d.final ? `<div class="split"><span>Betaald</span><span>${euro(L.paid(d))}</span></div><div class="split"><b>Openstaand</b><b>${d.credited ? "gecrediteerd" : euro(L.open(d))}</b></div>` : ""}
  ${locked ? "" : `<button data-doc="line">+ Regel / meerwerk / korting</button><button data-doc="pipe">+ Extra leiding</button>`}
  <button class="primary" data-doc="print">PDF / afdrukken</button>
  ${q_ ? (d.signed ? `<p>Akkoord: ${esc(d.signed.name)}, ${new Date(d.signed.at).toLocaleString("nl-NL")}</p>` : `<button data-doc="sign">Klant laten tekenen</button>`) + (d.invoiced ? "" : `<button data-doc="toInv">Maak factuur</button>`) : d.final ? (d.credited || t.total < 0 ? "" : `${L.open(d) > 0 ? `<button data-doc="pay">Betaling registreren</button>` : ""}<button data-doc="credit">Creditfactuur</button>`) : `<button data-doc="final">Definitief maken</button>`}`);
  sheet.onclick = e => {
    const x = e.target.closest("[data-doc]"); if (!x) return;
    const act = x.dataset.doc, again = () => setTimeout(() => docSheet(kind, id));
    if (act === "del") { d.lines.splice(+x.dataset.i, 1); save("regel verwijderd"); docSheet(kind, id); }
    if (act === "line") form("Regel toevoegen", [
      ["pick", "Uit prijslijst (optioneel)", "select", "", [["", "– zelf invullen –"], ...S.prices.map(p => [p.id, `${p.name} ${euro(p.price)}`])]],
      ["desc", "Omschrijving"], ["qty", "Aantal", "text", "1"], ["price", "Prijs per stuk (korting = min)", "text"],
      ["vat", "Btw", "select", "", [["", "Kies btw"], ...Object.entries(L.VATLABEL)]]
    ], v => {
      const p = S.prices.find(z => z.id === v.pick), price = v.price.trim() ? parseEuro(v.price) : p?.price, qty = Number(v.qty.replace(",", "."));
      const desc = v.desc.trim() || p?.name;
      if (!desc || price == null || !(qty > 0) || !v.vat) return "Vul omschrijving, aantal, prijs en btw in.";
      d.lines.push({ desc, qty, price, vat: v.vat }); save("regel toegevoegd"); again();
    });
    if (act === "pipe") form("Extra leidingwerk", [["m", "Werkelijke meters", "number", ""], ["inc", "Inbegrepen meters", "number", S.settings.included], ["per", "Prijs per extra meter", "money", 3900], ["vat", "Btw", "select", "", [["", "Kies btw"], ...Object.entries(L.VATLABEL)]]], v => {
      const extra = +v.m - +v.inc, per = parseEuro(v.per);
      if (!(extra > 0) || per == null || !v.vat) return "Geen meerwerk, of prijs/btw ontbreekt.";
      d.lines.push({ desc: "Extra leidingwerk (meter)", qty: extra, price: per, vat: v.vat }); save("meerwerk leiding"); again();
    });
    if (act === "print") printDoc(kind, d);
    if (act === "sign") { if (!d.lines.length) return alert("Voeg eerst regels toe."); signForm("Akkoord op " + euro(t.total), (name, img) => { d.signed = { name, img, at: new Date().toISOString(), total: t.total }; save("offerte getekend"); again(); }); }
    if (act === "toInv") { d.invoiced = true; const inv = { id: uid(), cust: d.cust, title: d.title, inclVat: d.inclVat, lines: structuredClone(d.lines), date: iso(), payments: [] }; S.invoices.push(inv); save("factuur uit offerte"); setTimeout(() => docSheet("invoices", inv.id)); sheet.close(); }
    if (act === "final") {
      if (!d.lines.length) return alert("Voeg eerst regels toe.");
      const last = S.invoices.filter(i => i.number).at(-1)?.number;
      form("Definitief maken", [["number", `Factuurnummer${last ? " (vorige: " + last + ")" : ""}`], ["date", "Factuurdatum", "date", iso()], ["delivery", "Leverdatum", "date", ""], ["due", "Vervaldatum", "date", iso()]], v => {
        const n = v.number.trim();
        if (!n || !v.date) return "Nummer en datum zijn verplicht.";
        if (S.invoices.some(i => i.number === n)) return "Dit nummer bestaat al.";
        const s = S.settings; if (!s.name || !s.address || !s.kvk || !s.btw) return "Vul eerst naam, adres, KvK en btw-id in bij Bedrijfsgegevens.";
        Object.assign(d, { number: n, date: v.date, delivery: v.delivery, due: v.due, final: true, snapshot: { customer: { ...cust(d.cust) }, company: { ...s } } });
        save("factuur definitief " + n); again();
      }, `<p class="muted">Daarna niet meer te wijzigen, alleen te crediteren.</p>`);
    }
    if (act === "pay") form("Betaling registreren", [["amount", "Ontvangen bedrag", "money", L.open(d)], ["method", "Wijze", "select", "Bank", ["Bank", "Contant"]], ["date", "Datum", "date", iso()]], v => {
      const a = parseEuro(v.amount);
      if (!(a > 0) || a > L.open(d)) return "Bedrag moet tussen 0 en het openstaande bedrag liggen.";
      d.payments.push({ id: uid(), amount: a, method: v.method, date: v.date }); save(`betaling ${d.number} ${euro(a)}`); again();
    });
    if (act === "credit") form("Creditfactuur", [["number", "Nummer creditfactuur"]], v => {
      const n = v.number.trim(); if (!n || S.invoices.some(i => i.number === n)) return "Vul een nieuw, uniek nummer in.";
      d.credited = n; S.invoices.push({ ...structuredClone(d), id: uid(), number: n, date: iso(), credited: "", creditOf: d.number, payments: [], lines: d.lines.map(l => ({ ...l, qty: -l.qty })) });
      save("creditfactuur " + n); again();
    });
  };
}
function printDoc(kind, d) {
  const s = d.snapshot?.company || S.settings, c = d.snapshot?.customer || cust(d.cust), t = L.totals(d.lines, d.inclVat);
  const title = kind === "quotes" ? "Prijsopgaaf" : d.creditOf ? "Creditfactuur" : d.final ? "Factuur" : "CONCEPT – geen factuur";
  const date = x => x ? new Date(x + "T12:00").toLocaleDateString("nl-NL") : "";
  $("#print").innerHTML = `<h1>${esc(s.name)}</h1><p>${[s.address, s.phone, s.email, s.kvk && "KvK " + s.kvk, s.btw && "Btw-id " + s.btw].filter(Boolean).map(esc).join("<br>")}</p>
  <h2>${title} ${esc(d.number || "")}</h2><p>${[c.company, c.name, c.street, [c.zip, c.city].filter(Boolean).join(" "), c.vatId && "Btw " + c.vatId].filter(Boolean).map(esc).join("<br>")}</p>
  <p>Datum: ${date(d.date)}${d.delivery ? "<br>Leverdatum: " + date(d.delivery) : ""}${d.final && d.due ? "<br>Vervaldatum: " + date(d.due) : ""}${d.creditOf ? "<br>Credit op factuur " + esc(d.creditOf) : ""}</p><p><b>${esc(d.title)}</b></p>
  <table>${d.lines.map(l => `<tr><td>${esc(l.qty)}× ${esc(l.desc)}</td><td>${L.VATLABEL[l.vat]}</td><td>${euro(Math.round(l.qty * l.price))}</td></tr>`).join("")}</table>
  <p class="right">Excl. btw ${euro(t.net)}<br>${t.groups.map(g => `Btw ${L.VATLABEL[g.vat]} over ${euro(g.net)}: ${euro(g.tax)}`).join("<br>")}<br><b>Totaal ${euro(t.total)}</b></p>
  ${t.groups.some(g => g.vat === "verlegd") ? "<p>Btw verlegd.</p>" : ""}${d.final && !d.creditOf && s.iban ? `<p>Betalen op ${esc(s.iban)} t.n.v. ${esc(s.name)}, o.v.v. ${esc(d.number)}.</p>` : ""}
  ${kind === "quotes" ? (d.signed ? `<p>Akkoord: ${esc(d.signed.name)} · ${new Date(d.signed.at).toLocaleString("nl-NL")}<br><img src="${d.signed.img}"></p>` : "<p>Naam opdrachtgever:<br><br>Handtekening:<br><br>Datum:</p>") : ""}`;
  sheet.close(); window.print();
}
function signForm(title, done) {
  form(title, [["name", "Naam opdrachtgever"]], (v, f) => {
    const c = $("canvas", f); if (!v.name.trim() || !c.dataset.drawn) return "Naam en handtekening zijn nodig.";
    done(v.name.trim(), c.toDataURL());
  }, `<label>Handtekening<canvas width="600" height="240"></canvas></label>`);
  const c = $("canvas", sheet), x = c.getContext("2d"); x.lineWidth = 4; x.lineCap = "round";
  const pos = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
  c.onpointerdown = e => { c.setPointerCapture(e.pointerId); x.beginPath(); x.moveTo(...pos(e)); };
  c.onpointermove = e => { if (c.hasPointerCapture(e.pointerId)) { x.lineTo(...pos(e)); x.stroke(); c.dataset.drawn = 1; } };
}
function download(name, text, type) {
  const file = new File([text], name, { type });
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).then(() => true, () => false);
  const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = name; a.click(); return Promise.resolve(true);
}

/* ---------- acties ---------- */
const A = {
  day: v => { day = +v; }, week: v => { agendaDay = addDays(agendaDay, +v); }, today: () => { agendaDay = iso(); }, pick: v => { agendaDay = v; },
  open: v => { sel = v; scrollTo(0, 0); }, back: () => { sel = ""; }, period: v => { period = v; }, meer: v => { meer = v; },
  cust(id) {
    const c = S.customers.find(x => x.id === id) || {};
    form(c.id ? "Klant wijzigen" : "Nieuwe klant", [["name", "Naam", "text", c.name], ["company", "Bedrijfsnaam", "text", c.company], ["phone", "Telefoon", "tel", c.phone], ["email", "E-mail", "email", c.email], ["street", "Straat en huisnummer", "text", c.street], ["zip", "Postcode", "text", c.zip], ["city", "Plaats", "text", c.city], ["vatId", "Btw-nummer (zakelijk)", "text", c.vatId], ["notes", "Notities", "area", c.notes]], d => {
      if (!d.name.trim()) return "Naam is verplicht.";
      if (c.id) Object.assign(c, d); else S.customers.push({ id: uid(), ...d });
      save("klant opgeslagen");
    });
  },
  appt(id) {
    if (!S.customers.length) return A.cust();
    const a = S.appts.find(x => x.id === id) || {};
    form(a.id ? "Afspraak wijzigen" : "Nieuwe afspraak", [["cust", "Klant", "select", a.cust || sel, custOpts()], ["date", "Datum", "date", a.date || (tab === "Agenda" ? agendaDay : iso())], ["time", "Tijd", "time", a.time || "09:00"], ["hours", "Duur (uren)", "text", a.dur ? a.dur / 60 : 4], ["work", "Werkzaamheden", "text", a.work || "Airco installatie"], ["tech", "Monteur", "text", a.tech], ["price", "Afgesproken bedrag", "money", a.price], ["status", "Status", "select", a.status || "Voorgesteld", STATUS]], d => {
      const dur = Math.round(Number(String(d.hours).replace(",", ".")) * 60);
      if (!d.date || !d.time || !(dur > 0)) return "Datum, tijd en duur zijn nodig.";
      const v = { cust: d.cust, date: d.date, time: d.time, dur, work: d.work, tech: d.tech.trim(), price: parseEuro(d.price), status: d.status };
      if (a.id) Object.assign(a, v); else S.appts.push({ id: uid(), ...v });
      save("afspraak opgeslagen");
    });
  },
  advance(id) { const a = S.appts.find(x => x.id === id); a.status = NEXT[a.status][1]; save("status " + a.status); },
  workorder(id) {
    const a = S.appts.find(x => x.id === id), w = a.wo || {}, photos = w.photos || [];
    form("Werkbon " + cust(a.cust).name, [["done", "Uitgevoerd werk", "area", w.done || a.work], ["material", "Materialen en extra's", "area", w.material], ["pipe", "Leidinglengte (m)", "text", w.pipe], ["serial", "Merk, model, serienummers", "area", w.serial], ["refrigerant", "Koudemiddel en bijgevuld (gram)", "text", w.refrigerant], ["open", "Nog open", "text", w.open], ["photo", "Foto toevoegen", "file"]], async d => {
      const p = await shrink(d.photo); delete d.photo;
      a.wo = { ...w, ...d, photos: p ? [...photos, p] : photos }; save("werkbon opgeslagen");
    }, `<div class="thumbs">${photos.map(p => `<img src="${p}" alt="foto">`).join("")}</div>${w.signed ? `<p>Getekend door ${esc(w.signed.name)}</p>` : `<button type="button" id="wosign">Opslaan en klant laten tekenen</button>`}<button type="button" id="woinv">Factuur maken</button>`);
    const f = $("form", sheet), keep = () => { const d = Object.fromEntries(new FormData(f)); delete d.photo; a.wo = { ...w, ...d, photos }; save("werkbon opgeslagen"); };
    $("#wosign", f)?.addEventListener("click", () => { keep(); signForm("Oplevering akkoord", (name, img) => { a.wo.signed = { name, img, at: new Date().toISOString() }; save("werkbon getekend"); }); });
    $("#woinv", f).onclick = () => { keep(); sheet.close(); A.invFromAppt(id); };
  },
  invFromAppt(id) {
    const a = S.appts.find(x => x.id === id), ex = S.invoices.find(i => i.appt === id);
    if (ex) return A.invoice(ex.id);
    newDoc("invoices", { cust: a.cust, title: a.work, appt: id });
  },
  newQuote: () => newDoc("quotes"), newInv: () => newDoc("invoices"),
  quote: id => docSheet("quotes", id), invoice: id => docSheet("invoices", id),
  lead(id) {
    const l = S.leads.find(x => x.id === id) || {};
    form("Aanvraag", [["name", "Naam", "text", l.name], ["phone", "Telefoon", "tel", l.phone], ["source", "Herkomst", "select", l.source || "WhatsApp", ["WhatsApp", "Facebook", "Instagram", "Meta-advertentie", "Trustoo", "Telefoon", "Bestaande klant", "Aanbeveling"]], ["wish", "Gewenst werk", "area", l.wish], ["city", "Plaats", "text", l.city], ["status", "Status", "select", l.status || "Nieuwe aanvraag", ["Nieuwe aanvraag", "Bericht gestuurd", "Wachten op foto's", "Schouw nodig", "Offerte verstuurd", "Akkoord", "Gewonnen", "Verloren", "Archief"]], ["contacted", "Vandaag contact gehad?", "select", "nee", ["nee", "ja"]]], d => {
      if (!d.name.trim()) return "Naam is verplicht.";
      const yes = d.contacted === "ja"; delete d.contacted;
      let x = l.id ? l : { id: uid(), created: iso(), last: iso(), count: 0 };
      if (yes) { x.count = x.last && l.id ? (x.count || 0) + 1 : 0; x.last = iso(); }
      Object.assign(x, d); if (!l.id) S.leads.push(x); save("aanvraag opgeslagen");
    }, l.id ? `${l.phone ? `<a class="btn" href="https://wa.me/${L.waNumber(l.phone)}?text=${encodeURIComponent(S.templates["Eerste reactie"].replace("{naam}", l.name))}" target="_blank" rel="noopener">WhatsApp eerste reactie</a>` : ""}<button type="button" id="tocust">Maak klant</button>` : "");
    const t = $("#tocust"); if (t) t.onclick = () => { if (!l.customer) { l.customer = uid(); S.customers.push({ id: l.customer, name: l.name, phone: l.phone, city: l.city, notes: l.wish }); save("klant uit aanvraag"); } sheet.close(); tab = "Klanten"; sel = l.customer; render(); };
  },
  price(id) {
    const p = S.prices.find(x => x.id === id) || {};
    form("Product", [["name", "Naam", "text", p.name], ["price", "Verkoopprijs", "money", p.price], ["cost", "Inkoopprijs", "money", p.cost]], d => {
      const price = parseEuro(d.price); if (!d.name.trim() || price == null) return "Naam en verkoopprijs zijn nodig.";
      if (p.id && p.price !== price) (p.history ||= []).push({ date: iso(), price: p.price });
      const v = { name: d.name, price, cost: parseEuro(d.cost) };
      if (p.id) Object.assign(p, v); else S.prices.push({ id: uid(), ...v }); save("prijs opgeslagen");
    });
  },
  tpl(k) { form(k, [["t", "Tekst ({naam} {datum} {tijd} {bedrag})", "area", S.templates[k]]], d => { S.templates[k] = d.t; save("tekst aangepast"); }); },
  wa(id) {
    const c = cust(id), a = S.appts.filter(x => x.cust === id && x.date >= iso()).sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time))[0];
    const amount = openInvoices().filter(i => i.cust === id).reduce((s, i) => s + L.open(i), 0);
    const fill = k => S.templates[k].replaceAll("{naam}", c.name.split(" ")[0]).replaceAll("{datum}", a ? nl(a.date) : "[datum]").replaceAll("{tijd}", a ? a.time : "[tijd]").replaceAll("{bedrag}", amount ? euro(amount) : "[bedrag]");
    const keys = Object.keys(S.templates);
    info("WhatsApp-bericht", `<select id="k">${keys.map(k => `<option>${esc(k)}</option>`).join("")}</select><textarea id="m" rows="10">${esc(fill(keys[0]))}</textarea><button class="primary" id="send">Open in WhatsApp</button>`);
    $("#k").onchange = e => { $("#m").value = fill(e.target.value); };
    $("#send").onclick = () => window.open(`https://wa.me/${c.phone ? L.waNumber(c.phone) : ""}?text=${encodeURIComponent($("#m").value)}`, "_blank");
  },
  expense(id) {
    const e = S.expenses.find(x => x.id === id) || {};
    form("Uitgave", [["photo", "Foto van de bon", "file"], ["supplier", "Leverancier", "text", e.supplier], ["date", "Datum", "date", e.date || iso()], ["amount", "Bedrag incl. btw", "money", e.amount], ["vatAmount", "Btw-bedrag op de bon (leeg = onbekend)", "money", e.vatAmount], ["category", "Categorie", "select", e.category || "Installatiemateriaal", ["Airco-apparatuur", "Installatiemateriaal", "Elektromateriaal", "Gereedschap", "Brandstof", "Auto", "Parkeren", "Onderaannemers", "Advertenties", "Telefoon", "Software", "Verzekeringen", "Overig"]], ["method", "Betaald met", "select", e.method || "Bank", ["Bank", "Contant", "Privé voorgeschoten", "Nog niet betaald"]]], async d => {
      const amount = parseEuro(d.amount); if (!d.supplier.trim() || amount == null) return "Leverancier en bedrag zijn nodig.";
      const photo = (await shrink(d.photo)) || e.photo || "";
      const v = { ...d, amount, vatAmount: parseEuro(d.vatAmount), photo };
      if (e.id) Object.assign(e, v); else S.expenses.push({ id: uid(), ...v }); save("uitgave opgeslagen");
    }, e.photo ? `<div class="thumbs"><img src="${e.photo}" alt="bon"></div>` : "");
  },
  calc() {
    form("Airco-calculator", [["m2", "Oppervlakte (m²)", "number"], ["h", "Hoogte (m)", "text", "2,6"], ["insulation", "Isolatie", "select", "gemiddeld", ["goed", "gemiddeld", "matig"]], ["sun", "Veel zon/glas", "select", "nee", ["nee", "ja"]], ["open", "Open keuken/trapgat", "select", "nee", ["nee", "ja"]]], d => {
      const r = L.capacity({ m2: +d.m2, h: Number(d.h.replace(",", ".")), insulation: d.insulation, sun: d.sun === "ja", open: d.open === "ja" });
      if (!(r.kw > 0)) return "Vul oppervlakte en hoogte in.";
      return `Indicatie ${r.kw.toFixed(1)} kW: ${r.advise ? "advies " + r.advise + " kW" + (r.alt ? ", alternatief " + r.alt + " kW" : "") : "meerdere units nodig"}. Altijd technisch controleren.`;
    });
    $(".primary", sheet).textContent = "Bereken";
  },
  split() {
    form("Winstdeling", [["sale", "Verkoop excl. btw", "money"], ["gear", "Apparatuur excl. btw", "money"], ["mat", "Materiaal", "money"], ["other", "Reis en overige", "money"], ["pct", "Aandeel monteur %", "number", 50], ["paid", "Al uitbetaald", "money", 0]], d => {
      const v = ["sale", "gear", "mat", "other", "paid"].map(k => parseEuro(d[k]));
      if (v.some(x => x == null)) return "Vul alle bedragen in (0 als er niets is).";
      const r = L.profitSplit({ saleNet: v[0], costs: v.slice(1, 4), pct: +d.pct, paidOut: v[4] });
      return `Resultaat ${euro(r.result)}. Monteur ${euro(r.tech)}, jij ${euro(r.own)}. Nog te betalen: ${euro(r.due)}.`;
    });
    $(".primary", sheet).textContent = "Bereken";
  },
  settings() {
    const s = S.settings;
    form("Bedrijfsgegevens", [["name", "Bedrijfsnaam", "text", s.name], ["address", "Adres (straat, postcode, plaats)", "text", s.address], ["kvk", "KvK-nummer", "text", s.kvk], ["btw", "Btw-id", "text", s.btw], ["iban", "IBAN op factuur", "text", s.iban], ["phone", "Telefoon", "tel", s.phone], ["email", "E-mail", "email", s.email]], d => { Object.assign(s, d); save("instellingen"); });
  },
  async backup() {
    if (await download(`werkcentrale-backup-${iso()}.json`, JSON.stringify(S), "application/json")) { S.lastBackup = iso(); save("back-up"); render(); }
  },
  restore() {
    const i = document.createElement("input"); i.type = "file"; i.accept = ".json,application/json";
    i.onchange = async () => {
      try {
        const d = JSON.parse(await i.files[0].text());
        if (d.onlySettings) { Object.assign(S.settings, d.onlySettings); if (!S.prices.length) S.prices = d.prices || []; save("instellingen ingelezen"); }
        else {
          if (!Array.isArray(d.customers) || !Array.isArray(d.invoices)) throw 0;
          if (!confirm("Alle huidige gegevens worden vervangen door deze back-up. Doorgaan?")) return;
          S = { ...empty(), ...d }; save("back-up teruggezet");
        }
        alert("Ingelezen."); render();
      } catch { alert("Dit is geen geldig Werkcentrale-bestand."); }
    };
    i.click();
  },
  csv() {
    const rows = [["soort", "datum", "nummer", "relatie", "excl", "btw", "incl", "betaalwijze", "bon"]];
    const n = c => c == null ? "" : (c / 100).toFixed(2).replace(".", ",");
    S.invoices.filter(i => i.final).forEach(i => { const t = L.totals(i.lines, i.inclVat); rows.push(["verkoop", i.date, i.number, cust(i.cust).name, n(t.net), n(t.tax), n(t.total), "", ""]); (i.payments || []).forEach(p => rows.push(["ontvangst", p.date, i.number, cust(i.cust).name, "", "", n(p.amount), p.method, ""])); });
    S.expenses.forEach(e => rows.push(["uitgave", e.date, "", e.supplier, n(e.vatAmount == null ? null : e.amount - e.vatAmount), n(e.vatAmount), n(e.amount), e.method, e.photo ? "ja" : "nee"]));
    download(`werkcentrale-export-${iso()}.csv`, "\ufeff" + rows.map(r => r.map(L.csvCell).join(";")).join("\r\n"), "text/csv");
  }
};
document.addEventListener("click", e => {
  const n = e.target.closest("nav button");
  if (n) { tab = n.textContent; sel = ""; meer = ""; scrollTo(0, 0); return render(); }
  const x = e.target.closest("[data-act]"); if (!x) return;
  if (!sheet.contains(x)) sheet.onclick = null;
  A[x.dataset.act](x.dataset.id); render();
});
addEventListener("online", render); addEventListener("offline", render);
(async () => {
  try {
    db = await idb(); S = { ...empty(), ...(await load()) }; render();
    navigator.storage?.persist?.();
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
  } catch (err) { $("#view").innerHTML = `<p class="warn">Laden mislukt. Sluit de app en probeer opnieuw.</p>`; console.error(err); }
})();
