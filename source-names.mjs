/* Reading a chord sheet's file name: what is the song, and what is only how
   the file was saved. The tool that turns PDFs into a source package and the
   songbook itself both read names this way, so a page lands on the same song
   whichever of them prepared it. Nothing here touches a file or the network. */

/* ---------- names ---------- */
/* What people write in a file name on top of the song itself: what the file is,
   how it is laid out, which key it is in. None of it is part of the title. */
/* \b is ASCII-only in JavaScript, so Hebrew words are bounded by space or edge. */
const W = s => new RegExp(`(?<=^|[\\s-–—])(?:${s})(?=[\\s-–—]|$)`, 'g');
const NOISE = [
  /\((?:מצגת|מצגות|ללימוד|לימוד|תרגול|חזרה|wide|simple|easy|full|final|new|v\d+)\)/gi,
  W('מילים\\s*ואקורדים|אקורדים\\s*ומילים|מילים\\s*ולחן|מילים\\s*ולחן\\s*ועיבוד|מילים\\s*בלבד|אקורדים\\s*בלבד'),
  W('ללא\\s*מודולציה|עם\\s*מודולציה|בלי\\s*קאפו|ללימוד|לימוד|תרגול|מצגת|מצגות'),
  /(?<=^|\s)(?:wide|simple|easy|chords?|lyrics?|sheet|final|copy|and)(?=\s|$)/gi,
  /[-–—]?\s*(?<=^|\s)(?:אקורדים|מילים)\s*$/g,
  /* How hard this copy is to play, or which key it is in, is not its name:
     "לא עוזב את העיר Em level 2" and "ירח גרסה קלה" are the same song, and
     keeping them apart leaves the library with the same song three times. */
  W('גרסה\\s*(?:פשוטה|קלה|מלאה|מקורית|ב|א|\\d)?|גרסת|גירסה|פשוט|פשוטה|פשטוה|רמה\\s*[אב\\d]|סולם|טיוטא|טיוטה|מקור'),
  /(?<=^|\s)(?:level|ver(?:sion)?|part)\s*\d*(?=\s|$)/gi,
  W('(?:לה|רה|מי|פה|סול|סי|דו)\\s*(?:מינור|מז׳ור|מזור|מאז׳ור)')
];
/* A key written into the name, such as "(Em)" or a trailing "Am", "C", "G". */
const KEY_RE = /(?<=^|\s|\()([A-G](?:#|b)?[mM]?)(?=\)|\s|$)/g;

function stripNoise(s) {
  /* "Bmמילים" is a key that lost its space; Latin never runs into Hebrew. */
  let out = ` ${s} `.replace(/([A-Za-z#])(?=[֐-׿])/g, '$1 ')
                    .replace(/([֐-׿])(?=[A-Za-z])/g, '$1 ')
                    /* "...ואקורדים1" is a second copy, and the 1 hides the word
                       underneath it from everything below. */
                    .replace(/([֐-׿])\d{1,2}(?=\s|$)/g, '$1');
  for (const re of NOISE) out = out.replace(re, ' ');
  out = out.replace(KEY_RE, ' ').replace(/\(\s*\)/g, ' ').replace(/[()]/g, ' ');
  out = out.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  out = out.replace(/\s+ב[-–—]?$/, '');     /* what is left of "אור גדול ב E" */
  out = out.replace(/[\s-–—]+$/, '').replace(/^[\s-–—]+/, '');
  return out.replace(/([֐-׿])\d{1,2}$/, '$1').trim();   /* "...שמיר1" is a second copy */
}

/* "01 ימי בנימינה - אהוד בנאי" -> title + artist. A name with no dash is all title. */
function parseName(stem) {
  /* "03. שיר" is a track number; "4 לפנות בוקר" and "500 miles" are the song.
     A track number is written as one: it carries a separator, or a leading nought. */
  const s = stripNoise(stem.replace(/^(?:0\d+[\s._-]+|\d+[._-]+\s*)/, ''));
  /* A dash with a space on either side separates; "בן-גוריון" does not. */
  const parts = s.split(/\s+[-–—]\s*|\s*[-–—]\s+/);
  if (parts.length >= 2) {
    const title = parts[0].trim(), artist = parts.slice(1).join(' - ').trim();
    if (title) return { title, artist };
  }
  return { title: s, artist: '' };
}

const langOf = t => (/[\u0590-\u05FF]/.test(t) ? 'he' : 'en');

/* ---------- the songs already in the library ---------- */
/* A page whose song is already listed should land on that song, not beside it as
   a near-duplicate. The importer matches on title and artist exactly, so the
   names the library uses are the ones worth writing into the package. */
const normKey = s => String(s || '').toLowerCase()
  .replace(/[\u0591-\u05BD\u05BF-\u05C7]/g, '')               /* niqqud */
  .replace(/[\u05F3\u2019'`\u05F4"\u201C\u201D.,!?()\[\]\u05BE\u2013\u2014-]/g, ' ')
  .replace(/\s+/g, ' ').trim();


function splitByKnownArtist(title, library) {
  const known = new Set(library.map(s => s.kArtist).filter(a => a.length >= 3));
  const words = title.split(/\s+/);
  for (let k = Math.min(4, words.length - 1); k >= 1; k--) {
    const tail = words.slice(-k).join(' ');
    if (known.has(normKey(tail))) {
      const head = words.slice(0, -k).join(' ').trim();
      if (head.length >= 2) return { title: head, artist: tail };
    }
  }
  return null;
}

/* Scores a file name against the library. A name often carries the artist with
   no separator at all ("\u05D0\u05D4\u05D1\u05D4 \u05E7\u05E6\u05E8\u05D4 \u05DE\u05D0\u05D9\u05E8 \u05D1\u05E0\u05D0\u05D9"), so a title that opens the name
   and an artist somewhere after it counts as a match. */
function matchLibrary(library, { title, artist }, stem) {
  const whole = normKey(stem), kTitle = normKey(title), kArtist = normKey(artist);
  let best = null;
  for (const s of library) {
    if (s.kTitle.length < 3) continue;
    let score = 0;
    if (kTitle === s.kTitle) score = 100;
    else if (whole === s.kTitle) score = 95;
    else if (whole.startsWith(s.kTitle + ' ')) score = 70 + s.kTitle.length;
    else if (whole.includes(' ' + s.kTitle + ' ')) score = 50 + s.kTitle.length;
    if (!score) continue;
    if (s.kArtist) {
      if (kArtist && kArtist === s.kArtist) score += 40;
      else if (whole.includes(s.kArtist)) score += 30;
      else if (kArtist && (kArtist.includes(s.kArtist) || s.kArtist.includes(kArtist))) score += 20;
      else score -= 15;                       /* same title, a different artist */
    }
    if (!best || score > best.score) best = { song: s, score };
  }
  return best && best.score >= 70 ? best : null;
}


export { parseName, stripNoise, langOf, normKey, splitByKnownArtist, matchLibrary };
