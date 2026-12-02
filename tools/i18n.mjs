#!/usr/bin/env node
// dafaspace.com in every language of the apps (CLAUDE.md, Languages).
//
// index.html is the one page edited by hand, in English. Every translatable text in it carries
// a key: data-t="key" translates the element's inner HTML, data-t-attr="attr:key,attr:key" its
// attributes. Translations live in i18n/<code>.json as { key: { text, from } }, where "from" is
// the hash of the English the text was made from, so a changed English line shows as stale.
// Two optional fields record where a line came from (Dafa, 30 Nov 2026):
//   "by": "ai", "dafa", or the translator's name
//   "checked": { "reader": "<name>", "date": "YYYY-MM-DD", "of": "<hash of the text the reader saw>" }
// A check counts only while "of" matches the current text and the line is not stale; any edit after
// the reading makes it an old check. check prints, per language, how many lines a native reader has read.
//
// about.html (dafaspace.com/about, the address every app's "Made by dafaspace" links to, Dafa 2 Dec 2026)
// is generated, never edited: index.html gives it the head, header, footer, scripts, the language offer,
// the tagline and the bio paragraphs, so the bio cannot drift from "More about me"; tools/about-page.html
// gives it the title, the description, its own CSS and the main column around those pieces.
//
//   node tools/i18n.mjs build   writes i18n/en.json, the I18N block in index.html, about.html, and
//                               <code>/index.html and <code>/about.html for every language that has a
//                               translation file
//   node tools/i18n.mjs gate    the pre-commit hook's test: exits 1 only when a translation or a page is behind
//   node tools/i18n.mjs check   reports stale and missing texts, out-of-date pages, and languages an
//                               app has but the site lacks; exits 1 when anything needs doing
//
// checkSiteLanguages() is the same check as a function, for the nightly _portfolio/check-sites.mjs.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APPS = path.resolve(ROOT, '..');
const SITE = 'https://dafaspace.com';
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const hash = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 10);
const LANGS = JSON.parse(read('i18n/languages.json'));

