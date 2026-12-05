#!/usr/bin/env node
/* Chord-sheet PDFs -> real chord charts, the same format the other songs use.

   Unlike tools/pdf-to-source.mjs, which keeps the page as a picture, this reads
   the text out of the PDF and rebuilds it as "[Em]היום [B7]אבשל" — so the chart
   transposes, shows chord diagrams and ships in charts.js like every other song.

     node tools/pdf-to-charts.mjs --in <folder> [--only "חלק משם"] [--print]

   It writes charts-from-pdf.json. Nothing is merged into charts.js from here:
   that file is the public site, and what goes into it is a decision, not a step.
*/
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseName, matchLibrary, splitByKnownArtist, loadLibrary, normKey, songId, langOf } from './pdf-to-source.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

/* app.js decides what a chord is; this is the same rule, so a chart made here
   renders there. */
const CRE = /^([A-G])([#b]?)((?:maj|min|dim|aug|sus|add|m|M|\+|°|ø|\d|\(|\)|#|b)*)(?:\/([A-G])([#b]?))?$/;
const FILL = /^(x\d+|\d+x|\|+|-+|\/|\.{1,3}|%|N\.C\.|\*|:|,)$/i;
const isChord = t => CRE.test(t);
const HE = /[\u0590-\u05FF]/;
const BIDI = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
const FOOTER = /כל הזכויות|לשימוש אישי|גיטאר|גיטארמאסטר|guitarmaster|www\.|\.co\.il/i;

/* ---------- rows ---------- */
function rowsOf(items) {
  const rows = [];
  for (const it of items) {
    const s = it.str.replace(BIDI, '');
    if (!s.trim()) continue;
    const y = it.transform[5], x = it.transform[4];
    const w = it.width, h = Math.round(it.height * 10) / 10;
    let row = rows.find(r => Math.abs(r.y - y) <= Math.max(3, h * 0.35));
    if (!row) rows.push(row = { y, h, items: [] });
    row.h = Math.max(row.h, h);
    row.items.push({ x, w, s });
  }
  for (const r of rows) r.items.sort((a, b) => a.x - b.x);
  return rows.sort((a, b) => b.y - a.y);
}

/* The body of the sheet is whatever height most of it is set in; a title or a
   copyright line is set smaller, and is not part of the song. */
function bodyHeight(rows) {
  const tally = new Map();
  for (const r of rows) {
    const k = Math.round(r.h);
    tally.set(k, (tally.get(k) || 0) + r.items.reduce((a, i) => a + i.s.length, 0));
  }
  return [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 0;
}

const rowText = r => r.items.map(i => i.s).join(' ').replace(/\s+/g, ' ').trim();

/* ---------- words ---------- */
/* An item can hold several words; their widths are not reported, so they are
   shared out by length. Hebrew runs right to left, so word one sits rightmost. */
function wordsOf(item, rtl) {
  const parts = item.s.split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return [{ s: item.s.trim(), x: item.x, w: item.w }];
  const chars = parts.reduce((a, p) => a + p.length, 0) + (parts.length - 1);
  const unit = item.w / chars;
  const out = [];
  let cursor = rtl ? item.x + item.w : item.x;
  for (const p of parts) {
    const w = p.length * unit;
    if (rtl) { out.push({ s: p, x: cursor - w, w }); cursor -= w + unit; }
    else { out.push({ s: p, x: cursor, w }); cursor += w + unit; }
  }
  return out;
}

/* Reading order: Hebrew from the right, everything else from the left. */
const inOrder = (list, rtl) => [...list].sort((a, b) => rtl ? b.x - a.x : a.x - b.x);

function chordTokens(row) {
  const out = [];
  for (const it of row.items) {
    const parts = it.s.split(/\s+/).filter(Boolean);
    const chars = parts.reduce((a, p) => a + p.length, 0) + (parts.length - 1) || 1;
    const unit = it.w / chars;
    let cursor = it.x;
    for (const p of parts) { out.push({ s: p, x: cursor, w: p.length * unit }); cursor += (p.length + 1) * unit; }
  }
  return out;
}

function isChordRow(row) {
  let chords = 0;
  for (const t of chordTokens(row)) {
    const s = t.s.replace(/^[|(:]+|[|):]+$/g, '');
    if (!s || FILL.test(s)) continue;
    if (isChord(s)) { chords++; continue; }
    return false;
  }
  return chords > 0;
}

/* The chord belongs over the word it is drawn over; overlap first, then the
   nearest edge. Direction does not enter into it, which is the point. */
function nearestWord(chord, words) {
  let best = -1, bestD = Infinity;
  words.forEach((w, i) => {
    const d = chord.x + chord.w < w.x ? w.x - (chord.x + chord.w)
            : chord.x > w.x + w.w ? chord.x - (w.x + w.w) : 0;
    if (d < bestD) { bestD = d; best = i; }
  });
  return { index: best, distance: bestD };
}

const NEAR = 22;          /* a chord this close to a word is a chord on that word */

/* Some sheets set the chords in a grid that repeats line after line rather than
   over the words. Aligning those would invent a precision the page never had,
   so when most chords land nowhere near a word the chord line is kept as a line
   of its own — which app.js draws above the lyric, as the page has it. */
function pairLine(chordRow, lyricRow) {
  const rtl = HE.test(rowText(lyricRow));
  const words = inOrder(lyricRow.items.flatMap(it => wordsOf(it, rtl)), rtl);
  const marks = words.map(() => []);
  const before = [];
  let close = 0, total = 0;
  for (const c of inOrder(chordTokens(chordRow), rtl)) {
    const s = c.s.replace(/^[|(:]+|[|):]+$/g, '');
    if (!s || FILL.test(s) || !isChord(s)) continue;
    total++;
    const { index, distance } = nearestWord(c, words);
    if (distance <= NEAR) close++;
    if (index < 0 || distance > 60) before.push(s); else marks[index].push(s);
  }
  if (!total || close < total * 0.6) return null;
  return before.map(c => `[${c}]`).join('') +
    join(words, rtl, (w, i) => marks[i].map(c => `[${c}]`).join('') + txt(w, rtl));
}

const plainLine = row => {
  const rtl = HE.test(rowText(row));
  return join(inOrder(row.items.flatMap(it => wordsOf(it, rtl)), rtl), rtl, w => txt(w, rtl));
};

/* A PDF often stores one word as several pieces — "עבודה" as "עבוד" then "ה".
   Pieces that touch on the page are one word, so only a real gap is a space. */
const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<' };
/* Reversing a right-to-left line turns a bracket around with it. */
const txt = (w, rtl) => rtl ? w.s.replace(/[()\[\]{}<>]/g, c => MIRROR[c] || c) : w.s;
function join(words, rtl, render) {
  let out = '';
  words.forEach((w, i) => {
    const prev = words[i - 1];
    if (prev) {
      const gap = rtl ? prev.x - (w.x + w.w) : w.x - (prev.x + prev.w);
      const em = Math.max(w.w / Math.max(w.s.length, 1), 3);
      if (gap > em * 0.35) out += ' ';
    }
    out += render(w, i);
  });
  return out;
}

/* A chord row holds no Hebrew, but on a Hebrew sheet it is still read from the
   right, with the lyric below it — so the song's direction decides, not the row's. */
const chordOnly = (row, rtl) => inOrder(chordTokens(row), rtl).map(t => t.s).join(' ');

/* ---------- one song ---------- */
async function chartOf(getDocument, file) {
  const task = getDocument({ data: new Uint8Array(await readFile(file)), isEvalSupported: false, useSystemFonts: true });
  const doc = await task.promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const tc = await (await doc.getPage(n)).getTextContent();
    pages.push(rowsOf(tc.items));
  }
  await task.destroy();

  const body = bodyHeight(pages.flat());
  /* The line at the top of page after page is the running header, not a lyric.
     It is keyed without spaces because the same header breaks into different
     pieces on different pages. */
  const key = r => rowText(r).replace(/\s+/g, '');
  const tops = new Map();
  for (const rows of pages) for (const r of rows.slice(0, 2)) tops.set(key(r), (tops.get(key(r)) || 0) + 1);
  const header = new Set([...tops.entries()].filter(([, n]) => n >= 2 && pages.length > 1).map(([t]) => t));
  /* And on a one-page sheet, or a header that changes, it still says what it is. */
  const TITLED = /מילים\s*ו(?:לחן|אקורדים)|לחן\s*:|מילים\s*:|עיבוד\s*:/;

  const rtl = pages.flat().some(r => HE.test(rowText(r)));
  const out = [];
  let dropped = 0, fromHeader = 0;
  for (const rows of pages) {
    const keep = rows.filter((r, i) => {
      const t = rowText(r);
      if (!t || FOOTER.test(t) || header.has(key(r))) { dropped++; return false; }
      /* "מילים ולחן: ..." is the credit line wherever on the page it sits, and
         no lyric says it. It has to be read in order first: on the raw row the
         line is still back to front, which puts the colon before its word. */
      const ordered = plainLine(r);
      if (TITLED.test(ordered)) {
        const m = ordered.match(/capo\s*:?\s*(\d{1,2})/i);   /* often written on that same line */
        if (m) fromHeader = +m[1];
        dropped++;
        return false;
      }
      if (body && r.h < body * 0.8) { dropped++; return false; }
      return true;
    });
    if (out.length && keep.length) out.push('');
    for (let i = 0; i < keep.length; i++) {
      const row = keep[i], next = keep[i + 1];
      const gap = next ? row.y - next.y : 0;
      if (isChordRow(row)) {
        const inline = next && !isChordRow(next) && gap < body * 1.7 ? pairLine(row, next) : null;
        if (inline !== null) { out.push(inline); i++; }
        else if (next && !isChordRow(next) && gap < body * 1.7) { out.push(chordOnly(row, rtl), plainLine(next)); i++; }
        else out.push(chordOnly(row, rtl));
      } else out.push(plainLine(row));
      const after = keep[i + 1];
      if (after && row.y - after.y > body * 1.9) out.push('');
    }
  }
  /* A capo written on the page is a field of the chart, not a line of it. */
  let capo = fromHeader;
  const kept = out.filter(line => {
    const m = line.match(/^\s*capo\s*:?\s*(\d{1,2})\s*$/i);
    if (m) { capo = +m[1]; return false; }
    return true;
  });
  const text = kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const chords = (text.match(/\[[^\]]+\]/g) || []).length;
  const lines = text.split('\n').filter(l => l.trim()).length;
  return { text, chords, lines, dropped, capo };
}

/* ---------- main ---------- */
function args(argv) {
  const o = { in: path.join(ROOT, 'work'), out: path.join(ROOT, 'charts-from-pdf.json'), only: '', print: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = () => argv[++i];
    if (a === '--in') o.in = path.resolve(next());
    else if (a === '--out') o.out = path.resolve(next());
    else if (a === '--only') o.only = next();
    else if (a === '--print') o.print = true;
    else if (a === '--merge') o.merge = true;
    else if (a === '--replace') o.replace = true;
    else if (a === '-h' || a === '--help') o.help = true;
    else { console.error(`אפשרות לא מוכרת: ${a}`); process.exit(1); }
  }
  return o;
}

async function main() {
  const o = args(process.argv.slice(2));
  if (o.help) { console.log(help()); return; }
  if (!existsSync(o.in)) { console.error(`אין תיקייה ${o.in}`); process.exit(1); }
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const library = await loadLibrary();
  const files = (await readdir(o.in))
    .filter(f => f.toLowerCase().endsWith('.pdf'))
    .filter(f => !o.only || f.includes(o.only))
    .sort(new Intl.Collator('he', { numeric: true }).compare);
  if (!files.length) { console.error('לא נמצאו קבצי PDF.'); process.exit(1); }

  const songs = [], charts = {}, thin = [];
  for (const f of files) {
    const stem = path.parse(f).name;
    let { title, artist } = parseName(stem);
    const hit = matchLibrary(library, { title, artist }, stem);
    let id;
    if (hit) { ({ title, artist } = hit.song); id = hit.song.id; }
    else {
      if (!artist) { const s = splitByKnownArtist(title, library); if (s) ({ title, artist } = s); }
      id = songId(title, artist);
      songs.push({ id, title, artist, lang: langOf(title), plays: 1 });
    }
    const { text, chords, lines, capo } = await chartOf(getDocument, path.join(o.in, f));
    charts[id] = capo ? { t: text, capo } : { t: text };
    const flag = chords < 4 || lines < 4;
    if (flag) thin.push(`${title} (${chords} אקורדים, ${lines} שורות)`);
    console.log(`  ${flag ? '?' : '✓'} ${title}${artist ? ' · ' + artist : ''} — ${lines} שורות, ${chords} אקורדים${hit ? ' ↩' : ''}`);
    if (o.print) console.log('\n' + text + '\n');
  }
  await writeFile(o.out, JSON.stringify({ songs, charts }, null, 1));
  console.log(`\nנכתבו ${Object.keys(charts).length} דפי אקורדים ל־${o.out}`);
  if (thin.length) console.log(`\nכדאי לבדוק ידנית: ${thin.join(' · ')}`);
  if (o.merge) await merge({ songs, charts }, o.replace);
}

/* charts.js is what every visitor is served, so a chart already in it is left
   alone unless --replace says otherwise: a hand-made chart outranks a converted
   one, and losing it would be silent. */
async function merge(made, replace) {
  const file = path.join(ROOT, 'charts.js');
  const src = await readFile(file, 'utf8');
  const head = src.slice(0, src.indexOf('{')), tail = src.slice(src.lastIndexOf('}') + 1);
  const band = JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1));
  band.songs = band.songs || [];
  band.charts = band.charts || {};

  const known = new Set(band.songs.map(s => s.id));
  let addedSongs = 0, addedCharts = 0;
  const kept = [];
  for (const s of made.songs) if (!known.has(s.id)) { band.songs.push(s); known.add(s.id); addedSongs++; }
  for (const [id, chart] of Object.entries(made.charts)) {
    const has = band.charts[id] && band.charts[id].t && band.charts[id].t.trim();
    if (has && !replace) { kept.push(id); continue; }
    band.charts[id] = has ? { ...band.charts[id], ...chart } : chart;
    addedCharts++;
  }
  await writeFile(file, head + JSON.stringify(band) + tail);
  console.log(`\ncharts.js: ${addedCharts} דפים חדשים, ${addedSongs} שירים חדשים, סה״כ ${Object.keys(band.charts).length} דפים.`);
  if (kept.length) console.log(`  נשמרו הדפים הקיימים של ${kept.length} שירים (--replace כדי לדרוס): ${kept.join(' ')}`);
}

const help = () => `
  node tools/pdf-to-charts.mjs --in <תיקייה> [--only "חלק משם"] [--print]

  מחלץ את הטקסט מקובצי PDF של דפי אקורדים ובונה דף אקורדים אמיתי
  בפורמט של שאר השירים: [Em]היום [B7]אבשל לך משהו.
  התוצאה נכתבת ל־charts-from-pdf.json ואינה נכנסת ל־charts.js מעצמה.
`;

export { pairLine, isChordRow, wordsOf, nearestWord, rowsOf, chordOnly, plainLine };
const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) main().catch(e => { console.error(e); process.exit(1); });
