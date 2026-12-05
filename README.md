# דא יאמן וחסרי הרגש · חדר הג׳אם

A static, Hebrew-first rehearsal songbook. From the repository root, run
`python3 -m http.server 8463 --bind 127.0.0.1` and open
`http://127.0.0.1:8463/`. No install or build is required.

- Browse the song catalog, build a rehearsal setlist, or open the original practice chart.
- Use **ייבוא ספר שירים** to import ChordPro or text that you are authorized to use.
  For a multi-song file, include a title and artist header per chart. Matching
  existing edits are skipped, not overwritten.
- Imported and edited charts and setlists stay in storage for this browser and
  URL origin. They do not sync or ship with this repository.
- **תיקון אקורדים** on a song lets you drag a chord along its line, move it with the
  arrow keys, rename, add or delete it, or mirror a whole line. Every change is saved
  in this browser as a personal version; **ייצוא תיקונים** downloads the corrected
  charts as one ChordPro file.
- In that mode, **+ קטע אינסטרומנטלי** adds a named part (solo, intro, bridge, outro)
  with rows of chords in bars, such as `Am G | F E | Am x2`. Tap an existing bar row to
  edit or delete its part. Bar rows render as boxed bars with repeat signs.
- `charts.js` holds the band's chord charts, which every visitor sees. A chart
  edited or imported in a browser takes priority over it there. Source pages
  (scans) are never part of this repository.

Run the dependency-free import smoke test with `node --test tests/songbook.test.cjs`.

## Local source pages

**דפי מקור** in the library opens a picker for a local source package: the pages
file (`{songId: [{label, start, end, pages: [base64 image]}]}`) together with the
new-songs file (`[{id, title, artist, lang}]`), or one combined
`{songs, pages}` file. Pages must be inline WebP, PNG or JPEG data; URLs are rejected.

- The pages are stored as image Blobs in IndexedDB (`yaman-source-pages`) for this
  browser only. Nothing is fetched or uploaded, and nothing goes to localStorage.
- A song with a source gets a **דף אקורדים / דף מקור / זה לצד זה** switch. The
  source page is shown as is, so chords keep their place above the lyrics, with
  page navigation and zoom. Transposing and chord diagrams apply only to the chart.
  On phones, side by side falls back to the source page.
- New songs from the package join the library. A package song whose title and
  artist match an existing song is attached to that song instead.
- Choosing a new package replaces the previous source pages. It never changes
  personal charts, imported charts or the setlist. Songs without a source keep
  the regular chart view.

## Jam recordings

The **הקלטות** tab plays the band's jam recordings from a folder on this device,
for example the shared Google Drive folder synced to the computer. Choose the
folder once with **בחירת תיקיית ההקלטות**.

- Every audio file (MP3, M4A, WAV, OGG, FLAC, MP4) at the top of the folder, and
  every top-level subfolder, is one recording. The date comes from its name, such
  as `14.9.18 א` or `ג'אם 12.9.19`, and recordings from the same date become one
  jam with several parts. Jams are listed newest first, grouped by year.
- The player at the bottom keeps playing while you open songs. It has play and
  pause, 15 seconds back and forward, the previous and next part, and a seek bar.
  It also works from the lock screen and media keys. The place in each recording
  is remembered in this browser.
- Files are played where they are. Nothing is uploaded, copied or sent to the
  network. In Chrome and Edge the browser remembers the folder and asks once per
  visit to read it again. Other browsers ask for the folder each visit.
  **שכחת התיקייה** forgets it, and never deletes a recording.
- Recordings are never part of this repository or the site: `.gitignore`
  excludes audio files.

Keep reference files and converted pages local: no source PDFs or slide decks,
rendered pages, base64 data, imported songbooks, recordings, private URLs, or group chat
exports in Git, the PR, or a deployment. Tests use synthetic data only.