// Where each app keeps its language list. A list that cannot be read is reported, not skipped:
// a refactor in an app must show up here rather than let the comparison pass on nothing.
const keysOf = s => [...s.matchAll(/(?:^|[{,])\s*'?([a-z]{2}(?:-[A-Z]{2})?)'?\s*:/g)].map(m => m[1]);
const between = (s, a, b) => { const i = s.indexOf(a); if (i < 0) return ''; const j = s.indexOf(b, i + a.length); return j < 0 ? '' : s.slice(i + a.length, j); };
const APP_SOURCES = [
  { app: 'Cinemail', file: 'Cinemail/app/index.html', codes: s => [...s.matchAll(/class="lang-btn[^"]*" data-lang="([a-zA-Z-]+)"/g)].map(m => m[1]) },
  { app: 'Astrovarium', file: 'AstroVarium/index.html', codes: s => [...between(s, 'const LANGS=', ';').matchAll(/\['([a-zA-Z-]+)'/g)].map(m => m[1]) },
  { app: 'Spotanote', file: 'Spotanote/spotanote/web/i18n.js', codes: s => keysOf(between(s, 'const LANGS=', '}')) },
  { app: 'Underpicture', file: 'Underpicture/app/index.html', codes: s => keysOf(between(s, 'const LANGS = {', '};')) },
];

// Every keyed text in the page, in document order: { key, start, end, attr } spans into the html.
// Tags are matched with their quoted attributes, so a ">" inside a value does not end the tag. Tags
// inside <script> or a comment are not keys. Spans may not overlap: a key inside another key's text
// would be written twice, so it stops the build instead of shipping a broken page.
function spans(html) {
  const out = [], skip = [...html.matchAll(/<script\b[\s\S]*?<\/script>|<!--[\s\S]*?-->/g)].map(m => [m.index, m.index + m[0].length]);
  for (const m of html.matchAll(/<([a-zA-Z][a-zA-Z0-9]*)\b(?:[^>"']|"[^"]*"|'[^']*')*>/g)) {
    if (!/\sdata-t(?:-attr)?="/.test(m[0]) || skip.some(([a, b]) => m.index > a && m.index < b)) continue;
    const [tag, name] = m, open = m.index;
    const attrs = /\sdata-t-attr="([^"]*)"/.exec(tag), own = /\sdata-t="([^"]*)"/.exec(tag);
    for (const pair of attrs ? attrs[1].split(',') : []) {
      const [attr, key] = pair.split(':');
      const a = new RegExp(`\\s${attr}="([^"]*)"`).exec(tag);
      if (!a) throw new Error(`${key}: no ${attr}="" on ${tag}`);
      const start = open + a.index + a[0].length - a[1].length - 1;
      out.push({ key, start, end: start + a[1].length, attr: true });
    }
    if (!own) continue;
    // the element's inner HTML runs to its own closing tag, counting nested ones of the same name
    let depth = 1, close;
    const re = new RegExp(`<(/?)${name}\\b[^>]*>`, 'g');
    re.lastIndex = open + tag.length;
    while ((close = re.exec(html))) { depth += close[1] ? -1 : 1; if (!depth) break; }
    if (!close) throw new Error(`${own[1]}: no closing </${name}>`);
    out.push({ key: own[1], start: open + tag.length, end: close.index });
  }
  out.sort((a, b) => a.start - b.start);
  for (let i = 1; i < out.length; i++) if (out[i].start < out[i - 1].end) throw new Error(`key ${out[i].key} sits inside key ${out[i - 1].key}`);
  return out;
}

function english(html) {
  const en = {};
  for (const s of spans(html)) {
    const text = html.slice(s.start, s.end);
    if (s.key in en && en[s.key] !== text) throw new Error(`key ${s.key} has two different English texts`);
    en[s.key] = text;
  }
  return en;
}

const translations = () => LANGS.filter(l => l.code !== 'en' && fs.existsSync(path.join(ROOT, 'i18n', `${l.code}.json`)))
  .map(l => ({ ...l, dict: JSON.parse(read(`i18n/${l.code}.json`)) }));

// og:locale wants language_TERRITORY; Facebook names Arabic ar_AR
const OG_LOCALE = { en: 'en_US', ru: 'ru_RU', uk: 'uk_UA', ka: 'ka_GE', es: 'es_ES', 'pt-BR': 'pt_BR', fr: 'fr_FR', de: 'de_DE',
  it: 'it_IT', tr: 'tr_TR', ja: 'ja_JP', he: 'he_IL', ar: 'ar_AR' };
const PAGES = ['index', 'about'];
const pathOf = (code, page = 'index') => (code === 'en' ? '/' : `/${code}/`) + (page === 'index' ? '' : page);
const fileOf = (code, page) => path.join(ROOT, code === 'en' ? '' : code, `${page}.html`);

// The about page's English source, assembled from index.html and tools/about-page.html (see the top).
function aboutSource(index) {
  const f = read('tools/about-page.html');
  const pick = (re, s, what) => { const m = re.exec(s); if (!m) throw new Error(`about page: no ${what}`); return m[0]; };
  const bio = pick(/<div class="bio">[\s\S]*?<\/div>/, index, 'bio in index.html').match(/<p data-t="bio\.[^"]*">[\s\S]*?<\/p>/g);
  if (!bio?.length) throw new Error('about page: no bio paragraphs in index.html');
  const offer = pick(/<div class="lang-offer"[\s\S]*?<\/div>/, index, 'language offer in index.html');
  const tagline = pick(/<p class="tagline"[\s\S]*?<\/p>/, index, 'tagline in index.html');
  const title = pick(/<title[^>]*>[^<]*<\/title>/, f, 'title');
  const titleText = />([^<]*)</.exec(title)[1];
  const desc = pick(/<meta name="description"[^>]*>/, f, 'meta description');
  const descText = /content="([^"]*)"/.exec(desc)[1];
  const style = pick(/<style>[\s\S]*?<\/style>/, f, 'style');
  const main = pick(/<main[\s\S]*?<\/main>/, f, 'main')
    .replace('<!-- OFFER -->', () => offer).replace('<!-- TAGLINE -->', () => tagline)
    .replace('<!-- BIO -->', () => bio.join('\n      '));
  const swap = (s, re, to) => { if (!re.test(s)) throw new Error(`about page: index.html has no ${re}`); return s.replace(re, () => to); };
  let html = index;
  html = swap(html, /<title[^>]*>[^<]*<\/title>/, title);
  html = swap(html, /<meta name="description"[^>]*>/, desc);
  html = swap(html, /<meta property="og:title"[^>]*>/, `<meta property="og:title" data-t-attr="content:about.title" content="${titleText}">`);
  html = swap(html, /<meta property="og:description"[^>]*>/, `<meta property="og:description" data-t-attr="content:about.description" content="${descText}">`);
  html = swap(html, /<meta property="og:url"[^>]*>/, `<meta property="og:url" content="${SITE}/about">`);
  html = swap(html, /<main>[\s\S]*<\/main>/, main);
  html = swap(html, /\n  <!-- I18N:START/, `\n  ${style}\n\n  <!-- I18N:START`);
  return html;
}

const sourcesOf = index => ({ index, about: aboutSource(index) });

// Every key of every page; a key shared by two pages must have the same English on both.
function englishAll(sources) {
  const en = {};
  for (const [page, html] of Object.entries(sources)) for (const [k, v] of Object.entries(english(html))) {
    if (k in en && en[k] !== v) throw new Error(`key ${k} has two different English texts (${page})`);
    en[k] = v;
  }
  return en;
}

function block(code, live, page) {
  const site = live.map(l => ({ code: l.code, name: l.name, dir: l.dir, path: pathOf(l.code, page),
    ...(l.dict ? { offer: { text: l.dict['offer.text']?.text, yes: l.dict['offer.yes']?.text, close: l.dict['offer.close']?.text } } : {}) }));
  const lines = [`<link rel="canonical" href="${SITE}${pathOf(code, page)}">`];
  if (live.length > 1) {
    for (const l of live) lines.push(`<link rel="alternate" hreflang="${l.code}" href="${SITE}${pathOf(l.code, page)}">`);
    lines.push(`<link rel="alternate" hreflang="x-default" href="${SITE}${pathOf('en', page)}">`);
  }
  lines.push(`<script>window.SITE_LANGS = ${JSON.stringify(site)}</script>`);
  return lines.map(l => '  ' + l).join('\n');
}

const setBlock = (html, inner) => html.replace(/(<!-- I18N:START[^\n]*-->\n)[\s\S]*?[ \t]*(<!-- I18N:END -->)/, (m, a, b) => a + inner + '\n  ' + b);

function render(source, lang, live, page = 'index') {
  let html = source;
  const made = page === 'index' ? 'index.html' : `index.html and tools/${page}-page.html`;
  if (lang.dict) {
    for (const s of spans(source).reverse()) {
      const t = lang.dict[s.key];
      // an attribute value ends at the first quote, so a quote in a translation is written as &quot;
      if (t?.text != null) html = html.slice(0, s.start) + (s.attr ? t.text.replace(/"/g, '&quot;') : t.text) + html.slice(s.end);
    }
    html = html.replace('<html lang="en">', `<html lang="${lang.code}"${lang.dir === 'rtl' ? ' dir="rtl"' : ''}>`)
               .replace('<meta charset="UTF-8">', '<meta charset="UTF-8">\n  <base href="../">')
               .replace(/<meta property="og:url" content="[^"]*">/, () => `<meta property="og:url" content="${SITE}${pathOf(lang.code, page)}">`)
               // a link home: with <base href="../"> it must name the language folder
               .replaceAll('href="./" data-home', `href="${lang.code}/" data-home`)
               .replace('<meta property="og:locale" content="en_US">', `<meta property="og:locale" content="${OG_LOCALE[lang.code]}">`)
               .replace('<!-- I18N:START', `<!-- Generated from ${made} by tools/i18n.mjs. Edit ${page === 'index' ? 'index.html' : 'those'} and i18n/${lang.code}.json, not this file. -->\n  <!-- I18N:START`);
  } else if (page !== 'index') {
    html = html.replace('<!-- I18N:START', `<!-- Generated from ${made} by tools/i18n.mjs. Edit those, not this file. -->\n  <!-- I18N:START`);
  }
  return setBlock(html, block(lang.code, live, page));
}

const enJson = en => JSON.stringify(Object.fromEntries(Object.entries(en).map(([k, v]) => [k, { text: v, hash: hash(v) }])), null, 2) + '\n';

export function build() {
  const sources = sourcesOf(read('index.html')), en = englishAll(sources), live = [LANGS[0], ...translations()];
  fs.writeFileSync(path.join(ROOT, 'i18n/en.json'), enJson(en));
  for (const l of live) {
    if (l.code !== 'en') fs.mkdirSync(path.join(ROOT, l.code), { recursive: true });
    for (const page of PAGES) fs.writeFileSync(fileOf(l.code, page), render(sources[page], l.code === 'en' ? { ...l } : l, live, page));
  }
  return live.map(l => l.code);
}

export function checkSiteLanguages() {
  const source = read('index.html'), sources = sourcesOf(source), en = englishAll(sources), have = translations(), live = [LANGS[0], ...have];
  const behind = (l, page) => !fs.existsSync(fileOf(l.code, page)) || fs.readFileSync(fileOf(l.code, page), 'utf8') !== render(sources[page], l, live, page);
  const r = { native: {}, stale: {}, missing: {}, untranslated: [], outdated: [], appsAhead: [], unreadable: [] };
  for (const l of have) {
    const stale = [], missing = [];
    for (const [k, v] of Object.entries(en)) {
      if (!l.dict[k]) missing.push(k); else if (l.dict[k].from !== hash(v)) stale.push(k);
    }
    let read = 0, old = 0;
    for (const [k, v] of Object.entries(en)) {
      const t = l.dict[k], c = t?.checked;
      if (!c) continue;
      if (c.of === hash(t.text) && t.from === hash(v)) read++; else old++;
    }
    r.native[l.code] = { read, old, total: Object.keys(en).length };
    if (stale.length) r.stale[l.code] = stale;
    if (missing.length) r.missing[l.code] = missing;
    for (const page of PAGES) if (behind(l, page)) r.outdated.push(page === 'index' ? l.code : `${l.code}/${page}`);
  }
  if (behind({ ...LANGS[0] }, 'index') || !fs.existsSync(path.join(ROOT, 'i18n/en.json')) || read('i18n/en.json') !== enJson(en)) r.outdated.unshift('en');
  if (behind({ ...LANGS[0] }, 'about')) r.outdated.splice(r.outdated[0] === 'en' ? 1 : 0, 0, 'about');
  r.untranslated = LANGS.slice(1).filter(l => !have.some(h => h.code === l.code)).map(l => l.code);
  const site = new Set(LANGS.map(l => l.code));
  for (const s of APP_SOURCES) {
    let codes = [];
    try { codes = s.codes(fs.readFileSync(path.join(APPS, s.file), 'utf8')); } catch {}
    if (!codes.length) { r.unreadable.push(s.app); continue; }
    for (const c of codes) if (!site.has(c) && !r.appsAhead.some(a => a.code === c)) r.appsAhead.push({ code: c, app: s.app });
  }
  const parts = [];
  if (r.appsAhead.length) parts.push(`apps have ${r.appsAhead.map(a => `${a.code} (${a.app})`).join(', ')} and the site does not`);
  for (const [c, k] of Object.entries(r.stale)) parts.push(`${c}: ${k.length} stale`);
  for (const [c, k] of Object.entries(r.missing)) parts.push(`${c}: ${k.length} missing`);
  if (r.outdated.length) parts.push(`pages to rebuild: ${r.outdated.join(', ')} (node tools/i18n.mjs build)`);
  if (r.unreadable.length) parts.push(`cannot read the language list of ${r.unreadable.join(', ')}`);
  if (r.untranslated.length) parts.push(`${r.untranslated.length} of ${LANGS.length} languages not translated yet`);
  r.ok = !parts.length;
  // What stops a commit (tools/hooks/pre-commit): a translation behind its English, or a page behind
  // index.html. Languages not translated yet, and the apps' lists, are reported but never block.
  r.blocking = Object.keys(r.stale).length + Object.keys(r.missing).length + r.outdated.length > 0;
  r.line = 'dafaspace languages: ' + (r.ok ? `OK, ${LANGS.length} of ${LANGS.length}` : parts.join('; '));
  return r;
}

// Real paths on both sides: macOS temp folders sit behind a symlink (/var -> /private/var), and a
// mismatch here would make the pre-commit hook pass silently.
if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const cmd = process.argv[2];
  if (cmd === 'build') console.log('built:', build().join(' '));
  else if (cmd === 'check') { const r = checkSiteLanguages(); console.log(r.line); for (const k of ['stale', 'missing']) for (const [c, keys] of Object.entries(r[k])) console.log(`  ${c} ${k}: ${keys.join(', ')}`);
    console.log('native readers: ' + Object.entries(r.native).map(([c, n]) => `${c} ${Math.round(100 * n.read / n.total)}%${n.old ? ` (${n.old} old)` : ''}`).join(', '));
    process.exit(r.ok ? 0 : 1); }
  else if (cmd === 'gate') {
    const r = checkSiteLanguages();
    if (!r.blocking) process.exit(0);
    console.error('dafaspace: commit stopped, the translations are behind the English.');
    for (const k of ['stale', 'missing']) for (const [c, keys] of Object.entries(r[k])) console.error(`  ${c} ${k}: ${keys.join(', ')}`);
    if (r.outdated.length) console.error(`  pages to rebuild: ${r.outdated.join(', ')}`);
    console.error('Translate the changed keys into every language (i18n/<code>.json, "from" = the hash in i18n/en.json),\nrun node tools/i18n.mjs build, stage the results, and commit again. See CLAUDE.md, Languages.');
    process.exit(1);
  }
  else { console.log('usage: node tools/i18n.mjs build | check | gate'); process.exit(2); }
}
