/** מוצרים שמוצגים ראשונים כשהחיפוש הוא קידומת של המילה (שם מדויק כפי שמופיע בקטלוג) */
const PINNED_SEARCH_PRODUCTS = [
  { keyword: "הכשרה", name: "תוכנית הכשרה מקצועית ועסקית" },
  { keyword: "הכנה", name: "הכנה לכיתה א - ערכה מלאה" },
];

export function filterAndRankProducts(products, query) {
  const q = String(query || "").trim();
  const matched = (products || []).filter((p) => String(p.name || "").includes(q));
  if (q.length < 2) return matched;

  const pinnedNames = PINNED_SEARCH_PRODUCTS
    .filter(({ keyword, name }) => keyword.startsWith(q) || (q.startsWith(keyword) && name.includes(q)))
    .map(({ name }) => name);
  if (!pinnedNames.length) return matched;

  const rank = (p) => {
    const idx = pinnedNames.indexOf(String(p.name || "").trim());
    return idx === -1 ? pinnedNames.length : idx;
  };
  return matched
    .map((p, i) => ({ p, i, r: rank(p) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(({ p }) => p);
}
