// Builds docs/manual/Grocery-POS-User-Manual.pdf from manual.html, and
// docs/manual/Grocery-POS-User-Manual-Roman-Urdu.pdf from manual-roman-urdu.html (both use print.css and images/).
//
// Usage (from the repository root): node docs/manual/build-pdf.mjs            builds both
//                                   node docs/manual/build-pdf.mjs --lang=ur   builds one (en or ur)
//
// - <figure data-shot="name" class="...">Caption</figure> becomes images/name.png with a numbered
//   caption, or a dashed "screenshot slot" box when that image does not exist yet
//   (take the screenshots with take-screenshots.mjs, then build again).
// - The table of contents is made from the part, chapter (h2) and section (h3) headings.
//   Its page numbers are read from the PDF's named destinations after a first render.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const require = createRequire(import.meta.url);
const { chromium } = require(
  path.join(root, 'node_modules/.pnpm/playwright@1.65.0/node_modules/playwright'),
);

const LANGUAGES = {
  en: { source: 'manual.html', output: 'Grocery-POS-User-Manual.pdf', figure: 'Figure', missing: 'Screenshot coming soon' },
  ur: { source: 'manual-roman-urdu.html', output: 'Grocery-POS-User-Manual-Roman-Urdu.pdf', figure: 'Tasweer', missing: 'Screenshot jald aa raha hai' },
};

/** Replaces each screenshot slot with its image, or a placeholder when the image is missing. */
function fillScreenshotSlots(html, language) {
  let figureNumber = 0;
  const missing = [];
  const out = html.replace(
    /<figure data-shot="([\w-]+)"(?: class="([^"]*)")?>([\s\S]*?)<\/figure>/g,
    (_, name, className = '', caption) => {
      figureNumber += 1;
      const file = `images/${name}.png`;
      const label = `<figcaption>${language.figure} ${figureNumber}. ${caption.trim()}</figcaption>`;
      if (existsSync(path.join(here, file))) {
        return `<figure class="${className}"><img src="${file}" alt="${caption.trim()}">${label}</figure>`;
      }
      missing.push(name);
      return `<figure class="${className}"><div class="slot"><strong>${language.missing}</strong>${file}</div>${label}</figure>`;
    },
  );
  return { html: out, missing };
}

/** Builds the table of contents in the page; page numbers are filled in later. */
function buildToc() {
  const slug = (text) =>
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  const used = new Set();
  const entries = [];
  for (const heading of document.querySelectorAll('main h2.part, main h2.chapter, main > h3')) {
    if (!heading.id) {
      let id = slug(heading.textContent);
      while (used.has(id)) id += '-x';
      heading.id = id;
    }
    used.add(heading.id);
    const level = heading.classList.contains('part') ? 'part' : heading.tagName === 'H2' ? '2' : '3';
    const num = heading.querySelector('.num')?.textContent;
    const title = [...heading.childNodes].filter((node) => !node.classList?.contains('num')).map((node) => node.textContent).join('').trim();
    entries.push({ id: heading.id, level, text: num ? `${num}. ${title}` : title });
  }
  const list = document.querySelector('#toc-list');
  list.innerHTML = entries
    .map(
      (entry) =>
        `<li class="lvl-${entry.level}"><a href="#${entry.id}"><span class="t">${entry.text}</span>` +
        `<span class="dots"></span><span class="pg" data-for="${entry.id}">00</span></a></li>`,
    )
    .join('');
  return entries.map((entry) => entry.id);
}

/** Reads `{ destinationName: pageNumber }` from a Chromium PDF (named destinations in /Dests). */
function readDestinations(buffer) {
  const pdf = buffer.toString('latin1');
  const objects = new Map();
  for (const match of pdf.matchAll(/\n(\d+) 0 obj\n([\s\S]*?)\nendobj/g)) {
    objects.set(match[1], match[2]);
  }
  const catalog = [...objects.values()].find((body) => /\/Type \/Catalog/.test(body));
  const pages = [];
  const walk = (number) => {
    const body = objects.get(number);
    if (/\/Type \/Pages/.test(body)) {
      for (const kid of body.match(/\/Kids \[([^\]]*)\]/)[1].matchAll(/(\d+) 0 R/g)) walk(kid[1]);
    } else {
      pages.push(number);
    }
  };
  walk(catalog.match(/\/Pages (\d+) 0 R/)[1]);
  const destsRef = catalog.match(/\/Dests (\d+) 0 R/);
  const dests = destsRef ? objects.get(destsRef[1]) : catalog.match(/\/Dests (<<[\s\S]*?>>)/)?.[1] ?? '';
  const result = {};
  for (const match of dests.matchAll(/\/([\w-]+) \[(\d+) 0 R/g)) {
    result[match[1]] = pages.indexOf(match[2]) + 1;
  }
  return { pageCount: pages.length, destinations: result };
}

async function main(language) {
  const OUTPUT = path.join(here, language.output);
  const source = readFileSync(path.join(here, language.source), 'utf8');
  const { html, missing } = fillScreenshotSlots(source, language);
  const base = `<base href="${pathToFileURL(here).href}/">`;
  const document = html.replace('<head>', `<head>\n${base}`);

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    // Loaded from a file URL so the stylesheet and images resolve; the HTML is passed in directly.
    await page.goto(pathToFileURL(path.join(here, language.source)).href);
    await page.setContent(document, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const ids = await page.evaluate(buildToc);

    const options = {
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      // The footer with page numbers comes from @page margin boxes in print.css (none on the cover).
      outline: true,
      tagged: true,
    };
    const draft = readDestinations(await page.pdf(options));
    const lost = ids.filter((id) => !draft.destinations[id]);
    if (lost.length) {
      console.warn(`No page found for ${lost.length} headings: ${lost.join(', ')}`);
    }
    await page.evaluate((destinations) => {
      for (const element of document.querySelectorAll('#toc-list .pg')) {
        element.textContent = destinations[element.dataset.for] ?? '';
      }
    }, draft.destinations);

    const finalPdf = await page.pdf(options);
    writeFileSync(OUTPUT, finalPdf);
    const { pageCount } = readDestinations(finalPdf);
    console.log(`Saved ${path.relative(root, OUTPUT)} (${pageCount} pages, ${(finalPdf.length / 1048576).toFixed(1)} MB)`);
    if (missing.length) {
      console.log(`Screenshot slots still empty (${missing.length}): ${missing.join(', ')}`);
    }
  } finally {
    await browser.close();
  }
}

const only = process.argv.find((arg) => arg.startsWith('--lang='))?.slice(7);
if (only && !LANGUAGES[only]) {
  throw new Error(`Unknown --lang=${only}. Use one of: ${Object.keys(LANGUAGES).join(', ')}`);
}
for (const code of only ? [only] : Object.keys(LANGUAGES)) {
  await main(LANGUAGES[code]);
}
