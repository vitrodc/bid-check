/* Matches a data center clause to rows of the site specifications grid (specsheet.js)
   and drafts an answer for the selected sites in two ways:
   - Figures (TOPICS with cmp): the clause states a figure next to the topic (N+1,
     15 minutes, 600 mm, 99.99%, 23 +/- 2 deg C) and each site's value states one too.
   - Capabilities (RULES): wording in the clause that a known proof covers, for example
     "concurrently maintainable" is what a TIA-942 Rated 3 rating certifies. The rules
     encode presales judgement and are listed in the app for presales to review.
   Anything else is shown to the reviewer without a draft. A draft is only a
   suggestion; nothing is saved until a reviewer accepts it. */

/* clause: tested on the requirement text. key: the words the clause's figure should
   follow. row: tested on the row's label parts. cmp: how to compare, or none (shown only). */
export const TOPICS = [
  { id: "ups-config", label: "UPS configuration", clause: /\bUPS\b|uninterruptible/i, key: /\bUPS\b|uninterruptible/i, row: [/\bUPS\b|uninterruptible/i, /config|redundan/i], cmp: "redundancy" },
  { id: "ups-time", label: "UPS duration", clause: /\bUPS\b|uninterruptible|battery/i, key: /\bUPS\b|uninterruptible|battery|autonomy/i, row: [/\bUPS\b|uninterruptible|batter/i, /duration|autonomy|back-?up time|batter(?:y|ies)\s+time/i], cmp: "minutes" },
  { id: "gen-config", label: "Generator configuration", clause: /generat|gen-?set/i, key: /generat|gen-?set/i, row: [/generat|gen-?set/i, /config|redundan/i], cmp: "redundancy" },
  { id: "gen-time", label: "Generator run time", clause: /generat|gen-?set|\bfuel\b|diesel/i, key: /generat|gen-?set|\bfuel\b|diesel|refuel/i, row: [/generat|gen-?set|fuel/i, /duration|continuous|autonomy|fuel|run\s*time/i], cmp: "minutes" },
  { id: "power-feed", label: "Utility power", clause: /substation|utility (?:power|feed|supply)|dual (?:power )?feed|redundant (?:power )?feed|power (?:feed|grid)|transformer/i, row: [/substation|utility|feed|receiving|transformer|incoming/i] },
  { id: "cooling", label: "Cooling", clause: /cooling|\bCRAC\b|\bCRAH\b|air[- ]?condition|\bHVAC\b|chiller|precision air/i, key: /cooling|\bCRAC\b|\bCRAH\b|air[- ]?condition|\bHVAC\b|chiller|precision air/i, row: [/cool|\bCRAC\b|\bCRAH\b|air[- ]?condition|chiller/i], cmp: "redundancy" },
  { id: "environment", label: "Temperature and humidity", clause: /temperature|humidity|ASHRAE/i, row: [/temperature|humidity|ASHRAE/i] },
  { id: "fire", label: "Fire protection", clause: /\bfire\b|suppression|FM-?200|novec|sprinkler|smoke detect|VESDA|pre-?action/i, row: [/\bfire\b|suppress|FM-?200|novec|sprinkler|smoke|VESDA|pre-?action/i] },
  { id: "raised-floor", label: "Raised floor height", clause: /raised[- ]floor|access floor|raised-?access/i, key: /raised[- ]floor|access floor|height/i, row: [/raised floor|access floor|floor height/i], cmp: "mm" },
  { id: "floor-load", label: "Floor loading", clause: /floor (?:load|loading)|loading capacity|load(?:ing)? (?:bearing|capacity)|kg\s*\/\s*(?:sq\.?\s*m|sqm|m2|m²)|kn\s*\/\s*m|\bpsf\b/i, key: /load/i, row: [/load/i, /floor|slab/i], cmp: "load" },
  { id: "ceiling", label: "Clear height", clause: /ceiling height|clear height|slab[- ]to[- ]slab/i, row: [/ceiling|clear height|slab[- ]to[- ]slab/i] },
  { id: "racks", label: "Racks", clause: /\brack|cabinet/i, row: [/\brack|cabinet/i] },
  { id: "rack-power", label: "Power per rack", clause: /kw\s*(?:per|\/)\s*(?:rack|cabinet)|power density|per rack/i, row: [/\bkw\b|power density|per rack/i] },
  { id: "access", label: "Access security", clause: /biometric|access control|mantrap|man-trap|anti-?tailgat|turnstile|security guard|guards?\b|\bkey ?card|proximity card/i, row: [/biometric|access|mantrap|man-trap|tailgat|turnstile|guard|card/i] },
  { id: "cctv", label: "CCTV", clause: /\bCCTV\b|surveillance|camera|video record/i, row: [/\bCCTV\b|surveillance|camera|video/i] },
  { id: "staff", label: "On-site staff", clause: /remote hands|smart hands|\bNOC\b|network operations? cent|on-?site (?:support|staff|personnel|engineer|technical)|24\s*[x×\/]\s*7/i, row: [/remote hands|smart hands|\bNOC\b|staff|personnel|operation|engineer|24\s*[x×\/]\s*7/i] },
  { id: "carriers", label: "Carriers and connectivity", clause: /carrier|telco|\bISPs?\b|fib(?:er|re)|meet-?me|cross-?connect|diverse (?:path|entr|route)|telecom/i, row: [/carrier|telco|\bISPs?\b|fib(?:er|re)|meet-?me|cross-?connect|entr(?:y|ance)|telecom/i] },
  { id: "ix", label: "Internet exchange", clause: /internet exchange|\bIX\b|PhOpenIX|peering/i, row: [/\bIX\b|exchange|peering/i] },
  { id: "sla", label: "Service level", clause: /\d{2}(?:\.\d+)?\s*%[^.;]{0,80}(?:uptime|availab)|(?:uptime|availab|service level)[^.;]{0,80}\d{2}(?:\.\d+)?\s*%/i, key: /uptime|availab|service level|\bSLA\b/i, row: [/service level|\bSLA\b|availab|uptime/i], cmp: "pct" },
  { id: "temp-range", label: "Temperature range", clause: /temperature/i, key: /temperature|deg|°/i, row: [/range of temperature|temperature range/i], cmp: "range" },
  { id: "rh-range", label: "Humidity range", clause: /humidity|\bRH\b/i, key: /humidity|\bRH\b/i, row: [/range of humidity|humidity range/i], cmp: "range" },
  { id: "cctv-retention", label: "CCTV retention", clause: /(?:cctv|camera|video)[^.]{0,120}(?:retention|recordings?|retain|stored)|(?:retention|recordings?)[^.]{0,80}(?:cctv|camera|video)/i, key: /retention|recordings?|retain|stored/i, row: [/retention/i], cmp: "minutes" },
  { id: "pue", label: "PUE (Power Usage Effectiveness)", clause: /\bPUE\b|power usage effectiveness/i, row: [/\bPUE\b|power usage/i] },
  { id: "office", label: "Office and DR seats", clause: /\bseats?\b|work ?stations?|work area|office space|meeting room|war room|\bDR\b (?:site|seat|facility|office)/i, row: [/seat|work ?station|work area|office|meeting|recovery/i] },
  { id: "parking", label: "Parking", clause: /parking/i, row: [/parking/i] },
  { id: "location", label: "Location", clause: /(?<!co-?)\blocat(?:ed|ion)\b|(?:site|physical|facility) address|kilomet|\bkm\b|flood|fault ?line|seismic|earthquake|hazard/i, row: [/address|\bcity\b|location|flood|fault|seismic|elevation|hazard/i] },
  { id: "freight", label: "Loading bay and lifts", clause: /freight|loading (?:dock|bay|area)|service (?:elevator|lift)|cargo lift/i, row: [/freight|loading (?:dock|bay|area)|elevator|\blift\b/i] },
];

