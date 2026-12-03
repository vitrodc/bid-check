/* Reads certificate details out of a file's text: which standard, rating, issuing
   body, certificate number, issue and expiry dates. Everything here is a DETECTION,
   shown as unconfirmed until an editor checks it against the file. When a value is
   unclear it is left empty rather than guessed: a slash date such as 05/06/2027 can be
   read two ways, so it is reported as ambiguous instead of filled in. */

export const STANDARDS = [
  ["ISO/IEC 27001", /\bISO\s*\/?\s*(?:IEC\s*)?27001\b/i],
  ["ISO/IEC 27017", /\bISO\s*\/?\s*(?:IEC\s*)?27017\b/i],
  ["ISO/IEC 27018", /\bISO\s*\/?\s*(?:IEC\s*)?27018\b/i],
  ["ISO/IEC 27701", /\bISO\s*\/?\s*(?:IEC\s*)?27701\b/i],
  ["ISO/IEC 20000-1", /\bISO\s*\/?\s*(?:IEC\s*)?20000(?:-1)?\b/i],
  ["ISO 9001", /\bISO\s*9001\b/i],
  ["ISO 14001", /\bISO\s*14001\b/i],
  ["ISO 45001", /\bISO\s*45001\b/i],
  ["ISO 50001", /\bISO\s*50001\b/i],
  ["ISO 22301", /\bISO\s*22301\b/i],
  ["TIA-942", /\b(?:ANSI\s*\/\s*)?TIA[\s-]*942\b/i],
  ["Uptime Institute Tier", /\bUptime\s+Institute\b/i],
  ["PCI DSS", /\bPCI[\s-]*DSS\b/i],
  ["SOC 2", /\bSOC\s*2\b/],
  ["SOC 1", /\bSOC\s*1\b/],
  ["LEED", /\bLEED\b/],
];

