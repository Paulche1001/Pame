const COLORS = ["#181818", "#e53935", "#fb8c00", "#fdd835", "#43a047", "#1e88e5", "#8e24aa", "#795548", "#ffffff", "#ec407a"];
const WIDTHS = [0.005, 0.012, 0.025];

function normalizeAnswer(value) {
  return String(value).normalize("NFKC").toLocaleLowerCase("de-DE")
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/\p{Cf}/gu, "").replace(/\s+/gu, " ").trim();
}
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++) next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + (a[i] === b[j] ? 0 : 1)));
    row = next;
  }
  return row[b.length];
}
function matchesAnswer(guess, word) {
  const a = normalizeAnswer(guess), b = normalizeAnswer(word);
  const tolerance = b.length <= 4 ? 0 : b.length <= 8 ? 1 : 2;
  return Math.abs(a.length - b.length) <= tolerance && distance(a, b) <= tolerance;
}
function containsAnswer(guess, word) {
  const compact = text => normalizeAnswer(text).replace(/[^\p{L}\p{N}]/gu, "");
  if (compact(guess).includes(compact(word))) return true;
  const tokens = normalizeAnswer(guess).split(/[^\p{L}\p{N}-]+/u).filter(Boolean);
  const wordParts = normalizeAnswer(word).split(/[\s-]+/u).length;
  for (let i = 0; i < tokens.length; i++) {
    for (const count of new Set([1, wordParts])) {
      if (matchesAnswer(tokens.slice(i, i + count).join(" "), word)) return true;
    }
  }
  return false;
}
module.exports = { COLORS, WIDTHS, normalizeAnswer, matchesAnswer, containsAnswer };
