const API_BASE = "";
const isAdminPage = document.body.classList.contains("admin-page");
const isAdminDashboard = document.body.classList.contains("admin-dashboard-page");

const els = Object.fromEntries([
  "previewAvatar","previewPhoto","previewName","previewRole","previewId","previewStatus","previewCountry","previewExpiry",
  "previewRef","previewVerifiedDate","previewDob","previewSex","previewIssue","previewAuthority","previewSeal","previewStamp","previewMark",
  "previewSurname","previewGivenNames","previewNationality","previewPlaceOfBirth","previewAddress","previewAddressRow","previewNumberLabel","previewKicker","previewTypeCaption","previewMrzLine1","previewMrzLine2",
  "barcodePreview","shareQr","shareLink","loginForm","adminPassword","loginBtn","logoutBtn","authNote","adminForm",
  "fullName","surname","givenNames","idNumber","documentType","documentNumberLabel","identitySectionTitle","identitySectionHelp","country","nationality","sex","dob","placeOfBirth","issueDate","expiry","issuingAuthority","address","verificationNotes","photoUrl","photoFile","photoFormPreview","signatureFile","signatureUrl","signatureFormPreview","clearSignature","previewSignatureImg","previewSignatureLine","resultSignatureImg","resultSignatureLine","countryLabel","nationalityLabel","issueDateLabel","expiryLabel","authorityLabel",
  "clearForm","recordsTable","recordCount","tableEmpty","scanInput","clearInput","lookupBtn","cameraBtn","cameraNote",
  "resultBody","emptyState","resultAvatar","resultPhoto","resultName","resultDocument","resultStatus","resultBarcode",
  "resultId","resultCountry","resultNationality","resultSex","resultDob","resultPlaceOfBirth","resultIssueDate","resultExpiry","resultIssuingAuthority","resultAddress","resultOutcome","resultCheckedId","verificationBanner","verificationIcon","verificationTitle","verificationMessage","emptyTitle","emptyMessage","emptyStamp","resultMark","resultVerifiedRef","resultVerifiedDate","resultQr","resultVerifyLink","resultStamp","resultSeal","resultSurname","resultGivenNames","resultAddressRow","resultNumberLabel","resultKicker","resultTypeCaption","resultMrzLine1","resultMrzLine2","startCameraBtn","stopCameraBtn","cameraFeed",
  "cameraState","cameraPlaceholder","downloadVerificationBtn"
].map(id => [id, document.getElementById(id)]));

let records = [];
let session = { authenticated: false };
// Holds the database reference being edited. This lets an edit safely change
// the reference number without accidentally creating a second record.
let editingRecordId = null;
let stream = null, detector = null, cameraLoop = null;
const origin = window.location.origin;

