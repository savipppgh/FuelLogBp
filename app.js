// FuelLog app.js – wersja kompletna (jeden plik, bez łatania)
window.addEventListener("error", ev => {
  const el = document.getElementById("ocrStatus") || document.getElementById("connectionStatus");
  if (el) { el.textContent = "Błąd skryptu: " + ev.message + " (linia " + ev.lineno + ")"; el.style.color = "#b42318"; }
});
window.addEventListener("unhandledrejection", ev => {
  const el = document.getElementById("ocrStatus");
  if (el) { el.textContent = "Błąd: " + (ev.reason && ev.reason.message || ev.reason); el.style.color = "#b42318"; }
});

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

// ---------- PARSER ----------
const AMT = /\d{1,4}[.,]\d{2,3}(?!\d)/g;
const toNum = s => Number(String(s).replace(",", "."));
const fmt2 = n => n.toFixed(2).replace(".", ",");
const nums = s => (String(s).match(AMT) || []).map(toNum);

function fuelType(s) {
  // tolerancja na typowe błędy OCR: BENZ95 -> BENI95, BEN295, BENL95 itd.
  const benz = "(?:BEN\\S{0,3}?|PB|EURO.?)";
  if (new RegExp(benz + "\\s?-?98", "i").test(s)) return "Pb98";
  if (new RegExp(benz + "\\s?-?9[5S]", "i").test(s)) return "Pb95";
  if (/DIESEL|OLEJ\s?NAP|\bON\b/i.test(s)) return "ON";
  if (/LPG|AUTOGAZ/i.test(s)) return "LPG";
  if (/ADBLUE/i.test(s)) return "AdBlue";
  return "";
}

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

  // Data: dwa źródła
  const dates = [];
  const reIso = /(20\d{2})\s?[-/.]\s?(0[1-9]|1[0-2])\s?[-/.]\s?(0[1-9]|[12]\d|3[01])/g;
  const rePl = /(0[1-9]|[12]\d|3[01])\s?[./-]\s?(0[1-9]|1[0-2])\s?[./-]\s?(20\d{2})/g;
  for (const m of full.matchAll(reIso)) dates.push(`${m[1]}-${m[2]}-${m[3]}`);
  for (const m of full.matchAll(rePl)) dates.push(`${m[3]}-${m[2]}-${m[1]}`);
  if (dates.length) {
    const freq = new Map();
    dates.forEach(d => freq.set(d, (freq.get(d) || 0) + 1));
    res.date = [...freq.entries()].sort((a, b) => b[1] - a[1])[0][0];
    if (freq.size > 1) warn(`Daty na paragonie się różnią (${[...freq.keys()].join(", ")}) – sprawdź datę.`);
  } else {
    warn("Nie odczytano daty.");
  }

  // Zakres pozycji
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
  // OCR przekręcił nazwę paliwa? Szukaj wiersza, w którym cena × litry ≈ wartość
  if (fuelIdx < 0) {
    for (let i = from; i < to; i++) {
      if (findTriple(nums(lines[i]))) { fuelIdx = i; break; }
    }
  }
  // lub wiersza z literą L / numerem 1 na początku i co najmniej dwiema liczbami
  if (fuelIdx < 0) {
    for (let i = from; i < to; i++) {
      if (/^\W{0,2}1\s/.test(lines[i]) && nums(lines[i]).length >= 2) { fuelIdx = i; break; }
    }
  }
  if (fuelIdx < 0) {
    for (let i = 0; i < lines.length; i++) {
      if (fuelType(lines[i]) && nums(lines[i]).length >= 2) { fuelIdx = i; break; }
    }
  }
  let fuelVal = null;
  let fuelPair = null;
  if (fuelIdx >= 0) {
    const a = nums(lines[fuelIdx]);
    res.fuel = fuelType(lines[fuelIdx]);
    // Tankujesz wyłącznie Pb95 na BP – gdy nazwa jest nieczytelna, przyjmij Pb95
    if (!res.fuel) res.fuel = "Pb95";
    const tri = findTriple(a);
    if (tri) {
      res.pricePerLiter = String(tri.p);
      res.liters = String(tri.q);
      fuelVal = tri.v;
    } else if (a.length >= 2 && a[0] >= 2 && a[0] <= 15) {
      // brak pełnej trójki – rozstrzygniemy po poznaniu kwoty całkowitej
      fuelPair = {p: a[0], n: a[a.length - 1]};
      res.pricePerLiter = String(a[0]);
    } else if (a.length >= 2) {
      res.pricePerLiter = String(a[0]);
      res.liters = String(a[1]);
      warn("Cena × litry nie zgadza się z wartością pozycji – sprawdź cenę i litry.");
    }
  } else {
    warn("Nie znaleziono wiersza z paliwem.");
  }

  // Pozostałe produkty – każda pozycja osobno
  const extras = [];
  let extrasSum = 0;
  for (let i = from; i < to; i++) {
    if (i === fuelIdx) continue;
    const line = lines[i];
    if (/Lp\.?\s?Nazwa|Pompa|^\W*[-=_]+\W*$/i.test(line)) continue;
    if (fuelType(line)) continue;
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
    const cleanName = name.replace(/\bP[LI1|]?[YV]N\b/i, "PLYN");
    extras.push(`${cleanName} – ${fmt2(val)} zł`);
    extrasSum += val;
  }
  res.otherItems = extras.join("\n");

  // Kwota całkowita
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
  if (fuelPair) {
    const {p, n} = fuelPair;
    const isValue = cands.some(c => Math.abs(c - (n + extrasSum)) < 0.011);
    const isLiters = cands.some(c => Math.abs(c - (p * n + extrasSum)) <= 0.06);
    if (isValue || (!isLiters && n > 150)) {
      res.liters = String(Math.round(n / p * 100) / 100);
      fuelVal = n;
      warn("Litry wyliczone z wartości pozycji i ceny – sprawdź.");
    } else if (isLiters || (n >= 1 && n <= 150)) {
      res.liters = String(n);
      fuelVal = Math.round(p * n * 100) / 100;
      if (!isLiters) warn("Cena × litry nie potwierdzona sumą – sprawdź cenę i litry.");
    }
  }
  const expected = fuelVal !== null ? fuelVal + extrasSum : null;
  let total = null;
  if (expected !== null) {
    const hit = cands.find(c => Math.abs(c - expected) < 0.01);
    total = hit === undefined ? null : hit;
  }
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
      const m = h.match(/\b\d{3,6}\b(?![.,]\d)|\b\d{1,3} \d{3}\b/);
      if (m) { found = m[0].replace(/\s/g, ""); break; }
    }
    if (found) { res.odometer = found; break; }
  }

  // Przebieg – plan B: OCR zgubił etykietę „Przebieg”, została sama liczba pod blokiem CVM/PIN
  if (!res.odometer) {
    let anchor = -1;
    for (let i = 0; i < lines.length; i++) {
      if (/\bCVM\b|\bPIN\b|STAN\/SERIA/i.test(lines[i])) anchor = i;
    }
    if (anchor >= 0) {
      // zbierz samotne liczby 3–6-cyfrowe; wybierz najdłuższą (np. 64220, nie 277 z „PIN 277”)
      const found = [];
      for (let i = anchor; i <= Math.min(anchor + 3, lines.length - 1); i++) {
        const re = /\d{3,6}/g;
        let m;
        while ((m = re.exec(lines[i])) !== null) {
          const before = lines[i][m.index - 1] || "";
          const after = lines[i][m.index + m[0].length] || "";
          if (/[\d\/.,]/.test(before) || /[\d\/.,]/.test(after)) continue;
          found.push(m[0]);
        }
      }
      if (found.length) res.odometer = found.reduce((a, b) => (b.length > a.length ? b : a));
      if (res.odometer) warn("Przebieg odczytany bez etykiety – sprawdź.");
    }
  }

  // Kontrola przebiegu względem historii
  if (res.odometer && res.date && Array.isArray(records) && records.length) {
    const odo = Number(res.odometer);
    const withOdo = records
      .filter(r => Number(r.odometer) > 0 && r.date)
      .map(r => ({d: String(r.date).slice(0, 10), o: Number(r.odometer)}));
    const prev = withOdo.filter(r => r.d < res.date).sort((a, b) => (a.d < b.d ? 1 : -1))[0];
    const next = withOdo.filter(r => r.d > res.date).sort((a, b) => (a.d < b.d ? -1 : 1))[0];
    if (prev && odo < prev.o) warn(`Przebieg ${odo} jest niższy niż w tankowaniu z ${prev.d} (${prev.o}).`);
    if (next && odo > next.o) warn(`Przebieg ${odo} jest wyższy niż w tankowaniu z ${next.d} (${next.o}).`);
    if (prev) {
      const days = Math.max(1, (new Date(res.date) - new Date(prev.d)) / 86400000);
      const diff = odo - prev.o;
      if (diff > 1500 + days * 300) warn(`Przebieg wzrósł o ${diff} km od ${prev.d} (${Math.round(days)} dni) – sprawdź cyfry.`);
    }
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

// ---------- OBRÓBKA OBRAZU ----------
function otsu(vals) {
  const h = new Array(256).fill(0);
  vals.forEach(v => h[v]++);
  const total = vals.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * h[i];
  let sB = 0, wB = 0, max = 0, thr = 127;
  for (let i = 0; i < 256; i++) {
    wB += h[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sB += i * h[i];
    const mB = sB / wB, mF = (sum - sB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > max) { max = between; thr = i; }
  }
  return thr;
}

function largestBright(mask, gw, gh) {
  const seen = new Uint8Array(mask.length);
  let best = null;
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    const stack = [s];
    seen[s] = 1;
    let n = 0, x0 = gw, y0 = gh, x1 = 0, y1 = 0;
    while (stack.length) {
      const p = stack.pop();
      const x = p % gw, y = (p / gw) | 0;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      const nb = [];
      if (x > 0) nb.push(p - 1);
      if (x < gw - 1) nb.push(p + 1);
      if (y > 0) nb.push(p - gw);
      if (y < gh - 1) nb.push(p + gw);
      for (const q of nb) {
        if (mask[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    if (!best || n > best.n) best = {n, x0, y0, x1, y1};
  }
  return best;
}

async function preprocessImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const W = img.naturalWidth, H = img.naturalHeight;

    const long = Math.max(W, H);
    const mid = document.createElement("canvas");
    mid.width = Math.max(1, Math.round(W * 1000 / long));
    mid.height = Math.max(1, Math.round(H * 1000 / long));
    mid.getContext("2d").drawImage(img, 0, 0, mid.width, mid.height);
    const gw = Math.max(1, Math.round(W * 150 / long));
    const gh = Math.max(1, Math.round(H * 150 / long));
    const small = document.createElement("canvas");
    small.width = gw; small.height = gh;
    const sctx = small.getContext("2d", {willReadFrequently: true});
    sctx.imageSmoothingQuality = "high";
    sctx.drawImage(mid, 0, 0, gw, gh);
    const px = sctx.getImageData(0, 0, gw, gh).data;
    const gray = new Uint8Array(gw * gh);
    for (let i = 0; i < gray.length; i++) {
      gray[i] = (px[4 * i] * 0.299 + px[4 * i + 1] * 0.587 + px[4 * i + 2] * 0.114) | 0;
    }
    const thr = otsu(gray);
    const mask = gray.map(v => (v > thr ? 1 : 0));
    const comp = largestBright(mask, gw, gh);

    let sx = 0, sy = 0, sw = W, sh = H;
    if (comp && comp.n > gw * gh * 0.03) {
      const pad = 2;
      const x0 = Math.max(0, comp.x0 - pad), y0 = Math.max(0, comp.y0 - pad);
      const x1 = Math.min(gw - 1, comp.x1 + pad), y1 = Math.min(gh - 1, comp.y1 + pad);
      sx = Math.floor(x0 / gw * W);
      sy = Math.floor(y0 / gh * H);
      sw = Math.min(W - sx, Math.ceil((x1 + 1 - x0) / gw * W));
      sh = Math.min(H - sy, Math.ceil((y1 + 1 - y0) / gh * H));
    }

    const scale = Math.min(1, 3200 / Math.max(sw, sh));
    const out = document.createElement("canvas");
    out.width = Math.round(sw * scale);
    out.height = Math.round(sh * scale);
    const ctx = out.getContext("2d", {willReadFrequently: true});
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, out.width, out.height);

    const id = ctx.getImageData(0, 0, out.width, out.height);
    const d = id.data;
    const hist = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) {
      const g = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
      d[i] = g; hist[g]++;
    }
    const total = out.width * out.height;
    let acc = 0, lo = 0, hi = 255;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= total * 0.01) { lo = v; break; } }
    acc = 0;
    for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= total * 0.25) { hi = v; break; } }
    const lut = new Uint8Array(256);
    for (let v = 0; v < 256; v++) {
      lut[v] = hi - lo > 30 ? Math.max(0, Math.min(255, Math.round((v - lo) * 255 / (hi - lo)))) : v;
    }
    for (let i = 0; i < d.length; i += 4) {
      const g = lut[d[i]];
      d[i] = d[i + 1] = d[i + 2] = g;
    }
    ctx.putImageData(id, 0, 0);
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ocena wyniku parsera: im mniej, tym lepiej
function parseScore(p) {
  let sc = p.warnings.filter(w => !/^Przebieg /.test(w)).length;
  if (!p.date) sc += 3;
  if (!p.fuel) sc += 3;
  if (!p.liters) sc += 3;
  if (!p.pricePerLiter) sc += 2;
  if (!p.totalAmount) sc += 3;
  if (!p.odometer) sc += 2;
  return sc;
}
function mergeResults(results) {
  const sorted = [...results].sort((a, b) => a.score - b.score);
  const best = JSON.parse(JSON.stringify(sorted[0].parsed));
  for (const k of ["date", "fuel", "liters", "pricePerLiter", "totalAmount", "odometer"]) {
    if (best[k]) continue;
    for (const r of sorted) { if (r.parsed[k]) { best[k] = r.parsed[k]; break; } }
  }
  return best;
}

