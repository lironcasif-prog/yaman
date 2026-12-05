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
