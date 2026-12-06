const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadImport(charts = {}) {
  const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  const start = app.indexOf('function parseSongbook(');
  const end = app.indexOf("$('#bookFiles').addEventListener", start);
  assert.ok(start >= 0 && end > start);
  const calls = { writes: [], opened: [], status: { textContent: '' } };
  const sandbox = {
    localCharts: charts,
    all: () => [
      { id: 'a', title: 'Test Song', artist: 'Test Artist' },
      { id: 'b', title: 'Test Song', artist: 'Other Artist' },
      { id: 'c', title: 'Another Song', artist: 'Test Artist' }
    ],
    norm: s => s.toLowerCase().trim(),
    localStorage: { setItem: (k, v) => calls.writes.push([k, JSON.parse(v)]) },
    openSong: id => calls.opened.push(id),
    $: () => calls.status
  };
  vm.runInNewContext(app.slice(start, end), sandbox);
  return { ...calls, run: sandbox.importBooks, parse: sandbox.parseSongbook };
}

test('parses multi-song files with CRLF, key, and capo', () => {
  const { parse } = loadImport();
  const entries = parse('\uFEFF{title: Test Song}\r\n{artist: Test Artist}\r\n{key: Am}\r\n{capo: 2}\r\n[Am]Original example\r\n{new_song}\r\n{title: Another Song}\r\n[G]Example two', '');
  assert.equal(entries.length, 2);
  assert.equal(entries[0].k, 'Am');
  assert.equal(entries[0].capo, 2);
  assert.equal(entries[1].title, 'Another Song');
});

test('matches by artist, skips ambiguous names and preserves existing edits', async () => {
  const { run, writes, opened } = loadImport({ c: { t: 'My existing edit' } });
  await run([{ name: 'synthetic.cho', text: async () =>
    '{title: Test Song}\n[Am]Ambiguous\n{new_song}\n{title: Another Song}\n[G]Do not overwrite\n{new_song}\n{title: Test Song}\n{artist: Other Artist}\n[C]Correct match' }]);
  assert.deepEqual(opened, ['b']);
  assert.equal(writes.length, 1);
  const [key, saved] = writes[0];
  assert.equal(key, 'jb-charts');
  assert.equal(saved.a, undefined);
  assert.equal(saved.b.t, '[C]Correct match');
  assert.equal(saved.c.t, 'My existing edit');
});

