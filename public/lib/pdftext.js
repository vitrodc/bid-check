/* Builds page text from pdf.js text items. Besides the plain reading-order text it
   finds a two-column layout (a vertical gap no text crosses, near the middle of the
   page) and returns each column's text separately. Bid bulletins are set as a
   two-column table, query on the left and answer on the right, and a query or answer
   often runs onto the next page; reading each column on its own keeps them paired.
   Shared by the browser (extract.js) and the Node test scripts. */

export function pageText(items, pageWidth) {
  const text = items.map((it) => (it.str || "") + (it.hasEOL ? "\n" : " ")).join("");
  return { text, cols: columns(items, pageWidth) };
}

function columns(items, width) {
  const boxes = items
    .filter((it) => it.str && it.str.trim())
    .map((it) => ({ x0: it.transform[4], x1: it.transform[4] + (it.width || 0), y: it.transform[5], str: it.str, eol: it.hasEOL, n: it.str.length }));
  const chars = boxes.reduce((s, b) => s + b.n, 0);
  if (!width || chars < 200) return null;
  let best = null;
  for (let x = width * 0.3; x <= width * 0.7; x += 2) {
    let cross = 0, left = 0, right = 0;
    for (const b of boxes) {
      if (b.x0 < x - 1 && b.x1 > x + 1) cross += b.n;
      else if (b.x1 <= x + 1) left += b.n;
      else right += b.n;
    }
    if (left < chars * 0.15 || right < chars * 0.15) continue;
    if (!best || cross < best.cross) best = { x, cross };
  }
  // Prose runs straight across the middle, so most of its text crosses any split. A
  // table page crosses only at its title or a full-width row; those go to the left
  // column, where a heading belongs.
  if (!best || best.cross > chars * 0.35) return null;
  const join = (bs) => {
    // group into lines by y (top to bottom), then left to right
    const sorted = [...bs].sort((a, b) => b.y - a.y || a.x0 - b.x0);
    let out = "", lastY = null;
    for (const b of sorted) {
      if (lastY !== null && Math.abs(b.y - lastY) > 3) out += "\n";
      else if (lastY !== null) out += " ";
      out += b.str;
      lastY = b.y;
    }
    return out;
  };
  const isLeft = (b) => b.x1 <= best.x + 1 || b.x0 < best.x - 1;
  return [join(boxes.filter(isLeft)), join(boxes.filter((b) => !isLeft(b)))];
}
