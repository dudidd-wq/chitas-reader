// 1.0.267: Siddur fixes verified against the printed Siddur Tehillat Hashem (Kehot 5744, HebrewBooks 16091)
// and Rabbi L. Y. Raskin's Siddur Rabbeinu HaZaken (Kehot 5764, HebrewBooks 30450).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HDate, months } from '../site/js/vendor/hebcal.js';
import { dayState } from '../site/js/tefila-state.js';
import { buildSiddurDoc } from '../site/js/texts.js';
import { prepareForTTS } from '../site/js/tts-prep.js';

const SITE = new URL('../site/', import.meta.url);
globalThis.fetch = async u => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(new URL(String(u).replace(/^\//, ''), SITE))) });
const rows = key => JSON.parse(fs.readFileSync(new URL(`data/siddur/${key}.json`, SITE)));
const plain = s => String(s).replace(/<[^>]+>/g, '').replace(/[\u0591-\u05AF\u05BD]/g, '');
const files = fs.readdirSync(new URL('data/siddur/', SITE), { recursive: true }).map(String).filter(f => /\/\d+\.json$/.test(f.replace(/\\/g, '/')));

test('Kedushah of Shabbat Shacharit and Musaf follows Tehillat Hashem', () => {
  const sh = rows('shabbat/3').b.map(b => plain(b[1])).join('\n');
  assert.match(sh, /אָז, בְּקוֹל רַעַשׁ גָּדוֹל/);          // TH printed 212
  assert.match(sh, /מִמְּקוֹמְךָ מַלְכֵּנוּ תוֹפִיעַ/);
  const mu = rows('shabbat/6').b.map(b => plain(b[1])).join('\n');
  assert.match(mu, /כֶּתֶר יִתְּנוּ לְךָ/);                 // TH printed 236
  assert.match(mu, /פַּעֲמַיִם בְּאַהֲבָה/);
  assert.doesNotMatch(mu, /נַקְדִּישָׁךְ|נְקַדֵּשׁ/);
  const rc = rows('rc/3').b.map(b => plain(b[1])).join('\n');
  assert.match(rc, /כֶּתֶר יִתְּנוּ לְךָ/);                 // TH printed 314 (weekday Rosh Chodesh Musaf)
  assert.doesNotMatch(rc, /נַקְדִּישָׁךְ|נְקַדֵּשׁ/);
});

test('Chabad minhagim kept as printed: no Bameh Madlikin, no "ולכפרת פשע", "ועל הנפלאות", HaMapil at the end', () => {
  const kab = rows('kabbalat/2').b.map(b => plain(b[1])).join('\n');
  assert.doesNotMatch(kab, /בַּמֶּה מַדְלִיקִין/);      // Raskin PDF 300: אין אנו נוהגין לומר
  assert.match(kab, /בּוֹאִי כַלָּה שַׁבָּת מַלְכְּתָא/);
  assert.equal(rows('kabbalat/2').b.find(b => /^בּוֹאִי כַלָּה שַׁבָּת/.test(b[1]))[0], 'p');
  for (const k of ['rc/3', 'shabbat/6']) assert.doesNotMatch(rows(k).b.map(b => plain(b[1])).join('\n'), /וּלְכַפָּרַת פָּשַׁע/);
  const all = files.map(f => fs.readFileSync(new URL('data/siddur/' + f, SITE), 'utf8')).join('\n');
  assert.doesNotMatch(plain(all), /וְעַל הַנֶּחָמוֹת/);
  const sm = rows('shema/2').b.map(b => plain(b[1])).join('\n') + rows('shema/1').b.map(b => plain(b[1])).join('\n');
  assert.match(sm, /הַמַּפִּיל/);
});

test('no nikud glitches or stray digits in Siddur text', () => {
  const bad = [];
  const pats = [
    [/\u05B9\u05B9/, 'double holam'],
    [/[\u05B0-\u05BB\u05BC\u05C7]\u05B9\u05E9|ש[\u05B0-\u05BB\u05BC\u05C7]\u05B9(?!\u05C1)/, 'holam on sin'],
    [/מִגְדּוֹל \d/, 'stray digit'],
    [/\u05BC\u05BC/, 'double dagesh'],
    [/\bthe the\b/, 'the the'],
    [/ואץ להדליק/, 'typo'],
  ];
  for (const f of files) {
    const d = JSON.parse(fs.readFileSync(new URL('data/siddur/' + f, SITE), 'utf8'));
    const texts = [];
    const walk = x => { if (typeof x === 'string') texts.push(x); else if (Array.isArray(x)) x.forEach(walk); };
    walk(d.b); walk(Object.values(d.say || {}));
    for (const t of texts) for (const [re, name] of pats) if (re.test(t)) bad.push(`${f}: ${name}: ${t.slice(0, 60)}`);
  }
  assert.deepEqual(bad, []);
});

test('Tisha B\'Av Mincha: a single blessing ending (מנחם ציון ובונה ירושלים)', async () => {
  const hd = new HDate(9, months.AV, 5787);
  const st = dayState({ hd, service: 'mincha', il: true });
  assert.equal(st.tishaBav, true);
  const doc = await buildSiddurDoc('mincha', 2, { smart: st });
  const shown = doc.blocks.filter(b => b.type === 'p' && !b.fold).map(b => plain(b.text));
  assert.ok(shown.some(t => /מְנַחֵם צִיּוֹן וּבוֹנֵה יְרוּשָׁלָיִם/.test(t)));
  assert.ok(!shown.some(t => /^בָּרוּךְ אַתָּה יְהֹוָה,? בּוֹנֵה יְרוּשָׁלָיִם/.test(t.trim())), 'second ending hidden');
  const reg = await buildSiddurDoc('mincha', 2, { smart: dayState({ hd: new HDate(12, months.AV, 5787), service: 'mincha', il: true }) });
  assert.ok(reg.blocks.some(b => b.type === 'p' && !b.fold && /בּוֹנֵה יְרוּשָׁלָיִם/.test(plain(b.text))));
});

test('Purim in Jerusalem: the municipal neighbourhoods are inside the geolocation radius', () => {
  const src = fs.readFileSync(new URL('js/app.js', SITE), 'utf8');
  const m = src.match(/Math\.hypot\(p\.lat - 31\.7767, \(p\.lon - 35\.2345\) \* 0\.85\) < ([\d.]+)\)/);
  assert.ok(m);
  const r = +m[1];
  const inside = { Ramot: [31.82, 35.19], HarNof: [31.786, 35.178], Gilo: [31.73, 35.19], EinKerem: [31.765, 35.156], NeveYaakov: [31.838, 35.24], PisgatZeev: [31.823, 35.243] };
  for (const [k, [a, b]] of Object.entries(inside)) assert.ok(Math.hypot(a - 31.7767, (b - 35.2345) * 0.85) < r, k);
  assert.ok(Math.hypot(31.805 - 31.7767, (35.15 - 35.2345) * 0.85) > r, 'Mevaseret is outside');
});

test('Kaddish: the congregation\'s "יהא שמה רבא" line is not read aloud twice', async () => {
  let n = 0;
  for (const f of files) {
    const key = f.replace(/\\/g, '/').replace('.json', '');
    const [book, num] = key.split('/');
    for (const lang of ['he', 'en', 'both']) {
      const doc = await buildSiddurDoc(book, +num, { lang });
      let prev = '';
      for (const b of doc.blocks) {
        if (!(b.say || b.text)) continue;
        const t = prepareForTTS(b.say || b.text) || '';
        if (/יְהֵא\s+שְׁמֵהּ\s+רַבָּא\s+מְבָרַך/.test(t)) {
          if (lang === 'he') n++;
          assert.ok(!/יְהֵא\s+שְׁמֵהּ/.test(prev), `${key} ${b.id} ${lang}`);
        }
        prev = t;
      }
    }
  }
  assert.equal(n, 37);
  assert.match(prepareForTTS('(<i>Cong</i>: אָמֵן)'), /אָמֵן/);
});