const UNKNOWN = /no data|\bn\/?a\b|\btb[ad]\b|to be (?:confirmed|determined)|not available|unknown/i;

/* ---------- parsers ---------- */
const REDUNDANCY = [
  [/2\s*\(\s*N\s*\+\s*1\s*\)|2N\s*\+\s*1/i, 5, "2N+1"],
  [/\b2\s*N\b/i, 4, "2N"],
  [/\bN\s*\+\s*2\b/i, 3, "N+2"],
  [/\bN\s*\+\s*1\b/i, 2, "N+1"],
  [/\bN\b(?![\/+]|\s*\+)/, 1, "N"],
];
/* All redundancy levels written in s, weakest first. */
export function redundancyLevels(s) {
  let t = String(s || "");
  const out = [];
  for (const [re, rank, name] of REDUNDANCY) {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    if (g.test(t)) {
      out.push({ rank, name });
      t = t.replace(g, " ");
    }
  }
  return out.sort((a, b) => a.rank - b.rank);
}

const num = (s) => Number(String(s).replace(/,/g, ""));
const DURATION = /(\d[\d,]*(?:\.\d+)?)\s*(?:\(\d+\)\s*)?(?:-\s*)?(min(?:ute)?s?\b|min\.|hrs?\b|hours?\b|days?\b|weeks?\b|months?\b)/gi;
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30 };
// "six (6) months" and "Seventy (70)" read as their figures
const digits = (s) => String(s || "").replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty)\b(?:\s*\(\d+\))?/gi, (w, x) => String(WORDS[x.toLowerCase()]));
const unitMin = (u) => (u.startsWith("min") ? 1 : u.startsWith("d") ? 1440 : u.startsWith("w") ? 10080 : u.startsWith("mo") ? 43200 : 60);
export function minutesIn(s) {
  return [...digits(s).matchAll(DURATION)].map((m) => num(m[1]) * unitMin(m[2].toLowerCase()));
}
/* Durations that read as a run time, leaving out intervals and response times
   ("tested every 30 days", "replaced within 4 hours"). */
