// sRGB under D65, with the CIE 1931 2° standard observer.
function rgbToLab(rgb) {
  const [r, g, b] = rgb.map(value =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  );
  const f = t => t > (6 / 29) ** 3 ? Math.cbrt(t) : (841 / 108) * t + 4 / 29;
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const y = f(0.2126729 * r + 0.7151522 * g + 0.0721750 * b);
  const z = f((0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

function hexToLab(hex) {
  return rgbToLab(hex.slice(1).match(/../g).map(pair => parseInt(pair, 16) / 255));
}

function hslToLab({ h, s, l }) {
  const light = l / 100;
  const amplitude = s / 100 * Math.min(light, 1 - light);
  return rgbToLab([0, 8, 4].map(offset => {
    const k = (offset + h / 30) % 12;
    return light - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  }));
}

// CIEDE2000, unit weighting factors. Hue angles are in degrees throughout.
const radians = Math.PI / 180;
const cos = angle => Math.cos(angle * radians);
const sin = angle => Math.sin(angle * radians);
const hue = (a, b) => (Math.atan2(b, a) / radians + 360) % 360;
const chromaWeight = c => Math.sqrt(c ** 7 / (c ** 7 + 25 ** 7));

function deltaE2000([l1, a1, b1], [l2, a2, b2]) {
  const meanC = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const g = 0.5 * (1 - chromaWeight(meanC));
  const ax = a1 * (1 + g), ay = a2 * (1 + g);
  const c1 = Math.hypot(ax, b1), c2 = Math.hypot(ay, b2);
  const h1 = hue(ax, b1), h2 = hue(ay, b2);
  let dh = h2 - h1;
  let meanHue = (h1 + h2) / 2;
  if (c1 * c2 === 0) {
    dh = 0;
    meanHue = h1 + h2;
  } else if (Math.abs(dh) > 180) {
    dh -= Math.sign(dh) * 360;
    meanHue += meanHue < 180 ? 180 : -180;
  }
  const c = (c1 + c2) / 2;
  const lightDistance = ((l1 + l2) / 2 - 50) ** 2;
  const t = 1 - 0.17 * cos(meanHue - 30) + 0.24 * cos(2 * meanHue)
    + 0.32 * cos(3 * meanHue + 6) - 0.20 * cos(4 * meanHue - 63);
  const rotation = -2 * chromaWeight(c) * sin(60 * Math.exp(-(((meanHue - 275) / 25) ** 2)));
  const dl = (l2 - l1) / (1 + 0.015 * lightDistance / Math.sqrt(20 + lightDistance));
  const dc = (c2 - c1) / (1 + 0.045 * c);
  const dH = 2 * Math.sqrt(c1 * c2) * sin(dh / 2) / (1 + 0.015 * c * t);
  return Math.sqrt(dl * dl + dc * dc + dH * dH + rotation * dc * dH);
}

module.exports = { hslToLab, hexToLab, deltaE2000 };
