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

Run the dependency-free import smoke test with `node --test tests/songbook.test.cjs`.

## Next: view local source pages

The current app renders editable chord text. The next change is a separate
reference view for user-selected score pages so their original layout stays
intact. Keep the text editor and current chart import working unchanged.
Do not transpose or render chord diagrams from an image-only score.

Use a synthetic fixture for tests. Keep reference files and converted pages
local: no source PDFs or slide decks, rendered pages, base64 data, imported
songbooks, private URLs, or group chat exports in Git, the PR, or a deployment.
If persistence is needed, use local browser storage suitable for binary files
rather than embedding the render in the application or adding it to localStorage.
Verify that a missing source falls back to the existing chart, imported pages
are readable on mobile, and selecting a new reference does not overwrite
a personal chart or send a network request.
