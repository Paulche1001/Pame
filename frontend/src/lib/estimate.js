const format = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 8 });
const scientific = new Intl.NumberFormat("de-DE", { notation: "scientific", maximumFractionDigits: 3 });

export function formatEstimate(value) {
  if (Math.abs(value) >= 1e12 || (value !== 0 && Math.abs(value) < 1e-8)) return scientific.format(value);
  return format.format(value);
}
