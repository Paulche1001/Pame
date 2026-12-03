import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cache = path.join(root, ".test-artifacts", "pixel-import");
const destination = path.join(root, "frontend", "public", "pixel", "commons");
const manifestFile = path.join(destination, "sources.json");
const bankFile = path.join(root, "backend", "src", "questions", "pixelPictures.json");
const userAgent = "PameImageImporter/1.0 (https://github.com/Paulche1001/Pame; educational party game)";
const motifs = JSON.parse(await fs.readFile(path.join(root, "scripts", "pixel-motifs.json"), "utf8"));
const specs = Object.entries(motifs).flatMap(([category, entries]) => entries.map(([title, article, file]) => ({ title, article, category, file })));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const slug = text => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const normalize = text => text.replaceAll("_", " ").toLowerCase();
const text = html => String(html || "").replace(/<[^>]*>/g, " ").replace(/&#(x[0-9a-f]+|\d+);/gi, (_, n) => String.fromCodePoint(n[0].toLowerCase() === "x" ? parseInt(n.slice(1), 16) : Number(n))).replace(/&(?:amp|quot|apos|lt|gt|nbsp);/g, n => ({ "&amp;": "&", "&quot;": '"', "&apos;": "'", "&lt;": "<", "&gt;": ">", "&nbsp;": " " })[n]).replace(/\s+/g, " ").trim();
const escape = value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, "utf8")); } catch (error) { if (error.code === "ENOENT") return fallback; throw error; }
}

async function request(url) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(url, { headers: { "User-Agent": userAgent }, signal: AbortSignal.timeout(45000) });
    if (response.ok) return response;
    if (![429, 502, 503, 504].includes(response.status) || attempt === 3) throw Error(`HTTP ${response.status}: ${url}`);
    await response.arrayBuffer();
    await sleep(Math.min(30000, Number(response.headers.get("retry-after")) * 1000 || 1500 * 2 ** attempt));
  }
}

async function api(host, params) {
  const url = new URL(`https://${host}/w/api.php`);
  url.search = new URLSearchParams({ action: "query", format: "json", formatversion: "2", maxlag: "5", ...params });
  const result = await (await request(url)).json();
  if (result.error) throw Error(result.error.info);
  return result.query || {};
}

async function leadImages() {
  if (specs.every(spec => spec.file)) return {};
  const file = path.join(cache, "lead-images.json");
  const cached = await readJson(file, null);
  if (cached) return cached;
  const result = {};
  for (let offset = 0; offset < specs.length; offset += 25) {
    const batch = specs.slice(offset, offset + 25);
    const query = await api("en.wikipedia.org", { prop: "pageimages", piprop: "name", pilicense: "free", redirects: "1", titles: batch.map(spec => spec.article).join("|") });
    const aliases = new Map([...(query.normalized || []), ...(query.redirects || [])].map(entry => [normalize(entry.from), normalize(entry.to)]));
    const pages = new Map((query.pages || []).map(page => [normalize(page.title), page.pageimage]));
    for (const spec of batch) {
      let key = normalize(spec.article);
      for (let i = 0; aliases.has(key) && i < 10; i++) key = aliases.get(key);
      result[spec.article] = pages.get(key) || null;
    }
    await sleep(250);
  }
  await fs.writeFile(file, JSON.stringify(result, null, 2));
  return result;
}

