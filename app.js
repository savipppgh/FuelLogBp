const $ = id => document.getElementById(id);
const SETTINGS_KEY = "fuellog_settings_v1";
let records = [];
let worker = null;

function settings(){ try{return JSON.parse(localStorage.getItem(SETTINGS_KEY)||"{}")}catch{return {}} }
function setStatus(id,msg,isError=false){ const el=$(id); el.textContent=msg; el.style.color=isError?"#b42318":"#52616b"; }
function num(v){ if(v===null||v===undefined||v==="") return ""; const n=Number(String(v).replace(",", ".")); return Number.isFinite(n)?n:""; }
function money(v){return new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"}).format(Number(v)||0)}
function today(){return new Date().toISOString().slice(0,10)}
function normalizeText(t){return t.replace(/\u00a0/g," ").replace(/[ \t]+/g," ").replace(/\r/g,"\n")}

function parseReceipt(text){
  const t=normalizeText(text);
  const lines=t.split("\n").map(x=>x.trim()).filter(Boolean);
  const result={date:"",fuel:"",liters:"",pricePerLiter:"",totalAmount:"",odometer:"",station:"",otherItems:""};
  const dateMatch=t.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b|\b(\d{1,2})[.-](\d{1,2})[.-](20\d{2})\b/);
  if(dateMatch){
    if(dateMatch[1]) result.date=`${dateMatch[1]}-${String(dateMatch[2]).padStart(2,"0")}-${String(dateMatch[3]).padStart(2,"0")}`;
    else result.date=`${dateMatch[6]}-${String(dateMatch[5]).padStart(2,"0")}-${String(dateMatch[4]).padStart(2,"0")}`;
  }
  const fuelPatterns=[[/\bON\b|DIESEL|OLEJ NAP[ĘE]DOWY/i,"ON"],[/PB\s?95|BENZYNA 95|EURO.?95/i,"Pb95"],[/PB\s?98|BENZYNA 98/i,"Pb98"],[/LPG|AUTOGAZ|GAZ/i,"LPG"],[/ADBLUE/i,"AdBlue"]];
  for(const [re,val] of fuelPatterns){if(re.test(t)){result.fuel=val;break}}
  const litersMatch=t.match(/(\d{1,4}[,.]\d{1,3})\s*(?:L|LITR(?:ÓW|Y)?)(?![A-Z])/i);
  if(litersMatch) result.liters=litersMatch[1].replace(",",".");
  const priceMatch=t.match(/(?:CENA\s*(?:ZA)?\s*L(?:ITR)?|CENA\/L|PLN\/L)\s*[:=]?\s*(\d{1,2}[,.]\d{2,3})/i);
  if(priceMatch) result.pricePerLiter=priceMatch[1].replace(",",".");
  const totalPatterns=[/(?:SUMA|RAZEM|DO ZAPŁATY|ŁĄCZNIE|TOTAL)\s*[:=]?\s*(\d{1,4}[,.]\d{2})\s*(?:PLN|ZŁ)?/i,/(?:PLN|ZŁ)\s*(\d{1,4}[,.]\d{2})/i];
  for(const re of totalPatterns){const m=t.match(re);if(m){result.totalAmount=m[1].replace(",",".");break}}
  const odo=t.match(/(?:STAN LICZNIKA|PRZEBIEG|ODOMETER|KM)\s*[:#]?\s*(\d{4,7})/i);
  if(odo) result.odometer=odo[1];
  const station=lines.find(x=>/\b(ORLEN|SHELL|BP|MOYA|CIRCLE K|LOTOS|AVIA|AMIC)\b/i.test(x));
  if(station) result.station=station.slice(0,100);
  const productLines=lines.filter(x=>/(?:\d+[,.]\d{2}\s*(?:PLN|ZŁ)|\d+[,.]\d{2}\s*$)/i.test(x) && !/(SUMA|RAZEM|DO ZAPŁATY|CENA ZA|LITR)/i.test(x));
  result.otherItems=productLines.slice(0,8).join("\n");
  return result;
}

function fillForm(d){
  $("date").value=d.date||today(); $("fuel").value=d.fuel||"";
  $("liters").value=d.liters||""; $("pricePerLiter").value=d.pricePerLiter||"";
  $("totalAmount").value=d.totalAmount||""; $("odometer").value=d.odometer||"";
  $("station").value=d.station||""; $("otherItems").value=d.otherItems||"";
  $("note").value="";
  $("editPanel").hidden=false;
  $("editPanel").scrollIntoView({behavior:"smooth",block:"start"});
}

$("receiptImage").addEventListener("change",async e=>{
  const file=e.target.files?.[0]; if(!file)return;
  $("editPanel").hidden=false;
  setStatus("ocrStatus","Odczytuję paragon na tym urządzeniu…");
  try{
    if(!window.Tesseract) throw new Error("Nie udało się załadować biblioteki OCR. Sprawdź połączenie z internetem.");
    const result=await Tesseract.recognize(file,"pol+eng",{logger:m=>{if(m.status==="recognizing text")setStatus("ocrStatus",`Rozpoznawanie tekstu: ${Math.round((m.progress||0)*100)}%`) }});
    const parsed=parseReceipt(result.data.text||"");
    fillForm(parsed);
    setStatus("ocrStatus","Odczyt zakończony. Sprawdź każde pole — OCR może się pomylić.");
  }catch(err){setStatus("ocrStatus",err.message||"Nie udało się odczytać zdjęcia.",true);fillForm({date:today()})}
  e.target.value="";
});

$("clearForm").addEventListener("click",()=>{ $("receiptForm").reset(); $("date").value=today(); });
$("saveSettings").addEventListener("click",()=>{
  const url=$("scriptUrl").value.trim(), email=$("userLabel").value.trim();
  if(url && !url.startsWith("https://script.google.com/macros/s/")){setStatus("connectionStatus","Adres skryptu powinien zaczynać się od https://script.google.com/macros/s/",true);return}
  localStorage.setItem(SETTINGS_KEY,JSON.stringify({url,email}));
  setStatus("connectionStatus","Ustawienia zapisane na tym telefonie.");
});
function loadSettings(){const s=settings();$("scriptUrl").value=s.url||"";$("userLabel").value=s.email||""}
function validConfig(){const s=settings();if(!s.url||!s.email){setStatus("connectionStatus","Uzupełnij adres Apps Script i e-mail w Ustawieniach.",true);return null}return s}


function jsonp(url){
  return new Promise((resolve,reject)=>{
    const cb = "fuelCb_" + Date.now() + "_" + Math.floor(Math.random()*10000);
    const script = document.createElement("script");

    const timer = setTimeout(()=>{
      cleanup();
      reject(new Error("Google nie odpowiedział w ciągu 20 sekund. Sprawdź logowanie i połączenie."));
    },20000);

    function cleanup(){
      clearTimeout(timer);
      delete window[cb];
      script.remove();
    }

    window[cb] = data => {
      cleanup();
      resolve(data);
    };

    script.onerror = () => {
      const failedUrl = script.src;
      cleanup();
      reject(new Error("Błąd połączenia. Adres: " + failedUrl));
    };

    const separator = url.includes("?") ? "&" : "?";
    const params = new URLSearchParams({
      action: "list",
      callback: cb,
      v: Date.now().toString()
    });

    script.src = url + separator + params.toString();
    script.async = true;

    document.head.appendChild(script);
  });
}

async function loadRecords(){
  const s=validConfig();if(!s)return;
  setStatus("connectionStatus","Pobieram wpisy z Google Sheets…");
  try{
    const data=await jsonp(s.url);
    if(!data.ok)throw new Error(data.error||"Błąd odczytu arkusza.");
    records=data.records||[];
    renderRecords();
    setStatus("connectionStatus",`Połączono. Wczytano ${records.length} wpisów.`);
  }catch(err){setStatus("connectionStatus",err.message,true)}
}
function renderRecords(){
  $("count").textContent=records.length;
  const sum=records.reduce((a,r)=>a+(Number(r.totalAmount)||0),0);
  $("total").textContent=money(sum);
  const host=$("records");host.innerHTML="";
  if(!records.length){host.innerHTML='<p class="empty">Brak zapisanych tankowań.</p>';return}
  [...records].reverse().forEach(r=>{
    const el=document.createElement("article");el.className="record";
    const head=document.createElement("div");head.className="record-head";
    const left=document.createElement("span");left.textContent=`${r.fuel||"Paragon"} · ${r.station||"Stacja nieznana"}`;
    const right=document.createElement("span");right.textContent=money(r.totalAmount);
    head.append(left,right);
    const detail=document.createElement("small");
    detail.textContent=[r.date||"",r.liters?`${r.liters} l`:"",r.pricePerLiter?`${r.pricePerLiter} zł/l`:"",r.odometer?`Przebieg: ${r.odometer} km`:"",r.user||""].filter(Boolean).join(" · ");
    el.append(head,detail);
    if(r.otherItems){const other=document.createElement("small");other.textContent=`Pozostałe produkty: ${r.otherItems}`;el.append(other)}
    host.append(el);
  });
}
$("refreshButton").addEventListener("click",loadRecords);

$("receiptForm").addEventListener("submit",async e=>{
  e.preventDefault();const s=validConfig();if(!s)return;
  const record={
    date:$("date").value,fuel:$("fuel").value,liters:num($("liters").value),
    pricePerLiter:num($("pricePerLiter").value),totalAmount:num($("totalAmount").value),
    odometer:num($("odometer").value),station:$("station").value.trim(),
    otherItems:$("otherItems").value.trim(),note:$("note").value.trim(),user:s.email
  };
  if(!record.date||record.totalAmount===""){setStatus("ocrStatus","Uzupełnij datę i kwotę całkowitą.",true);return}
  const btn=$("saveButton");btn.disabled=true;btn.textContent="Wysyłanie…";
  try{
    const body=new URLSearchParams({action:"add",payload:JSON.stringify(record)});
    // Apps Script Web App does not reliably expose CORS response bodies to a static PWA.
    // Send a simple form request, then verify by reading the sheet again.
    await fetch(s.url,{
      method:"POST",
      mode:"no-cors",
      credentials:"include",
      body:body
    });
    setStatus("ocrStatus","Wysłano żądanie zapisu. Sprawdzam arkusz…");
    setTimeout(async()=>{await loadRecords();btn.disabled=false;btn.textContent="Zapisz w Google Sheets";},2500);
  }catch(err){setStatus("ocrStatus","Błąd wysyłania: "+err.message,true);btn.disabled=false;btn.textContent="Zapisz w Google Sheets"}
});

if("serviceWorker" in navigator){window.addEventListener("load",()=>navigator.serviceWorker.register("./service-worker.js").catch(()=>{}))}
loadSettings();$("date").value=today();
if(settings().url&&settings().email)loadRecords();