/* ---------- local source pages (synthetic data only) ---------- */
function loadSources() {
  const sandbox = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../sources.js'), 'utf8'), sandbox);
  return sandbox.SourcePages;
}
const b64 = bytes => Buffer.from(bytes).toString('base64');
const atob = s => Buffer.from(s, 'base64').toString('binary');
const fakeWebp = b64([0x52, 0x49, 0x46, 0x46, 8, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);
const fakePng = 'data:image/png;base64,' + b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const norm = s => String(s).toLowerCase().trim();

test('reads a source package and keeps inline images only', () => {
  const SP = loadSources();
  const pkg = SP.parsePackage([
    { 'e3': [{ label: 'Synthetic deck', start: 4, end: 6, pages: [fakeWebp, fakePng, 'https://example.com/page.webp'] }] },
    [{ id: 'book-t1', title: 'Synthetic Song', artist: 'Nobody', lang: 'en' }, { id: 'bad id!', title: 'x' }]
  ], atob);
  assert.equal(pkg.songs.length, 1);
  assert.equal(pkg.sources.e3[0].pages.length, 2);
  assert.equal(pkg.sources.e3[0].pages[0].type, 'image/webp');
  assert.equal(pkg.sources.e3[0].pages[1].type, 'image/png');
  assert.equal(pkg.stats.bad, 2);
  assert.equal(SP.decodePage('javascript:alert(1)', atob), null);
});

test('plans an import without touching the library or personal charts', () => {
  const SP = loadSources();
  const library = [
    { id: 'e3', title: 'Existing Song', artist: 'Band' },
    { id: 'h9', title: 'Same Name', artist: 'Singer' }
  ];
  const snapshot = JSON.stringify(library);
  const doc = { label: 'Synthetic', start: 1, end: 1, pages: [{ type: 'image/png', bytes: new Uint8Array(1) }] };
  const plan = SP.planImport({
    songs: [
      { id: 'book-a', title: 'Same Name', artist: 'Singer', lang: 'en' },
      { id: 'book-b', title: 'Brand New', artist: 'Someone', lang: 'en' },
      { id: 'book-c', title: 'No Pages', artist: 'Someone', lang: 'en' }
    ],
    sources: { e3: [doc], 'book-a': [doc], 'book-b': [doc], orphan: [doc] }
  }, library, norm);
  assert.deepEqual([...Object.keys(plan.sources)].sort(), ['book-b', 'e3', 'h9']);
  assert.deepEqual([...plan.songs.map(s => s.id)], ['book-b']);
  assert.equal(plan.remapped, 1);
  assert.deepEqual([...plan.skipped], ['orphan']);
  assert.equal(JSON.stringify(library), snapshot);
});

test('source pages never use localStorage or fetch', () => {
  const src = fs.readFileSync(path.join(__dirname, '../sources.js'), 'utf8');
  assert.doesNotMatch(src, /localStorage\.|fetch\(|XMLHttpRequest/);
  const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  const start = app.indexOf('/* ---------- source pages ---------- */');
  const end = app.indexOf('function navHtml', start);
  assert.ok(start > 0 && end > start);
  const block = app.slice(start, end);
  assert.doesNotMatch(block, /localStorage\.|LS\.set\('charts'|fetch\(/);
});

function appSection(start, end, sandbox) {
  const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  vm.runInNewContext(app.slice(app.indexOf(start), app.indexOf(end, app.indexOf(start))), sandbox);
  return sandbox;
}

test('duration rejects invalid seconds and accepts supported song lengths', () => {
  const sandbox = appSection('const fmtDur', 'let st =', {});
  assert.equal(sandbox.parseDur('3:45'), 225);
  assert.equal(sandbox.parseDur('3'), 180);
  assert.equal(sandbox.parseDur('3:99'), 0);
  assert.equal(sandbox.parseDur('30:01'), 0);
  assert.equal(sandbox.parseDur('0:20'), 20);
});

test('failed chart save keeps the editor open and preserves the previous chart', async () => {
  const previous = {a:{t:'Existing chart'}};
  const fields = {
    '#edText':{value:'Replacement chart'}, '#edKey':{value:'Am'},
    '#edCapo':{value:'0'}, '#ed':{close(){ throw new Error('Must stay open'); }}
  };
  const sandbox = appSection('async function saveChart', 'async function resetChart', {
    st:{cur:'a'}, localCharts:previous, $:key=>fields[key],
    LS:{set:()=>false}, toast(){throw new Error('Must not report success');}
  });
  await sandbox.saveChart({preventDefault(){}});
  assert.equal(sandbox.localCharts, previous);
  assert.equal(previous.a.t, 'Existing chart');
});

test('a late source request cannot overwrite a newer request for the same song', async () => {
  const requests = [];
  const sandbox = appSection('let srcCache =', 'function drawSource', {
    SP:{loadSource:()=>new Promise(resolve=>requests.push(resolve))},
    URL:{revokeObjectURL(){}, createObjectURL:blob=>blob},
    st:{cur:'a'}, drawSource(){}
  });
  const first = sandbox.loadSourceFor('a');
  const middle = sandbox.loadSourceFor('b');
  const latest = sandbox.loadSourceFor('a');
  requests[2]([{pages:['latest']}]);
  await latest;
  requests[0]([{pages:['old']}]);
  requests[1]([{pages:['middle']}]);
  await Promise.all([first,middle]);
  assert.equal(vm.runInNewContext('srcCache.docs[0].pages[0]', sandbox), 'latest');
});

test('scrolling advances through source pages and stops after the final page', async () => {
  const sheet = {scrollTop:0, getBoundingClientRect:()=>({top:0}), querySelector:()=>({offsetHeight:40})};
  let rendered=0, stopped=0;
  const sandbox = {
    st:{cur:'a',doc:0,page:0,scrolling:true}, srcCache:{docs:[{pages:['one','two']}]},
    viewFor:()=> 'source', durMap:{}, spdMap:{},
    $:key=>key==='#sheet'?sheet:key==='#srcpane'?{getBoundingClientRect:()=>({top:100})}:
      key==='#srcpane img'?{decode:async()=>{}}:null,
    drawSource(){rendered++;}, requestAnimationFrame(){return 1;},
    cancelAnimationFrame(){stopped++;}, clearTimeout(){}, performance:{now:()=>0}
  };
  appSection('let raf=0', '/* ---------- jam queue', sandbox);
  await sandbox.advanceScroll();
  assert.equal(sandbox.st.page,1);
  assert.equal(rendered,1);
  assert.equal(sandbox.st.scrolling,true);
  await sandbox.advanceScroll();
  assert.equal(sandbox.st.scrolling,false);
  assert.equal(stopped,1);
});

function loadJams() {
  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../jams.js'), 'utf8'), sandbox);
  return sandbox.JamRecordings;
}

test('reads jam dates, names and typos from file and folder names', () => {
  const J = loadJams();
  const date = (n, y) => { const r = J.parseJamName(n, y); return [r.date && [r.date.d, r.date.m, r.date.y], r.label]; };
  assert.deepEqual(date('14.9.18 א.MP3'), [[14, 9, 2018], 'א']);
  assert.deepEqual(date("ג'אם 12.9.19.mp3"), [[12, 9, 2019], '']);
  assert.deepEqual(date('26-27.12.25 טיול'), [[27, 12, 2025], 'טיול']);
  assert.deepEqual(date('19.11.26 גאם בנוכחות מלאה'), [[19, 11, 2026], 'בנוכחות מלאה']);
  assert.deepEqual(date('2.4.26 jemuledet'), [[2, 4, 2026], 'jemuledet']);
  assert.deepEqual(date('ג׳אם עם חברים 6.6.mp3', 2019), [[6, 6, 2019], 'עם חברים']);
  assert.deepEqual(date('30.120 A.MP3'), [[30, 1, 2020], 'A']);
  assert.deepEqual(date('פסח 2019'), [[null, null, 2019], 'פסח 2019']);
  assert.equal(J.parseJamName('ערב שירה').date, null);
});

test('groups recordings into jams by date, newest first', () => {
  const J = loadJams();
  const jams = J.buildJams([
    { path: '6.9.18 ב.MP3' }, { path: '6.9.18 א.MP3' },
    { path: '3.12.26 /jem 3.12.26.mp3' },
    { path: '21.4.22 פסח/b.mp3' }, { path: '21.4.22 פסח/a.mp3' },
    { path: 'notes.pdf' }, { path: 'deck/slides.ppsx' }
  ]);
  assert.equal(jams.length, 3);
  assert.deepEqual(Array.from(jams, j => j.date.y), [2026, 2022, 2018]);
  assert.equal(jams[1].title, 'פסח');
  assert.deepEqual(Array.from(jams[1].tracks, t => t.name), ['a', 'b']);
  assert.equal(jams[2].title, '');
  assert.deepEqual(Array.from(jams[2].tracks, t => t.path), ['6.9.18 א.MP3', '6.9.18 ב.MP3']);
});

test('the published index plays from Drive and skips anything that is not an id or audio', () => {
  const J = loadJams();
  const entries = J.fromIndex({ files: [
    { path: '1.1.26/a.mp3', id: 'abcDEF123_-xyz', modified: 5 },
    { path: 'slides.ppsx', id: 'abcDEF123_-xyz' },
    { path: 'b.mp3', id: 'https://evil.example/x' },
    { path: 'c.mp3' }
  ] });
  assert.deepEqual(Array.from(entries, e => e.path), ['1.1.26/a.mp3']);
  assert.equal(entries[0].url, 'https://drive.google.com/file/d/abcDEF123_-xyz/view');
  assert.equal(J.fromIndex(undefined).length, 0);
});

test('the published index file parses and lists only audio with Drive ids', () => {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../recordings.js'), 'utf8'), sandbox);
  const data = sandbox.window.JAM_RECORDINGS;
  assert.ok(data.files.length > 0);
  const J = loadJams();
  assert.equal(J.fromIndex(data).length, data.files.length);
});

/* ---------- pasting a song in the way chord sheets are written ---------- */
function loadPaste() {
  const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  const cre = app.indexOf('const CRE=');
  const creEnd = app.indexOf('\n', app.indexOf('const isChord', cre));
  const fill = app.indexOf('const FILL =');
  const end = app.indexOf('function chordSpans(');
  assert.ok(cre >= 0 && fill > cre && end > fill);
  const sandbox = {};
  vm.runInNewContext(app.slice(cre, creEnd) + '\n' + app.slice(fill, end), sandbox);
  return sandbox.pastedSong;
}

test('a Hebrew sheet keeps every chord over the word it was written above', () => {
  const pastedSong = loadPaste();
  const out = pastedSong([
    'שיר לדוגמה - הלהקה',
    '',
    'Am        G',
    'שלום לכולם ערב טוב',
  ].join('\n'));
  assert.equal(out.title, 'שיר לדוגמה');
  assert.equal(out.artist, 'הלהקה');
  assert.equal(out.lang, 'he');
  assert.equal(out.t, '[Am]שלום לכולם [G]ערב טוב');
});

test('an English sheet reads the same way, and a chord lands inside a word', () => {
  const pastedSong = loadPaste();
  const out = pastedSong('C       G7\nHello there my friend');
  assert.equal(out.lang, 'en');
  assert.equal(out.t, '[C]Hello th[G7]ere my friend');
});

test('a chord written over a space belongs to the word after it', () => {
  const pastedSong = loadPaste();
  /* The D stands over the space between the words, and is sung on the second. */
  assert.equal(pastedSong('   D\nאחת שתיים').t, 'אחת [D]שתיים');
  /* Over a letter it stays on that letter, which is how a sheet marks a syllable. */
  assert.equal(pastedSong('     D\nאחת שתיים').t, 'אחת ש[D]תיים');
});

test('a capo, a key and a part of the song are read out of the text', () => {
  const pastedSong = loadPaste();
  const out = pastedSong(['קאפו 2', 'סולם: Am', 'פזמון:', 'Am', 'שורה'].join('\n'));
  assert.equal(out.capo, 2);
  assert.equal(out.k, 'Am');
  assert.equal(out.t, '# פזמון\n[Am]שורה');
});

test('a row of bars stays a row of bars, and ChordPro passes through', () => {
  const pastedSong = loadPaste();
  assert.equal(pastedSong('| Am | G |\nשורה').t, '| Am | G |\nשורה');
  assert.equal(pastedSong('[Am]כבר [G]מסודר').t, '[Am]כבר [G]מסודר');
});

test('a link, a credit line and the paste\u2019s own blank lines are left out', () => {
  const pastedSong = loadPaste();
  const out = pastedSong(['https://example.com/song', 'מילים ולחן: מישהו', '', '', 'Am', 'שורה', '', '', 'G', 'שורה שתיים'].join('\n'));
  assert.equal(out.t, '[Am]שורה\n\n[G]שורה שתיים');
});

test('a Hebrew sheet written in a left-to-right editor is turned around', () => {
  const pastedSong = loadPaste();
  /* "אהובתי פתחי את הדלת" drawn from the left edge backwards: the leftmost
     chord stands over "הדלת", the last word, and the rightmost over the first. */
  const row = 'Bb   Eb  Bb   Cm';
  const lyric = 'אהובתי פתחי את הדלת';
  assert.equal(pastedSong(row + '\n' + lyric, true).t,
    '[Cm]אהובתי [Bb]פתחי [Eb]את [Bb]הדלת');
  /* Without the turn the same text reads the other way, as it did before. */
  assert.equal(pastedSong(row + '\n' + lyric, false).t,
    '[Bb]אהובת[Eb]י פת[Bb]חי את [Cm]הדלת');
});

test('turning a sheet around leaves its English lines and its bars alone', () => {
  const pastedSong = loadPaste();
  const out = pastedSong(['G       D', 'I wrote this', '', '| Am | G |', 'שורה'].join('\n'), true);
  assert.equal(out.t, '[G]I wrote [D]this\n\n| Am | G |\nשורה');
});

test('the direction is read off the chords\u2019 own columns', () => {
  const pastedSong = loadPaste();
  const lyric = 'אהובתי פתחי את הדלת';
  /* Written from the left edge backwards: Bb over "הדלת", Cm over "אהובתי". */
  assert.equal(pastedSong('Bb   Eb  Bb   Cm\n' + lyric).t,
    '[Cm]אהובתי [Bb]פתחי [Eb]את [Bb]הדלת');
  /* Written right to left: the first chord of the line comes first. */
  assert.equal(pastedSong('Cm     Bb   Eb Bb\n' + lyric).t,
    '[Cm]אהובתי [Bb]פתחי [Eb]את [Bb]הדלת');
  /* And a reader who says otherwise is obeyed. */
  assert.equal(pastedSong('Cm     Bb   Eb Bb\n' + lyric, false).t,
    '[Cm]אהובתי [Bb]פתחי [Eb]את [Bb]הדלת');
});

test('a turned sheet gives each word its own chord, in the order written', () => {
  const pastedSong = loadPaste();
  /* Four chords and four words: the line keeps its order and nothing piles up. */
  assert.equal(pastedSong(' Bb     Eb   Bb  Cm\nאהובתי פתחי את הדלת', true).t,
    '[Cm]אהובתי [Bb]פתחי [Eb]את [Bb]הדלת');
  /* Five and five, where reading by column alone would crowd two onto one word. */
  assert.equal(pastedSong('Cm Bb      Ab  Bb   Ab\nספר פתוח את לי חידה', true).t,
    '[Ab]ספר [Bb]פתוח [Ab]את [Bb]לי [Cm]חידה');
  /* More chords than words: the word is sung across the change. */
  assert.equal(pastedSong(' Gm    Bb   Cm  Fm\nאהובתי בנמוך בגבוה', true).t,
    '[Fm]אהוב[Cm]תי [Bb]בנמוך [Gm]בגבוה');
});

/* A chord is sometimes played after the words of the line have stopped. Dragging
   it there must keep it there, with the line padded out to meet it. */
function loadLines() {
  const sandbox = {};
  const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  const start = app.indexOf('function splitLine(');
  const end = app.indexOf('function fixLine(', start);
  assert.ok(start > 0 && end > start, 'the line helpers were not found in app.js');
  vm.runInNewContext(app.slice(start, end), sandbox);
  return sandbox;
}

test('a chord set past the last word stays past it', () => {
  const { joinLine, splitLine } = loadLines();
  const line = splitLine('[Am]שורה של שיר');
  line.chords.push({ pos: line.text.length + 5, name: 'G' });
  const out = joinLine(line);
  assert.equal(out, '[Am]שורה של שיר     [G]');
  /* And reading it back gives the same line, so the move can be undone or repeated. */
  const again = splitLine(out);
  assert.equal(again.chords[1].pos, again.text.length);
});

test('a chord cannot run off beyond about half a line', () => {
  const { joinLine, splitLine } = loadLines();
  const line = splitLine('קצר');
  line.chords.push({ pos: 500, name: 'G' });
  /* Twelve is the smallest runway, so even a three-letter line gets room. */
  assert.equal(joinLine(line), 'קצר' + ' '.repeat(12) + '[G]');
});