const NOT_RUN = /\b(?:every|within|interval|test(?:ed|ing)?|mainten\w*|response|respond|warrant\w*|deliver\w*|after|per|monthly|weekly|annual\w*|restor\w*|repair\w*)\b[^.;]{0,30}$/i;
export function runTimes(s) {
  const t = digits(s);
  return [...t.matchAll(DURATION)]
    .filter((m) => !NOT_RUN.test(t.slice(Math.max(0, m.index - 40), m.index)))
    .map((m) => num(m[1]) * unitMin(m[2].toLowerCase()));
}
const LENGTH = /(\d[\d,]*(?:\.\d+)?)\s*(mm\b|millimet(?:er|re)s?\b|cm\b|centimet(?:er|re)s?\b|m\b(?![²2])|met(?:er|re)s?\b|in(?:ch(?:es)?)?\b|")/gi;
export function mmIn(s) {
  return [...String(s || "").matchAll(LENGTH)].map((m) => {
    const u = m[2].toLowerCase();
    const f = u.startsWith("mm") || u.startsWith("milli") ? 1 : u.startsWith("c") ? 10 : u === '"' || u.startsWith("in") ? 25.4 : 1000;
    return num(m[1]) * f;
  });
}
const AREA = String.raw`(?:sq\.?\s*m(?:eters?|etres?)?\b|sqm\b|m2\b|m²|square met(?:er|re)s?)`;
const LOAD = new RegExp(
  String.raw`(\d[\d,]*(?:\.\d+)?)\s*(kg\s*\/\s*${AREA}|kn\s*\/\s*${AREA}|(?:t|tons?|tonnes?)\s*\/\s*${AREA}|psf\b|lbs?\s*\/\s*(?:sq\.?\s*ft|ft2|ft²))`,
  "gi",
);
export function loadIn(s) {
  return [...String(s || "").matchAll(LOAD)].map((m) => {
    const u = m[2].toLowerCase();
    const f = u.startsWith("kg") ? 1 : u.startsWith("kn") ? 101.97 : u.startsWith("t") ? 1000 : 4.8824;
    return Math.round(num(m[1]) * f);
  });
}
export const pctIn = (s) => {
  const t = String(s || "").trim();
  // a percentage cell read as a fraction: 0.9999 is 99.99%
  if (/^0\.9\d*$/.test(t)) return [Math.round(Number(t) * 1e6) / 1e4];
  return [...t.matchAll(/(\d{2,3}(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1])).filter((x) => x >= 90 && x <= 100);
};

/* Ranges such as "23degC +/-2", "50% RH +/-10" or "18 to 27 deg C", as [low, high]. */
export function rangesIn(s) {
  const t = String(s || "");
  const out = [];
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|°\s*C|deg\.?\s*C|degC|°)?\s*(?:RH)?\s*(?:\+\s*\/\s*-|±|\+-)\s*(\d+(?:\.\d+)?)/gi))
    out.push([Number(m[1]) - Number(m[2]), Number(m[1]) + Number(m[2])]);
  if (!out.length)
    for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|°\s*C|deg\.?\s*C|degC)?\s*(?:to|-|–)\s*(\d+(?:\.\d+)?)\s*(?:%|°|deg)/gi))
      out.push([Number(m[1]), Number(m[2])]);
  return out;
}

const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4 };
/* { level: 1-4, kind } from text such as "Tier III Certified (Uptime Institute)" or
   "TIA-942 Rated 3 Design Certified". kind: "certified" (facility or constructed),
   "design" (design certified), "equivalent" (built to the standard, not certified) or
   "stated". Presales counts design certification as compliance. */
export function tierIn(s) {
  const t = String(s || "");
  const m = t.match(/\btier\s*[- ]?\s*(iv|iii|ii|i|[1-4])\b/i) || t.match(/\brated[- ]?\s*([1-4])\b/i) || t.match(/TIA[- ]?942[^.\n;]{0,25}?\b(?:level|rating|tier)?\s*-?\s*([1-4])\b/i);
  if (!m) return null;
  const v = m[1].toLowerCase();
  const level = ROMAN[v] || Number(v);
  const kind = /equivalent|compliant|built to|based on|aligned/i.test(t) ? "equivalent" : /certif/i.test(t) ? (/design/i.test(t) ? "design" : "certified") : /design/i.test(t) ? "equivalent" : "stated";
  return { level, kind };
}
const ROMAN_OUT = ["", "I", "II", "III", "IV"];

/* The clause's figure for a topic: looked for in the 160 characters after each mention
   of the topic's key words, then in the same sentence before it ("2N configuration for
   UPS"), so "UPS ... 15 minutes; generator ... 24 hours" gives each topic its own figure. */
function windows(text, key) {
  const t = String(text || "");
  if (!key) return [t];
  const g = new RegExp(key.source, "gi");
  const ms = [...t.matchAll(g)];
  const after = ms.map((m) => t.slice(m.index, m.index + 160 + m[0].length));
  const before = ms.map((m) => {
    const b = t.slice(Math.max(0, m.index - 120), m.index);
    const cut = Math.max(b.lastIndexOf(". "), b.lastIndexOf(";"));
    return cut >= 0 ? b.slice(cut + 1) : b;
  });
  return [...after, ...before];
}
const first = (text, key, parse) => {
  for (const w of windows(text, key)) {
    const v = parse(w);
    if (v && (!Array.isArray(v) || v.length)) return Array.isArray(v) ? v[0] : v;
  }
  return null;
};

