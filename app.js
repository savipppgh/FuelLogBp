const $ = id => document.getElementById(id);
const SETTINGS_KEY = "fuellog_settings_v1";
let records = [];

function settings() {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}"); }
  catch { return {}; }
}
function setStatus(id, msg, isError = false) {
  const el = $(id);
  if (!el) return;
  el.textContent = msg;
  el.style.color = isError ? "#b42318" : "#52616b";
}
function num(v) {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : "";
}
function money(v) {
  return new Intl.NumberFormat("pl-PL", {style:"currency", currency:"PLN"}).format(Number(v) || 0);
}
function today() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function normalizeText(t) {
  return String(t || "").replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").replace(/\r/g, "\n");
}

function parseReceipt(text) const AMT = /\d{1,4}[.,]\d{2,3}(?!\d)/g;
const toNum = s => Number(String(s).replace(",", "."));
const fmt2 = n => n.toFixed(2).replace(".", ",");
const nums = s => (String(s).match(AMT) || []).map(toNum);

function fuelType(s) {
  if (/(BENZ\w*|PB|EURO.?)\s?-?98/i.test(s)) return "Pb98";
  if (/(BENZ\w*|PB|EURO.?)\s?-?9[5S]/i.test(s)) return "Pb95";
  if (/DIESEL|OLEJ\s?NAP|\bON\b/i.test(s)) return "ON";
  if (/LPG|AUTOGAZ/i.test(s)) return "LPG";
  if (/ADBLUE/i.test(s)) return "AdBlue";
  return "";
}

// cena, ilość, wartość – w kolejności z paragonu, z kontrolą cena × ilość ≈ wartość
function findTriple(a) {
  let best = null;
  for (let i = 0; i < a.length; i++)
    for (let j = i + 1; j < a.length; j++)
      for (let k = j + 1; k < a.length; k++) {
        const p = a[i], q = a[j], v = a[k];
        if (p < 2 || p > 15 || q < 1 || q > 200 || v < q) continue;
        const err = Math.abs(p * q - v);
        if (err <= 0.06 && (!best || err < best.err)) best = {p, q, v, err};
      }
  return best;
}

