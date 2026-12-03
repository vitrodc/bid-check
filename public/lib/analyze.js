/* Rule-based reading of a Philippine government bid package. No AI model: it relies on
   the fixed structure of the GPPB Philippine Bidding Documents (numbered Bid Data Sheet
   clauses, Section VI Schedule of Requirements) and on numbered clauses in the
   Terms of Reference or Technical Specifications. Every result carries the file and
   page it came from so a reviewer can check it. Nothing here decides compliance.

   Input to analyzePackage: [{ name, role, pages: [{ n, text, ocr }] }]
   role: "biddocs" | "tor" | "bulletin" | "other" (see guessRole). */

const norm = (s) => String(s || "").replace(/[ \s]+/g, " ").replace(/\s+([.,;:)])/g, "$1").replace(/([(“"])\s+/g, "$1").trim();

/* ---------- document roles ---------- */
export function guessRole(name, firstPagesText) {
  const t = norm(firstPagesText).slice(0, 6000);
  const n = String(name || "");
  if (/\b(supplemental\s*\/?\s*)?bid\s+bulletin\b|\bSBB\b/i.test(t) || /bulletin|\bSBB\b/i.test(n)) return "bulletin";
  if (/Philippine\s+Bidding\s+Documents|Bid\s+Data\s+Sheet|Instructions\s+to\s+Bidders/i.test(t) || /bid\s*docs?|biddocs/i.test(n)) return "biddocs";
  if (/technical\s+specifications?|terms\s+of\s+reference|scope\s+of\s+work/i.test(t) || /\b(TOR|annex|TS|specs?)\b/i.test(n)) return "tor";
  return "other";
}
export const ROLE_LABEL = { biddocs: "Bidding documents", tor: "Terms of Reference / Technical Specifications", bulletin: "Bid bulletin", other: "Other (not analysed)" };

/* ---------- running headers and footers ---------- */
function stripRepeats(pages) {
  const count = new Map();
  for (const p of pages) {
    const seen = new Set(
      p.text
        .split("\n")
        .map((l) => norm(l).replace(/\d+/g, "#"))
        .filter((l) => l && l.length < 110),
    );
    for (const l of seen) count.set(l, (count.get(l) || 0) + 1);
  }
  const min = Math.max(3, Math.ceil(pages.length * 0.4));
  const drop = new Set([...count].filter(([, c]) => c >= min).map(([l]) => l));
  const clean = (t) =>
    t
      .split("\n")
      .filter((l) => {
        const k = norm(l).replace(/\d+/g, "#");
        return !(k && (drop.has(k) || /^page # of #$/i.test(k) || /^#$/.test(k)));
      })
      .join("\n")
      .replace(/\bPage\s+\d+\s+of\s+\d+\b/gi, " ");
  return pages.map((p) => ({ ...p, text: clean(p.text), cols: p.cols ? p.cols.map(clean) : p.cols }));
}

/* A flat view of a document: one string plus page offsets, for "which page is this on". */
function flatten(doc) {
  const pages = stripRepeats(doc.pages);
  let text = "";
  const starts = [];
  for (const p of pages) {
    starts.push([text.length, p.n, !!p.ocr]);
    text += p.text + "\n";
  }
  const pageAt = (i) => {
    let r = starts[0] || [0, 1, false];
    for (const s of starts) if (s[0] <= i) r = s;
    else break;
    return { page: r[1], ocr: r[2] };
  };
  return { text, pageAt };
}

/* ---------- numbers ---------- */
export function parsePeso(s) {
  const m = String(s || "").replace(/\s/g, "").match(/([\d,]+(?:\.\d{1,2})?)/);
  if (!m) return null;
  const v = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(v) && v > 0 ? v : null;
}
const WORDNUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, sixty: 60, ninety: 90 };
function numberIn(s) {
  const p = String(s).match(/\((\d[\d,]*)\)/);
  if (p) return Number(p[1].replace(/,/g, ""));
  const d = String(s).match(/\b(\d[\d,]*)\b/);
  if (d) return Number(d[1].replace(/,/g, ""));
  const w = String(s).toLowerCase().match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|sixty|ninety)\b/);
  return w ? WORDNUM[w[1]] : null;
}

/* ---------- facts from the bidding documents ---------- */
const FACTS = [
  { key: "entity", label: "Procuring entity", re: /Procuring Entity is\s+(?:the\s+)?(.{3,140}?)\.(?=\s|$)/i },
  { key: "title", label: "Project title", re: /Project title is\s+[“"']?\s*(.{3,200}?)\s*[”"']/i },
  { key: "refNo", label: "Contract identification no.", re: /identification number of the Contract is\s+([A-Z0-9][\w\-/.]*[\w])/i },
  { key: "abcText", label: "Approved Budget for the Contract (ABC)", re: /The ABC is\s+([\s\S]{0,220}?\((?:PHP|Php|P|₱)\s*[\d,]+(?:\.\d+)?\))/i, alt: [/(?:sum of|amount of)\s+([\w\s-]{0,200}?\((?:PHP|Php|P|₱)\s*[\d,]+(?:\.\d+)?\))\s+being the Approved Budget/i, /\bABC\s*[:\-]\s*((?:PHP|Php|P|₱)\s*[\d,]+(?:\.\d+)?)/i] },
  { key: "funding", label: "Source of funds", re: /source of funding is\s+(?:the\s+)?(.{3,120}?)\.(?=\s|$)/i },
  { key: "slccWindow", label: "SLCC completion window", re: /SLCC[^.]{0,160}?completed\s+within\s+((?:the\s+last\s+)?[\w\s-]{0,30}\(\d+\)\s*years)/i, alt: [/completed,?\s+within\s+a\s+period\s+of\s+([\w\s-]{0,30}\(\d+\)\s*years)/i] },
  { key: "similar", label: "Similar contract (BDS)", re: /Similar\s+Contracts?\s*[:\-]\s*(.{5,400}?)(?=\s+\d{1,2}(?:\.\d{1,2})?(?:\([a-z]\))?\s+[A-Z]|\s*$)/ },
  { key: "slccPctText", label: "SLCC minimum value", re: /Single Largest Completed Contract \(SLCC\)[\s\S]{0,400}?(at least\s+[\w\s-]{0,30}\(\d+%\)\s+of the ABC)/i },
  { key: "subcontracting", label: "Subcontracting", re: /(Subcontracting is\s+(?:not\s+allowed|allowed[^.]{0,160}))\./i },
  { key: "preBid", label: "Pre-bid conference", re: /pre-bid conference for this Project on\s+(.{5,80}?)(?=\s+via|\s+at\s|\.\s|,)/i },
  { key: "deadline", label: "Deadline for submission of bids", re: /deadline for the submission of Bids is\s+(.{5,80}?)\.(?=\s|$)/i, alt: [/submitted[^.]{0,80}?on or before\s+(.{5,60}?)\./i] },
  { key: "opening", label: "Bid opening", re: /date and time of bid opening is\s+(.{5,80}?)\.(?=\s|$)/i },
  { key: "validity", label: "Bid validity", re: /Bids will be valid for\s+(.{3,60}?\(\d+\)\s*calendar\s*days)/i },
  { key: "delivery", label: "Delivery period", re: /Delivery of the Goods is required\s+((?:within|in)\s+.{3,80}?\(\d+\)\s*calendar\s*days.{0,80}?)\.(?=\s|$)/i, alt: [/((?:Within|within)\s+[\w\s-]{0,40}\(\d+\)\s*calendar\s*days\s+(?:from|upon|after)[^.]{0,80})/] },
];

export function extractFacts(docs) {
  const out = {};
  const ordered = [...docs.filter((d) => d.role === "biddocs"), ...docs.filter((d) => d.role === "tor")];
  // Each pattern is tried across all documents before falling back to the next one, so
  // the Bid Data Sheet wording wins over a cover page or summary.
  for (const f of FACTS) {
    let hit = null;
    for (const re of [f.re, ...(f.alt || [])]) {
      for (const d of ordered) {
        for (const p of d.pages) {
          const pt = norm(p.text);
          const m = pt.match(re);
          if (m) {
            hit = { value: norm(m[1]), file: d.name, page: p.n, ocr: !!p.ocr, quote: norm(pt.slice(Math.max(0, m.index - 40), m.index + m[0].length + 20)) };
            break;
          }
        }
        if (hit) break;
      }
      if (hit) break;
    }
    if (hit) out[f.key] = { label: f.label, ...hit };
  }
  if (out.abcText) out.abc = { label: "ABC (PHP)", value: parsePeso((out.abcText.value.match(/\(([^)]*\d[^)]*)\)\s*$/) || [, out.abcText.value])[1]), file: out.abcText.file, page: out.abcText.page };
  if (out.slccWindow) out.slccYears = { value: numberIn(out.slccWindow.value), file: out.slccWindow.file, page: out.slccWindow.page };
  if (out.slccPctText) out.slccPct = { value: numberIn(out.slccPctText.value.replace(/%/g, "")), file: out.slccPctText.file, page: out.slccPctText.page };
  if (out.delivery) out.deliveryDays = { value: numberIn(out.delivery.value), file: out.delivery.file, page: out.delivery.page };
  if (out.abc && out.abc.value && out.slccPct && out.slccPct.value)
    out.slccMin = {
      value: Math.round(out.abc.value * out.slccPct.value) / 100,
      basis: `${out.slccPct.value}% of the ABC (${out.slccPctText.file}, p. ${out.slccPctText.page})`,
    };
  return out;
}

/* ---------- requirement categories ---------- */
export const CATEGORIES = [
  { id: "facility", label: "Facility and certification", dc: true,
    re: /\bTIA[\s-]*942\b|\bUptime\s+Institute\b|\bRated[\s-]*[1-4]\b|\bTier\s*(?:III|IV|II|[34])\b(?![\s-]*(?:and|&)?\s*(?:Tier\s*)?\d?\s*ISPs?)|\bconcurrently\s+maintainable\b|\bfault[\s-]*tolerant\b|\bdata\s*cent(?:er|re)\b|\bco-?location\b|\bcolocation\b|\bseismic\b|\bstructur(?:e|al)\s+code\b|\bowned\s+property\b|\bleased\s+property\b/i },
  { id: "space", label: "Racks, space and DR seats", dc: true,
    re: /\bracks?\b(?![\s-]*(?:mount|server|unit\b|elevation))|\bcage\b|\bkW\b|\bpower\s+density\b|\bsq(?:uare)?\.?\s*(?:m\b|meters?|metres?)|\bsqm\b|\boffice\s+space\b|\bwork[\s-]*area\b|\bseats?\b|\bworkstations?\b(?!\s+(?:software|license))|\bstaging\s+area\b|\bloading\s+(?:bay|dock)\b/i },
  { id: "location", label: "Location and hazards", dc: true,
    re: /\bkilomet(?:er|re)s?\b|\b\d+\s*km\b|\bfault\s*lines?\b|\bflood(?:ing|-prone)?\b|\bearthquake\b|\btyphoon\b|\bhazards?\b|\bgeograph\w*\b|\bliquefaction\b|\bstorm\s+surge\b/i },
  { id: "power", label: "Power, cooling and fire", dc: true,
    re: /\bUPS\b|\bgenerators?\b|\bgensets?\b|\bN\s*\+\s*1\b|\b2N\b|\bchillers?\b|\bcooling\b(?!\s*fans?)|\bCRA[CH]s?\b|\bASHRAE\b|\bhumidity\b|\bPUE\b|\bfuel\b|\btransformers?\b|\bswitchgears?\b|\bMVSG\b|\bLVSG\b|\bATS\b|\bfire\s+(?:suppression|rated|protection|detection|alarm)\b|\bFM-?200\b|\bNovec\b|\bVESDA\b|\b(?:hot|cold)[\s-]*aisle\b|\bdual\s+power\s+(?:feeds?|sources?)\b|\butility\s+power\b|\bsubstations?\b|\bbranch\s+circuit\b|\bBMS\b|\bDCIM\b/i },
  { id: "security", label: "Physical security", dc: true,
    re: /\bCCTV\b|\bbiometrics?\b|\bman[\s-]*traps?\b|\bsecurity\s+guards?\b|\bguards?\b|\bphysical\s+(?:security|access)\b|\baccess\s+control\s+system\b|\bvisitor\b|\bproximity\s+cards?\b|\benclosed\s+cage\b|\b24\s*\/\s*7\s+security\b/i },
  { id: "connectivity", label: "Connectivity", dc: true,
    re: /\binternet\b|\bMPLS\b|\bcross[\s-]*connect\w*\b|\bISPs?\b|\bcarriers?\b|\bcarrier[\s-]*neutral\b|\bpeering\b|\/\s*29\b|\bIP\s+addresses\b|\bbandwidth\b|\bleased\s+lines?\b|\bdark\s+fib(?:er|re)\b|\blast[\s-]*mile\b|\bdiverse\s+(?:paths?|routes?|entry)\b|\bmeet[\s-]*me\s+room\b|\bwan\s+(?:link|connection)s?\b|\bpoint[\s-]*to[\s-]*point\b/i },
  { id: "certs", label: "ISO and other certifications", dc: true,
    re: /\bISO\s*\/?\s*(?:IEC\s*)?\d{4,5}\b|\bPCI[\s-]*DSS\b|\bSOC\s*[12]\b|\bLEED\b|\bBCMS\b|\bISMS\b/i },
  { id: "sla", label: "Service levels and support", dc: false,
    re: /\bSLA\b|\buptime\b|\bavailability\s+of\b|\b99\.\d+\s*%|\bresponse\s+time\b|\bresolution\s+time\b|\b24\s*\/\s*7\s*\/?\s*365\b|\bremote\s+hands\b|\bsmart\s+hands\b/i },
  { id: "personnel", label: "Personnel and accreditation", dc: false,
    re: /\bcertified\b|\byears?\s+of\s+(?:relevant\s+)?experience\b|\bCertificate\s+of\s+Employment\b|\bPMP\b|\bITIL\b|\bCCN[AP]\b|\bCISSP\b|\bCDC[PSE]\b|\bproject\s+manager\b|\bengineers?\b|\bdata\s+privacy\s+officer\b/i },
];
export const CATEGORY_BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

/* Terms worth searching the evidence library for, in order of usefulness. */
const EVIDENCE_TERMS = [
  /\bTIA[\s-]*942\b/i, /\bRated[\s-]*[1-4]\b/i, /\bTier\s*(?:III|IV|II|[34])\b/i, /\bISO\s*\/?\s*(?:IEC\s*)?\d{4,5}\b/i, /\bPCI[\s-]*DSS\b/i, /\bSOC\s*[12]\b/i,
  /\bconcurrently\s+maintainable\b/i, /\bseismic\b/i, /\b2N\b/, /\bN\s*\+\s*1\b/i, /\bUPS\b/, /\bgenerators?\b/i, /\bchillers?\b/i, /\bCRA[CH]\b/i, /\bfire\s+\w+\b/i, /\bFM-?200\b/i,
  /\bCCTV\b/i, /\bbiometrics?\b/i, /\bman[\s-]*traps?\b/i, /\bseats?\b/i, /\boffice\s+space\b/i, /\bcross[\s-]*connect\w*\b/i, /\bMPLS\b/i, /\bcarrier[\s-]*neutral\b/i, /\bpeering\b/i,
  /\bkilomet(?:er|re)s?\b/i, /\bflood\w*\b/i, /\bfault\s*lines?\b/i, /\bco-?location\b/i, /\bracks?\b/i, /\bkW\b/,
];
export function evidenceQuery(text) {
  const hits = [];
  for (const re of EVIDENCE_TERMS) {
    const m = text.match(re);
    if (m && !hits.some((h) => h.toLowerCase() === m[0].toLowerCase())) hits.push(m[0].replace(/\s+/g, " "));
    if (hits.length >= 3) break;
  }
  return hits;
}

/* Standards a requirement names, in the same form as the certificate register. */
export function standardsIn(text) {
  const out = new Set();
  for (const m of text.matchAll(/\bISO\s*\/?\s*(?:IEC\s*)?(\d{4,5})(?:-\d)?\b/gi)) {
    const n = m[1];
    out.add(["27001", "27017", "27018", "27701", "20000"].includes(n) ? (n === "20000" ? "ISO/IEC 20000-1" : "ISO/IEC " + n) : "ISO " + n);
  }
  if (/\bTIA[\s-]*942\b/i.test(text)) out.add("TIA-942");
  if (/\bPCI[\s-]*DSS\b/i.test(text)) out.add("PCI DSS");
  if (/\bUptime\s+Institute\b/i.test(text) || /\bTier\s*(?:III|IV)\b/i.test(text)) out.add("Uptime Institute Tier");
  if (/\bSOC\s*2\b/.test(text)) out.add("SOC 2");
  return [...out];
}

/* ---------- numbered clauses ---------- */
const CLAUSE_RE = /(?:^|\n|\s)((?:[1-9]\d?)(?:\.\d{1,3}){1,5})\.?(?=\s+[“"(A-Za-z0-9])/g;

export function splitClauses(doc) {
  const { text, pageAt } = doc.flat;
  const marks = [];
  for (const m of text.matchAll(CLAUSE_RE)) {
    const at = m.index + m[0].indexOf(m[1]);
    marks.push({ id: m[1], at, end: at + m[1].length });
  }
  // keep clause numbers that look like an outline, dropping stray numbers inside sentences
  const keep = marks.filter((mk, i) => {
    const prev = text.slice(Math.max(0, mk.at - 2), mk.at);
    const lineStart = mk.at === 0 || /\n\s*$/.test(prev) || /\n/.test(text.slice(Math.max(0, mk.at - 4), mk.at));
    const dotted = text[mk.end] === ".";
    const next = marks[i + 1];
    const sibling = next && next.id.split(".").length >= 2;
    return (lineStart || dotted) && (mk.id.split(".").length >= 3 || dotted || sibling);
  });
  const clauses = [];
  for (let i = 0; i < keep.length; i++) {
    const k = keep[i];
    const raw = text.slice(k.end, i + 1 < keep.length ? keep[i + 1].at : Math.min(text.length, k.end + 3000));
    const body = norm(raw.replace(/^\./, "").replace(/\s[|\[\]{}]+(?=\s|$)/g, " ").replace(/\s\S{1,2}\s*$/, (s) => (/^\s[a-z]{2}$/.test(s) ? s : "")));
    if (!body) continue;
    const where = pageAt(k.at);
    clauses.push({ id: k.id, text: body.slice(0, 1500), file: doc.name, page: where.page, ocr: where.ocr });
  }
  // titles of parent clauses, for context ("4.4.2 Data Center Building")
  const titles = new Map();
  for (const c of clauses) if (!titles.has(c.id) && c.text.length < 90) titles.set(c.id, c.text);
  for (const c of clauses) {
    const parts = c.id.split(".");
    const trail = [];
    for (let n = 1; n < parts.length; n++) {
      const t = titles.get(parts.slice(0, n).join("."));
      if (t) trail.push(t);
    }
    c.section = trail.slice(-2).join(" › ");
  }
  return clauses;
}

function categorise(text) {
  return CATEGORIES.filter((c) => c.re.test(text)).map((c) => c.id);
}

/* Whether a clause is a data center item. Words such as "data center", "co-location",
   "racks" or "bandwidth" also appear in clauses on IT equipment, software, SD-WAN
   (software-defined wide area network) and payment milestones; when those words are the
   only data center signal and the clause is about such work, it is not a DC item. */
const WEAK_DC = /\bdata\s*cent(?:er|re)s?\b|\bco-?location\b|\bcolocation\b|\binternet\b|\bbandwidth\b|\bracks?\b|\bavailab\w*|\bSLA\b/gi;
const NOT_DC = /SD[\s-]?WAN|operating system|hypervisor|virtuali[sz]|\bsoftware\b|licen[cs]e|replication|compression|batch processing|data feeds?|milestone|payment|proof of (?:delivery|completion)|training sessions?|as[\s-]?built|network (?:device|performance)|packet loss|latency|application priority|server configurations?|hardware components/i;
export function isDc(text) {
  const cats = categorise(text);
  if (!cats.some((id) => CATEGORY_BY_ID[id].dc)) return false;
  if (!NOT_DC.test(text)) return true;
  return categorise(String(text).replace(WEAK_DC, " ")).some((id) => CATEGORY_BY_ID[id].dc);
}

/* Pages of the bidding documents that hold requirements: Section VI and VII. Section
   names also appear in cross-references inside the ITB and GCC, so a section counts as
   starting only where its heading opens a page. */
function requirementPages(doc) {
  const pages = stripRepeats(doc.pages);
  const top = (p) => norm(p.text).slice(0, 160);
  const isVI = (p) => /^(?:\S+\s+){0,4}Section\s+VI\.?\s+Schedule\s+of\s+Requirements/i.test(top(p)) && !/\.{5,}/.test(top(p));
  const isVIII = (p) => /^(?:\S+\s+){0,4}Section\s+VIII\.?\s/i.test(top(p));
  let start = -1;
  pages.forEach((p, i) => { if (isVI(p)) start = i; });
  if (start < 0) return [];
  const out = [];
  for (let i = start; i < pages.length; i++) {
    if (i > start && isVIII(pages[i])) break;
    out.push(doc.pages[i]);
  }
  return out;
}

export function extractRequirements(docs) {
  const all = [];
  for (const d of docs) {
    if (d.role === "tor") all.push(...splitClauses(d));
    if (d.role === "biddocs") {
      const pages = requirementPages(d);
      if (pages.length) all.push(...splitClauses({ name: d.name, flat: flatten({ pages }) }));
    }
  }
  const seen = new Map();
  return all.map((c) => {
    let key = `${c.file}#${c.id}`;
    const n = (seen.get(key) || 0) + 1;
    seen.set(key, n);
    if (n > 1) key += "~" + n;
    const cats = categorise(c.text);
    return {
      key,
      ...c,
      categories: cats,
      dc: isDc(c.text),
      query: evidenceQuery(c.text),
      standards: standardsIn(c.text),
    };
  });
}

/* ---------- bid bulletins ---------- */
function bulletinMarks(text, starred) {
  // Query numbers run 1, 2, 3...; answers are "*N." or, when the star is missing, the
  // next expected number.
  const marks = [];
  let expect = 1;
  for (const m of text.matchAll(/(?:^|\n)\s*(\*?)\s?(\d{1,3})\.(?=\s|[A-Z])/g)) {
    const n = Number(m[2]);
    const star = m[1] === "*";
    if (starred ? star || n === expect : n === expect) {
      if (!starred && star) continue;
      marks.push({ n, at: m.index + m[0].indexOf(m[2]) - (star ? 1 : 0), end: m.index + m[0].length });
      expect = n + 1;
    }
  }
  return marks;
}
function segments(text, marks) {
  return marks.map((mk, i) => ({ n: mk.n, at: mk.at, text: norm(text.slice(mk.end, i + 1 < marks.length ? marks[i + 1].at : text.length)) }));
}

export function parseBulletins(docs) {
  const items = [];
  for (const d of docs.filter((x) => x.role === "bulletin")) {
    const pages = stripRepeats(d.pages);
    const twoCol = pages.filter((p) => p.cols).length >= Math.max(1, pages.length * 0.5);
    const byN = new Map();
    const get = (n) => byN.get(n) || byN.set(n, { n, question: "", answer: "", file: d.name, page: null }).get(n);
    if (twoCol) {
      // column text per page, with page starts so a query can be traced to its page
      let left = "", right = "";
      const lstarts = [];
      for (const p of pages) {
        const [l, r] = p.cols || [p.text, ""];
        lstarts.push([left.length, p.n]);
        left += l + "\n";
        right += r + "\n";
      }
      const pageOf = (i) => lstarts.reduce((pg, s) => (s[0] <= i ? s[1] : pg), lstarts[0][1]);
      for (const s of segments(left, bulletinMarks(left, false))) Object.assign(get(s.n), { question: s.text, page: pageOf(s.at) });
      for (const s of segments(right, bulletinMarks(right, true))) get(s.n).answer = s.text.replace(/^\*\s*/, "");
    } else {
      const { text, pageAt } = flatten({ pages });
      const marks = [];
      let expect = 1;
      for (const m of text.matchAll(/(?:^|\n)\s*(\*?)\s?(\d{1,3})\.(?=\s)/g)) {
        const n = Number(m[2]);
        if (m[1] === "*") marks.push({ type: "a", n, at: m.index + m[0].indexOf("*"), end: m.index + m[0].length });
        else if (n === expect) {
          marks.push({ type: "q", n, at: m.index + m[0].indexOf(m[2]), end: m.index + m[0].length });
          expect++;
        }
      }
      for (let i = 0; i < marks.length; i++) {
        const mk = marks[i];
        const seg = norm(text.slice(mk.end, i + 1 < marks.length ? marks[i + 1].at : text.length));
        const it = get(mk.n);
        if (mk.type === "q") Object.assign(it, { question: (it.question + " " + seg).trim(), page: pageAt(mk.at).page });
        else it.answer = (it.answer + " " + seg).trim();
      }
    }
    for (const it of [...byN.values()].sort((a, b) => a.n - b.n)) {
      if (!it.question && !it.answer) continue;
      const both = it.question + " " + it.answer;
      const refs = [...new Set([...both.matchAll(/\b(\d{1,2}(?:\.\d{1,3}){1,5})\b/g)].map((m) => m[1]).filter((r) => !/^\d+\.\d{2}$/.test(r) && !/^\d{1,2}\.\d{1,2}$/.test(r) || /^\d\.\d$/.test(r)))];
      const noChange = /\bno\s+change[sd]?\b|\bremains?\s+(?:the\s+same|unchanged)\b|\bwill\s+not\s+be\s+(?:changed|amended)\b|\bplease\s+refer\s+to\s+(?:the\s+)?(?:TS|TOR|bidding\s+documents)\b/i.test(it.answer);
      items.push({ ...it, refs, categories: categorise(both), effect: !it.answer ? "unanswered" : noChange ? "no-change" : "clarifies" });
    }
  }
  return items;
}

/* Links bulletin items to the requirement clauses they cite. */
export function linkBulletins(requirements, bulletins) {
  const ids = new Map();
  for (const r of requirements) {
    if (!ids.has(r.id)) ids.set(r.id, []);
    ids.get(r.id).push(r.key);
  }
  for (const b of bulletins) {
    b.links = [];
    for (const ref of b.refs) for (const k of ids.get(ref) || []) if (!b.links.includes(k)) b.links.push(k);
  }
  for (const r of requirements) r.bulletins = bulletins.filter((b) => b.links.includes(r.key)).map((b) => b.n);
}

/* ---------- the whole package ---------- */
export function analyzePackage(input) {
  const docs = input.map((d) => ({ ...d, flat: flatten(d) }));
  const facts = extractFacts(docs);
  const requirements = extractRequirements(docs);
  const bulletins = parseBulletins(docs);
  linkBulletins(requirements, bulletins);
  return {
    version: 1,
    files: input.map((d) => ({ name: d.name, role: d.role, pages: d.pages.length, ocrPages: d.pages.filter((p) => p.ocr).length })),
    facts,
    requirements,
    bulletins,
  };
}

/* ---------- checks a reviewer's entries against the facts ---------- */
export function slccCheck(facts, entry, today = new Date()) {
  const out = { status: "not-entered", reasons: [] };
  if (!entry || !entry.amount) return out;
  const amount = Number(entry.amount);
  const reasons = [];
  let fail = false;
  let open = false;
  if (facts.slccMin && facts.slccMin.value) {
    if (amount >= facts.slccMin.value) reasons.push(`Amount meets the minimum of ${peso(facts.slccMin.value)} (${facts.slccMin.basis}).`);
    else { fail = true; reasons.push(`Amount is below the minimum of ${peso(facts.slccMin.value)} (${facts.slccMin.basis}).`); }
  } else { open = true; reasons.push("Minimum SLCC value not found in the documents: check ITB clause 5 by hand."); }
  if (entry.completed === "no") { fail = true; reasons.push("Contract is not fully completed. Ongoing contracts, including recurring colocation still running, do not count as an SLCC."); }
  else if (entry.completed !== "yes") { open = true; reasons.push("Confirm the contract is fully completed, with a certificate of completion or acceptance."); }
  if (entry.similar === "no") { fail = true; reasons.push("Contract is not similar to the project as the BDS defines it."); }
  else if (entry.similar !== "yes") { open = true; reasons.push("Confirm the contract matches the BDS definition of a similar contract."); }
  const years = facts.slccYears && facts.slccYears.value;
  const deadline = facts.deadline ? parseDate(facts.deadline.value) : null;
  if (entry.completedOn && years) {
    const ref = deadline || today;
    const limit = new Date(ref);
    limit.setFullYear(limit.getFullYear() - years);
    const done = new Date(entry.completedOn + "T00:00:00");
    if (done < limit) { fail = true; reasons.push(`Completed before ${limit.toISOString().slice(0, 10)}, outside the ${years}-year window${deadline ? " before the bid deadline" : ""}.`); }
    else reasons.push(`Completed within the ${years}-year window${deadline ? " before the bid deadline" : ""}.`);
  } else { open = true; reasons.push("Enter the completion date to check the time window."); }
  reasons.push("The amount should be adjusted to current prices using the Philippine Statistics Authority (PSA) consumer price indices, as the ITB requires.");
  out.status = fail ? "fail" : open ? "incomplete" : "pass";
  out.reasons = reasons;
  return out;
}

/* Step 2 of the presales check: can VITRO deliver within the period the documents
   allow? Presales guidance: about 30 calendar days for off-the-shelf items; customised
   work takes longer and needs its own estimate. entry: { type, leadDays }. */
export const OFF_THE_SHELF_DAYS = 30;
export function deliveryCheck(facts, entry) {
  const out = { status: "not-entered", reasons: [] };
  const allowed = facts.deliveryDays && facts.deliveryDays.value;
  if (!entry || !entry.type) {
    if (!allowed) out.reasons.push("Delivery period not found in the documents: check the Schedule of Requirements (Section VI) by hand.");
    return out;
  }
  const lead = Number(entry.leadDays) || (entry.type === "off-the-shelf" ? OFF_THE_SHELF_DAYS : 0);
  if (!lead) return { status: "incomplete", reasons: ["Enter the estimated lead time for the customised work."] };
  if (!allowed) return { status: "incomplete", reasons: ["Delivery period not found in the documents: check the Schedule of Requirements (Section VI) by hand."] };
  const where = facts.deliveryDays.file ? ` (${facts.deliveryDays.file}, p. ${facts.deliveryDays.page})` : "";
  const basis = entry.type === "off-the-shelf" && !Number(entry.leadDays) ? ` (presales guidance for off-the-shelf items)` : "";
  if (lead <= allowed) return { status: "pass", reasons: [`Lead time of ${lead} calendar days${basis} fits the ${allowed} days allowed${where}.`] };
  return { status: "fail", reasons: [`Lead time of ${lead} calendar days${basis} is longer than the ${allowed} days allowed${where}.`] };
}

export function parseDate(s) {
  const m = String(s || "").match(/(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})/i);
  if (m) return new Date(`${m[2]} ${m[1]}, ${m[3]} 00:00:00`);
  const n = String(s || "").match(/(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})/i);
  if (n) return new Date(`${n[1]} ${n[2]}, ${n[3]} 00:00:00`);
  return null;
}

export function peso(v) {
  return "PHP " + Number(v).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