// Dates are stored as plain calendar dates (YYYY-MM-DD). Parse and print them in
// UTC so a stored date always prints as the same day in every timezone.
const dateFormatter = new Intl.DateTimeFormat("en-GB", { day:"2-digit", month:"2-digit", year:"numeric", timeZone:"UTC" });
function parseRecordDate(value){
  const text=String(value||"").trim();
  if(!text) return null;
  const m=text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if(m) return new Date(Date.UTC(Number(m[1]), Number(m[2])-1, Number(m[3])));
  const d=new Date(text); return Number.isNaN(d.getTime()) ? null : d;
}
function todayUtc(){ const n=new Date(); return `${n.getUTCFullYear()}-${String(n.getUTCMonth()+1).padStart(2,"0")}-${String(n.getUTCDate()).padStart(2,"0")}`; }
// Printed like the document itself: record numbers as YYYYMMDD-NNNNN
// (e.g. 19911031-01084) and passport numbers as two letters plus six digits
// (e.g. FD022044). Anything that is not one of those shapes is kept as typed.
function normalizeId(value){
  const compact=String(value||"").trim().toUpperCase().replace(/\s+/g,"");
  if(!compact) return "";
  const record=compact.match(/^(\d{8})-?(\d{5})$/);
  if(record) return `${record[1]}-${record[2]}`;
  const passport=compact.match(/^([A-Z]{2})-?(\d{6})$/);
  if(passport) return `${passport[1]}${passport[2]}`;
  return compact;
}
// A saved record must carry one of the two printed document numbers above.
const DOCUMENT_NUMBER_ERROR="Enter the document number as printed: two letters and six digits (e.g. FD022044) or a record number (e.g. 19911031-01084).";
function isValidDocumentNumber(id){ return /^\d{8}-\d{5}$/.test(String(id||"")) || /^[A-Z]{2}\d{6}$/.test(String(id||"")); }
function formatDate(value){ const d = parseRecordDate(value); return d ? dateFormatter.format(d) : String(value || ""); }
function verificationReference(id){ return `VR-${normalizeId(id)}`; }
// Signatures are stored with the record as small PNG/JPEG data URLs.
function validSignature(value){ const text=String(value||"").trim(); return /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(text) ? text : ""; }
function renderSignature(img, line, value){
  const src=validSignature(value);
  if(img){ if(src){ img.src=src; img.classList.remove("hidden"); } else { img.removeAttribute("src"); img.classList.add("hidden"); } }
  if(line) line.classList.toggle("hidden", Boolean(src));
}
function isIdCardRecord(recordOrType){
  const type=typeof recordOrType==="string" ? recordOrType : String(recordOrType?.documentType||"Passport");
  return ["foreign id card","national id card"].includes(type.trim().toLowerCase());
}
// Surname and given names come from the record when present. Older records keep
// only a full name, so split that as a fallback instead of showing blanks.
function splitRecordName(record){
  const surname=String(record?.surname||"").trim();
  const givenNames=String(record?.givenNames||"").trim();
  if(surname||givenNames) return {surname, givenNames};
  const parts=String(record?.fullName||"").trim().split(/\s+/).filter(Boolean);
  if(!parts.length) return {surname:"", givenNames:""};
  if(parts.length===1) return {surname:"", givenNames:parts[0]};
  return {surname:parts[parts.length-1], givenNames:parts.slice(0,-1).join(" ")};
}
function compactDate(value){
  const d=parseRecordDate(value);
  return d ? `${d.getUTCFullYear()}${String(d.getUTCMonth()+1).padStart(2,"0")}${String(d.getUTCDate()).padStart(2,"0")}` : "----------";
}
// Neutral machine-readable reference line for the bottom of the record.
function referenceLines(record, id, verifyRef, verificationUrl){
  const typeCode=isIdCardRecord(record) ? "ID-CARD" : "PASSPORT";
  const line1=`PIC RECORD / ${typeCode} / ${String(id||"").toUpperCase()} / ${String(record?.country||"NOT RECORDED").toUpperCase()} / DOB ${compactDate(record?.dob)} / EXP ${compactDate(record?.expiry)}`;
  const line2=`VERIFY ${String(verificationUrl||"").toUpperCase()} / REF ${String(verifyRef||"").toUpperCase()} / CHECKED ${compactDate(todayUtc())}`;
  return {line1, line2};
}
function escapeHtml(value){ return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

// Pass ID Checker emblem: a neutral hexagon with a check mark.
function brandMarkSvg(size=40){
  return `<svg viewBox="0 0 48 48" width="${size}" height="${size}" fill="none" aria-hidden="true"><path d="M24 4 41 14v20L24 44 7 34V14L24 4Z" fill="currentColor"/><path d="M24 10.5 35.5 17.4V30.6L24 37.5 12.5 30.6V17.4L24 10.5Z" fill="none" stroke="#ffffff" stroke-width="1.4" opacity=".8"/><path d="m17 24.5 5 5 9.5-10" stroke="#ffffff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

// Circular verification seal. The wording follows the actual outcome, so an
// expired or unapproved record never receives a VERIFIED seal.
let sealSequence = 0;
function sealSvg(tone, size=104){
  const word = tone === "valid" ? "VERIFIED" : tone === "expired" ? "EXPIRED" : "NOT VALID";
  const color = tone === "valid" ? "#0d7c79" : tone === "expired" ? "#9a5c00" : "#a12b2b";
  const arc = `picSealArc${++sealSequence}`;
  return `<svg viewBox="0 0 120 120" width="${size}" height="${size}" fill="none" aria-hidden="true"><defs><path id="${arc}" d="M60 60 m-44 0 a44 44 0 1 1 88 0 a44 44 0 1 1 -88 0"/></defs><circle cx="60" cy="60" r="57" stroke="${color}" stroke-width="3"/><circle cx="60" cy="60" r="50" stroke="${color}" stroke-width="1"/><circle cx="60" cy="60" r="31" stroke="${color}" stroke-width="1" stroke-dasharray="2.5 3"/><text font-family="Inter,Arial,sans-serif" font-size="7.6" font-weight="800" letter-spacing=".9" fill="${color}"><textPath href="#${arc}" startOffset="50%" text-anchor="middle">PASS ID CHECKER · VERIFICATION RECORD ·</textPath></text><text x="60" y="58" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="12" font-weight="900" fill="${color}">${word}</text><text x="60" y="71" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="6" font-weight="800" letter-spacing="1" fill="${color}">PASS ID CHECKER</text></svg>`;
}

// Detailed security-paper background: layered guilloche waves, a globe with a
// full latitude/longitude grid and rosette medallions. It is inline SVG so it
// prints as vector art and stays crisp on the A4 page, compact card and screen.
let securityPaperSequence=0;
function securityPaperSvg(){
  const n=++securityPaperSequence;
  const pid=s=>`pic-sp-${s}-${n}`;
  const link=s=>`url(#${pid(s)})`;
  const waves=[];
  for(let i=0;i<16;i++){
    const b=5+i*5.2;
    waves.push(`<path d="M0 ${b.toFixed(1)} C18 ${(b-5).toFixed(1)} 36 ${(b+5).toFixed(1)} 54 ${b.toFixed(1)} S84 ${(b-5).toFixed(1)} 102 ${b.toFixed(1)} S112 ${(b+2).toFixed(1)} 120 ${b.toFixed(1)}"/>`);
  }
  for(let i=0;i<10;i++){
    const x=6+i*12;
    waves.push(`<path d="M${x} 0 C${x+4} 18 ${x-4} 36 ${x} 54 S${x+4} 72 ${x} 84"/>`);
  }
  const crossWaves=[];
  for(let i=0;i<10;i++){
    const b=4+i*8.4;
    crossWaves.push(`<path d="M0 ${b.toFixed(1)} C20 ${(b+6).toFixed(1)} 40 ${(b-6).toFixed(1)} 60 ${b.toFixed(1)} S100 ${(b+6).toFixed(1)} 120 ${b.toFixed(1)}"/>`);
  }
  const petals=Array.from({length:24},(_,i)=>`<ellipse rx="66" ry="17" transform="rotate(${i*15})"/>`).join("");
  const innerPetals=Array.from({length:12},(_,i)=>`<ellipse rx="42" ry="10.5" transform="rotate(${i*30+15})"/>`).join("");
  const petalTicks=Array.from({length:48},(_,i)=>`<path d="M0 -79V-74" transform="rotate(${i*7.5})"/>`).join("");
  const latitudes=[[104,18],[104,36],[104,56],[104,78],[104,94]].map(([rx,ry])=>`<ellipse rx="${rx}" ry="${ry}"/>`).join("");
  const meridians=[[22,104],[46,104],[70,104],[90,104]].map(([rx,ry])=>`<ellipse rx="${rx}" ry="${ry}"/>`).join("");
  const globeTicks=Array.from({length:60},(_,i)=>`<path d="M0 -110V-105" transform="rotate(${i*6})"/>`).join("");
  const innerStar=Array.from({length:16},(_,i)=>`<path d="M0 -44L6 0L0 44L-6 0Z" transform="rotate(${i*22.5})"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 794 1119" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
  <defs>
    <radialGradient id="${pid("tint")}" cx="50%" cy="38%" r="78%"><stop offset="0%" stop-color="#0d7c79" stop-opacity=".012"/><stop offset="62%" stop-color="#0d7c79" stop-opacity=".035"/><stop offset="100%" stop-color="#16385a" stop-opacity=".075"/></radialGradient>
    <pattern id="${pid("waves")}" width="120" height="84" patternUnits="userSpaceOnUse"><g fill="none" stroke="#0b686d" stroke-width=".42" stroke-opacity=".15" stroke-linecap="round">${waves.join("")}</g></pattern>
    <pattern id="${pid("cross")}" width="120" height="84" patternUnits="userSpaceOnUse" patternTransform="rotate(11)"><g fill="none" stroke="#0a5f78" stroke-width=".4" stroke-opacity=".1" stroke-linecap="round">${crossWaves.join("")}</g></pattern>
    <pattern id="${pid("rosette")}" width="176" height="176" patternUnits="userSpaceOnUse">
      <g transform="translate(88 88)" fill="none" stroke="#0b616b" stroke-width=".5" stroke-opacity=".14">
        <circle r="80"/><circle r="77" stroke-dasharray="1.2 2.6"/><circle r="70"/><circle r="52"/><circle r="30" stroke-dasharray="2 2.2"/><circle r="13"/><circle r="5.5"/>
        ${petals}${innerPetals}${petalTicks}
        <path d="M-88 0H88M0 -88V88" stroke-dasharray="1.4 3"/>
      </g>
    </pattern>
    <pattern id="${pid("globe")}" width="286" height="286" patternUnits="userSpaceOnUse">
      <g transform="translate(143 143)" fill="none" stroke="#123a5e" stroke-width=".5" stroke-opacity=".14">
        <circle r="104"/><circle r="99" stroke-dasharray="1.4 3"/><circle r="72"/>
        ${latitudes}${meridians}${globeTicks}${innerStar}
        <path d="M-114 0H114M0 -114V114" stroke-dasharray="1.2 3.2"/>
      </g>
    </pattern>
  </defs>
  <rect width="794" height="1119" fill="#ffffff"/>
  <rect width="794" height="1119" fill="${link("tint")}"/>
  <rect x="-120" y="-100" width="1400" height="1600" fill="${link("globe")}" transform="translate(46 18)"/>
  <rect x="-120" y="-100" width="1400" height="1600" fill="${link("rosette")}" transform="translate(24 22)"/>
  <rect x="-120" y="-100" width="1400" height="1600" fill="${link("waves")}"/>
  <rect x="-120" y="-100" width="1400" height="1600" fill="${link("cross")}"/>
  </svg>`;
}
// Ornate neutral document frame with corner rosettes and a microprint border.
function frameMarkup(){
  const corner=pos=>`<svg class="frame-corner ${pos}" viewBox="0 0 64 64" aria-hidden="true"><g fill="none" stroke="#0b5f68" stroke-linecap="round"><path d="M2 62V20C2 9 9 2 20 2H62" stroke-width="2.6"/><path d="M8 62V22C8 13 13 8 22 8H62" stroke-width=".9"/><path d="M14 46V24C14 18 18 14 24 14H46" stroke-width=".8" stroke-dasharray="1.6 2.4"/><circle cx="20" cy="20" r="11" stroke-width="1"/><circle cx="20" cy="20" r="8" stroke-width=".7" stroke-dasharray="1.2 2"/><g stroke-width=".55">${Array.from({length:8},(_,i)=>`<ellipse cx="20" cy="20" rx="11" ry="3.2" transform="rotate(${i*22.5} 20 20)"/>`).join("")}</g><circle cx="20" cy="20" r="2.4" fill="#0b5f68" stroke="none"/></g></svg>`;
  const micro="PASS ID CHECKER · VERIFICATION RECORD · SECURITY PAPER · ".repeat(3);
  const strip=side=>`<span class="frame-micro ${side}" aria-hidden="true"><svg viewBox="0 0 600 8" preserveAspectRatio="none"><text x="0" y="6.3" font-family="Arial,Helvetica,sans-serif" font-size="4.8" font-weight="700" letter-spacing=".5" fill="#0b5f68" fill-opacity=".62" textLength="594" lengthAdjust="spacing">${micro}</text></svg></span>`;
  return `${corner("tl")}${corner("tr")}${corner("bl")}${corner("br")}${strip("top")}${strip("bottom")}`;
}
// Guilloche rosette that sits behind the verification seal.
function sealRosetteMarkup(){
  const petals=Array.from({length:28},(_,i)=>`<ellipse cx="100" cy="100" rx="92" ry="22" transform="rotate(${i*(360/28)} 100 100)"/>`).join("");
  const inner=Array.from({length:14},(_,i)=>`<ellipse cx="100" cy="100" rx="62" ry="15" transform="rotate(${i*(360/14)+8} 100 100)"/>`).join("");
  return `<svg class="seal-rosette-svg" viewBox="0 0 200 200" aria-hidden="true"><g fill="none" stroke="#0b6b70" stroke-width=".9" stroke-opacity=".42"><circle cx="100" cy="100" r="96"/><circle cx="100" cy="100" r="92" stroke-dasharray="1.6 3"/><circle cx="100" cy="100" r="70"/><circle cx="100" cy="100" r="42" stroke-dasharray="2 3"/>${petals}${inner}<circle cx="100" cy="100" r="8"/></g></svg>`;
}
function initSecurityPaper(){
  document.querySelectorAll(".doc-watermark").forEach(el=>{ if(el.dataset.securityPaper) return; el.innerHTML=securityPaperSvg(); el.dataset.securityPaper="1"; });
  document.querySelectorAll(".doc-frame").forEach(el=>{ if(el.dataset.securityPaper) return; el.innerHTML=frameMarkup(); el.dataset.securityPaper="1"; });
}

function initThemeToggle(){
  const button=document.getElementById("themeToggle");
  if(!button) return;
  const root=document.documentElement;
  const current=()=>root.dataset.theme || (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const paint=()=>{ const dark=current()==="dark"; button.textContent=dark ? "Light mode" : "Dark mode"; button.setAttribute("aria-pressed", String(dark)); };
  paint();
  button.addEventListener("click",()=>{ const next=current()==="dark" ? "light" : "dark"; root.dataset.theme=next; try{localStorage.setItem("pic-theme",next);}catch{} paint(); });
}
initThemeToggle();
initSecurityPaper();

function initials(name){
  return String(name||"").split(/\s+/).filter(Boolean).slice(0,2).map(p=>p[0].toUpperCase()).join("") || "ID";
}
function renderPhoto(target, fallback, value, name){
  if(!target || !fallback) return;
  const src = String(value||"").trim();
  fallback.textContent = initials(name);
  if(src){ target.src=src; target.classList.remove("hidden"); fallback.classList.add("hidden"); }
  else { target.removeAttribute("src"); target.classList.add("hidden"); fallback.classList.remove("hidden"); }
}
function renderBarcode(target, value){
  if(!target) return;
  const id=normalizeId(value);
  target.innerHTML = `<img class="scan-code" src="/api/barcode/${encodeURIComponent(id)}.svg" alt="Barcode for ${escapeHtml(id)}"><div class="scan-code-label">${escapeHtml(id)}</div>`;
}
function renderQr(idNumber){
  if(!els.shareQr || !els.shareLink) return;
  const link=`${origin}/?id=${encodeURIComponent(idNumber)}`;
  els.shareLink.href=link; els.shareLink.textContent=link;
  els.shareQr.src=`/api/qr/${encodeURIComponent(idNumber)}.svg`; els.shareQr.onerror=()=>{ els.shareQr.alt="QR code temporarily unavailable"; els.shareQr.removeAttribute("src"); };
}
function resetPreviewDocument(){
  ["previewName","previewRole","previewId","previewCountry","previewExpiry","previewDob","previewSex","previewIssue","previewAuthority","previewRef","previewVerifiedDate","previewSurname","previewGivenNames","previewNationality","previewPlaceOfBirth","previewAddress","previewMrzLine1","previewMrzLine2"].forEach(key=>setText(els[key],"—"));
  if(els.previewStatus){ els.previewStatus.textContent="Awaiting record"; els.previewStatus.className="badge"; }
  if(els.previewStamp){ els.previewStamp.textContent=""; els.previewStamp.className="doc-stamp"; }
  if(els.previewKicker) els.previewKicker.textContent="Passport record";
  if(els.previewTypeCaption) els.previewTypeCaption.textContent="Passport";
  if(els.previewNumberLabel) els.previewNumberLabel.textContent="Passport number";
  if(els.previewSeal) els.previewSeal.innerHTML="";
  renderSignature(els.previewSignatureImg, els.previewSignatureLine, "");
  if(els.previewMark) els.previewMark.innerHTML=brandMarkSvg(38);
  if(els.previewAvatar){els.previewAvatar.textContent="ID";els.previewAvatar.classList.remove("hidden");}
  const doc=document.querySelector(".issued-card");
  doc?.classList.remove("is-foreign-id"); doc?.classList.remove("is-nid"); doc?.classList.add("is-passport");
  if(els.previewPhoto){els.previewPhoto.removeAttribute("src");els.previewPhoto.classList.add("hidden");}
  if(els.barcodePreview) els.barcodePreview.innerHTML="<span class=\"scan-code-label\">No record selected</span>";
  if(els.shareQr){els.shareQr.removeAttribute("src");}
  if(els.shareLink){els.shareLink.removeAttribute("href");els.shareLink.textContent="No record selected";}
}
function renderRecord(record){
  if(!record){ resetPreviewDocument(); return; }
  if(!els.previewName) return;
  const isIdCard = isIdCardRecord(record);
  const outcome = getRecordOutcome(record);
  const id = normalizeId(record.idNumber);
  const verifyRef = verificationReference(id);
  const names = splitRecordName(record);
  const doc=document.querySelector(".issued-card");
  doc?.classList.toggle("is-foreign-id", isIdCard);
  doc?.classList.toggle("is-passport", !isIdCard);
  doc?.classList.toggle("is-nid", isIdCard);
  if(els.previewMark) els.previewMark.innerHTML=brandMarkSvg(38);
  els.previewName.textContent=record.fullName; els.previewRole.textContent=isIdCard ? "National ID Card" : (record.documentType || "Passport");
  if(els.previewKicker) els.previewKicker.textContent=isIdCard ? "National ID Card record" : "Passport record";
  if(els.previewTypeCaption) els.previewTypeCaption.textContent=isIdCard ? "National ID Card" : "Passport";
  if(els.previewNumberLabel) els.previewNumberLabel.textContent=isIdCard ? "ID card number" : "Passport number";
  setText(els.previewSurname, names.surname || "—"); setText(els.previewGivenNames, names.givenNames || "—");
  els.previewId.textContent=id; els.previewStatus.textContent=outcome.label;
  els.previewStatus.className=`badge badge-${outcome.tone}`;
  els.previewCountry.textContent=record.country; els.previewExpiry.textContent=formatDate(record.expiry);
  setText(els.previewNationality, record.nationality); setText(els.previewDob, formatDate(record.dob)); setText(els.previewSex, record.sex);
  setText(els.previewPlaceOfBirth, record.placeOfBirth); setText(els.previewIssue, formatDate(record.issueDate)); setText(els.previewAuthority, record.issuingAuthority);
  setText(els.previewAddress, record.address);
  els.previewAddressRow?.classList.toggle("hidden", !isIdCard && !String(record.address||"").trim());
  setText(els.previewRef, verifyRef); setText(els.previewVerifiedDate, formatDate(todayUtc()));
  const lines=referenceLines(record, id, verifyRef, `${origin}/?id=${encodeURIComponent(id)}`);
  setText(els.previewMrzLine1, lines.line1); setText(els.previewMrzLine2, lines.line2);
  if(els.previewStamp){ els.previewStamp.textContent=outcome.label; els.previewStamp.className=`doc-stamp tone-${outcome.tone}`; }
  if(els.previewSeal) els.previewSeal.innerHTML=sealRosetteMarkup()+sealSvg(outcome.tone, 84);
  renderPhoto(els.previewPhoto,els.previewAvatar,record.photoUrl,record.fullName);
  renderSignature(els.previewSignatureImg, els.previewSignatureLine, record.signatureUrl);
  renderBarcode(els.barcodePreview,record.idNumber); renderQr(id);
}
function setText(el, value){ if(el) el.textContent = value == null ? "—" : String(value); }
function setEmptyState(title, message){
  setText(els.emptyTitle, title);
  setText(els.emptyMessage, message);
}
function getRecordOutcome(record){
  const expiry = parseRecordDate(record?.expiry);
  if (expiry) {
    expiry.setUTCHours(23,59,59,999);
    if (expiry < new Date()) return { label:"Expired", tone:"expired", title:"Record expired", message:"This record was found, but its stated validity period has ended." };
  }
  if (String(record?.status || "").toLowerCase() !== "approved") return { label:"Not approved", tone:"invalid", title:"Record not approved", message:"A matching record was found, but it is not currently approved for verification." };
  const rawDocumentType = String(record?.documentType || "Passport");
  const isNationalId = ["foreign id card", "national id card"].includes(rawDocumentType.toLowerCase());
  const documentType = isNationalId ? "National ID Card" : rawDocumentType;
  const isPassport = documentType.toLowerCase().includes("passport");
  const validLabel = isPassport ? "Valid passport" : `Valid ${documentType}`;
  return { label: validLabel, tone:"valid", title:"Record verified", message:"This reference matches an approved record and is currently within its stated validity period." };
}
function showResult(record, notFound=false){
  if(!els.resultBody || !els.emptyState) return;
  if(!record){
    els.emptyState.classList.remove("hidden"); els.resultBody.classList.add("hidden");
    els.emptyState.classList.toggle("is-notfound", Boolean(notFound));
    els.emptyStamp?.classList.toggle("hidden", !notFound);
    if(notFound){
      setEmptyState("No matching record", "No record was found in the Pass ID Checker database for that document number. Check the number and try again.");
    } else {
      setEmptyState("Ready to verify", "Enter a document number above to retrieve an approved record.");
    }
    els.downloadVerificationBtn?.classList.add("hidden");
    return;
  }
  els.emptyState.classList.add("hidden"); els.resultBody.classList.remove("hidden");
  els.emptyState.classList.remove("is-notfound"); els.emptyStamp?.classList.add("hidden");
  const outcome=getRecordOutcome(record);
  const id=normalizeId(record.idNumber);
  const verifyRef=verificationReference(id);
  const isIdCard=isIdCardRecord(record);
  const names=splitRecordName(record);
  const doc=document.getElementById("resultRecordDoc");
  doc?.classList.toggle("is-passport", !isIdCard);
  doc?.classList.toggle("is-nid", isIdCard);
  if(els.resultMark) els.resultMark.innerHTML=brandMarkSvg(38);
  if(els.resultKicker) els.resultKicker.textContent=isIdCard ? "National ID Card record" : "Passport record";
  if(els.resultTypeCaption) els.resultTypeCaption.textContent=isIdCard ? "National ID Card" : "Passport";
  if(els.resultNumberLabel) els.resultNumberLabel.textContent=isIdCard ? "ID card number" : "Passport number";
  setText(els.resultVerifiedRef, verifyRef);
  setText(els.resultVerifiedDate, formatDate(todayUtc()));
  if(els.resultStamp){ els.resultStamp.textContent=outcome.label; els.resultStamp.className=`doc-stamp tone-${outcome.tone}`; }
  if(els.resultSeal) els.resultSeal.innerHTML=sealRosetteMarkup()+sealSvg(outcome.tone, 104);
  setText(els.resultAvatar, initials(record.fullName)); setText(els.resultName, record.fullName);
  setText(els.resultDocument, isIdCard ? "National ID Card" : record.documentType); setText(els.resultStatus, outcome.label);
  setText(els.resultSurname, names.surname || "—"); setText(els.resultGivenNames, names.givenNames || "—");
  setText(els.resultId, record.idNumber); setText(els.resultCountry, record.country);
  setText(els.resultNationality, record.nationality); setText(els.resultSex, record.sex);
  setText(els.resultDob, formatDate(record.dob)); setText(els.resultPlaceOfBirth, record.placeOfBirth);
  setText(els.resultIssueDate, formatDate(record.issueDate)); setText(els.resultExpiry, formatDate(record.expiry));
  setText(els.resultIssuingAuthority, record.issuingAuthority);
  setText(els.resultAddress, record.address);
  els.resultAddressRow?.classList.toggle("hidden", !isIdCard && !String(record.address||"").trim());
  if(els.resultMrzLine1 || els.resultMrzLine2){
    const lines=referenceLines(record, id, verifyRef, `${origin}/?id=${encodeURIComponent(id)}`);
    setText(els.resultMrzLine1, lines.line1); setText(els.resultMrzLine2, lines.line2);
  }
  renderPhoto(els.resultPhoto,els.resultAvatar,record.photoUrl,record.fullName);
  renderSignature(els.resultSignatureImg, els.resultSignatureLine, record.signatureUrl);
  setText(els.resultOutcome, outcome.label); setText(els.resultCheckedId, record.idNumber);
  setText(els.verificationTitle, outcome.title); setText(els.verificationMessage, outcome.message);
  els.verificationBanner?.classList.remove("is-valid","is-expired","is-invalid");
  els.verificationBanner?.classList.add(`is-${outcome.tone}`);
  if(els.verificationIcon) els.verificationIcon.textContent = outcome.tone === "valid" ? "✓" : "!";
  els.resultStatus?.classList.remove("badge-valid","badge-expired","badge-invalid");
  els.resultStatus?.classList.add(`badge-${outcome.tone}`);
  renderBarcode(els.resultBarcode,record.idNumber);
  if(els.resultQr){ els.resultQr.src=`/api/qr/${encodeURIComponent(id)}.svg`; els.resultQr.onerror=()=>{ els.resultQr.alt="QR code temporarily unavailable"; els.resultQr.removeAttribute("src"); }; }
  if(els.resultVerifyLink){ const link=`${origin}/?id=${encodeURIComponent(id)}`; els.resultVerifyLink.href=link; els.resultVerifyLink.textContent=link; }
  els.downloadVerificationBtn?.classList.remove("hidden");
}
function downloadVerificationSummary(record){
  if(!record) return;
  const outcome=getRecordOutcome(record);
  const isNationalId = ["foreign id card", "national id card"].includes(String(record.documentType || "").toLowerCase());
  const displayDocumentType = isNationalId ? "National ID Card" : String(record.documentType || "Passport");
  const safe=v=>escapeHtml(v == null || v === "" ? "—" : v);
  const date=v=>safe(formatDate(v));
  const photo=String(record.photoUrl||"").trim();
  const signature=validSignature(record.signatureUrl);
  const signatureHtml=signature
    ? `<img class="signature-img" src="${safe(signature)}" alt="Authorised signature">`
    : `<svg class="signature" viewBox="0 0 220 60" aria-hidden="true"><path d="M8 42c18-22 26 6 40-8 12-12 14 12 26 2 9-8 14 4 24-4 8-6 16-22 26-14 8 7-6 26 4 28 10 2 20-16 34-22 10-4 22-2 42 2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`;
  const id=normalizeId(record.idNumber);
  const origin=window.location.origin;
  const verificationUrl=`${origin}/?id=${encodeURIComponent(id)}`;
  const qrUrl=`${origin}/api/qr/${encodeURIComponent(id)}.svg`;
  const verifyRef=verificationReference(id);
  const checkedDate=formatDate(todayUtc());
  const tone=outcome.tone;
  const outcomeWord=outcome.label;
  const photoHtml=photo
    ? `<img class="photo-img" src="${safe(photo)}" alt="Record holder photo">`
    : `<div class="photo-fallback">${safe(initials(record.fullName))}</div>`;
  const isIdCard = isIdCardRecord(record);
  const names = splitRecordName(record);
  const row=(label,value,cls)=>`<div class="pf-row ${cls||""}"><span>${safe(label)}</span><strong>${value}</strong></div>`;
  const rows=[];
  if(isIdCard){
    rows.push(row("Full name", safe(record.fullName), "pf-wide"));
    rows.push(row("ID card number", safe(id)));
    rows.push(row("Nationality", safe(record.nationality)));
    rows.push(row("Country of issue", safe(record.country)));
    rows.push(row("Sex", safe(record.sex)));
    rows.push(row("Date of birth", date(record.dob)));
    rows.push(row("Place of birth", safe(record.placeOfBirth)));
    rows.push(row("Date of issue", date(record.issueDate)));
    rows.push(row("Expiry date", date(record.expiry)));
    rows.push(row("Issuing authority", safe(record.issuingAuthority), "pf-wide"));
    rows.push(row("Residential address", safe(record.address), "pf-wide"));
  } else {
    rows.push(row("Surname", safe(names.surname), "pf-wide"));
    rows.push(row("Given names", safe(names.givenNames), "pf-wide"));
    rows.push(row("Passport number", safe(id)));
    rows.push(row("Nationality", safe(record.nationality)));
    rows.push(row("Issuing country", safe(record.country)));
    rows.push(row("Sex", safe(record.sex)));
    rows.push(row("Date of birth", date(record.dob)));
    rows.push(row("Place of birth", safe(record.placeOfBirth)));
    rows.push(row("Date of issue", date(record.issueDate)));
    rows.push(row("Date of expiry", date(record.expiry)));
    rows.push(row("Issuing authority", safe(record.issuingAuthority), "pf-wide"));
    if(String(record.address||"").trim()) rows.push(row("Residential address", safe(record.address), "pf-wide"));
  }
  const fieldsHtml=rows.join("");
  const lines=referenceLines(record, id, verifyRef, verificationUrl);
  const kicker=isIdCard ? "National ID Card record" : "Passport record";
  const typeCaption=isIdCard ? "National ID Card" : "Passport";
  const recordHtml=(wm,fr)=>`
    <div class="watermark" aria-hidden="true">${wm}</div>
    <div class="doc-frame" aria-hidden="true">${fr}</div>
    <header class="letterhead">
      <div class="brand">
        <span class="mark">${brandMarkSvg(44)}</span>
        <div><strong>PASS ID CHECKER</strong><span>VERIFICATION RECORD</span><small>Document verification</small></div>
      </div>
      <div class="ref">
        <span>Verification reference</span>
        <strong>${safe(verifyRef)}</strong>
        <span>Date of check: <b>${safe(checkedDate)}</b></span>
      </div>
    </header>
    <div class="band">
      <div><span class="kicker">${safe(kicker)}</span><h1>Verification Record</h1><p>Issued for verification reference only</p></div>
      <div class="stamp tone-${tone}">${safe(outcomeWord)}</div>
    </div>
    <section class="subject">
      <div class="photo-col">
        <div class="photo">${photoHtml}</div>
        <div class="photo-caption">${safe(typeCaption)}</div>
      </div>
      <div class="subject-main">
        <span class="label">Record holder</span>
        <h2>${safe(record.fullName)}</h2>
        <p class="doctype">${safe(displayDocumentType)}</p>
        <div class="fields pf-grid">${fieldsHtml}</div>
      </div>
    </section>
    <section class="verify">
      <div class="verify-main">
        <h3>Verification result</h3>
        <div class="result tone-${tone}"><strong>${safe(outcome.title)}</strong><span>${safe(outcome.message)}</span></div>
        <div class="meta">
          <div><span>Outcome</span><strong>${safe(outcomeWord)}</strong></div>
          <div><span>Reference checked</span><strong>${safe(id)}</strong></div>
          <div><span>Verification reference</span><strong>${safe(verifyRef)}</strong></div>
          <div><span>Date of verification</span><strong>${safe(checkedDate)}</strong></div>
        </div>
      </div>
      <div class="qr">
        <img src="${safe(qrUrl)}" alt="Verification QR code">
        <strong>Scan to verify</strong>
        <span>${safe(verificationUrl)}</span>
      </div>
    </section>
    <section class="sign">
      <div class="signature">
        <span class="signature-caption">Signature</span>
        ${signatureHtml}
        <div><strong>Authorised Signatory</strong><span>Verification Officer · Pass ID Checker</span><em>Signed on ${safe(checkedDate)}</em></div>
      </div>
      <div class="seal">${sealRosetteMarkup()}${sealSvg(tone, 124)}</div>
    </section>
    <footer class="notice">
      <p><strong>Important notice.</strong> This is a verification record issued by Pass ID Checker. It is not a government-issued identity document, passport, visa or immigration document, and it does not replace one. It confirms only the status of the record held in the Pass ID Checker database at the time of checking.</p>
      <div class="strip">For verification reference only · Verification record</div>
    </footer>
    <div class="mrz" aria-label="Machine-readable reference line"><div>${safe(lines.line1)}</div><div>${safe(lines.line2)}</div></div>`;
  const cardHtml=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Verification Record ${safe(verifyRef)} — Pass ID Checker</title><style>
  *{box-sizing:border-box}
  html,body{margin:0;padding:0}
  body{font-family:Inter,"Segoe UI",system-ui,-apple-system,BlinkMacSystemFont,Arial,sans-serif;color:#10233d;background:#e9eef3}
  .toolbar{position:sticky;top:0;z-index:20;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:11px 22px;background:#0b1728;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.2)}
  .toolbar-brand{display:flex;align-items:center;gap:10px;font-size:11px;font-weight:900;letter-spacing:.14em;text-transform:uppercase}
  .toolbar-brand svg{width:26px;height:26px;color:#fff}
  .toolbar-brand div span{display:block;font-weight:600;font-size:9px;letter-spacing:.16em;color:#d9bd7e;margin-top:2px}
  .toolbar-actions{display:flex;gap:8px;flex-wrap:wrap}
  .toolbar button{border:1px solid rgba(255,255,255,.28);border-radius:8px;padding:9px 13px;background:transparent;color:#fff;font:inherit;font-size:12px;font-weight:800;cursor:pointer}
  .toolbar button.active{background:rgba(255,255,255,.16);border-color:rgba(255,255,255,.6)}
  .toolbar button.primary{background:#0d7c79;border-color:#0d7c79}
  .sheet{display:flex;justify-content:center;padding:26px 14px 46px}
  .view{display:none;width:100%}
  body[data-view="a4"] .view-a4{display:flex;justify-content:center}
  body[data-view="card"] .view-card{display:flex;justify-content:center}
  .paper{position:relative;overflow:hidden;background:#fff;color:#10233d;width:210mm;min-height:296mm;padding:12mm 15mm 9mm;box-shadow:0 20px 60px rgba(11,23,40,.18)}
  .paper .subject{margin-top:14px}
  .paper .verify{margin-top:16px;padding-top:14px}
  .paper .sign{margin-top:18px}
  .paper .notice{margin-top:12px;padding-top:12px}
  .paper .mrz{margin-top:10px}
  .watermark{position:absolute;inset:0;pointer-events:none;z-index:0;overflow:hidden;background:#fff}
  .watermark svg{display:block;width:100%;height:100%}
  .doc-frame{position:absolute;inset:6mm;pointer-events:none;z-index:0;border:1.4px solid rgba(11,95,104,.55);border-radius:2px}
  .doc-frame:before{content:"";position:absolute;inset:3px;border:1px solid rgba(11,95,104,.32);border-radius:1px}
  .frame-corner{position:absolute;width:42px;height:42px;display:block;opacity:.72}
  .frame-corner.tl{top:-4px;left:-4px}.frame-corner.tr{top:-4px;right:-4px;transform:scaleX(-1)}
  .frame-corner.bl{bottom:-4px;left:-4px;transform:scaleY(-1)}.frame-corner.br{bottom:-4px;right:-4px;transform:scale(-1,-1)}
  .frame-micro{position:absolute;left:44px;right:44px;height:7px;display:block;overflow:hidden;opacity:.72}
  .frame-micro svg{display:block;width:100%;height:100%}
  .frame-micro.top{top:2px}.frame-micro.bottom{bottom:2px}
  .paper>*:not(.watermark):not(.doc-frame),.card-paper>*:not(.watermark):not(.doc-frame){position:relative;z-index:1}
  .letterhead{display:flex;align-items:center;justify-content:space-between;gap:18px;padding-bottom:10px;border-bottom:3px double #0b1728}
  .brand{display:flex;align-items:center;gap:12px;min-width:0}
  .mark{color:#0b1728;display:grid;place-items:center;flex:0 0 auto}
  .mark svg{display:block}
  .brand strong{display:block;font-size:20px;font-weight:900;letter-spacing:.14em;line-height:1.05}
  .brand span:not(.mark){display:block;font-size:10px;font-weight:800;letter-spacing:.26em;color:#0d7c79;margin-top:4px}
  .brand small{display:block;font-size:9px;color:#6b7a8c;letter-spacing:.06em;margin-top:4px}
  .ref{text-align:right;line-height:1.4}
  .ref span{display:block;font-size:8px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#6b7a8c}
  .ref strong{display:block;font-size:14px;font-weight:900;letter-spacing:.04em;margin:2px 0 4px;font-variant-numeric:tabular-nums}
  .ref b{font-weight:800}
  .band{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-top:12px;padding:15px 20px;background:linear-gradient(120deg,#0b1728 0%,#123247 55%,#0d5d63 100%);color:#fff;box-shadow:inset 0 -2px 0 rgba(217,189,126,.55)}
  .kicker{display:block;font-size:8px;font-weight:800;letter-spacing:.22em;text-transform:uppercase;color:#d9bd7e;margin-bottom:4px}
  .band h1{margin:0;font-size:23px;font-weight:900;letter-spacing:-.01em;line-height:1.1;color:#fff}
  .band p{margin:4px 0 0;font-size:10px;color:rgba(255,255,255,.72)}
  .stamp{flex:0 0 auto;border:2px solid currentColor;border-radius:7px;padding:9px 14px;font-size:13px;font-weight:900;letter-spacing:.12em;text-transform:uppercase;transform:rotate(-4deg);line-height:1.1;text-align:center;max-width:34%}
  .stamp.tone-valid{color:#8fe0d4;background:rgba(13,124,121,.18)}
  .stamp.tone-expired{color:#ffd58a;background:rgba(154,92,0,.22)}
  .stamp.tone-invalid{color:#ffb4ad;background:rgba(161,43,43,.24)}
  .subject{display:grid;grid-template-columns:38mm minmax(0,1fr);gap:8mm;margin-top:10px;align-items:start}
  .photo-col{display:flex;flex-direction:column;align-items:center;gap:4px}
  .photo{width:36mm;height:44mm;border:2px solid #fff;border-radius:2mm;overflow:hidden;background:#eef2f7;display:grid;place-items:center;box-shadow:0 0 0 1px #b3c4d1,0 0 0 2.6mm #fff,0 0 0 3.2mm rgba(11,95,104,.32)}
  .photo-img{width:100%;height:100%;object-fit:cover;display:block}
  .photo-fallback{font-size:30px;font-weight:900;color:#fff;width:100%;height:100%;display:grid;place-items:center;background:linear-gradient(145deg,#15324e,#0b1728)}
  .photo-caption{font-size:7.5px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#0d7c79;text-align:center}
  .subject-main .label{display:block;font-size:8px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:#6b7a8c}
  .subject-main h2{margin:2px 0 2px;font-size:23px;font-weight:900;letter-spacing:-.02em;line-height:1.1;overflow-wrap:anywhere}
  .doctype{margin:0 0 8px;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#0d7c79}
  .pf-grid{display:grid;grid-template-columns:1fr 1fr;gap:4px 9px}
  .pf-row{display:grid;grid-template-columns:27mm minmax(0,1fr);align-items:baseline;gap:7px;padding:4px 7px;border:1px solid rgba(11,95,104,.2);border-left:2px solid rgba(13,124,121,.55);border-radius:4px;background:rgba(255,255,255,.88);min-width:0;box-shadow:0 1px 0 rgba(11,23,40,.03)}
  .pf-row.pf-wide{grid-column:1/-1}
  .pf-row>span{font-size:7px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#73839a;line-height:1.3}
  .pf-row>strong{font-size:10.5px;font-weight:800;color:#1b2c44;overflow-wrap:break-word;word-break:normal;line-height:1.3;font-variant-numeric:tabular-nums}
  .verify{display:grid;grid-template-columns:minmax(0,1fr) 46mm;gap:9mm;margin-top:12px;padding-top:11px;border-top:3px double #d3dfe7;align-items:start}
  .verify-main h3{margin:0 0 8px;font-size:11px;font-weight:900;letter-spacing:.12em;text-transform:uppercase;color:#0b1728}
  .result{padding:10px 12px;border-radius:6px;border:1px solid}
  .result.tone-valid{background:#f3faf6;border-color:#cfe8db}
  .result.tone-expired{background:#fffaf0;border-color:#f0dfbd}
  .result.tone-invalid{background:#fff6f5;border-color:#f0d0cc}
  .result strong{display:block;font-size:12.5px;font-weight:900}
  .result.tone-valid strong{color:#156b45}.result.tone-expired strong{color:#8a5a14}.result.tone-invalid strong{color:#9b2117}
  .result span{display:block;font-size:10px;line-height:1.5;color:#4f6074;margin-top:2px}
  .meta{display:grid;grid-template-columns:1fr 1fr;gap:6px 12px;margin-top:10px}
  .meta div{display:flex;justify-content:space-between;gap:10px;padding:6px 9px;border:1px solid #e6ecf2;border-radius:5px;background:#fafbfd;min-width:0}
  .meta span{font-size:7.5px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#73839a}
  .meta strong{font-size:10.5px;font-weight:800;text-align:right;overflow-wrap:anywhere}
  .qr{display:flex;flex-direction:column;align-items:center;text-align:center;border:0;background:transparent;padding:0;min-width:0}
  .qr img{width:34mm;height:34mm;object-fit:contain;background:#fff;border:1px solid #dbe3eb;border-radius:4px;padding:3px;display:block;margin:0 auto}
  .qr strong{display:block;font-size:8.5px;font-weight:900;letter-spacing:.14em;text-transform:uppercase;margin-top:4px}
  .qr span{display:block;font-size:7.5px;color:#075c5a;overflow-wrap:anywhere;line-height:1.4;margin-top:2px;max-width:34mm}
  .sign{display:flex;align-items:flex-end;justify-content:space-between;gap:10mm;margin-top:14px;padding:8px 10px 0;border-top:3px double #d3dfe7;background:rgba(249,252,252,.88)}
  .signature{display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-width:0}
  .signature-caption{display:block;font-size:7.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#73839a;margin-bottom:1mm}
  .signature svg{width:52mm;height:16mm;color:#14304a;display:block}
  .signature-img{display:block;max-width:56mm;max-height:18mm;object-fit:contain;margin-bottom:1mm}
  .signature strong{display:block;font-size:11px;font-weight:900}
  .signature span{display:block;font-size:9px;color:#5b6b7d;margin-top:2px;line-height:1.4}
  .signature em{display:block;font-style:normal;font-size:9px;color:#5b6b7d;margin-top:2px}
  .seal{width:32mm;height:32mm;flex:0 0 32mm;position:relative;display:grid;place-items:center}
  .seal svg{width:100%;height:100%;display:block}
  .seal .seal-rosette-svg{position:absolute;inset:-24%;width:148%;height:148%;z-index:0;pointer-events:none}
  .seal>svg:not(.seal-rosette-svg){position:relative;z-index:1}
  .notice{margin-top:12px;padding-top:10px;border-top:1px solid #dbe3eb;font-size:8.5px;line-height:1.6;color:#5b6b7d}
  .notice p{margin:0}
  .notice strong{color:#33465c}
  .strip{margin-top:8px;padding:6px 10px;border:1px solid #dbe3eb;background:#f8fafc;text-align:center;font-size:8px;font-weight:900;letter-spacing:.14em;text-transform:uppercase;color:#47596e}
  .mrz{margin-top:8px;padding:6px 8px;border:1px solid rgba(11,95,104,.28);border-left:3px solid #0c5f6b;background:rgba(244,249,249,.92);border-radius:4px;font-family:"Courier New",Courier,monospace;font-size:7.5px;line-height:1.5;letter-spacing:.03em;color:#243b53;overflow-wrap:anywhere;font-weight:700;box-shadow:inset 0 0 0 1px #fff}
  .card-paper{position:relative;overflow:hidden;background:#fff;color:#10233d;width:185mm;padding:8mm 9mm 7mm;border:1px solid #c8d4df;border-radius:3mm;box-shadow:0 18px 50px rgba(11,23,40,.14)}
  .view-card .doc-frame{inset:4mm;border-width:1px}
  .view-card .doc-frame:before{inset:2px}
  .view-card .frame-corner{width:30px;height:30px}
  .view-card .frame-micro{left:30px;right:30px;height:5px;opacity:.64}
  .view-card .letterhead{padding-bottom:8px}
  .view-card .brand strong{font-size:15px}
  .view-card .brand span:not(.mark){font-size:8px}
  .view-card .brand small{display:none}
  .view-card .mark svg{width:32px;height:32px}
  .view-card .ref strong{font-size:11px}
  .view-card .band{margin-top:8px;padding:9px 12px}
  .view-card .band h1{font-size:16px}
  .view-card .band p{font-size:8.5px}
  .view-card .kicker{font-size:7px}
  .view-card .stamp{font-size:10px;padding:6px 9px}
  .view-card .subject{grid-template-columns:24mm minmax(0,1fr);gap:5mm;margin-top:8px}
  .view-card .photo{width:22mm;height:28mm;box-shadow:0 0 0 1px #b3c4d1,0 0 0 1.4mm #fff,0 0 0 1.8mm rgba(11,95,104,.3)}
  .view-card .photo-caption{font-size:6.5px}
  .view-card .subject-main h2{font-size:16px}
  .view-card .doctype{font-size:8.5px;margin-bottom:6px}
  .view-card .pf-grid{grid-template-columns:1fr;gap:2px}
  .view-card .pf-row{grid-template-columns:32mm minmax(0,1fr);padding:3px 6px;gap:6px}
  .view-card .pf-row>span{font-size:6.5px;letter-spacing:.08em}
  .view-card .pf-row>strong{font-size:9px;overflow-wrap:normal;word-break:normal;white-space:normal}
  .view-card .signature-caption{font-size:6.5px}
  .view-card .mrz{font-size:6.5px;margin-top:6px;padding:4px 6px;line-height:1.45}
  .view-card .verify{grid-template-columns:minmax(0,1fr) 30mm;gap:5mm;margin-top:10px;padding-top:9px;align-items:start}
  .view-card .verify-main h3{font-size:9px;margin-bottom:6px}
  .view-card .result{padding:7px 9px}
  .view-card .result strong{font-size:10.5px}
  .view-card .result span{font-size:8.5px}
  .view-card .meta{gap:4px 7px;margin-top:7px}
  .view-card .meta div{padding:4px 6px}
  .view-card .meta span{font-size:6.5px}
  .view-card .meta strong{font-size:8.5px}
  .view-card .qr{padding:0}
  .view-card .qr img{width:26mm;height:26mm}
  .view-card .qr strong{font-size:7.5px;margin-top:3px}
  .view-card .qr span{font-size:6.4px;max-width:30mm;line-height:1.35}
  .view-card .sign{margin-top:10px;gap:6mm}
  .view-card .signature svg{width:38mm;height:12mm}
  .view-card .signature-img{max-width:42mm;max-height:13mm}
  .view-card .signature strong{font-size:9px}
  .view-card .signature span,.view-card .signature em{font-size:7.5px}
  .view-card .seal{width:22mm;height:22mm;flex-basis:22mm}
  .view-card .notice{margin-top:10px;padding-top:8px;font-size:7.5px}
  .view-card .strip{margin-top:7px;padding:5px 8px;font-size:7px}
  @page{size:A4;margin:0}
  @media print{
    body{background:#fff}
    .toolbar{display:none!important}
    .sheet{padding:0;display:block}
    .view{width:auto}
    body[data-view="a4"] .view-a4{display:block}
    body[data-view="card"] .view-card{display:block}
    .paper{width:210mm;height:297mm;min-height:0;box-shadow:none;margin:0}
    .card-paper{width:185mm;margin:8mm auto;box-shadow:none}
    *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  }
  @media(max-width:760px){
    .paper{width:100%;min-height:0;padding:22px 16px}
    .card-paper{width:100%;padding:18px 14px}
    .paper .doc-frame,.card-paper .doc-frame{inset:8px;border-width:1px}
    .paper .frame-corner,.card-paper .frame-corner{width:26px;height:26px}
    .paper .frame-micro,.card-paper .frame-micro{left:26px;right:26px;height:4.5px}
    .letterhead,.band,.sign{flex-wrap:wrap}
    .ref{text-align:left}
    .subject{grid-template-columns:1fr}
    .photo{width:30mm;height:37mm}
    .verify{grid-template-columns:1fr}
    .pf-grid{grid-template-columns:1fr}
    .pf-row{grid-template-columns:30mm minmax(0,1fr)}
    .view-card .pf-row{grid-template-columns:1fr;gap:1px;padding:4px 6px}
    .view-card .pf-row>span{font-size:6px}
    .view-card .pf-row>strong{font-size:9px}
    .view-card .meta{grid-template-columns:1fr}
    .view-card .meta strong{overflow-wrap:normal;word-break:normal}
    .view-card .verify{grid-template-columns:1fr;gap:8px}
    .view-card .qr{margin:0 auto}
    .paper .photo,.card-paper .photo{width:30mm;height:37mm}
  }
  </style></head><body data-view="a4">
  <header class="toolbar">
    <div class="toolbar-brand"><svg viewBox="0 0 48 48" fill="none" aria-hidden="true"><path d="M24 4 41 14v20L24 44 7 34V14L24 4Z" fill="currentColor"/><path d="m17 24.5 5 5 9.5-10" stroke="#0b1728" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg><div>Pass ID Checker<span>Verification record</span></div></div>
    <div class="toolbar-actions">
      <button type="button" data-set-view="a4">Full page (A4)</button>
      <button type="button" data-set-view="card">Compact card</button>
      <button type="button" class="primary" onclick="window.print()">Print / Save as PDF</button>
    </div>
  </header>
  <main class="sheet">
    <section class="view view-a4"><div class="paper ${isIdCard ? "is-nid" : "is-passport"}">${recordHtml(securityPaperSvg(),frameMarkup())}</div></section>
    <section class="view view-card"><div class="card-paper ${isIdCard ? "is-nid" : "is-passport"}">${recordHtml(securityPaperSvg(),frameMarkup())}</div></section>
  </main>
  <script>
  (function(){
    function setView(view){
      document.body.setAttribute("data-view",view);
      document.querySelectorAll("[data-set-view]").forEach(function(button){
        button.classList.toggle("active",button.getAttribute("data-set-view")===view);
      });
    }
    document.querySelectorAll("[data-set-view]").forEach(function(button){
      button.addEventListener("click",function(){setView(button.getAttribute("data-set-view"));});
    });
    var requested=new URLSearchParams(window.location.search).get("view");
    setView(requested==="card" ? "card" : "a4");
  })();
  </script></body></html>`;
  const blob=new Blob([cardHtml],{type:"text/html;charset=utf-8"});
  const url=URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download=`verification-record-${id||"record"}.html`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}

async function fetchJson(path, options={}){
  const response=await fetch(`${API_BASE}${path}`,{credentials:"include",headers:{"Content-Type":"application/json",...(options.headers||{})},...options});
  const data=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(data.error||"Something went wrong. Please try again.");
  return data;
}
async function fetchRecord(query){
  const id=normalizeId(query); if(!id) return null;
  try { const response=await fetchJson(`/api/records/${encodeURIComponent(id)}`); return response.record||null; }
  catch(error){ if(error.message==="Record not found") return null; throw error; }
}
async function lookup(){
  if(!els.scanInput) return;
  const code=normalizeId(els.scanInput.value);
  if(!code){ setText(els.cameraNote,"Enter a reference number first."); els.scanInput.focus(); return; }
  if(els.lookupBtn) els.lookupBtn.disabled=true; setText(els.cameraNote,"Checking record…");
  try{
    const record=await fetchRecord(code);
    showResult(record, !record);
    setText(els.cameraNote, record ? "Record verified successfully." : "No record was found for that document number.");
  }catch(error){
    showResult(null);
    setEmptyState("Verification unavailable", error.message);
    setText(els.cameraNote,error.message);
  }
  finally{ if(els.lookupBtn) els.lookupBtn.disabled=false; }
}
async function loadClient(){
  showResult(null);
  setEmptyState("Ready to verify", "Enter a reference number above to retrieve an approved record.");
  const id=new URLSearchParams(location.search).get("id");
  if(els.scanInput && id){ els.scanInput.value=normalizeId(id); updateClear(); await lookup(); }
  initClientLookup();
}
function updateClear(){ if(els.clearInput && els.scanInput) els.clearInput.classList.toggle("hidden",!els.scanInput.value); }
function initClientLookup(){
  if(!els.scanInput) return;
  els.lookupBtn?.addEventListener("click",lookup);
  els.scanInput.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();lookup();}});
  els.scanInput.addEventListener("input",updateClear);
  els.clearInput?.addEventListener("click",()=>{els.scanInput.value="";updateClear();els.scanInput.focus();showResult(null);setText(els.cameraNote,"Enter a document number to begin.");});
  els.cameraBtn?.addEventListener("click",()=>{document.querySelector(".scanner-panel")?.scrollIntoView({behavior:"smooth",block:"center"});startCamera();});
  els.startCameraBtn?.addEventListener("click",startCamera); els.stopCameraBtn?.addEventListener("click",stopCamera);
}
function stopCamera(){
  if(cameraLoop) clearTimeout(cameraLoop); cameraLoop=null; detector=null;
  if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}
  if(els.cameraFeed) els.cameraFeed.srcObject=null;
  els.cameraState&&(els.cameraState.textContent="Off");
  els.cameraPlaceholder?.classList.remove("hidden");
}
async function startCamera(){
  if(!els.cameraFeed) return;
  try{
    if(!navigator.mediaDevices?.getUserMedia) throw new Error("Camera access is not available in this browser.");
    stopCamera();
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});
    els.cameraFeed.srcObject=stream; await els.cameraFeed.play();
    els.cameraState.textContent="On"; els.cameraPlaceholder.classList.add("hidden");
    if("BarcodeDetector" in window){
      detector=new BarcodeDetector({formats:["code_128","code_39","code_93","ean_13","ean_8","upc_a","upc_e","qr_code"]});
      els.cameraNote.textContent="Point the camera at a barcode or QR code.";
      scanLoop();
    }else els.cameraNote.textContent="Your browser does not support automatic barcode detection. Use manual lookup.";
  }catch(error){ stopCamera(); els.cameraNote.textContent=error.message; }
}
async function scanLoop(){
  if(!detector || !stream) return;
  try{
    const results=await detector.detect(els.cameraFeed);
    const code=results[0]?.rawValue||"";
    if(code){
      try {
        const scannedUrl = new URL(code, window.location.origin);
        if (scannedUrl.origin === window.location.origin && scannedUrl.searchParams.get("id")) {
          stopCamera();
          window.location.href = scannedUrl.href;
          return;
        }
      } catch {}
      els.scanInput.value=code; updateClear();
      const record=await fetchRecord(code); showResult(record);
      els.cameraNote.textContent=record ? "Code detected and record verified." : "Code detected, but no approved record exists.";
      if(record) stopCamera();
    }
  }catch{}
  if(detector && stream) cameraLoop=setTimeout(scanLoop,350);
}

function renderTable(){
  if(!els.recordsTable) return;
  els.recordsTable.innerHTML=records.map(r=>`<tr><td><strong>${escapeHtml(r.fullName)}</strong></td><td>${escapeHtml(r.idNumber)}</td><td>${escapeHtml(r.country)}</td><td><span class="badge">${escapeHtml(r.status)}</span></td><td><button class="table-action table-edit" type="button" data-action="edit" data-id="${escapeHtml(r.idNumber)}">Edit</button><button class="table-action table-delete" type="button" data-action="delete" data-id="${escapeHtml(r.idNumber)}">Delete</button></td></tr>`).join("");
  els.tableEmpty?.classList.toggle("hidden",records.length>0);
  if(els.recordCount) els.recordCount.textContent=`${records.length} ${records.length===1?"record":"records"}`;
}
function fillAdminForm(record){
  if((!isAdminPage && !isAdminDashboard) || !record) return;
  els.documentType.value=isIdCardRecord(record) ? "National ID Card" : "Passport";
  els.fullName.value=record.fullName||"";
  const names=splitRecordName(record);
  if(els.surname) els.surname.value=names.surname;
  if(els.givenNames) els.givenNames.value=names.givenNames;
  updateDocumentTypeFields();
  els.idNumber.value=record.idNumber;
  els.country.value=record.country; els.nationality.value=record.nationality||""; els.sex.value=record.sex||"";
  els.dob.value=record.dob; els.placeOfBirth.value=record.placeOfBirth||""; els.issueDate.value=record.issueDate||"";
  els.expiry.value=record.expiry; els.issuingAuthority.value=record.issuingAuthority||""; els.address.value=record.address;
  els.verificationNotes.value=record.verificationNotes||"";
  els.photoUrl.value=record.photoUrl||""; if(els.photoFile) els.photoFile.value="";
  if(els.photoFormPreview){
    if(record.photoUrl){els.photoFormPreview.src=record.photoUrl;els.photoFormPreview.classList.remove("hidden");}
    else{els.photoFormPreview.removeAttribute("src");els.photoFormPreview.classList.add("hidden");}
  }
  const signature=validSignature(record.signatureUrl);
  if(els.signatureUrl) els.signatureUrl.value=signature;
  if(els.signatureFile) els.signatureFile.value="";
  if(els.signatureFormPreview){
    if(signature){els.signatureFormPreview.src=signature;els.signatureFormPreview.classList.remove("hidden");}
    else{els.signatureFormPreview.removeAttribute("src");els.signatureFormPreview.classList.add("hidden");}
  }
  els.clearSignature?.classList.toggle("hidden", !signature);
}
function setAuthState(authenticated){
  if(!isAdminPage && !isAdminDashboard) return;
  session.authenticated=authenticated;
  document.querySelectorAll(".admin-only").forEach(s=>s.classList.toggle("hidden",!authenticated));
  if(els.authNote) els.authNote.textContent=authenticated ? "Access granted. The management console is ready." : "Sign in to access the management console.";
  if(els.adminForm) els.adminForm.querySelectorAll("input,textarea,button").forEach(el=>el.disabled=!authenticated);
  if(els.adminPassword) els.adminPassword.disabled=authenticated;
  if(els.loginBtn) els.loginBtn.disabled=authenticated;
  if(els.logoutBtn) els.logoutBtn.disabled=!authenticated;
}
async function saveRecord(record){
  const isEditing = Boolean(editingRecordId);
  const path = isEditing
    ? `/api/records/${encodeURIComponent(editingRecordId)}`
    : "/api/records";
  const result=await fetchJson(path,{
    method:isEditing ? "PUT" : "POST",
    body:JSON.stringify(record)
  });
  records=result.records||records; renderTable(); renderRecord(result.record); return result.record;
}
async function removeRecord(id){
  const result=await fetchJson(`/api/records/${encodeURIComponent(id)}`,{method:"DELETE",body:"{}"});
  records=result.records||[]; renderTable();
  if(records.length){ fillAdminForm(records[0]); renderRecord(records[0]); }
  else { clearAdminForm(); renderRecord(null); }
  return result;
}
function clearAdminForm(){
  if((!isAdminPage && !isAdminDashboard) || !els.adminForm) return;
  editingRecordId = null;
  els.adminForm.reset();
  if(els.photoUrl) els.photoUrl.value="";
  if(els.photoFile) els.photoFile.value="";
  if(els.photoFormPreview){ els.photoFormPreview.removeAttribute("src"); els.photoFormPreview.classList.add("hidden"); }
  if(els.signatureUrl) els.signatureUrl.value="";
  if(els.signatureFile) els.signatureFile.value="";
  if(els.signatureFormPreview){ els.signatureFormPreview.removeAttribute("src"); els.signatureFormPreview.classList.add("hidden"); }
  els.clearSignature?.classList.add("hidden");
  updateDocumentTypeFields();
}
function readFileAsDataUrl(file){
  return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||""));reader.onerror=()=>reject(new Error("Unable to read the selected image."));reader.readAsDataURL(file);});
}
async function login(event){
  event.preventDefault(); els.loginBtn.disabled=true; els.authNote.textContent="Signing in…";
  try{
    await fetchJson("/api/login",{method:"POST",body:JSON.stringify({password:els.adminPassword.value})});
    els.adminPassword.value="";
    window.location.assign("/admin-dashboard.html");
  }catch(error){els.authNote.textContent=error.message;els.loginBtn.disabled=false;}
}
async function logout(){
  try{await fetchJson("/api/logout",{method:"POST",body:"{}"});}catch{}
  setAuthState(false);
  if(isAdminDashboard) window.location.assign("/admin.html");
}
function updateDocumentTypeFields(){
  if(!els.documentType) return;
  const isIdCard = els.documentType.value === "National ID Card";
  const showField=(input, show)=>{
    if(!input) return;
    input.required=show;
    input.closest("label")?.classList.toggle("hidden", !show);
  };
  showField(els.fullName, isIdCard);
  showField(els.surname, !isIdCard);
  showField(els.givenNames, !isIdCard);
  showField(els.address, isIdCard);
  if(els.documentNumberLabel) els.documentNumberLabel.textContent = isIdCard ? "ID card number" : "Passport number";
  if(els.countryLabel) els.countryLabel.textContent = isIdCard ? "Country of issue" : "Issuing country";
  if(els.nationalityLabel) els.nationalityLabel.textContent = "Nationality";
  if(els.issueDateLabel) els.issueDateLabel.textContent = "Date of issue";
  if(els.expiryLabel) els.expiryLabel.textContent = isIdCard ? "Expiry date" : "Date of expiry";
  if(els.authorityLabel) els.authorityLabel.textContent = "Issuing authority";
  if(els.idNumber) els.idNumber.placeholder = isIdCard ? "e.g. 19911031-01084" : "e.g. FD022044 or 19911031-01084";
  if(els.identitySectionTitle) els.identitySectionTitle.textContent = isIdCard ? "National ID Card information" : "Passport information";
  if(els.identitySectionHelp) els.identitySectionHelp.textContent = isIdCard ? "Enter the details exactly as printed on the national ID card." : "Enter the details exactly as printed on the passport.";
}

function renderAdminActions(){
  if(!isAdminPage && !isAdminDashboard) return;
  els.loginForm?.addEventListener("submit",login); els.logoutBtn?.addEventListener("click",logout); els.documentType?.addEventListener("change",updateDocumentTypeFields); updateDocumentTypeFields();
  // Show the number in its printed document format as soon as the field is left.
  els.idNumber?.addEventListener("blur",()=>{ els.idNumber.value=normalizeId(els.idNumber.value); });
  els.adminForm?.addEventListener("submit",async e=>{
    e.preventDefault(); if(!session.authenticated) return;
    const isIdCard = els.documentType.value === "National ID Card";
    const surname = isIdCard ? "" : els.surname.value.trim();
    const givenNames = isIdCard ? "" : els.givenNames.value.trim();
    const fullName = isIdCard ? els.fullName.value.trim() : [givenNames, surname].filter(Boolean).join(" ");
    const record={fullName,surname,givenNames,idNumber:normalizeId(els.idNumber.value),documentType:els.documentType.value.trim(),country:els.country.value.trim(),nationality:els.nationality.value.trim(),sex:els.sex.value.trim(),dob:els.dob.value,placeOfBirth:els.placeOfBirth.value.trim(),issueDate:els.issueDate.value,expiry:els.expiry.value,issuingAuthority:els.issuingAuthority.value.trim(),address:els.address.value.trim(),verificationNotes:els.verificationNotes.value.trim(),photoUrl:els.photoUrl.value.trim(),signatureUrl:els.signatureUrl?.value.trim()||"",status:"Approved"};
    const requiredFields = isIdCard
      ? ["fullName","idNumber","documentType","country","nationality","sex","dob","placeOfBirth","issueDate","expiry","issuingAuthority","address"]
      : ["surname","givenNames","idNumber","documentType","country","nationality","sex","dob","placeOfBirth","issueDate","expiry","issuingAuthority"];
    if(requiredFields.some(field=>!record[field])){els.authNote.textContent="Please complete all required fields before saving.";return;}
    if(!isValidDocumentNumber(record.idNumber)){els.authNote.textContent=DOCUMENT_NUMBER_ERROR;els.idNumber?.focus();return;}
    if(record.signatureUrl && !validSignature(record.signatureUrl)){els.authNote.textContent="Upload the signature as a PNG or JPEG image up to 300 KB.";return;}
    try{const saved=await saveRecord(record);editingRecordId=saved.idNumber;fillAdminForm(saved);els.authNote.textContent="Record saved successfully.";}catch(error){els.authNote.textContent=error.message;}
  });
  els.photoFile?.addEventListener("change",async e=>{
    const file=e.target.files?.[0]; if(!file) return;
    if(file.size>2*1024*1024){els.authNote.textContent="Please choose an image smaller than 2 MB.";e.target.value="";return;}
    try{const data=await readFileAsDataUrl(file);els.photoUrl.value=data;els.photoFormPreview.src=data;els.photoFormPreview.classList.remove("hidden");els.authNote.textContent="Photo loaded. Save the record to store it.";}
    catch(error){els.authNote.textContent=error.message;}
  });
  els.photoUrl?.addEventListener("input",()=>{const v=els.photoUrl.value.trim();if(v){els.photoFormPreview.src=v;els.photoFormPreview.classList.remove("hidden")}else els.photoFormPreview.classList.add("hidden")});
  els.signatureFile?.addEventListener("change",async e=>{
    const file=e.target.files?.[0]; if(!file) return;
    if(!["image/png","image/jpeg"].includes(file.type)){els.authNote.textContent="Please choose a PNG or JPEG signature image.";e.target.value="";return;}
    if(file.size>300*1024){els.authNote.textContent="Please choose a signature image smaller than 300 KB.";e.target.value="";return;}
    try{
      const data=await readFileAsDataUrl(file);
      els.signatureUrl.value=data;
      if(els.signatureFormPreview){els.signatureFormPreview.src=data;els.signatureFormPreview.classList.remove("hidden");}
      els.clearSignature?.classList.remove("hidden");
      els.authNote.textContent="Signature loaded. Save the record to store it with this record.";
    }catch(error){els.authNote.textContent=error.message;}
  });
  els.clearSignature?.addEventListener("click",()=>{
    if(els.signatureUrl) els.signatureUrl.value="";
    if(els.signatureFile) els.signatureFile.value="";
    if(els.signatureFormPreview){els.signatureFormPreview.removeAttribute("src");els.signatureFormPreview.classList.add("hidden");}
    els.clearSignature.classList.add("hidden");
    els.authNote.textContent="Signature removed. Save the record to use the plain signature line.";
  });
  els.clearForm?.addEventListener("click",()=>{clearAdminForm();els.authNote.textContent="Form cleared. Enter the details for a new record.";});
  els.recordsTable?.addEventListener("click",async e=>{
    const button=e.target.closest("button[data-action]");
    if(!button) return;
    const id=button.dataset.id||"";
    if(!id) return;
    if(button.dataset.action==="edit"){
      const record=records.find(r=>normalizeId(r.idNumber)===normalizeId(id));
      if(record){editingRecordId=record.idNumber;fillAdminForm(record);renderRecord(record);els.authNote.textContent=`Editing ${record.fullName}.`;els.fullName?.focus();}
      return;
    }
    if(button.dataset.action==="delete"){
      const record=records.find(r=>normalizeId(r.idNumber)===normalizeId(id));
      const name=record?.fullName||id;
      if(!window.confirm(`Delete the approved record for ${name}? This will immediately remove it from public verification.`)) return;
      button.disabled=true;
      try{await removeRecord(id);els.authNote.textContent="Record deleted successfully.";}
      catch(error){els.authNote.textContent=error.message;button.disabled=false;}
    }
  });
}
async function loadAdmin(){
  try{
    session=await fetchJson("/api/session");
    setAuthState(Boolean(session.authenticated));
    if(session.authenticated && isAdminPage && !isAdminDashboard){
      window.location.replace("/admin-dashboard.html");
      return;
    }
    if(session.authenticated){
      const response=await fetchJson("/api/records");
      records=response.records||[]; renderTable();
      const initial=records[0];
      if(initial){ editingRecordId=initial.idNumber; renderRecord(initial); fillAdminForm(initial); }
      else { clearAdminForm(); renderRecord(null); }
    } else {
      clearAdminForm();
      if(isAdminDashboard){ window.location.replace("/admin.html"); return; }
    }
  }catch(error){
    setAuthState(false);
    if(isAdminDashboard){ window.location.replace("/admin.html"); return; }
    if(els.authNote)els.authNote.textContent=error.message;
  }
}
renderAdminActions();
if(isAdminPage || isAdminDashboard) loadAdmin(); else loadClient();

if(els.downloadVerificationBtn){ els.downloadVerificationBtn.addEventListener("click",()=>{ const id=normalizeId(els.resultCheckedId?.textContent||""); const record=records.find(r=>normalizeId(r.idNumber)===id); if(record) downloadVerificationSummary(record); else fetchRecord(id).then(downloadVerificationSummary).catch(()=>{}); }); }
