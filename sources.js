/* Local source pages: original score pages the user picks from their own device.
   Pages are kept as image Blobs in IndexedDB for this browser only. They never
   touch localStorage, personal charts, or the network. */
(function (root) {
  'use strict';
  const DB_NAME = 'yaman-source-pages', DB_VERSION = 1;
  const ID = /^[A-Za-z0-9_-]{1,64}$/;
  const MAX_PAGES_PER_DOC = 200;

  function sniff(bytes) {
    const b = i => bytes[i];
    if (bytes.length > 12 && b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 &&
        b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) return 'image/webp';
    if (bytes.length > 8 && b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return 'image/png';
    if (bytes.length > 3 && b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return 'image/jpeg';
    return '';
  }

  /* A page is inline image data only (raw base64 or a data: URL). Anything that
     could point somewhere else, such as an http URL, is rejected. */
  function decodePage(value, atobFn) {
    if (typeof value !== 'string') return null;
    const prefix = value.match(/^data:image\/(?:webp|png|jpeg);base64,/);
    const b64 = (prefix ? value.slice(prefix[0].length) : value).replace(/\s+/g, '');
    if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
    let bin;
    try { bin = atobFn(b64); } catch (e) { return null; }
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const type = sniff(bytes);
    return type ? { type, bytes } : null;
  }

  const text = (v, max) => typeof v === 'string' ? v.trim().slice(0, max) : '';

  function cleanSong(s) {
    if (!s || typeof s !== 'object' || !ID.test(String(s.id || ''))) return null;
    const title = text(s.title, 120);
    if (!title) return null;
    const artist = text(s.artist, 120);
    const lang = s.lang === 'en' || s.lang === 'he' ? s.lang : (/[֐-׿]/.test(title) ? 'he' : 'en');
    return { id: s.id, title, artist, lang, plays: 1 };
  }

  function cleanDocs(list, atobFn, stats) {
    const docs = [];
    for (const d of Array.isArray(list) ? list : [list]) {
      if (!d || typeof d !== 'object' || !Array.isArray(d.pages)) { stats.bad++; continue; }
      const pages = [];
      for (const p of d.pages.slice(0, MAX_PAGES_PER_DOC)) {
        const page = decodePage(p, atobFn);
        if (page) pages.push(page); else stats.bad++;
      }
      if (!pages.length) continue;
      const start = Number.isInteger(d.start) && d.start > 0 ? d.start : 0;
      const end = Number.isInteger(d.end) && d.end >= start ? d.end : 0;
      docs.push({ label: text(d.label, 80) || 'דף מקור', start, end, pages });
    }
    return docs;
  }

  /* Accepts the files Codex prepared: a pages map ({songId: [doc]}) and a song
     list ([{id,title,artist,lang}]), in any order, or one combined
     {songs: [...], pages: {...}} object. */
  function parsePackage(objects, atobFn) {
    const songs = [], sources = {}, stats = { bad: 0, pages: 0 };
    const addPages = map => {
      if (!map || typeof map !== 'object' || Array.isArray(map)) return;
      for (const [id, list] of Object.entries(map)) {
        if (!ID.test(id)) { stats.bad++; continue; }
        const docs = cleanDocs(list, atobFn, stats);
        if (docs.length) sources[id] = (sources[id] || []).concat(docs);
      }
    };
    const addSongs = list => list.forEach(s => { const c = cleanSong(s); if (c) songs.push(c); else stats.bad++; });
    for (const o of objects) {
      if (Array.isArray(o)) addSongs(o);
      else if (o && typeof o === 'object' && (Array.isArray(o.songs) || o.pages)) {
        if (Array.isArray(o.songs)) addSongs(o.songs);
        addPages(o.pages);
      } else addPages(o);
    }
    for (const docs of Object.values(sources)) for (const d of docs) stats.pages += d.pages.length;
    return { songs, sources, stats };
  }

  /* Decides where each source belongs. It reads the library and never changes
     it, and it has no access to personal charts, so an import cannot touch them. */
  function planImport(pkg, library, norm) {
    const byId = new Map(library.map(s => [s.id, s]));
    const key = s => norm(s.title) + '\u0000' + norm(s.artist || '');
    const byName = new Map();
    for (const s of library) { const k = key(s); byName.set(k, byName.has(k) ? null : s); }
    const remap = {}, songs = [], skipped = [];
    for (const s of pkg.songs) {
      if (byId.has(s.id) || songs.some(x => x.id === s.id)) continue;
      const match = byName.get(key(s));
      if (match) remap[s.id] = match.id;
      else songs.push(s);
    }
    const known = new Set([...byId.keys(), ...songs.map(s => s.id)]);
    const sources = {};
    for (const [id, docs] of Object.entries(pkg.sources)) {
      const target = remap[id] || id;
      if (!known.has(target)) { skipped.push(id); continue; }
      sources[target] = (sources[target] || []).concat(docs);
    }
    const used = new Set(Object.keys(sources));
    return { songs: songs.filter(s => used.has(s.id)), sources, remapped: Object.keys(remap).length, skipped };
  }

  /* ---------- IndexedDB ---------- */
  function open() {
    return new Promise((resolve, reject) => {
      if (!root.indexedDB) return reject(new Error('IndexedDB unavailable'));
      const req = root.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('songs')) db.createObjectStore('songs', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('sources')) db.createObjectStore('sources', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  const done = tx => new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction failed'));
  });
  const ask = req => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

  /* A new package replaces the previous one in a single transaction. */
  async function replaceAll(plan) {
    const db = await open();
    try {
      const tx = db.transaction(['songs', 'sources'], 'readwrite');
      const songs = tx.objectStore('songs'), sources = tx.objectStore('sources');
      songs.clear(); sources.clear();
      plan.songs.forEach(s => songs.put(s));
      for (const [id, docs] of Object.entries(plan.sources)) {
        sources.put({ id, docs: docs.map(d => ({ label: d.label, start: d.start, end: d.end,
          pages: d.pages.map(p => new Blob([p.bytes], { type: p.type })) })) });
      }
      await done(tx);
    } finally { db.close(); }
  }
  /* One more source beside the ones already kept. A song written over again
     keeps only the new pages, and every other song is left as it was. */
  async function addSome(plan) {
    const db = await open();
    try {
      const tx = db.transaction(['songs', 'sources'], 'readwrite');
      const songs = tx.objectStore('songs'), sources = tx.objectStore('sources');
      plan.songs.forEach(s => songs.put(s));
      for (const [id, docs] of Object.entries(plan.sources)) {
        sources.put({ id, docs: docs.map(d => ({ label: d.label, start: d.start, end: d.end,
          pages: d.pages.map(p => new Blob([p.bytes], { type: p.type })) })) });
      }
      await done(tx);
    } finally { db.close(); }
  }
  async function loadIndex() {
    const db = await open();
    try {
      const tx = db.transaction(['songs', 'sources'], 'readonly');
      const [songs, ids] = await Promise.all([ask(tx.objectStore('songs').getAll()), ask(tx.objectStore('sources').getAllKeys())]);
      return { songs, ids };
    } finally { db.close(); }
  }
  async function loadSource(id) {
    const db = await open();
    try {
      const rec = await ask(db.transaction('sources', 'readonly').objectStore('sources').get(id));
      return rec ? rec.docs : null;
    } finally { db.close(); }
  }
  async function clearAll() {
    const db = await open();
    try {
      const tx = db.transaction(['songs', 'sources'], 'readwrite');
      tx.objectStore('songs').clear(); tx.objectStore('sources').clear();
      await done(tx);
    } finally { db.close(); }
  }

  root.SourcePages = { parsePackage, planImport, decodePage, replaceAll, addSome, loadIndex, loadSource, clearAll };
})(typeof window !== 'undefined' ? window : globalThis);
