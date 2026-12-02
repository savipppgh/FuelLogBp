/**
 * FuelLog PWA – Google Apps Script
 * Wspólny arkusz rodzinny. Każdy użytkownik musi mieć dostęp do arkusza
 * i autoryzować skrypt na swoim koncie Google.
 */
const SHEET_NAME = "Tankowania";
const HEADERS = ["Utworzono","Data tankowania","Rodzaj paliwa","Liczba litrów","Cena za litr","Kwota całkowita","Przebieg km","Stacja / miejscowość","Inne produkty","Notatka","Użytkownik"];

function doGet(e) {
  try {
    const email = requireUser_();
    const sheet = getSheet_();
    const values = sheet.getDataRange().getValues();
    const rows = values.length > 1 ? values.slice(1) : [];
    const records = rows.filter(r => r[1]).map(r => ({
      created: r[0] instanceof Date ? r[0].toISOString() : String(r[0] || ""),
      date: formatDate_(r[1]), fuel: String(r[2] || ""),
      liters: r[3], pricePerLiter: r[4], totalAmount: r[5],
      odometer: r[6], station: String(r[7] || ""),
      otherItems: String(r[8] || ""), note: String(r[9] || ""),
      user: String(r[10] || "")
    }));
    return output_({ok:true, records:records, email:email}, e.parameter.callback);
  } catch(err) {
    return output_({ok:false,error:String(err.message || err),records:[]}, e.parameter.callback);
  }
}

function doPost(e) {
  try {
    requireUser_();
    const params = e.parameter || {};
    if (params.action !== "add") throw new Error("Nieznana operacja.");
    const r = JSON.parse(params.payload || "{}");
    if (!r.date || r.totalAmount === "" || r.totalAmount === null || r.totalAmount === undefined) {
      throw new Error("Brak daty lub kwoty całkowitej.");
    }
    const sh = getSheet_();
    sh.appendRow([
      new Date(), r.date, r.fuel || "", r.liters || "", r.pricePerLiter || "",
      r.totalAmount, r.odometer || "", r.station || "", r.otherItems || "",
      r.note || "", requireUser_()
    ]);
    return ContentService.createTextOutput(JSON.stringify({ok:true})).setMimeType(ContentService.MimeType.JSON);
  } catch(err) {
    return ContentService.createTextOutput(JSON.stringify({ok:false,error:String(err.message || err)})).setMimeType(ContentService.MimeType.JSON);
  }
}

function requireUser_() {
  const email = Session.getActiveUser().getEmail();
  if (!email) throw new Error("Nie można odczytać konta Google. Zaloguj się i autoryzuj aplikację.");
  // Opcjonalna allowlista: ustaw właściwość ALLOWED_EMAILS jako listę adresów oddzielonych przecinkami.
  const allowed = PropertiesService.getScriptProperties().getProperty("ALLOWED_EMAILS");
  if (allowed) {
    const list = allowed.split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
    if (!list.includes(email.toLowerCase())) throw new Error("To konto Google nie ma uprawnień do tej aplikacji.");
  }
  return email;
}

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.insertSheet(SHEET_NAME);
  if (sh.getLastRow() === 0) sh.appendRow(HEADERS);
  return sh;
}

function formatDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), "yyyy-MM-dd");
  return String(v || "");
}

function output_(obj, callback) {
  const json = JSON.stringify(obj);
  if (callback && /^[A-Za-z_$][\w$]*$/.test(callback)) {
    return ContentService.createTextOutput(callback + "(" + json + ");").setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

/** Uruchom ręcznie raz w edytorze, aby utworzyć nagłówki. */
function setup() {
  getSheet_();
}