export const ISSUERS = [
  ["TÜV SÜD", /\bT(?:Ü|UE|U)V\s*S(?:Ü|UE|U)D\b/i],
  ["TÜV Rheinland", /\bT(?:Ü|UE|U)V\s*Rheinland\b/i],
  ["TÜV NORD", /\bT(?:Ü|UE|U)V\s*NORD\b/i],
  ["BSI", /\bBSI\b/],
  ["SGS", /\bSGS\b/],
  ["Bureau Veritas", /\bBureau\s+Veritas\b/i],
  ["DNV", /\bDNV(?:\s*GL)?\b/],
  ["Intertek", /\bIntertek\b/i],
  ["LRQA", /\bLRQA\b|\bLloyd'?s\s+Register\b/i],
  ["Uptime Institute", /\bUptime\s+Institute\b/i],
  ["EPI", /\bEPI\s+Certification\b|\bEPI\b/],
  ["Certification International", /\bCertification\s+International\b/i],
  ["TÜV", /\bT(?:Ü|UE)V\b/i],
];

const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const MON = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

const DATE_PATTERNS = [
  // 2027-03-14, 2027/03/14
  [/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/g, (m) => ymd(+m[1], +m[2], +m[3])],
  // 14 March 2027, 14th of March, 2027, 14-Mar-2027
  [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?[\\s-]+${MON}\\.?[\\s,-]+(\\d{4})\\b`, "gi"), (m) => ymd(+m[3], MONTHS[m[2].toLowerCase()], +m[1])],
  // March 14, 2027
  [new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "gi"), (m) => ymd(+m[3], MONTHS[m[1].toLowerCase()], +m[2])],
  // 14.03.2027: day first, the European form certification bodies use
  [/\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/g, (m) => ymd(+m[3], +m[2], +m[1])],
  // 14/03/2027 or 03/14/2027: only certain when one side is above 12
  [/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, (m) => {
    const a = +m[1], b = +m[2];
    if (a > 12 && b <= 12) return ymd(+m[3], b, a);
    if (b > 12 && a <= 12) return ymd(+m[3], a, b);
    if (a === b) return ymd(+m[3], a, b);
    return { ambiguous: m[0] };
  }],
];

function ymd(y, m, d) {
  if (!m || m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return { iso: dt.toISOString().slice(0, 10) };
}

const EXPIRY_KW = /(expir\w*(?:\s+(?:date|on))?|valid\s+(?:until|till|thru|through|to|up\s+to)|valid\s*until|until|till|through)\W{0,40}$/i;
const ISSUE_KW = /(date\s+of\s+(?:issue|certification|registration|approval)|issue\s+date|issued(?:\s+on)?|issuance|effective(?:\s+(?:date|from))?|valid\s+from|validity(?:\s+period)?|certified\s+since|original\s+(?:issue|approval|certification)(?:\s+date)?|initial\s+(?:issue|certification)(?:\s+date)?|dated)\W{0,40}$/i;

export function findDates(text) {
  const found = [];
  for (const [re, fn] of DATE_PATTERNS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) {
      const r = fn(m);
      if (!r) continue;
      if (found.some((f) => m.index < f.end && m.index + m[0].length > f.start)) continue;
      found.push({ ...r, raw: m[0], start: m.index, end: m.index + m[0].length });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

export function detectCertificate(text, path = "") {
  const t = String(text || "").replace(/\s+/g, " ");
  const name = String(path).split("/").pop() || "";
  const hay = name + " " + t.slice(0, 20000);

  const standards = STANDARDS.filter(([, re]) => re.test(hay)).map(([id]) => id);
  let rating = null;
  const tia = hay.match(/\bRated[\s-]*([1-4]|I{1,3}V?|IV)\b/i);
  if (tia && standards.includes("TIA-942")) rating = "Rated-" + romanToInt(tia[1]);
  const tier = hay.match(/\bTier\s+(I{1,3}V?|IV|[1-4])\b/i);
  if (!rating && tier && (standards.includes("Uptime Institute Tier") || standards.includes("TIA-942"))) {
    const stage = hay.match(/\b(Design\s+Documents|Constructed\s+Facility|Operational\s+Sustainability)\b/i);
    rating = "Tier " + ["", "I", "II", "III", "IV"][romanToInt(tier[1])] + (stage ? " " + titleCase(stage[1]) : "");
  }

  const issuerHit = ISSUERS.find(([, re]) => re.test(t.slice(0, 20000)));
  const issuer = issuerHit ? issuerHit[0] : null;

  // "Certificate No. 12 100 54321 TMS" -> "12 100 54321": later words join only if they start with a digit.
  const no = t.match(/\b(?:certificate|certification|cert\.?|registration|reg\.?|license|licence)\s*(?:no\.?|number|num\.?|#)\s*[:.\-]?\s*([A-Z0-9][A-Z0-9\-/.]*(?:\s[0-9][A-Z0-9\-/.]*){0,3})/i);
  const certNo = no && /\d/.test(no[1]) ? no[1].replace(/[.\-/]+$/, "").slice(0, 60) : null;

  let issued = null;
  let expires = null;
  const ambiguousDates = [];
  for (const d of findDates(t.slice(0, 20000))) {
    const before = t.slice(Math.max(0, d.start - 70), d.start);
    const isExp = EXPIRY_KW.test(before);
    const isIss = !isExp && ISSUE_KW.test(before);
    if (d.ambiguous) {
      if (isExp || isIss) ambiguousDates.push(d.ambiguous);
      continue;
    }
    if (isExp && !expires) expires = d.iso;
    else if (isIss && !issued) issued = d.iso;
  }

  const isCertificate =
    /certific|\bcert\b/i.test(name) ||
    (standards.length > 0 && /\bcertific/i.test(t.slice(0, 6000))) ||
    (standards.length > 0 && /certific|\bcerts?\b/i.test(path));

  return {
    isCertificate,
    standards,
    standard: standards[0] || null,
    rating,
    issuer,
    certNo,
    issued,
    expires,
    ambiguousDates,
  };
}

function romanToInt(s) {
  const r = { I: 1, II: 2, III: 3, IV: 4 };
  return r[String(s).toUpperCase()] || +s || 0;
}
function titleCase(s) {
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\s+/g, " ");
}

/* Coarse grouping of a file for filtering. */
export function classify(path, text, cert) {
  if (cert && cert.isCertificate) return "certificate";
  const p = path.toLowerCase();
  if (/\.(dwg|dxf|rvt|vsdx?)$/.test(p) || /\b(floor\s*plan|layout|drawing|single[\s-]*line|sld|elevation|site\s*plan)\b/.test(p)) return "plan";
  if (/spec|datasheet|data\s*sheet|brochure/.test(p)) return "specification";
  return "document";
}
