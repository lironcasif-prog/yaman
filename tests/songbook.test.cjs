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
