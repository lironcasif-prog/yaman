/* Jam recordings: audio files the user opens from a folder on their own device.
   Nothing is uploaded or copied. The files are read in place by the browser, and
   only the folder handle (where the browser supports it) is kept in IndexedDB so
   the folder can be reopened on the next visit. */
(function (root) {
  'use strict';
  const AUDIO = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|mpeg|mp4|webm)$/i;
  const DB_NAME = 'yaman-jam-folder', STORE = 'handle';

  const isAudio = name => AUDIO.test(name) && !/^\./.test(name);
  const stripExt = name => name.replace(AUDIO, '');

  /* Reads a day.month[.year] date from a jam name such as "14.9.18 א",
     "ג'אם 12.9.19", "26-27.12.25 טיול" or "6.6". A year of two digits is 20xx.
     A year can be missing; fallbackYear (from the file date) fills it in. */
  function parseJamName(name, fallbackYear) {
    const raw = stripExt(String(name)).replace(/_/g, ' ').trim();
    /* A typo without the second dot, such as "30.120" for 30.1.20, is read too. */
    const m = raw.match(/(?:^|[^\d])(?:\d{1,2}-)?(\d{1,2})\.(\d{1,2})(?:\.(\d{4}|\d{2}))?(?!\d)/)
      || raw.match(/(?:^|[^\d])(\d{1,2})\.(\d)(\d{2})(?!\d)/);
    let date = null, label = raw;
    if (m) {
      const d = +m[1], mo = +m[2];
      let y = m[3] ? +m[3] : fallbackYear || null;
      if (y && y < 100) y += 2000;
      if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) {
        date = { d, m: mo, y };
        const start = m.index + /^\D*/.exec(m[0])[0].length;
        label = (raw.slice(0, start) + ' ' + raw.slice(m.index + m[0].length))
          .replace(/^[\s\-–_]+|[\s\-–_]+$/g, '')
          .replace(/^(?:ג['׳]?אם|גאם|ג['׳]?ם|jem)(?:\s+|$)/i, '')
          .replace(/\s{2,}/g, ' ').trim();
      }
    }
    if (!date) {
      const yearOnly = raw.match(/(?:^|\D)(20\d{2})(?!\d)/);
      if (yearOnly) date = { d: null, m: null, y: +yearOnly[1] };
    }
    return { date, label };
  }

  /* "א", "חלק ב", "(A)", "ב (1)": a part of one evening, not the evening's name. */
  const isPart = label => /^(?:חלק\s*)?\(?[אבגדABCDabcd]\)?(?:\s*\(\d\))?$/.test(label);

  const sortKey = date => date ? (date.y || 0) * 10000 + (date.m || 0) * 100 + (date.d || 0) : 0;
  const collator = typeof Intl !== 'undefined' ? new Intl.Collator('he', { numeric: true }) : null;
  const byName = (a, b) => collator ? collator.compare(a, b) : (a < b ? -1 : a > b ? 1 : 0);

  /* entries: [{path:'folder/sub/file.mp3', file, modified}] where path is relative
     to the chosen folder. Every top-level audio file or top-level folder is one
     recording; recordings from the same date become one jam with several tracks. */
  function buildJams(entries) {
    const groups = new Map();
    for (const e of entries) {
      const parts = String(e.path).split('/').filter(Boolean);
      if (!parts.length || !isAudio(parts[parts.length - 1])) continue;
      const top = parts[0], isFolder = parts.length > 1;
      const year = e.modified ? new Date(e.modified).getFullYear() : null;
      const { date, label } = parseJamName(isFolder ? top : stripExt(top), year);
      const key = date && date.d ? `d:${date.y}-${date.m}-${date.d}` : `n:${top}`;
      let g = groups.get(key);
      if (!g) {
        g = { key, date, labels: [], names: [], tracks: [], modified: 0 };
        groups.set(key, g);
      }
      if (label && !isPart(label) && !g.labels.includes(label)) g.labels.push(label);
      if (!g.names.includes(top)) g.names.push(top);
      g.modified = Math.max(g.modified, e.modified || 0);
      g.tracks.push({ path: parts.join('/'), name: stripExt(parts[parts.length - 1]), file: e.file || null, handle: e.handle || null });
    }
    const jams = [...groups.values()].map(g => {
      g.tracks.sort((a, b) => byName(a.path, b.path));
      return {
        key: g.key,
        date: g.date,
        title: g.labels.join(' · '),
        names: g.names.sort(byName),
        tracks: g.tracks,
        sort: sortKey(g.date) || (g.modified ? +new Date(g.modified).toISOString().slice(0, 10).replace(/-/g, '') : 0)
      };
    });
    jams.sort((a, b) => b.sort - a.sort || byName(a.names[0], b.names[0]));
    return jams;
  }

  /* ---------- reading a folder ---------- */
  async function walk(dir, prefix, out, depth) {
    if (depth > 4) return;
    for await (const [name, handle] of dir.entries()) {
      if (name.startsWith('.')) continue;
      if (handle.kind === 'directory') await walk(handle, prefix + name + '/', out, depth + 1);
      else if (isAudio(name)) {
        let modified = 0;
        try { modified = (await handle.getFile()).lastModified; } catch (e) { modified = 0; }
        out.push({ path: prefix + name, handle, modified });
      }
    }
  }
  async function scanHandle(dir) { const out = []; await walk(dir, '', out, 0); return out; }

  /* <input webkitdirectory> gives "Chosen/sub/file.mp3"; drop the chosen folder. */
  function fromFileList(files) {
    return [...files].filter(f => isAudio(f.name)).map(f => {
      const rel = (f.webkitRelativePath || f.name).split('/');
      if (rel.length > 1) rel.shift();
      return { path: rel.join('/'), file: f, modified: f.lastModified };
    });
  }

  function idb(mode, fn) {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result, tx = db.transaction(STORE, mode), r = fn(tx.objectStore(STORE));
        tx.oncomplete = () => { db.close(); resolve(r && 'result' in r ? r.result : null); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
    });
  }
  const saveHandle = h => idb('readwrite', s => s.put(h, 'dir'));
  const loadHandle = () => idb('readonly', s => s.get('dir'));
  const forgetHandle = () => idb('readwrite', s => s.delete('dir'));

  root.JamRecordings = { isAudio, parseJamName, buildJams, scanHandle, fromFileList, saveHandle, loadHandle, forgetHandle };
})(typeof window !== 'undefined' ? window : globalThis);