function parseReceipt(text) {
  const lines = normalizeText(text).split("\n").map(x => x.trim()).filter(Boolean);
  const res = {date:"", fuel:"", liters:"", pricePerLiter:"", totalAmount:"", odometer:"", otherItems:"", warnings:[]};
  const warn = m => res.warnings.push(m);
  const full = lines.join("\n");

  // Data
  const iso = full.match(/\b(20\d{2})[-/.](0[1-9]|1[0-2])[-/.](0[1-9]|[12]\d|3[01])\b/);
  const pl = full.match(/\b(0[1-9]|[12]\d|3[01])[./-](0[1-9]|1[0-2])[./-](20\d{2})\b/);
  if (iso) res.date = `${iso[1]}-${iso[2]}-${iso[3]}`;
  else if (pl) res.date = `${pl[3]}-${pl[2]}-${pl[1]}`;

  // Zakres pozycji: od nagłówka tabeli do SUMA
  const sumIdx = lines.findIndex(l => /\bSUMA\b/i.test(l));
  const hdrIdx = lines.findIndex(l => /Lp\.?\s?Nazwa|Cena\s+jm|Ilo[śs]ć?\s+VAT/i.test(l));
  const from = hdrIdx >= 0 && (sumIdx < 0 || hdrIdx < sumIdx) ? hdrIdx + 1 : 0;
  const to = sumIdx >= 0 ? sumIdx : lines.length;
  const bounded = from > 0 && sumIdx >= 0;

  // Paliwo
  let fuelIdx = -1;
  for (let i = from; i < to; i++) {
    if (fuelType(lines[i]) && nums(lines[i]).length >= 1) { fuelIdx = i; break; }
  }
  if (fuelIdx < 0) {
    for (let i = 0; i < lines.length; i++) {
      if (fuelType(lines[i]) && nums(lines[i]).length >= 2) { fuelIdx = i; break; }
    }
  }
  let fuelVal = null;
  if (fuelIdx >= 0) {
    const a = nums(lines[fuelIdx]);
    res.fuel = fuelType(lines[fuelIdx]);
    const tri = findTriple(a);
    if (tri) {
      res.pricePerLiter = String(tri.p);
      res.liters = String(tri.q);
      fuelVal = tri.v;
    } else if (a.length >= 2) {
      res.pricePerLiter = String(a[0]);
      res.liters = String(a[1]);
      warn("Cena × litry nie zgadza się z wartością pozycji – sprawdź cenę i litry.");
    }
  } else {
    warn("Nie znaleziono wiersza z paliwem.");
  }

  // Pozostałe produkty (grupowane)
  const extras = new Map();
  let extrasSum = 0;
  for (let i = from; i < to; i++) {
    if (i === fuelIdx) continue;
    const line = lines[i];
    if (/Lp\.?\s?Nazwa|Pompa|^\W*[-=_]+\W*$/i.test(line)) continue;
    const a = nums(line);
    if (a.length < 2) continue;
    if (!bounded && !/^\W{0,2}\d{1,2}\s/.test(line)) continue;
    const name = line.replace(AMT, " ")
      .replace(/^\W*\d{1,2}\s+/, "")
      .replace(/\b(szt|kg|[lL])\b\.?/g, " ")
      .replace(/[^A-Za-z\u0104-\u017C0-9 .\/-]/g, " ")
      .replace(/\s+/g, " ").trim();
    if ((name.match(/[A-Za-z\u0104-\u017C]/g) || []).length < 3) continue;
    const val = a[a.length - 1];
    const key = name.toUpperCase();
    const g = extras.get(key) || {name, n: 0, sum: 0};
    g.n++; g.sum += val;
    extras.set(key, g);
    extrasSum += val;
  }
  res.otherItems = [...extras.values()]
    .map(g => `${g.name}${g.n > 1 ? ` ×${g.n}` : ""} – ${fmt2(g.sum)} zł`).join("\n");

  // Kwota całkowita: SUMA + linia „Kwota ... PLN”, porównane z sumą pozycji
  const cands = [];
  if (sumIdx >= 0) {
    for (let i = sumIdx; i <= Math.min(sumIdx + 2, lines.length - 1); i++) {
      const a = nums(lines[i]);
      if (a.length) { cands.push(a[a.length - 1]); break; }
    }
  }
  for (let i = 0; i < lines.length; i++) {
    if (/^\W*Kwota\b|\bPLN\b|DO ZAP[ŁL]ATY/i.test(lines[i])) {
      const joined = /^\W*Kwota\W*$/i.test(lines[i]) ? lines[i] + " " + (lines[i + 1] || "") : lines[i];
      const a = nums(joined);
      if (a.length) cands.push(a[a.length - 1]);
    }
  }
  const expected = fuelVal !== null ? fuelVal + extrasSum : null;
  let total = null;
  if (expected !== null) total = cands.find(c => Math.abs(c - expected) < 0.01) ?? null;
  if (total === null && cands.length) {
    const freq = new Map();
    cands.forEach(c => { const k = c.toFixed(2); freq.set(k, (freq.get(k) || 0) + 1); });
    total = Number([...freq.entries()].sort((a, b) => b[1] - a[1])[0][0]);
    if (expected !== null && Math.abs(total - expected) > 0.01) {
      warn(`Kwota ${fmt2(total)} różni się od sumy odczytanych pozycji (${fmt2(expected)}) – możliwe, że nie odczytano wszystkich produktów lub cyfry są błędne.`);
    }
  }
  if (total === null && expected !== null) {
    total = expected;
    warn("Kwota całkowita została wyliczona z pozycji, nie odczytana.");
  }
  if (total !== null) res.totalAmount = String(Math.round(total * 100) / 100);
  else warn("Nie odczytano kwoty całkowitej.");

  // Przebieg
  for (let i = 0; i < lines.length; i++) {
    if (!/PRZEBIEG|STAN LICZNIKA|ODOMETER/i.test(lines[i])) continue;
    const after = lines[i].replace(/.*?(PRZEBIEG|STAN LICZNIKA|ODOMETER)/i, " ");
    let found = null;
    for (const h of [after, lines[i + 1] || ""]) {
      const m = h.match(/\b\d{4,7}\b(?![.,]\d)|\b\d{1,3} \d{3}\b/);
      if (m) { found = m[0].replace(/\s/g, ""); break; }
    }
    if (found) { res.odometer = found; break; }
  }

  // Kontrola przebiegu względem zapisanych tankowań
  if (res.odometer && res.date && Array.isArray(records) && records.length) {
    const odo = Number(res.odometer);
    const withOdo = records
      .filter(r => Number(r.odometer) > 0 && r.date)
      .map(r => ({d: String(r.date).slice(0, 10), o: Number(r.odometer)}));
    const prev = withOdo.filter(r => r.d < res.date).sort((a, b) => (a.d < b.d ? 1 : -1))[0];
    const next = withOdo.filter(r => r.d > res.date).sort((a, b) => (a.d < b.d ? -1 : 1))[0];
    if (prev && odo < prev.o) warn(`Przebieg ${odo} jest niższy niż w tankowaniu z ${prev.d} (${prev.o}).`);
    if (next && odo > next.o) warn(`Przebieg ${odo} jest wyższy niż w tankowaniu z ${next.d} (${next.o}).`);
    if (prev && odo - prev.o > 3000) warn(`Przebieg wzrósł o ponad 3000 km od ${prev.d} – sprawdź cyfry.`);
  }
  if (!res.odometer) warn("Nie odczytano przebiegu.");

  return res;
}