/* ---------- comparators: (clause text, topic) -> need, (value, need) -> { ok, have } ---------- */
const CMP = {
  redundancy: {
    need: (t, k) => {
      const l = first(t, k, (w) => redundancyLevels(w).sort((a, b) => b.rank - a.rank));
      return l && l.rank > 1 ? l : null; // a bare "N" in a clause is not a requirement
    },
    check(v, need) {
      const l = redundancyLevels(v);
      if (!l.length) return { ok: null };
      return { ok: l[0].rank >= need.rank, have: l[0].name };
    },
    show: (need) => need.name,
  },
  minutes: {
    need: (t, k) => first(t, k, runTimes),
    check(v, need) {
      const l = minutesIn(v);
      if (!l.length) return { ok: null };
      return { ok: Math.min(...l) >= need, have: fmtMin(Math.min(...l)) };
    },
    show: (need) => fmtMin(need),
  },
  mm: {
    need: (t, k) => first(t, k, mmIn),
    check(v, need) {
      const l = mmIn(v);
      if (!l.length) return { ok: null };
      return { ok: l[0] >= need, have: `${fmtNum(l[0])} mm` };
    },
    show: (need) => `${fmtNum(need)} mm`,
  },
  load: {
    need: (t, k) => first(t, k, loadIn),
    check(v, need) {
      const l = loadIn(v);
      if (!l.length) return { ok: null };
      return { ok: l[0] >= need, have: `${fmtNum(l[0])} kg/m²` };
    },
    show: (need) => `${fmtNum(need)} kg/m²`,
  },
  pct: {
    need: (t, k) => first(t, k, pctIn),
    check(v, need) {
      const l = pctIn(v);
      if (!l.length) return { ok: null };
      return { ok: l[0] >= need, have: `${l[0]}%` };
    },
    show: (need) => `${need}%`,
  },
  range: {
    need: (t, k) => first(t, k, rangesIn),
    check(v, need) {
      const l = rangesIn(v);
      if (!l.length) return { ok: null };
      const [lo, hi] = l[0];
      return { ok: lo >= need[0] - 1e-9 && hi <= need[1] + 1e-9, have: `${fmtNum(lo)} to ${fmtNum(hi)}` };
    },
    show: (need) => `${fmtNum(need[0])} to ${fmtNum(need[1])}`,
  },
};
const fmtNum = (n) => Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 });
function fmtMin(m) {
  if (m >= 1440 && m % 1440 === 0) return `${m / 1440} day${m === 1440 ? "" : "s"}`;
  if (m >= 60 && m % 60 === 0) return `${m / 60} hour${m === 60 ? "" : "s"}`;
  return `${fmtNum(m)} minutes`;
}

/* ---------- matching ---------- */
const rowText = (row) => row.label.join(" · ");
/* A short name for a row, e.g. "UPS: Configuration": the last two label parts that are
   names rather than descriptions. */