// ---------- ZDJĘCIE → OCR ----------
$("receiptImage").addEventListener("change", async e => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  $("editPanel").hidden = false;
  setStatus("ocrStatus", "Przygotowuję zdjęcie…");
  let worker;
  try {
    if (!window.Tesseract) throw new Error("Nie udało się załadować biblioteki OCR. Sprawdź połączenie z internetem.");
    const canvas = await preprocessImage(file);
    const prev = $("ocrPreview");
    if (prev) { prev.src = canvas.toDataURL("image/jpeg", 0.6); prev.style.display = "block"; }

    let pass = 0;
    worker = await Tesseract.createWorker("pol+eng", 1, {
      logger: m => {
        if (m.status === "recognizing text") setStatus("ocrStatus", `Rozpoznawanie tekstu (próba ${pass}/3): ${Math.round((m.progress || 0) * 100)}%`);
      }
    });
    const modes = ["4", "6", "3"];
    const results = [];
    for (const mode of modes) {
      pass++;
      await worker.setParameters({
        tessedit_pageseg_mode: mode,
        preserve_interword_spaces: "1",
        user_defined_dpi: "300"
      });
      const { data } = await worker.recognize(canvas);
      const text = data.text || "";
      const parsed = parseReceipt(text);
      results.push({text, parsed, score: parseScore(parsed)});
      if (results[results.length - 1].score === 0) break;
    }
    const best = mergeResults(results);
    const rawOcrField = $("rawOcrText");
    if (rawOcrField) {
      rawOcrField.rows = 30;
      rawOcrField.value = results.map((r, i) => `===== PRÓBA ${i + 1} (tryb ${modes[i]}, ocena ${r.score}) =====\n${r.text}`).join("\n\n");
    }
    fillForm(best);
    const w = best.warnings.length ? " Uwaga: " + best.warnings.join(" ") : "";
    setStatus("ocrStatus", "Odczyt zakończony. Sprawdź każde pole." + w, best.warnings.length > 0);
  } catch (err) {
    const rawOcrField = $("rawOcrText");
    if (rawOcrField) rawOcrField.value = "";
    setStatus("ocrStatus", err.message || "Nie udało się odczytać zdjęcia.", true);
    fillForm({date: today()});
  } finally {
    if (worker) { try { await worker.terminate(); } catch (_) {} }
    e.target.value = "";
  }
});

// ---------- FORMULARZ / USTAWIENIA ----------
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
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({url, email}));
  setStatus("connectionStatus", "Ustawienia zapisane na tym telefonie.");
  loadRecords();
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
  const sum = records.reduce((a, r) => a + (Number(r.totalAmount) || 0), 0);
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
    head.append(left, right);
    const detail = document.createElement("small");
    detail.textContent = [
      r.date || "",
      r.liters ? `${r.liters} l` : "",
      r.pricePerLiter ? `${r.pricePerLiter} zł/l` : "",
      r.odometer ? `Przebieg: ${r.odometer} km` : "",
      r.user || ""
    ].filter(Boolean).join(" · ");
    el.append(head, detail);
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