function fillForm(d) {
  $("date").value = d.date || today();
  $("fuel").value = d.fuel || "";
  $("liters").value = d.liters || "";
  $("pricePerLiter").value = d.pricePerLiter || "";
  $("totalAmount").value = d.totalAmount || "";
  $("odometer").value = d.odometer || "";
  $("otherItems").value = d.otherItems || "";
  $("editPanel").hidden = false;
  $("editPanel").scrollIntoView({behavior:"smooth", block:"start"});
}

$("receiptImage").addEventListener("change", async e => {
  const file = e.target.files?.[0];
  if (!file) return;
  $("editPanel").hidden = false;
  setStatus("ocrStatus", "Odczytuję paragon na tym urządzeniu…");
  try {
    if (!window.Tesseract) throw new Error("Nie udało się załadować biblioteki OCR. Sprawdź połączenie z internetem.");
    const result = await Tesseract.recognize(file, "pol+eng", {
      logger: m => {
        if (m.status === "recognizing text") setStatus("ocrStatus", `Rozpoznawanie tekstu: ${Math.round((m.progress || 0) * 100)}%`);
      }
    });
    const rawText = result.data.text || "";
    const rawOcrField = $("rawOcrText");
    if (rawOcrField) rawOcrField.value = rawText;
    fillForm(parseReceipt(rawText));
    setStatus("ocrStatus", "Odczyt zakończony. Sprawdź każde pole — OCR może się pomylić.");
  } catch (err) {
    const rawOcrField = $("rawOcrText");
    if (rawOcrField) rawOcrField.value = "";
    setStatus("ocrStatus", err.message || "Nie udało się odczytać zdjęcia.", true);
    fillForm({date:today()});
  }
  e.target.value = "";
});

