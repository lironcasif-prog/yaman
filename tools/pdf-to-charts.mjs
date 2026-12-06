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
import { chartOf, coverage, pairLine, isChordRow, wordsOf, nearestWord, rowsOf, chordOnly, plainLine } from '../pdf-chart.mjs';
import { parseName, matchLibrary, splitByKnownArtist, loadLibrary, normKey, songId, langOf } from './pdf-to-source.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

/* ---------- main ---------- */
function args(argv) {
  const o = { in: path.join(ROOT, 'work'), out: path.join(ROOT, 'charts-from-pdf.json'), only: '', print: false,
              wholeOnly: false, minChords: 8, minLines: 8, minCover: 0.6 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = () => argv[++i];
    if (a === '--whole-only') o.wholeOnly = true;
    else if (a === '--min-chords') o.minChords = +next();
    else if (a === '--min-lines') o.minLines = +next();
    else if (a === '--min-cover') o.minCover = +next();
    else if (a === '--in') o.in = path.resolve(next());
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

  const songs = [], charts = {}, thin = [], skipped = [];
  const best = new Map();          /* id -> how good the chart already kept is */
  const newSong = new Map();       /* id -> the song entry, until it is wanted */
  for (const f of files) {
    const stem = path.parse(f).name;
    let { title, artist } = parseName(stem);
    const hit = matchLibrary(library, { title, artist }, stem);
    let id, fresh = null;
    if (hit) { ({ title, artist } = hit.song); id = hit.song.id; }
    else {
      if (!artist) { const s = splitByKnownArtist(title, library); if (s) ({ title, artist } = s); }
      id = songId(title, artist);
      fresh = { id, title, artist, lang: langOf(title), plays: 1 };
    }
    const made = await chartOf(getDocument, await readFile(path.join(o.in, f)), { title, artist });
    const { text, chords, lines, capo, lyricLines, cover } = made;
    const label = `${title}${artist ? ' · ' + artist : ''}`;
    const short = `${lines} שורות, ${chords} אקורדים, ${Math.round(cover * 100)}% מהשורות עם אקורדים`;

    /* Only a whole song: words all through, chords all through. */
    const whole = chords >= o.minChords && lyricLines >= o.minLines && cover >= o.minCover;
    if (!whole && o.wholeOnly) {
      skipped.push(`${label} (${short})`);
      console.log(`  ✗ ${label} — ${short}`);
      continue;
    }
    /* The same song often comes as several files — a draft, an easy version, a
       second key. The fullest one wins, not the last one read. */
    const score = [cover, chords, lines];
    const prev = best.get(id);
    if (prev && !(score[0] > prev[0] + 0.05 || (Math.abs(score[0] - prev[0]) <= 0.05 && score[1] > prev[1]))) {
      console.log(`  = ${label} — גרסה קודמת מלאה יותר, מדלג (${short})`);
      continue;
    }
    best.set(id, score);
    if (fresh) newSong.set(id, fresh);
    charts[id] = capo ? { t: text, capo } : { t: text };
    const flag = !whole;
    if (flag) thin.push(`${label} (${short})`);
    console.log(`  ${flag ? '?' : '✓'} ${label} — ${short}${hit ? ' ↩' : ''}`);
    if (o.print) console.log('\n' + text + '\n');
  }
  for (const [id, s] of newSong) if (charts[id]) songs.push(s);
  await writeFile(o.out, JSON.stringify({ songs, charts }, null, 1));
  console.log(`\nנכתבו ${Object.keys(charts).length} דפי אקורדים ל־${o.out}`);
  if (thin.length) console.log(`\nכדאי לבדוק ידנית: ${thin.join(' · ')}`);
  if (skipped.length) console.log(`\nדולגו ${skipped.length} קבצים שאינם שיר שלם עם אקורדים:\n  ${skipped.join('\n  ')}`);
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

export { pairLine, isChordRow, wordsOf, nearestWord, rowsOf, chordOnly, plainLine, coverage };
const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) main().catch(e => { console.error(e); process.exit(1); });
