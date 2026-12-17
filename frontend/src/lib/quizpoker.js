export function parseMoney(raw) {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(raw.trim());
  if (!match) return null;
  const amount = Number(match[1] + (match[2] || "").padEnd(2, "0"));
  return Number.isSafeInteger(amount) ? amount : null;
}

export function moneyField(cents) {
  const digits = String(cents).padStart(3, "0");
  return digits.slice(0, -2) + "," + digits.slice(-2);
}
export function euro(cents) {
  const [whole, fraction] = moneyField(Math.abs(cents)).split(",");
  return (cents < 0 ? "−" : "") + Number(whole).toLocaleString("de-DE") + "," + fraction + " €";
}
export const validNumber = text => text.trim().length <= 64 && /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(text.trim());
// Group the server's decimal string without rounding long estimates to a JS number.
export function display(value) {
  const [whole, fraction] = String(value).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return fraction ? grouped + "," + fraction : grouped;
}
export const actions = { check: "Hat geschoben", fold: "Ausgestiegen", call: "Mitgegangen", bet: "Gesetzt", raise: "Erhöht" };
export function status(row, state) {
  if (row.master) return "Quizmaster";
  if (row.sittingOut) return "Setzt aus";
  if (state.screen === "participation") {
    if (row.id === state.turn) return "Entscheidet gerade";
    if (row.playing) return row.allIn ? "Spielt mit · All-in" : "Spielt mit";
  }
  if (row.folded) return actions.fold;
  if (state.screen === "estimate" && row.playing) {
    return (row.estimated ? "Geschätzt" : "Überlegt …") + (row.allIn ? " · All-in" : "");
  }
  if (row.id === state.turn) return "Am Zug";
  if (row.allIn && state.screen !== "results") return "All-in";
  if (!row.balance) return "Ausgeschieden";
  if (row.winner) return "Gewonnen";
  if (row.action) return actions[row.action];
  return "Wartet";
}
