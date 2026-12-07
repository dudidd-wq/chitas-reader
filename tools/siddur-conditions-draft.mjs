// Draft generator for site/js/siddur-conditions.js (1.0.244). It reads the siddur's own instruction notes and prints
// candidate [first, last, when, label] spans for the recurring Amidah patterns. The output is a DRAFT: every span was
// reviewed by hand and copied into siddur-conditions.js; the app never derives conditions from notes at run time.
// Usage: node tools/siddur-conditions-draft.mjs [book/n …]
import fs from 'node:fs';
const dir = new URL('../site/data/siddur/', import.meta.url);
const idx = JSON.parse(fs.readFileSync(new URL('index.json', dir)));
const plain = s => String(typeof s === 'string' ? s : JSON.stringify(s ?? '')).replace(/<[^>]+>/g, '').replace(/[\u0591-\u05C7]/g, '').replace(/\s+/g, ' ').trim();
const RULES = [
  [/^מראש השנה עד יום הכיפורים, בעשרת ימי תשובה, מוסיפים:?$/, 'ayt', 1],
  [/^בקיץ, מפסח עד סוכות:?$/, '!geshem', 1, 'מוריד הטל'],
  [/^בחורף, משמיני עצרת עד פסח:?$/, 'geshem', 1, 'משיב הרוח ומוריד הגשם'],
  [/^בקיץ:$/, '!tal', 1, 'ותן ברכה'],
  [/^בחורף:$/, 'tal', 1, 'ותן טל ומטר'],
  [/^במוצאי שבת או במוצאי יום טוב/, 'havdalahAmidah', 2, 'אתה חוננתנו'],
  [/^במנחה של תשעה באב מוסיפים/, 'tishaBav && service==mincha', 1, 'נחם'],
  [/^בתענית ציבור אומרים את הבא גם היחידים/, 'fast && service==mincha', 1, 'עננו'],
  [/^בתענית ציבור החזן אומר/, 'fast', 1, 'עננו (בחזרת הש״ץ)'],
  [/^בתענית ציבור מוסיפים בחזרת הש״ץ רק את הברכה הזאת/, 'fast && service==mincha', 3, 'ברכת כהנים (תענית)'],
  [/^(בראש חודש ובחול המועד|בשבת ראש חודש ובשבת חול המועד) מוסיפים:?$/, 'yaaleh', 'yv', 'יעלה ויבוא'],
  [/^בחנוכה ובפורים מוסיפים:?$/, 'alHanisim', 'ah', 'על הניסים'],
  [/^בשבת חנוכה מוסיפים:?$/, 'chanukah', 'ah', 'על הניסים'],
];
const want = process.argv.slice(2);
for (const b of idx.books) b.secs.forEach((_, i) => {
  const key = `${b.id}/${i + 1}`; if (want.length && !want.includes(key)) return;
  const rows = JSON.parse(fs.readFileSync(new URL(`${key}.json`, dir))).b, out = [];
  rows.forEach(([t, en, he], k) => {
    if (t !== 'n') return;
    const h = plain(he || en);
    for (const [re, when, span, label] of RULES) {
      if (!re.test(h)) continue;
      let end = k;
      if (typeof span === 'number') { let left = span; while (left && end + 1 < rows.length) { end++; if (rows[end][0] === 'p') left--; } }
      else { // to the last insertion paragraph: stop before the common continuation (ותחזינה / ועל כלם / מודים)
        end = k + 1;
        while (end + 1 < rows.length && rows[end + 1][0] !== 'h' && !/^(ותחזינה|ועל כלם|ועל הכל|מודים|כורעים|ובנה ירושלים|זכרנו יהוה|ביום טוב מקרא)/.test(plain(rows[end + 1][1])) && !(rows[end + 1][0] === 'n' && !/^(בראש חודש|בפסח|בסוכות|בחנוכה|בפורים|בשבועות|בשמיני עצרת|בראש השנה):?/.test(plain(rows[end + 1][2] || rows[end + 1][1])))) end++;
      }
      out.push(`[${k}, ${end}, '${when}', '${label || plain(rows[k + 1]?.[1]).split(/[ ,:]/).slice(0, 2).join(' ')}']`);
    }
  });
  if (out.length) console.log(`'${key}': [\n  ${out.join(',\n  ')},\n],`);
});