$("clearForm").addEventListener("click", () => {
  $("receiptForm").reset();
  $("date").value = today();
});
$("saveSettings").addEventListener("click", () => {
  const url = $("scriptUrl").value.trim();
  const email = $("userLabel").value.trim();
  if (url && !url.startsWith("https://script.google.com/macros/s/")) {
    setStatus("connectionStatus", "Adres skryptu powinien zaczynać się od https://script.google.com/macros/s/", true);
    return;
  }
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({url,email}));
  setStatus("connectionStatus", "Ustawienia zapisane na tym telefonie.");
});
function loadSettings() {
  const s = settings();
  $("scriptUrl").value = s.url || "";
  $("userLabel").value = s.email || "";
}
function validConfig() {
  const s = settings();
  if (!s.url || !s.email) {
    setStatus("connectionStatus", "Uzupełnij adres Apps Script i e-mail w Ustawieniach.", true);
    return null;
  }
  return s;
}
function jsonp(url) {
  return new Promise((resolve, reject) => {
    const cb = "fuelCb_" + Date.now() + "_" + Math.floor(Math.random() * 10000);
    const script = document.createElement("script");
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Google nie odpowiedział w ciągu 20 sekund. Sprawdź logowanie i połączenie."));
    }, 20000);
    function cleanup() {
      clearTimeout(timer);
      delete window[cb];
      script.remove();
    }
    window[cb] = data => { cleanup(); resolve(data); };
    script.onerror = () => {
      const failedUrl = script.src;
      cleanup();
      reject(new Error("Błąd połączenia. Adres: " + failedUrl));
    };
    const separator = url.includes("?") ? "&" : "?";
    const params = new URLSearchParams({action:"list", callback:cb, v:Date.now().toString()});
    script.src = url + separator + params.toString();
    script.async = true;
    document.head.appendChild(script);
  });
}
async function loadRecords() {
  const s = validConfig();
  if (!s) return;
  setStatus("connectionStatus", "Pobieram wpisy z Google Sheets…");
  try {
    const data = await jsonp(s.url);
    if (!data.ok) throw new Error(data.error || "Błąd odczytu arkusza.");
    records = data.records || [];
    renderRecords();
    setStatus("connectionStatus", `Połączono. Wczytano ${records.length} wpisów.`);
  } catch (err) {
    setStatus("connectionStatus", err.message, true);
  }
}
function renderRecords() {
  $("count").textContent = records.length;
  const sum = records.reduce((a,r) => a + (Number(r.totalAmount) || 0), 0);
  $("total").textContent = money(sum);
  const host = $("records");
  host.innerHTML = "";
  if (!records.length) {
    host.innerHTML = '<p class="empty">Brak zapisanych tankowań.</p>';
    return;
  }
  [...records].reverse().forEach(r => {
    const el = document.createElement("article");
    el.className = "record";
    const head = document.createElement("div");
    head.className = "record-head";
    const left = document.createElement("span");
    left.textContent = r.fuel || "Paragon";
    const right = document.createElement("span");
    right.textContent = money(r.totalAmount);
    head.append(left,right);
    const detail = document.createElement("small");
    detail.textContent = [
      r.date || "",
      r.liters ? `${r.liters} l` : "",
      r.pricePerLiter ? `${r.pricePerLiter} zł/l` : "",
      r.odometer ? `Przebieg: ${r.odometer} km` : "",
      r.user || ""
    ].filter(Boolean).join(" · ");
    el.append(head,detail);
    if (r.otherItems) {
      const other = document.createElement("small");
      other.textContent = `Pozostałe produkty: ${r.otherItems}`;
      el.append(other);
    }
    host.append(el);
  });
}
$("refreshButton").addEventListener("click", loadRecords);

$("receiptForm").addEventListener("submit", async e => {
  e.preventDefault();
  const s = validConfig();
  if (!s) return;
  const record = {
    date: $("date").value,
    fuel: $("fuel").value,
    liters: num($("liters").value),
    pricePerLiter: num($("pricePerLiter").value),
    totalAmount: num($("totalAmount").value),
    odometer: num($("odometer").value),
    // Puste pola pozostawiamy dla zgodności ze starszą strukturą danych.
    station: "",
    otherItems: $("otherItems").value.trim(),
    note: "",
    user: s.email
  };
  if (!record.date || record.totalAmount === "") {
    setStatus("ocrStatus", "Uzupełnij datę i kwotę całkowitą.", true);
    return;
  }
  const btn = $("saveButton");
  btn.disabled = true;
  btn.textContent = "Wysyłanie…";
  try {
    const body = new URLSearchParams({action:"add", payload:JSON.stringify(record)});
    await fetch(s.url, {method:"POST", mode:"no-cors", credentials:"include", body});
    setStatus("ocrStatus", "Wysłano żądanie zapisu. Sprawdzam arkusz…");
    setTimeout(async () => {
      await loadRecords();
      btn.disabled = false;
      btn.textContent = "Zapisz w Google Sheets";
    }, 2500);
  } catch (err) {
    setStatus("ocrStatus", "Błąd wysyłania: " + err.message, true);
    btn.disabled = false;
    btn.textContent = "Zapisz w Google Sheets";
  }
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js").catch(() => {}));
}
loadSettings();
$("date").value = today();
if (settings().url && settings().email) loadRecords();