export function rowItem(row) {
  const names = row.label.filter((x) => x.length <= 50 && !/\.\s*$/.test(x) && !/^(?:#REF!|\d+|-|n|i)$/i.test(x));
  return (names.length ? names : row.label).slice(-2).join(": ");
}

/* The topics a clause touches, each with its matching rows. */
export function matchTopics(text, grid) {
  if (!grid || !grid.rows) return [];
  const out = [];
  for (const t of TOPICS) {
    if (!t.clause.test(text)) continue;
    const rows = grid.rows.filter((r) => t.row.every((re) => re.test(rowText(r))));
    if (rows.length) out.push({ topic: t, rows });
  }
  return out;
}

/* Rows to show for a clause, without repeats, at most max. */
export function matchRows(text, grid, max = 6) {
  const seen = new Set();
  const out = [];
  for (const m of matchTopics(text, grid))
    for (const r of m.rows) {
      const k = rowText(r);
      if (!seen.has(k) && out.length < max) seen.add(k), out.push(r);
    }
  return out;
}

const BASIS_VALUE = /full load|\bdesign\b|\brated\b|nameplate/i;
const BASIS_CLAUSE = /\b(?:IT|client|customer|actual|critical|equipment)\s+load\b|client rack|\bper rack\b/i;

const RANK = { comply: 0, partial: 1, clarify: 2, "not-comply": 3 };
export const worse = (a, b) => (RANK[a] >= RANK[b] ? a : b);

/* ---------- values as people read them ---------- */
/* Cleans a cell for display: fractions written as percentages, Wingdings leftovers
   ("n Email" is a ticked box followed by "Email"). */
export function showValue(v) {
  let t = String(v || "").trim();
  if (/^0\.9\d*$/.test(t)) return `${Math.round(Number(t) * 1e6) / 1e4}%`;
  t = t.replace(/^[nqi]\s+(?=[A-Z(])/, "");
  return t.replace(/\s*\n\s*/g, "; ");
}

const NEG = /^(?:no\b|none\b|not\s+(?:installed|available|provided)|-$|prohibited|for future)/i;
const MAYBE = /optional|negotiable|customi[sz]e|upon request|extra charge|as an option|individual quotation/i;
/* true, false, "clarify" (offered as an option or at extra charge) or null (unclear). */
function affirm(value, yes) {
  const t = showValue(value);
  if (!t || /^(?:n\/a|not applicable|landlord owned)\b/i.test(t)) return null;
  if (NEG.test(t)) return false;
  if (MAYBE.test(t)) return "clarify";
  if (/^yes\b/i.test(t) || /^24\s*x\s*7/i.test(t)) return true;
  if (UNKNOWN.test(t)) return null;
  if (yes) return yes.every((re) => re.test(t)) ? true : null;
  return true;
}

const findRow = (grid, spec) => grid.rows.find((r) => spec.every((re) => re.test(rowText(r))));

/* Tier or Rated level of a site, best of the TIA-942 and Uptime Institute rows.
   only: restrict to "tia" or "uptime" when the clause names one body. */
const KIND_RANK = { certified: 3, design: 3, equivalent: 1, stated: 1 };
function siteTier(grid, site, only) {
  let best = null;
  for (const r of grid.rows) {
    const t = rowText(r);
    if (!/\bTIA\b|uptime|\btier\b|\brated\b/i.test(t)) continue;
    if (only === "tia" && !/\bTIA\b/i.test(t)) continue;
    if (only === "uptime" && !/uptime/i.test(t)) continue;
    const x = tierIn(r.values[site]);
    if (!x) continue;
    if (!best || KIND_RANK[x.kind] * 10 + x.level > KIND_RANK[best.kind] * 10 + best.level) best = { ...x, value: r.values[site] };
  }
  return best;
}
function tierResult(grid, site, level, only) {
  const x = siteTier(grid, site, only);
  if (!x) return { site, ok: null, value: "" };
  const have = showValue(x.value);
  if (x.level < level) return { site, ok: false, have, value: x.value };
  return { site, ok: x.kind === "certified" || x.kind === "design" ? true : "clarify", have, value: x.value };
}
const tierBody = (text) => (/uptime/i.test(text) && !/TIA/i.test(text) ? "uptime" : /TIA/i.test(text) && !/uptime/i.test(text) ? "tia" : null);

/* Proof kinds:
   tier: n            the site's TIA-942 or Uptime rating is at least n (design certified counts)
   rows: [[re...]]    each listed row says yes for the site (yes: what the value must name)
   count: [re...], min: number of rows that must say yes (read from the clause when it states one)
   kva: true          the "~N kVA/rack" row for the clause's kW per rack
   register: re       a certificate file for the site, by file name (hazard and structural)
   The clause pattern is tested on the requirement text. */
export const RULES = [
  { id: "concurrent", label: "Concurrently maintainable, no single point of failure", clause: /concurrent(?:ly)?[\s-]+maintain|maintenance(?: and testing)? without (?:shut|interrupt|disrupt|downtime|affect)|(?:no|eliminate|without)(?: any)? single[\s-]+points?[\s-]+of[\s-]+failure|redundant (?:distribution )?paths?/i, proof: { tier: 3 }, evidence: "TIA-942 Rated 3 (design or facility certified)" },
  { id: "fault-tolerant", label: "Fault tolerant", clause: /fault[\s-]*toleran/i, proof: { tier: 4 }, evidence: "TIA-942 Rated 4" },
  { id: "tier", label: "Tier or Rated level named in the clause", clause: /(?:\btier\s*[- ]?(?:iv|iii|ii|[1-4])\b|\brated[\s-]*[1-4]\b|TIA[\s-]*942[^.;]{0,30}\b[1-4]\b)(?![^.;]{0,30}(?:ISPs?|carriers?|providers?|telcos?|network|peering|support))/i, proof: { tierFromClause: true }, evidence: "TIA-942 or Uptime Institute row; design certified counts, 'equivalent' is Clarify" },
  { id: "gas-suppression", label: "Gas-based or clean agent fire suppression", clause: /gas[\s-]*based|clean[\s-]*agent|FM[\s-]?200|novec|inergen|fire suppression/i, proof: { rows: [[/fire suppression/i]], yes: [/novec|fm[\s-]?200|clean agent|inergen|\bgas\b|aerosol/i] }, evidence: "Fire suppression system row names a clean agent" },
  { id: "fire-detection", label: "Early warning fire detection", clause: /vesda|aspirat|smoke detect|early[\s-]warning|fire detection/i, proof: { rows: [[/fire detection/i]], yes: [/vesda|hssd|aspirat|smoke|detector/i] }, evidence: "Fire detection system row" },
  { id: "cctv", label: "CCTV coverage", clause: /(?<!\(\s*)\bCCTV\b(?!\s*\))|IP cameras?|surveillance cameras?/i, proof: { rows: [[/monitoring system/i, /perimeter/i], [/monitoring system/i, /building entrance/i], [/monitoring system/i, /server room (?:entrance|aisle)/i]] }, evidence: "Monitoring System rows: perimeter, building entrance, server room" },
  { id: "cage", label: "Private or enclosed cage", clause: /(?:supply|provide|install|enclosed within|dedicated)[^.]{0,40}(?:enclosed |security |private |secured )?cage\b/i, proof: { rows: [[/rack & cage lineup|cage lineup/i, /private cage/i]] }, evidence: "Rack and cage lineup: private cage" },
  { id: "cage-camera", label: "Camera inside the customer cage", clause: /cameras?[^.]{0,80}\bcage|\bcage[^.]{0,80}cameras?/i, proof: { rows: [[/dedicated monitoring camera/i]] }, evidence: "Private cage: dedicated monitoring camera" },
  { id: "dual-auth", label: "Biometric or dual authentication", clause: /biometric|dual[\s-]authentication|two[\s-]factor/i, proof: { rows: [[/authentication device/i]], yes: [/biom|dual|finger|palm|iris|vein/i] }, evidence: "Security Device: authentication device" },
  { id: "cage-access", label: "Access control for the customer cage", clause: /(?:access control|authentication)[^.]{0,80}\bcage|\bcage[^.]{0,80}(?:access control|authentication)/i, proof: { rows: [[/dedicated authentication/i]] }, evidence: "Private cage: dedicated authentication system" },
  { id: "anti-tailgating", label: "Mantrap or anti-tailgating", clause: /man[\s-]?trap|tailgat|anti[\s-]?pass[\s-]?back|turnstile/i, proof: { rows: [[/anti-?tailgating/i]] }, evidence: "Security Device: anti-tailgating system" },
  { id: "security-layers", label: "Multiple layers of physical security", clause: /multiple layers of (?:physical )?security|layers? of (?:physical )?security|layered security/i, proof: { rows: [[/authentication device/i], [/anti-?tailgating/i], [/security guard/i]] }, evidence: "Authentication device, anti-tailgating and 24 x 7 guards" },
  { id: "guards", label: "Security guards", clause: /security (?:guards?|personnel|officers?)/i, proof: { rows: [[/security guard/i]], yes: [/24/] }, evidence: "System: security guard 24 x 7" },
  { id: "support-24x7", label: "24 x 7 operations and support", clause: /^(?=[\s\S]*(?:24\s*[x×\/]\s*7|round[\s-]the[\s-]clock))(?=[\s\S]*(?:support|operation|technical|service|\bNOC\b|monitor))/i, proof: { rows: [[/service operation team/i]], yes: [/24/] }, evidence: "System: service operation team 24 x 7" },
  { id: "remote-hands", label: "Remote hands", clause: /remote hands|smart hands/i, proof: { rows: [[/lineup/i, /power cycling/i], [/operation condition/i, /business hour/i]] }, evidence: "Remote hands lineup and business hours" },
  { id: "carriers", label: "Several carriers or carrier neutral", clause: /carrier[\s-]*(?:neutral|agnostic)|(?:minimum|at least)[^.;]{0,30}\b(?:two|three|four|five|[2-9])\b[^.;]{0,40}(?:telcos?|carriers?|ISPs?|providers|players)/i, proof: { count: [/internet connectivity/i, /local isp/i] }, evidence: "Internet Connectivity: local ISPs marked Yes" },
  { id: "cross-connect", label: "Fiber cross-connect to the rack", clause: /cross[\s-]*connect/i, proof: { rows: [[/available cable type/i, /fib(?:er|re)/i]] }, evidence: "Available cable type: fiber" },
  { id: "aisle", label: "Hot or cold aisle configuration", clause: /(?:hot|cold)[\s-]*aisle/i, proof: { rows: [[/aisle containment/i]] }, evidence: "Facility: air curtain or aisle containment" },
  { id: "dc-generator", label: "Data center grade generator", clause: /data[\s-]*cent(?:er|re)[\s-]*grade|prime[\s-]rated|continuous(?:ly)?[\s-](?:rated|run)/i, proof: { rows: [[/generator/i, /\btype\b/i]], yes: [/data cent(?:er|re) grade|prime|continuous/i] }, evidence: "Generator type" },
  { id: "leak", label: "Water leak detection", clause: /leak detection|water (?:leak|detection)/i, proof: { rows: [[/water leak/i]] }, evidence: "Air-conditioning: water leak detection" },
  { id: "ownership", label: "Owned or long-term leased facility", clause: /owned property|leased property|long[\s-]*term lease|ownership/i, proof: { rows: [[/ownership/i]], yes: [/owned/i] }, evidence: "Data center ownership type (leased sites: check the lease term)" },
  { id: "freight", label: "Freight elevator or loading dock", clause: /freight|service elevator|cargo (?:lift|elevator)|loading dock/i, proof: { rows: [[/freight elevator|vertical lift/i]] }, evidence: "Vertical lift: freight elevator" },
  { id: "staging", label: "Staging or quarantine area", clause: /(?:staging|quarantine)[^.]{0,30}(?:area|room|space)/i, proof: { rows: [[/staging room/i]] }, evidence: "Other common utilities: staging room" },
  { id: "parking", label: "Parking", clause: /parking/i, proof: { rows: [[/parking space/i, /parking space$/i]] }, evidence: "Parking space" },
  { id: "rack-feed", label: "Dual power feeds to the rack", clause: /^(?=[\s\S]*(?:dual|redundant|two|A\s*\/\s*B)[\s-]*(?:power[\s-]*)?(?:feeds?|supply|supplies|circuits?|sources?))(?=[\s\S]*(?:\brack|IT equipment|servers?))/i, proof: { rows: [[/redundant power feed/i]], yes: [/2n|dual|two|yes/i] }, evidence: "Redundant power feed: power from different UPS/PDU" },
  { id: "rack-kw", label: "Power per rack", clause: /\d+(?:\.\d+)?\s*kW\s*(?:power\s*)?(?:per|\/)\s*rack/i, proof: { kva: true }, evidence: "Maximum power provision ~N kVA/rack (kW taken as kVA)" },
  { id: "hazard", label: "Seismic, fault line or structural assessment", clause: /seismic|earthquake|fault[\s-]*line|structural code|national structural|phivolcs/i, proof: { register: /fault[\s-]*line|phivolcs|structural|seismic/i }, evidence: "A fault line, PHIVOLCS or structural certificate for the site in the certificate register" },
];

const shortSite = (site) => site.replace(/^vitro\s+/i, "").toLowerCase();
const normPath = (p) => String(p || "").toLowerCase().replace(/[_\-.]+/g, " ");

/* Clauses about a monitoring dashboard (status, alerts) or about equipment makers name
   facility features without asking for them. */
const NOT_FACILITY = /\bstatus\b|\balerts?\b|\bdashboard\b|\bdisplay(?:s|ing)?\b|\bparameters\b/i;
const MAKER = /\bmanufacturer|\bOEM\b|\bprincipal\b|solution provider/i;

function ruleResults(rule, text, grid, sites, opts) {
  const pr = rule.proof;
  if (pr.tier || pr.tierFromClause) {
    const level = pr.tier || (tierIn(text) || {}).level;
    if (!level) return null;
    const need = `${tierBody(text) === "uptime" ? "Uptime Tier" : "TIA-942 Rated"} ${pr.tierFromClause && tierBody(text) === "uptime" ? ROMAN_OUT[level] : level} or higher`;
    return { need, results: sites.map((site) => tierResult(grid, site, level, tierBody(text))) };
  }
  if (pr.rows) {
    const rows = pr.rows.map((spec) => findRow(grid, spec));
    if (rows.some((r) => !r)) return null;
    const results = sites.map((site) => {
      const each = rows.map((r) => affirm(r.values[site], pr.yes));
      const ok = each.includes(false) ? false : each.includes(null) ? null : each.includes("clarify") ? "clarify" : true;
      return { site, ok, have: rows.map((r) => showValue(r.values[site]) || "no value").join("; "), value: rows.map((r) => r.values[site] || "").join("; ") };
    });
    return { need: rule.label.toLowerCase(), results, rows };
  }
  if (pr.count) {
    const rows = grid.rows.filter((r) => pr.count.every((re) => re.test(rowText(r))));
    if (!rows.length) return null;
    const m = digits(text).match(/\b([2-9])\b[^.;]{0,40}(?:telcos?|carriers?|ISPs?|providers|players)/i);
    const min = m ? Number(m[1]) : 2;
    const results = sites.map((site) => {
      const names = rows.filter((r) => affirm(r.values[site]) === true).map((r) => r.label[r.label.length - 1]);
      return { site, ok: names.length >= min, have: `${names.length} (${names.join(", ")})`, value: names.join(", ") };
    });
    return { need: `at least ${min} carriers`, results };
  }
  if (pr.kva) {
    const m = text.match(/(\d+(?:\.\d+)?)\s*kW\s*(?:power\s*)?(?:per|\/)\s*rack/i);
    const n = Math.ceil(Number(m[1]));
    const row = grid.rows.find((r) => /maximum power provision/i.test(rowText(r)) && new RegExp(`~\\s*${n}\\s*kva`, "i").test(rowText(r)));
    if (!row) return null;
    return { need: `${m[1]} kW per rack`, rows: [row], results: sites.map((site) => ({ site, ok: affirm(row.values[site]), have: showValue(row.values[site]) || "no value", value: row.values[site] || "" })) };
  }
  if (pr.register) {
    const certs = opts.certs || [];
    const files = [];
    const results = sites.map((site) => {
      const want = shortSite(site);
      const hit = certs.find((c) => pr.register.test(c.path || c.name) && normPath(c.path || c.name).includes(want));
      if (hit) files.push({ source: hit.source, path: hit.path, name: hit.name });
      return { site, ok: hit ? true : null, have: hit ? hit.name : "no certificate found", value: hit ? hit.name : "" };
    });
    return { need: "a hazard or structural certificate", results, files };
  }
  return null;
}

/* Site-specific certification rows (ISO 27001: Yes) for the standards a clause names. */
const normStd = (s) => String(s || "").toLowerCase().replace(/^iso\s*\/?\s*iec/, "iso").replace(/[^a-z0-9]+/g, "").replace(/^ansi/, "");
function standardResults(std, text, grid, sites) {
  const n = normStd(std);
  if (/^tia942/.test(n) || /^uptime/.test(n)) return null; // handled by the tier rules
  const row = grid.rows.find((r) => /certif/i.test(rowText(r)) && r.label.some((x) => x.length <= 40 && normStd(x).startsWith(n.slice(0, Math.max(6, n.length - 4)))));
  const others = grid.rows.find((r) => /certif/i.test(rowText(r)) && /others/i.test(rowText(r)));
  const results = sites.map((site) => {
    if (row) return { site, ok: affirm(row.values[site]), have: showValue(row.values[site]) || "no value", value: row.values[site] || "" };
    const v = others && others.values[site];
    if (v && normStd(v).includes(n)) return { site, ok: true, have: "listed under other certifications", value: v };
    return { site, ok: null, have: "not in the table", value: "" };
  });
  if (results.every((r) => r.ok === null)) return null;
  return { label: `${std} at the site`, need: "certified", results };
}

/* A draft answer from the grid for the given sites, or null when nothing is clear-cut.
   opts.standards: standards the clause names; opts.certs: certificate register rows.
   Returns { status, note, checks, files }. */
export function specDraft(text, grid, sites, source, opts = {}) {
  if (!grid || !sites || !sites.length) return null;
  const checks = [];
  const files = [];
  for (const { topic, rows } of matchTopics(text, grid)) {
    const c = topic.cmp && CMP[topic.cmp];
    if (!c) continue;
    const need = c.need(text, topic.key);
    if (need == null) continue;
    // one row per topic, chosen once for the whole table (the first row that gives a
    // comparable value for any site), so a site with no value is never compared on a
    // different row
    const row = rows.find((r) => Object.values(r.values).some((v) => !UNKNOWN.test(v) && c.check(v, need).ok !== null));
    if (row) {
      const results = sites.map((site) => {
        const value = row.values[site];
        if (!value) return { site, ok: null, value: "" };
        if (UNKNOWN.test(value)) return { site, ok: null, value };
        const r = { site, value, ...c.check(value, need) };
        // the table states a different basis (full load, design) from the clause's
        // (client or IT load): a shortfall there is not a clear Not comply
        if (r.ok === false && BASIS_VALUE.test(value) && BASIS_CLAUSE.test(text)) r.ok = "clarify";
        return r;
      });
      if (results.some((r) => r.ok !== null)) checks.push({ label: topic.label, need: c.show(need), results });
    }
  }
  for (const rule of NOT_FACILITY.test(text) ? [] : RULES) {
    if (!rule.clause.test(text)) continue;
    const r = ruleResults(rule, text, grid, sites, opts);
    if (!r || r.results.every((x) => x.ok === null)) continue;
    checks.push({ label: rule.label, need: r.need, results: r.results, rule: rule.id });
    if (r.files) files.push(...r.files);
  }
  for (const std of MAKER.test(text) ? [] : opts.standards || []) {
    const r = standardResults(std, text, grid, sites);
    if (r) checks.push(r);
  }
  const use = checks;
  if (!use.length) return null;
  const all = use.flatMap((c) => c.results);
  let status;
  if (all.some((r) => r.ok === false)) status = "not-comply";
  else if (all.some((r) => r.ok === "clarify")) status = "clarify";
  else if (all.every((r) => r.ok === true)) status = "comply";
  else return null; // some site has no comparable value: not clear-cut
  const lines = use.map((c) => {
    const per = c.results.map((r) => `${r.site} ${r.have || (r.value ? `"${showValue(r.value)}"` : "no value")}${r.ok === false ? " (does not meet)" : r.ok === "clarify" ? " (check)" : ""}`);
    return `${c.label}: the clause asks for ${c.need}; ${per.join(", ")}`;
  });
  const tail =
    status === "comply"
      ? "Check the values against the sheet before submission."
      : status === "clarify"
        ? "Offered as an option, at extra charge, as an equivalent rating, or stated on a different basis (such as full load) from the clause; confirm before answering."
        : "Check the sheet; if correct, mark Not comply or propose another site.";
  // short reasons for the draft badge, problems first
  const order = (c) => (c.results.some((r) => r.ok === false) ? 0 : c.results.some((r) => r.ok === "clarify") ? 1 : 2);
  const reasons = [...use]
    .sort((a, b) => order(a) - order(b))
    .map((c) => `${c.label}: asks ${c.need}; ${c.results.map((r) => `${r.site.replace(/^VITRO\s+/i, "")} ${(r.value && showValue(r.value).length <= 40 ? showValue(r.value) : r.have) || "no value"}${r.ok === false ? " ✗" : r.ok === "clarify" ? " ?" : " ✓"}`).join(", ")}`);
  return { status, note: `Draft from ${source || "the site specifications table"}. ${lines.join(". ")}. ${tail}`, checks, files, reasons };
}
