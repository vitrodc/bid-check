/* Turns what a person types into a safe SQLite FTS5 query. Every term is quoted, so
   operators and punctuation in a search ("TIA-942", "ISO/IEC 27001", "Rated-3") are
   matched as text instead of being read as query syntax. Terms are ANDed; the last
   term also matches as a prefix so results appear while typing. */
export function ftsQuery(input) {
  const terms = String(input || "")
    .normalize("NFKC")
    .match(/[\p{L}\p{N}]+(?:[-/.][\p{L}\p{N}]+)*/gu);
  if (!terms) return "";
  const q = terms.slice(0, 12).map((t) => `"${t.replace(/"/g, "")}"`);
  q[q.length - 1] += "*";
  return q.join(" ");
}

/* For evidence suggestions: each phrase quoted, phrases ORed, so a file matching any
   of a requirement's key terms is a candidate and bm25 ranks the best ones first. */
export function ftsAny(phrases) {
  const out = [];
  for (const p of Array.isArray(phrases) ? phrases.slice(0, 6) : []) {
    const terms = String(p || "").normalize("NFKC").match(/[\p{L}\p{N}]+/gu);
    if (terms) out.push(`"${terms.slice(0, 6).join(" ")}"`);
  }
  return out.join(" OR ");
}