function candidate(page) {
  const image = page.imageinfo?.[0];
  const metadata = image?.extmetadata || {};
  const license = text(metadata.LicenseShortName?.value);
  const author = text(metadata.Artist?.value);
  const licenseUrl = metadata.LicenseUrl?.value?.replace(/^http:/, "https:");
  const publicDomain = /^(Public domain|CC0)/i.test(license);
  const cc = /^CC BY(?:-SA)? [\d.,]+(?: [a-z]{2})?$/i.test(license) && /^https:\/\/creativecommons\.org\/licenses\/by(?:-sa)?\//.test(licenseUrl || "");
  if (!image || (!publicDomain && !cc) || (!author && !publicDomain) || !["image/jpeg", "image/png", "image/webp"].includes(image.mime)) return null;
  if (image.width < 300 || image.height < 300 || image.width / image.height < .35 || image.width / image.height > 2.7) return null;
  const downloadUrl = image.thumburl || image.url;
  if (!/^https:\/\/(?:upload|thumb)\.wikimedia\.org\//.test(downloadUrl)) return null;
  return {
    commonsTitle: page.title, sourceUrl: image.descriptionurl,
    originalUrl: image.url, downloadUrl,
    width: image.thumbwidth || image.width, height: image.thumbheight || image.height,
    mime: image.thumbmime || image.mime,
    author: author || "Nicht angegeben (gemeinfrei)", license,
    licenseUrl: licenseUrl || (license.startsWith("CC0") ? "https://creativecommons.org/publicdomain/zero/1.0/" : "https://creativecommons.org/publicdomain/mark/1.0/"),
    attribution: text(metadata.Attribution?.value),
    originalMetadata: metadata,
  };
}

async function fileInfo(titles) {
  return (await api("commons.wikimedia.org", { prop: "imageinfo", titles: titles.map(title => title.startsWith("File:") ? title : "File:" + title).join("|"), iiprop: "url|size|mime|thumbmime|extmetadata", iiurlwidth: "1000", iiurlheight: "1000" })).pages || [];
}

async function resolveImages(leads) {
  const file = path.join(cache, "resolved-images.json");
  const selected = await readJson(file, {});
  const pending = specs.filter(spec => !selected[spec.title] || (spec.file && selected[spec.title].commonsTitle !== spec.file));
  for (let offset = 0; offset < pending.length; offset += 15) {
    const batch = pending.slice(offset, offset + 15);
    const names = batch.map(spec => spec.file || leads[spec.article]).filter(Boolean);
    const info = names.length ? await fileInfo(names) : [];
    for (const spec of batch) {
      const wanted = spec.file || (leads[spec.article] && "File:" + leads[spec.article]);
      const page = info.find(page => normalize(page.title) === normalize(wanted || ""));
      const chosen = page && candidate(page);
      if (spec.file && !chosen) throw Error(`Ausgewählte Datei fehlt oder erfüllt die Lizenz-/Bildprüfung nicht: ${spec.file}`);
      if (chosen) selected[spec.title] = chosen;
    }
    await sleep(250);
  }
  for (const spec of specs.filter(spec => !selected[spec.title])) {
    const query = await api("commons.wikimedia.org", { generator: "search", gsrsearch: `${spec.article} filetype:bitmap`, gsrnamespace: "6", gsrlimit: "10", prop: "imageinfo", iiprop: "url|size|mime|thumbmime|extmetadata", iiurlwidth: "1000", iiurlheight: "1000" });
    const chosen = (query.pages || []).sort((a, b) => a.index - b.index).map(candidate).find(Boolean);
    if (!chosen) throw Error(`Kein geeignetes lizenziertes Bild: ${spec.title}`);
    selected[spec.title] = chosen;
    console.log(`Bildquelle ergänzt: ${spec.title}`);
    await sleep(350);
  }
  await fs.writeFile(file, JSON.stringify(selected, null, 2));
  return selected;
}

async function download(spec, source) {
  const extension = ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" })[source.mime];
  if (!extension) throw Error(`Ungeeignetes Dateiformat: ${spec.title}`);
  const filename = slug(spec.title) + "." + extension;
  const staged = path.join(cache, filename);
  const infoFile = staged + ".json";
  let bytes;
  const previous = await readJson(infoFile, null);
  if (previous?.downloadUrl === source.downloadUrl) {
    bytes = await fs.readFile(staged);
    if (hash(bytes) !== previous.sha256) bytes = null;
  }
  if (!bytes) {
    const response = await request(source.downloadUrl);
    if (!response.headers.get("content-type")?.startsWith("image/")) throw Error(`Keine Bilddatei: ${spec.title}`);
    bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 1000 || bytes.length > 4000000) throw Error(`Ungeeignete Dateigröße: ${spec.title}`);
    await fs.writeFile(staged, bytes);
    await fs.writeFile(infoFile, JSON.stringify({ downloadUrl: source.downloadUrl, sha256: hash(bytes) }));
  }
  return { ...source, title: spec.title, category: spec.category, filename, bytes: bytes.length, sha256: hash(bytes), changes: "Als Wikimedia-Vorschaubild verkleinert gespeichert; im Spiel dynamisch verpixelt.", importedAt: new Date().toISOString() };
}

