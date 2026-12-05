# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Band members at rehearsal.** The members of דא יאמן וחסרי הרגש play from the site during rehearsals, each from their own device.
- **Jam participants in Kfar Ruth.** Guests who come to the jam open the link to play and sing along. They have no account and usually no prior setup.
- **Whoever leads the evening.** Builds the setlist, fixes chords and adds songs before or during the rehearsal.

The job in every case is to play a song with lyrics and chords in front of them while their hands are on an instrument.

## Product Purpose

A shared Hebrew-first songbook for the band's rehearsals and jams: the songs the band actually plays, with lyrics and chords, a setlist, and tools to read them while playing.

Success: a song is played from start to finish without anyone stopping to touch the screen, search, or fix something.

## Positioning

It holds the band's own versions: charts extracted from the band's show booklet, jam presentation and chord book, corrected by the band, with the band's setlist. A general chord site has the songs but not the versions, the corrections or the running order this band plays.

## Operating Context

- Played from a **tablet on a music stand**, a **laptop** on stage or next to the amp, or a **large screen / TV** that several people read at once. Phones were not named as a main device.
- Read from a distance, often with both hands busy, in a rehearsal room lighting.
- An evening runs from a setlist: open a song, play, move to the next.
- Hebrew and English songs mixed; Hebrew is the interface language and the page is right to left.

## Capabilities and Constraints

- Static site on GitHub Pages (`yegerman.github.io/yaman`), plain HTML/CSS/JS with no build step. The repository is public.
- Catalog of 228 songs; 110 have band chord charts in `charts.js`, the rest are titles only.
- Per song: transpose, chord diagrams, auto-scroll with per-song speed or song length, font size, full-screen reading, two columns, chord fixing (move, rename, add, delete, mirror a line), instrumental parts as bars, editing, export of corrections.
- Setlist with ordering, shuffle and next/previous navigation.
- Personal edits, setlists and settings live in the browser (localStorage) and do not sync between devices.
- Source pages (scans of the original booklets) can be imported locally into IndexedDB and shown beside the chart; they are never published.
- Jam recordings live in the band's public Google Drive folder. The **הקלטות** tab lists them all (index in `recordings.js`) and opens each one in Drive's player; the audio itself is never in the repository. The band decided the folder is public and should be shown on the site.
- Must not publish: source PDFs, slide decks, page scans, WhatsApp material, audio files or private URLs.
- Open: whether edits should sync between band members' devices (today they do not).

## Brand Commitments

- Name: **דא יאמן וחסרי הרגש**; the site calls itself **חדר הג׳אם**.
- Existing rehearsal photo in `assets/rehearsal.jpg`.

## Evidence on Hand

- Band charts in `charts.js`; private extraction sources and report outside the repository.
- No testimonials, audience numbers or performance claims exist; do not invent any.

## Product Principles

1. **Hands stay on the instrument.** Anything needed mid-song works without touching the screen, or with one large target.
2. **Readable from the stand.** Lyrics and chords win over every other element on the song screen.
3. **The band's version is the truth.** Corrections the band makes take priority over any imported or default chart.
4. **Nothing private goes public.** Source material stays local; only charts the band chose to publish ship with the site.
5. **Works for a guest with just the link.** No account, install or setup to start playing.

## Accessibility & Inclusion

- Right-to-left Hebrew first, with English songs read left to right inside it.
- Legible at a distance on tablets, laptops and TVs; adjustable text size.
