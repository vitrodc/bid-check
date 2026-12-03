/* Matches a data center clause to rows of the site specifications grid (specsheet.js)
   and, where the comparison is clear-cut, drafts an answer for the selected sites.

   Clear-cut means: the clause states a figure next to the topic (N+1, 15 minutes,
   600 mm, 99.99%, Tier III) and each selected site's value states one too. Anything
   else is shown to the reviewer without a draft. A draft is only a suggestion; nothing
   is saved until a reviewer accepts it. */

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
  { id: "tier", label: "Tier rating", clause: /\btier\s*(?:i{1,3}v?|iv|[1-4])\b|TIA-?942|\brated[- ]?[1-4]\b|uptime institute/i, key: /tier|TIA|rated|uptime institute/i, row: [/tier|\bTIA\b|uptime|rated|certif/i], cmp: "tier" },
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
const DURATION = /(\d[\d,]*(?:\.\d+)?)\s*(?:-\s*)?(min(?:ute)?s?\b|min\.|hrs?\b|hours?\b|days?\b)/gi;
export function minutesIn(s) {
  return [...String(s || "").matchAll(DURATION)].map((m) => {
    const u = m[2].toLowerCase();
    return num(m[1]) * (u.startsWith("min") ? 1 : u.startsWith("d") ? 1440 : 60);
  });
}
/* Durations that read as a run time, leaving out intervals and response times
   ("tested every 30 days", "replaced within 4 hours"). */
const NOT_RUN = /\b(?:every|within|interval|test(?:ed|ing)?|mainten\w*|response|respond|warrant\w*|deliver\w*|after|per|monthly|weekly|annual\w*|restor\w*|repair\w*)\b[^.;]{0,30}$/i;
export function runTimes(s) {
  const t = String(s || "");
  return [...t.matchAll(DURATION)]
    .filter((m) => !NOT_RUN.test(t.slice(Math.max(0, m.index - 40), m.index)))
    .map((m) => {
      const u = m[2].toLowerCase();
      return num(m[1]) * (u.startsWith("min") ? 1 : u.startsWith("d") ? 1440 : 60);
    });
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
export const pctIn = (s) => [...String(s || "").matchAll(/(\d{2,3}(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1])).filter((x) => x >= 90 && x <= 100);

const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4 };
/* { level: 1-4, kind: "certified" | "design" | "stated" } from text such as
   "Tier III Certified (Uptime Institute)" or "TIA-942 Rated 3 design". */
export function tierIn(s) {
  const t = String(s || "");
  const m = t.match(/\btier\s*[- ]?\s*(iv|iii|ii|i|[1-4])\b/i) || t.match(/\brated[- ]?\s*([1-4])\b/i) || t.match(/TIA[- ]?942[^.\n;]{0,25}?\b(?:level|rating|tier)?\s*-?\s*([1-4])\b/i);
  if (!m) return null;
  const v = m[1].toLowerCase();
  const level = ROMAN[v] || Number(v);
  const kind = /design|equivalent|compliant|built to|based on|aligned/i.test(t) ? "design" : /certif/i.test(t) ? "certified" : "stated";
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
  tier: {
    need: (t, k) => {
      const x = first(t, k, tierIn);
      return x ? { level: x.level, certified: /certif/i.test(t) } : null;
    },
    check(v, need) {
      const x = tierIn(v);
      if (!x) return { ok: null };
      const have = `Tier ${ROMAN_OUT[x.level]}${x.kind === "certified" ? " certified" : x.kind === "design" ? " (design or equivalent)" : ""}`;
      if (x.level < need.level) return { ok: false, have };
      if (x.kind === "certified") return { ok: true, have };
      return { ok: "clarify", have };
    },
    show: (need) => `Tier ${ROMAN_OUT[need.level]}${need.certified ? " certified" : ""}`,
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
  const names = row.label.filter((x) => x.length <= 50 && !/\.\s*$/.test(x));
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

const RANK = { comply: 0, partial: 1, clarify: 2, "not-comply": 3 };
export const worse = (a, b) => (RANK[a] >= RANK[b] ? a : b);

/* A draft answer from the grid for the given sites, or null when nothing is clear-cut.
   Returns { status, note, checks: [{ topic, need, results: [{ site, ok, have, value }] }] }. */
export function specDraft(text, grid, sites, source) {
  if (!grid || !sites || !sites.length) return null;
  const checks = [];
  for (const { topic, rows } of matchTopics(text, grid)) {
    const c = topic.cmp && CMP[topic.cmp];
    if (!c) continue;
    const need = c.need(text, topic.key);
    if (need == null) continue;
    // one row per topic: the first row that states a value for the sites
    for (const row of rows) {
      const results = sites.map((site) => {
        const value = row.values[site];
        if (!value) return { site, ok: null, value: "" };
        if (UNKNOWN.test(value)) return { site, ok: null, value };
        return { site, value, ...c.check(value, need) };
      });
      if (results.some((r) => r.ok !== null)) {
        checks.push({ topic, row, need: c.show(need), results });
        break;
      }
    }
  }
  if (!checks.length) return null;
  const all = checks.flatMap((c) => c.results);
  let status;
  if (all.some((r) => r.ok === false)) status = "not-comply";
  else if (all.some((r) => r.ok === "clarify")) status = "clarify";
  else if (all.every((r) => r.ok === true)) status = "comply";
  else return null; // some site has no comparable value: not clear-cut
  const lines = checks.map((c) => {
    const per = c.results.map((r) => `${r.site} ${r.have || (r.value ? `"${r.value.replace(/\s+/g, " ")}"` : "no value")}${r.ok === false ? " (below)" : r.ok === "clarify" ? " (check)" : ""}`);
    return `${c.topic.label}: the clause asks for ${c.need}; ${per.join(", ")}`;
  });
  const tail =
    status === "comply"
      ? "Check the values against the sheet before submission."
      : status === "clarify"
        ? "A design rating or an equivalent is stated; confirm whether the clause accepts it."
        : "Check the sheet; if correct, mark Not comply or propose another site.";
  return { status, note: `Draft from ${source || "the site specifications table"}. ${lines.join(". ")}. ${tail}`, checks };
}