function creditsHtml(images) {
  return `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Pixelraten – Bildnachweise</title><style>body{font:16px/1.6 system-ui;max-width:1000px;margin:40px auto;padding:0 24px;background:#151022;color:#f6f2fa}a{color:#c7b2ff}li{margin:28px 0;padding-bottom:24px;border-bottom:1px solid #463755}img{display:block;max-width:240px;max-height:180px;margin:12px 0}code{overflow-wrap:anywhere}</style><h1>Pixelraten: Bildnachweise</h1><p>Die folgenden Fotos stammen aus Wikimedia Commons. Für Pame werden sie verkleinert gespeichert und während des Spiels dynamisch verpixelt. Für jedes Bild gilt die unten verlinkte Original-Lizenz, einschließlich ihrer Bedingungen für Bearbeitungen. Diese Bildlizenzen gelten unabhängig von der Lizenz des Programm-Codes.</p><ol>${images.map(image => `<li id="${slug(image.title)}"><h2>${escape(image.title)}</h2><img loading="lazy" src="${escape(image.filename)}" alt="${escape(image.title)}"><p>Urheber: ${escape(image.author)}${image.attribution ? "<br>Gewünschter Bildnachweis: " + escape(image.attribution) : ""}<br>Lizenz: <a href="${escape(image.licenseUrl)}">${escape(image.license)}</a><br>Originaltitel: ${escape(text(image.originalMetadata.ObjectName?.value) || image.commonsTitle.replace(/^File:/, ""))}<br><a href="${escape(image.sourceUrl)}">Original und Lizenzangaben bei Wikimedia Commons</a><br>Datei: <code>${escape(image.filename)}</code></p></li>`).join("\n")}</ol></html>\n`;
}

await fs.mkdir(cache, { recursive: true });
if (specs.length !== 100 || new Set(specs.map(spec => slug(spec.title))).size !== 100) throw Error("Es werden 100 eindeutige Motive erwartet.");
console.log("Ermittle Bildquellen und Lizenzen für 100 Motive …");
const leads = await leadImages();
const selected = await resolveImages(leads);
const downloaded = Array(specs.length);
let cursor = 0;
let completed = 0;
await Promise.all(Array.from({ length: 2 }, async () => {
  while (cursor < specs.length) {
    const index = cursor++;
    downloaded[index] = await download(specs[index], selected[specs[index].title]);
    completed++;
    if (completed % 10 === 0) console.log(`${completed}/100 Bilder heruntergeladen und geprüft.`);
    await sleep(350);
  }
}));

// Den laufenden Fragensatz erst ändern, wenn alle Downloads vollständig sind.
await fs.mkdir(destination, { recursive: true });
const oldSources = await readJson(manifestFile, []);
for (const image of downloaded) await fs.copyFile(path.join(cache, image.filename), path.join(destination, image.filename));
const currentFiles = new Set(downloaded.map(image => image.filename));
for (const old of oldSources) {
  if (path.basename(old.filename) !== old.filename) throw Error("Ungültiger alter Bildpfad.");
  if (!currentFiles.has(old.filename)) await fs.unlink(path.join(destination, old.filename)).catch(error => { if (error.code !== "ENOENT") throw error; });
}
const existing = (await readJson(bankFile, [])).filter(entry => !entry.image.startsWith("/pixel/commons/"));
const additions = downloaded.map(image => ({ title: image.title, image: "/pixel/commons/" + image.filename, category: image.category, credit: { author: image.author, license: image.license, licenseUrl: image.licenseUrl, sourceUrl: image.sourceUrl, attribution: image.attribution } }));
await fs.writeFile(manifestFile, JSON.stringify(downloaded, null, 2) + "\n");
await fs.writeFile(path.join(destination, "sources.html"), creditsHtml(downloaded));
await fs.writeFile(bankFile, JSON.stringify([...existing, ...additions].map((entry, index) => ({ ...entry, id: index + 1 })), null, 2) + "\n");
console.log(`Fertig: 100 neue Bilder, ${existing.length + additions.length} Motive insgesamt; ${(downloaded.reduce((sum, image) => sum + image.bytes, 0) / 1024 / 1024).toFixed(1)} MiB.`);
