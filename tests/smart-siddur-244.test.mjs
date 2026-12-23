// 1.0.244 smart siddur: the prayer-state engine over a full date matrix (5785–5790, Israel / Diaspora / Jerusalem),
// the seams (Shemini Atzeret, 15 Nisan), the tzeit turn, the conditions map and the doc builder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HDate, months } from '../site/js/vendor/hebcal.js';
import * as core from '../node_modules/@hebcal/core/dist/esm/index.js';
import { dayState, prayerDay, prayerState, moladDate, levanaWindow, sectionService } from '../site/js/tefila-state.js';
import { SIDDUR_CONDITIONS, compile } from '../site/js/siddur-conditions.js';
import { sectionPlan } from '../site/js/siddur-smart.js';
import { buildSiddurDoc } from '../site/js/texts.js';

const SITE = new URL('../site/', import.meta.url);
globalThis.fetch = async u => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(new URL(String(u).replace(/^\//, ''), SITE))) });
const rows = key => JSON.parse(fs.readFileSync(new URL(`data/siddur/${key}.json`, SITE))).b;
const YEARS = [5785, 5786, 5787, 5788, 5789, 5790];
function* days(y) { for (let h = new HDate(1, months.TISHREI, y); h.getFullYear() === y; h = h.next()) yield h; }
const F = core.flags;
const evs = (hd, il) => core.HebrewCalendar.getHolidaysOnDate(new core.HDate(hd.abs()), il) || [];
const hasF = (hd, il, f) => evs(hd, il).some(e => e.getFlags() & f);
const PLACES = [{ il: true, jerusalem: false }, { il: false, jerusalem: false }, { il: true, jerusalem: true }];

// an independent statement of the Chabad no-Tachanun days (Siddur Tehillat Hashem, Sefer haMinhagim)
function noTachanunOracle(hd, il) {
  const m = hd.getMonth(), d = hd.getDate(), leap = HDate.isLeapYear(hd.getFullYear());
  if (hd.getDay() === 6) return true;
  if (hasF(hd, il, F.ROSH_CHODESH | F.CHAG | F.CHOL_HAMOED)) return true;
  if (evs(hd, il).some(e => /Chanukah/.test(e.getDesc()) && !/Candle/.test(e.getDesc()) || /Chanukah: \d Candles/.test(e.getDesc()))) {
    const c = new core.HDate(hd.abs()); const k = new core.HDate(25, months.KISLEV, hd.getFullYear()).abs();
    if (c.abs() - k >= 0 && c.abs() - k < 8) return true;
  }
  if (m === months.KISLEV && d >= 25 || m === months.TEVET && hd.abs() - new HDate(25, months.KISLEV, hd.getFullYear()).abs() < 8) return true;
  if (m === months.NISAN) return true;
  if (m === months.IYYAR && (d === 14 || d === 18)) return true;
  if (m === months.SIVAN && d <= 12) return true;
  if (m === months.TAMUZ && (d === 12 || d === 13)) return true;
  if (m === months.AV && (d === 9 || d === 15 || (d === 10 && hd.getDay() === 0))) return true; // Tisha beAv, also when postponed to Sunday
  if (m === months.ELUL && d === 29) return true;
  if (m === months.TISHREI && (d === 9 || d >= 11)) return true;
  if (m === months.KISLEV && (d === 10 || d === 19 || d === 20)) return true;
  if (m === months.SHVAT && d === 15) return true;
  if ((m === months.ADAR_I || m === months.ADAR_II) && (d === 14 || d === 15)) return true;
  return false;
}

test('1.0.244 matrix: seasons, Tachanun, insertions, Hallel, Purim, seams – every day 5785–5790 in every place', () => {
  let n = 0;
  for (const y of YEARS) for (const { il, jerusalem } of PLACES) {
    const shmini = new HDate(22, months.TISHREI, y).abs(), nisan15 = new HDate(15, months.NISAN, y).abs();
    let full = 0, half = 0, ayt = 0, chan = 0, purim = 0, omerNights = 0;
    for (const hd of days(y)) {
      const a = hd.abs(), m = hd.getMonth(), d = hd.getDate();
      for (const service of ['shacharit', 'musaf', 'mincha', 'maariv']) {
        const s = dayState({ hd, service, il, jerusalem }); n++;
        // rows 1–2: winter/summer, with the seam inside the day
        const g = (a > shmini && a < nisan15) || (a === shmini && ['musaf', 'mincha'].includes(service)) || (a === nisan15 && ['maariv', 'shacharit'].includes(service));
        assert.equal(s.geshem, g, `${hd} ${service} geshem`);
        assert.equal(s.seam, a === shmini || a === nisan15);
        if (a >= nisan15 || a < new HDate(7, months.CHESHVAN, y).abs()) assert.equal(s.tal, false, `${hd} tal`);
        // Tachanun: own day; at Mincha also the coming day (except before Erev RH, Erev YK, Pesach Sheni)
        let tach = !noTachanunOracle(hd, il);
        const nx = hd.next(), nxEx = (nx.getMonth() === months.ELUL && nx.getDate() === 29) || (nx.getMonth() === months.TISHREI && nx.getDate() === 9) || (nx.getMonth() === months.IYYAR && nx.getDate() === 14);
        if (service === 'mincha' && noTachanunOracle(nx, il) && !nxEx) tach = false;
        assert.equal(s.tachanun, tach, `${hd} ${service} il=${il} tachanun`);
        if (service === 'mincha' && hd.getDay() === 5) assert.equal(s.tachanun, false, `Friday Mincha ${hd}`);
        // Yaaleh veYavo / Al haNisim
        const yt = hasF(hd, il, F.CHAG) && !(m === months.TISHREI && d <= 10);
        assert.equal(s.yaaleh, hasF(hd, il, F.ROSH_CHODESH | F.CHOL_HAMOED) || yt, `${hd} yaaleh`);
        const adar = HDate.isLeapYear(y) ? months.ADAR_II : months.ADAR_I;
        assert.equal(s.purim, m === adar && d === (jerusalem ? 15 : 14), `${hd} purim`);
        assert.equal(s.alHanisim, !!s.chanukah || s.purim);
        // Mizmor Letoda
        if (s.erevPesach || s.chmPesach || s.shabbat || s.ytAny || s.erevYK) assert.equal(s.mizmorLetoda, false, `${hd} letoda`);
        else assert.equal(s.mizmorLetoda, true, `${hd} letoda`);
        if (service === 'shacharit') { if (s.hallel === 'full') full++; if (s.hallel === 'half') half++; if (s.ayt) ayt++; if (s.chanukah) chan++; if (s.purim) purim++; }
        if (s.omer) { assert.equal(service, 'maariv'); omerNights++; }
        // Shabbat Mevarchim: the Shabbat before Rosh Chodesh (not before Tishrei)
        if (s.mevarchim) { assert.equal(s.shabbat, true); assert.equal(s.nextMonth.getDate(), 1); assert.ok(s.nextMonth.abs() - a <= 8 && s.nextMonth.getMonth() !== months.TISHREI); }
      }
    }
    const rcDays = [...days(y)].filter(h => hasF(h, il, F.ROSH_CHODESH) && !(h.getMonth() === months.TEVET && h.abs() - new HDate(25, months.KISLEV, y).abs() < 8) && !(h.getMonth() === months.KISLEV && h.getDate() === 30)).length;
    assert.equal(full, il ? 18 : 21, `${y} il=${il} full Hallel days`);
    assert.equal(half, rcDays + 6, `${y} il=${il} half Hallel days`);
    assert.equal(ayt, 10); assert.equal(chan, 8); assert.equal(purim, 1); assert.equal(omerNights, 49);
  }
  assert.ok(n > 25000);
});

test('1.0.244: Diaspora "ותן טל ומטר" from Maariv of 4 Dec (5 Dec before a civil leap year); Israel from 7 Cheshvan', () => {
  const first = { 5785: [2024, 5], 5786: [2025, 5], 5787: [2026, 5], 5788: [2027, 6], 5789: [2028, 5], 5790: [2029, 5] };
  for (const [y, [gy, gd]] of Object.entries(first)) {
    const hd = new HDate(new Date(gy, 11, gd));
    assert.equal(dayState({ hd, service: 'maariv', il: false }).tal, true, `${y} first`);
    assert.equal(dayState({ hd: hd.prev(), service: 'mincha', il: false }).tal, false, `${y} day before`);
    const ch7 = new HDate(7, months.CHESHVAN, Number(y));
    assert.equal(dayState({ hd: ch7, service: 'maariv', il: true }).tal, true);
    assert.equal(dayState({ hd: ch7.prev(), service: 'mincha', il: true }).tal, false);
    const n14 = new HDate(14, months.NISAN, Number(y));
    assert.equal(dayState({ hd: n14, service: 'mincha', il: false }).tal, true);
    assert.equal(dayState({ hd: n14.next(), service: 'maariv', il: false }).tal, false);
  }
});

test('1.0.244: the molad matches @hebcal/core for every month 5785–5790; Kiddush Levana window 7 days – 14d 18h 22m', () => {
  for (const y of YEARS) for (let m = 1; m <= (HDate.isLeapYear(y) ? 13 : 12); m++) {
    const ref = new core.Molad(y, m), mine = moladDate(y, m);
    // hebcal: hours/minutes/chalakim of Jerusalem mean time, counted from 18:00 of the previous evening for its day
    const jmt = new Date(+mine + (2 * 3600 + 20 * 60 + 56) * 1e3);
    assert.equal(jmt.getUTCDay(), ref.getDow(), `${y}/${m} dow`);
    assert.equal(jmt.getUTCHours(), ref.getHour(), `${y}/${m} hour`);
    const parts = Math.round((jmt.getUTCMinutes() * 60 + jmt.getUTCSeconds() + jmt.getUTCMilliseconds() / 1000) / (10 / 3));
    assert.equal(Math.floor(parts / 18), ref.getMinutes(), `${y}/${m} minutes`);
    assert.equal(parts % 18, ref.getChalakim(), `${y}/${m} chalakim`);
    const w = levanaWindow(new HDate(15, m, y));
    assert.equal(+w.from - +w.molad, 168 * 3600e3);
    assert.equal(Math.round((+w.until - +w.molad) / 1000), Math.round(((14 * 24 + 18) * 3600 + 22 * 60 + 1.666)));
  }
});

test('1.0.244: the Hebrew day turns at tzeit, the prayer comes from the clock and the section', () => {
  const day = new Date(2027, 0, 8), at = (h, mi = 0) => new Date(2027, 0, 8, h, mi);
  const times = { alot: at(5, 20), chatzot: at(11, 50), tzeit: at(17, 5), chatzotNight: at(23, 50) };
  const hd = new HDate(day);
  assert.deepEqual([prayerDay(at(7), times).service, prayerDay(at(7), times).hd.abs()], ['shacharit', hd.abs()]);
  assert.deepEqual([prayerDay(at(16, 50), times).service, prayerDay(at(16, 50), times).hd.abs()], ['mincha', hd.abs()]);
  assert.deepEqual([prayerDay(at(17, 4), times).service, prayerDay(at(17, 4), times).hd.abs()], ['mincha', hd.abs()]); // after sunset, before tzeit
  assert.deepEqual([prayerDay(at(17, 5), times).service, prayerDay(at(17, 5), times).hd.abs()], ['maariv', hd.next().abs()]);
  assert.deepEqual([prayerDay(at(3), times).service, prayerDay(at(3), times).hd.abs()], ['maariv', hd.abs()]);
  // Kabbalat Shabbat / Maariv said early (after midday) belong to the coming day
  assert.equal(prayerDay(at(16), times, 'eve').hd.abs(), hd.next().abs());
  assert.equal(prayerDay(at(16), times, 'eve').service, 'maariv');
  assert.equal(prayerDay(at(10), times, 'mincha').hd.abs(), hd.abs());
  // Friday 8 Jan 2027: Kabbalat Shabbat → Shabbat; Birkat haMazon on Motzaei Shabbat keeps Retzei for a meal begun before
  assert.equal(prayerState({ now: at(16), times, book: 'kabbalat', n: 2 }).shabbat, true);
  const sat = d => new Date(2027, 0, 9, d), st = { alot: sat(5), chatzot: sat(11), tzeit: sat(17), chatzotNight: sat(23) };
  const m1 = prayerState({ now: new Date(2027, 0, 9, 18), times: st, book: 'brachot', n: 4 });
  assert.equal(m1.mealChoice, 'before'); assert.equal(m1.shabbat, true);
  const m2 = prayerState({ now: new Date(2027, 0, 9, 20), times: st, book: 'brachot', n: 4 });
  assert.equal(m2.mealChoice, 'after'); assert.equal(m2.shabbat, false);
  assert.equal(prayerState({ now: new Date(2027, 0, 9, 20), times: st, book: 'brachot', n: 4, mealPrev: true }).shabbat, true);
  // the reader's own choice
  const o = prayerState({ now: at(7), times, book: 'shacharit', n: 3, override: { iso: '2026-10-03', service: 'musaf' } });
  assert.equal(o.auto, false); assert.equal(o.service, 'musaf'); assert.equal(o.sheminiAtzeret, true); assert.equal(o.geshem, true);
  assert.equal(sectionService('kabbalat', 1), 'mincha'); assert.equal(sectionService('shabbat', 6), 'musaf');
});

test('1.0.244: every condition compiles and every row range lies inside its section', () => {
  let n = 0;
  for (const [key, list] of Object.entries(SIDDUR_CONDITIONS)) {
    const R = rows(key);
    for (const e of list) {
      compile(e.w ?? 'true'); n++;
      if (e.r) { assert.ok(e.r[0] <= e.r[1] && e.r[1] < R.length, `${key} ${e.r}`); }
      for (const k of [e.note, e.sub, ...(e.paren || [])]) if (k != null) assert.ok(k < R.length, `${key} row ${k}`);
      if (e.sub != null) assert.equal(R[e.sub][0], 'p', `${key} sub ${e.sub} is a prayer line`);
    }
  }
  assert.ok(n > 200);
});

const sampleDays = [
  ['2026-12-08', 'Chanukah'], ['2027-01-08', 'Friday, erev RC'], ['2027-01-09', 'Shabbat Mevarchim'], ['2027-01-14', 'Thursday'],
  ['2027-03-23', 'Purim'], ['2027-04-21', 'erev Pesach'], ['2027-04-22', 'Pesach I'], ['2027-04-25', 'Chol haMoed Pesach'],
  ['2027-04-24', 'Shabbat Chol haMoed'], ['2026-09-14', 'Tzom Gedalia'], ['2026-09-17', 'AYT'], ['2026-09-26', 'Sukkot I'],
  ['2026-09-30', 'CHM Sukkot'], ['2026-10-02', 'Hoshana Rabba'], ['2026-10-03', 'Shemini Atzeret'], ['2027-06-11', 'Shavuot'],
  ['2027-07-22', 'Tisha bAv'], ['2027-05-03', 'Monday in the Omer'],
];
test('1.0.244: smart docs for every section and sample day – no leftover English labels, balanced folds, no empty lines', async () => {
  const idx = JSON.parse(fs.readFileSync(new URL('data/siddur/index.json', SITE)));
  let docs = 0, sayLost = 0, sayTotal = 0;
  for (const bk of idx.books) for (let n = 1; n <= bk.secs.length; n++) {
    const kind = sectionService(bk.id, n);
    const service = kind === 'eve' ? 'maariv' : kind === 'time' ? 'shacharit' : kind;
    for (const [iso, why] of sampleDays) for (const il of [true, false]) {
      const [y, m, d] = iso.split('-').map(Number), hd = new HDate(new Date(y, m - 1, d));
      const s = dayState({ hd, service, il });
      const doc = await buildSiddurDoc(bk.id, n, { smart: s }); docs++;
      let open = 0;
      for (const b of doc.blocks) {
        if (b.foldStart) open++;
        if (b.fold) assert.equal(open, 1, `${bk.id}/${n} ${why}: block inside an open fold`);
        if (b.foldEnd) open--;
        if (b.type === 'p') {
          const t = String(b.text).replace(/<[^>]+>/g, '');
          assert.ok(t.trim(), `${bk.id}/${n} ${why}: empty line`);
          assert.doesNotMatch(t, /\((During the Ten Days|On Shabbat (add|substitute)|During Festivals|On Festivals|On Hoshana Rabbah|On Chol haMoed Sukkot)/, `${bk.id}/${n} ${why}: ${t.slice(0, 80)}`);
          if (b.say !== undefined) { sayTotal++; if (b.say === null) sayLost++; }
        }
      }
      assert.equal(open, 0, `${bk.id}/${n} ${why}: unclosed fold`);
    }
  }
  assert.ok(docs > 1000);
});

test('1.0.244 bugs: Mizmor Letoda folded on Erev Pesach and Chol haMoed Pesach; Tachanun folded at Mincha of Erev Shabbat', async () => {
  const st = (iso, service, il = true) => { const [y, m, d] = iso.split('-').map(Number); return dayState({ hd: new HDate(new Date(y, m - 1, d)), service, il }); };
  const label = (doc, l) => doc.blocks.filter(b => b.fold && b.foldLabel.includes(l)).length;
  for (const iso of ['2027-04-21', '2027-04-25', '2027-04-27']) {
    const doc = await buildSiddurDoc('shacharit', 1, { smart: st(iso, 'shacharit') });
    assert.ok(label(doc, 'מִזְמוֹר לְתוֹדָה') > 0, iso);
  }
  assert.equal(label(await buildSiddurDoc('shacharit', 1, { smart: st('2027-04-15', 'shacharit') }), 'מִזְמוֹר לְתוֹדָה'), 0);
  // every Friday of 5787: Tachanun folded at Mincha; Thursday: shown
  for (let h = new HDate(1, months.TISHREI, 5787); h.getFullYear() === 5787; h = h.next()) if (h.getDay() === 5) {
    const s = dayState({ hd: h, service: 'mincha', il: true });
    assert.equal(s.tachanun, false, String(h));
  }
  const fri = await buildSiddurDoc('mincha', 3, { smart: st('2027-01-15', 'mincha') });
  const thu = await buildSiddurDoc('mincha', 3, { smart: st('2027-01-14', 'mincha') });
  assert.ok(label(fri, 'תחנון') > 0); assert.equal(label(thu, 'תחנון'), 0);
});

test('1.0.244: Birkat haMazon – always "מגדול" (also with the smart siddur off), Retzei only on Shabbat, the day name in Yaaleh veYavo', async () => {
  const texts = doc => doc.blocks.filter(b => b.type === 'p' && !b.fold).map(b => String(b.text).replace(/<[^>]+>/g, ''));
  for (const smart of [null, dayState({ hd: new HDate(new Date(2027, 0, 13)), service: 'meal', il: true })]) {
    const t = texts(await buildSiddurDoc('brachot', 4, { smart }));
    assert.ok(t.includes('מִגְדּוֹל'), 'migdol'); assert.ok(!t.some(x => /מַגְּדִּיל/.test(x)), 'no magdil');
    assert.ok(!t.some(x => /מִגְדּוֹל\s*10/.test(x)));
  }
  const sh = await buildSiddurDoc('brachot', 4, { smart: dayState({ hd: new HDate(new Date(2027, 0, 9)), service: 'meal', il: true }) });
  assert.ok(texts(sh).some(x => x.startsWith('רְצֵה וְהַחֲלִיצֵנוּ')));
  const wk = await buildSiddurDoc('brachot', 4, { smart: dayState({ hd: new HDate(new Date(2027, 0, 13)), service: 'meal', il: true }) });
  assert.ok(!texts(wk).some(x => x.startsWith('רְצֵה וְהַחֲלִיצֵנוּ')));
  const rc = texts(await buildSiddurDoc('brachot', 4, { smart: dayState({ hd: new HDate(1, months.SHVAT, 5787), service: 'meal', il: true }) }));
  assert.ok(rc.some(x => /רֹאשׁ הַחֹדֶשׁ/.test(x)), 'RC day name');
  assert.ok(!rc.some(x => /חַג הַמַּצּוֹת/.test(x)), 'not the Pesach name');
});

test('1.0.244: Ten Days of Repentance resolve in text and speech; show-all keeps every alternative', async () => {
  const ayt = dayState({ hd: new HDate(new Date(2026, 8, 17)), service: 'shacharit', il: true });
  const doc = await buildSiddurDoc('shacharit', 3, { smart: ayt });
  const p = doc.blocks.filter(b => b.type === 'p' && !b.fold);
  assert.ok(p.some(b => /הַמֶּלֶךְ הַקָּדוֹשׁ/.test(b.text) && !/הָאֵל הַקָּדוֹשׁ/.test(b.text)));
  const kd = p.find(b => /הַמֶּלֶךְ הַקָּדוֹשׁ/.test(b.text));
  if (typeof kd.say === 'string') assert.doesNotMatch(kd.say.replace(/[\u0591-\u05C7]/g, ''), /האל הקדוש/);
  const all = await buildSiddurDoc('shacharit', 3, {});
  assert.ok(all.blocks.some(b => b.type === 'p' && /During the Ten Days|בעשרת ימי תשובה/.test(b.text)));
  assert.equal(sectionPlan('shacharit', 3, rows('shacharit/3'), null).fold.size, 0);
});

test('1.0.244: the speech string follows every resolved in-line alternative (no paragraph loses its prepared speech)', async () => {
  const { resolveInline } = await import('../site/js/siddur-smart.js');
  const idx = JSON.parse(fs.readFileSync(new URL('data/siddur/index.json', SITE)));
  const states = ['2026-09-17', '2027-04-24', '2027-01-13', '2026-09-30', '2026-10-02', '2026-09-26'].map(iso => { const [y, m, d] = iso.split('-').map(Number); return dayState({ hd: new HDate(new Date(y, m - 1, d)), service: 'shacharit', il: false }); });
  let tot = 0;
  for (const bk of idx.books) for (let n = 1; n <= bk.secs.length; n++) {
    const sec = JSON.parse(fs.readFileSync(new URL(`data/siddur/${bk.id}/${n}.json`, SITE)));
    sec.b.forEach(([t, h], i) => {
      if (t !== 'p' || !/\(/.test(h) || typeof sec.say?.[i] !== 'string') return;
      for (const s of states) { tot++; assert.equal(typeof resolveInline(h, sec.say[i], s, null).say, 'string', `${bk.id}/${n}#${i}`); }
    });
  }
  assert.ok(tot > 1000);
});

test('1.0.244 review r1 regressions: Kiddush אמן, festival Maariv, Yaaleh on YT in a weekday Amidah, Purim Meshulash, Vehu Rachum on a fast', async () => {
  const st = (iso, service, il = true, jerusalem = false) => { const [y, m, d] = iso.split('-').map(Number); return dayState({ hd: new HDate(new Date(y, m - 1, d)), service, il, jerusalem }); };
  const plain = b => String(b.text).replace(/<[^>]+>/g, '');
  // Festival Kiddush: the listeners' "(אָמֵן)" stays on a weekday Yom Tov and on Shabbat Yom Tov
  for (const iso of ['2027-04-22', '2027-04-24']) {
    const k = (await buildSiddurDoc('regalim', 4, { smart: st(iso, 'maariv', false) })).blocks.find(b => b.id === 'regalim-4-19');
    assert.match(plain(k), /\(אָמֵן\)\s*$/, iso);
  }
  // Festival Amidah at Maariv: no Kedusha unfolded; Hallel note on the first night of Pesach
  const ev = await buildSiddurDoc('regalim', 5, { smart: st('2027-04-22', 'maariv') });
  assert.ok(ev.blocks.some(b => b.fold && b.foldLabel === 'קדושה לשחרית'));
  assert.ok(ev.blocks.some(b => b.smart && /הלל שלם בברכה/.test(b.html)));
  const om = await buildSiddurDoc('regalim', 5, { smart: st('2027-04-23', 'maariv', false) });
  assert.ok(om.blocks.some(b => b.smart && /ספירת העומר/.test(b.html)));
  // a weekday Amidah opened on Shavuot does not show Yaaleh veYavo without a day name
  const sv = await buildSiddurDoc('shacharit', 3, { smart: st('2027-06-11', 'shacharit') });
  assert.ok(sv.blocks.some(b => b.fold && b.foldLabel === 'יַעֲלֶה וְיָבֹא'));
  // Purim Meshulash 5785: Shabbat 15 Adar in Jerusalem – a note in the Shabbat Amidah
  const pm = await buildSiddurDoc('shabbat', 3, { smart: st('2025-03-15', 'shacharit', true, true) });
  assert.ok(pm.blocks.some(b => b.smart && /פורים משולש/.test(b.html)));
  // a public fast on a weekday other than Monday/Thursday (17 Tammuz 5786 = Thursday? use 10 Tevet 5787, Sunday 20.12.2026)
  const f = st('2026-12-20', 'shacharit'); assert.equal(f.fast, true); assert.equal(f.monThu, false);
  const fd = await buildSiddurDoc('shacharit', 4, { smart: f });
  // 1.0.267: Siddur Tehillat Hashem (Kehot 5744, printed p. 56): "On all days except Mondays, Thursdays and public fast days" – on a public fast Vehu Rachum is said
  assert.ok(!fd.blocks.some(b => b.fold && /וְהוּא רַחוּם/.test(b.foldLabel)), '1.0.267: Vehu Rachum is said on a public fast');
  assert.ok(fd.blocks.some(b => b.smart && /סליחות/.test(b.html)));
});

test('1.0.244 review r2 regressions: Sukkot Musaf per day, Birkat haChodesh, festival Kiddush, Hoshana Rabba', async () => {
  const at = (d, il, service = 'musaf') => dayState({ hd: new HDate(d, months.TISHREI, 5787), service, il });
  const shown = (doc, l) => doc.blocks.some(b => b.type === 'p' && !b.fold && String(b.text).startsWith(l));
  const il17 = await buildSiddurDoc('regalim', 7, { smart: at(17, true) });
  assert.ok(shown(il17, 'וּבַיּוֹם הַשְּׁלִישִׁי') && !shown(il17, 'וּבַיּוֹם הַשֵּׁנִי') && !shown(il17, 'וּבַיּוֹם הָרְבִיעִי'));
  const dl17 = await buildSiddurDoc('regalim', 7, { smart: at(17, false) });
  assert.ok(shown(dl17, 'וּבַיּוֹם הַשֵּׁנִי') && shown(dl17, 'וּבַיּוֹם הַשְּׁלִישִׁי') && !shown(dl17, 'וּבַיּוֹם הָרְבִיעִי'));
  const il21 = await buildSiddurDoc('regalim', 7, { smart: at(21, true) });
  assert.ok(!shown(il21, 'וּבַיּוֹם הַשִּׁשִּׁי') && il21.blocks.some(b => b.smart && /הַשְּׁבִיעִי/.test(b.html)));
  const dl21 = await buildSiddurDoc('regalim', 7, { smart: at(21, false) });
  assert.ok(shown(dl21, 'וּבַיּוֹם הַשִּׁשִּׁי') && dl21.blocks.some(b => b.smart && /הַשְּׁבִיעִי/.test(b.html)));
  // Birkat haChodesh only on Shabbat Mevarchim
  const st = iso => { const [y, m, d] = iso.split('-').map(Number); return dayState({ hd: new HDate(new Date(y, m - 1, d)), service: 'shacharit', il: true }); };
  assert.ok((await buildSiddurDoc('shabbat', 5, { smart: st('2027-01-16') })).blocks.some(b => b.fold && /בִּרְכַּת הַחֹדֶשׁ/.test(b.foldLabel)));
  assert.ok(!(await buildSiddurDoc('shabbat', 5, { smart: st('2027-01-02') })).blocks.some(b => b.fold && /בִּרְכַּת הַחֹדֶשׁ/.test(b.foldLabel)));
  // Kiddush: the festival's own name; no Shehecheyanu on the 7th night of Pesach
  const k = async (hd, il = true) => (await buildSiddurDoc('regalim', 4, { smart: dayState({ hd, service: 'maariv', il }) })).blocks.filter(b => b.type === 'p' && !b.fold).map(b => String(b.text));
  const p1 = await k(new HDate(15, months.NISAN, 5787));
  assert.ok(p1.some(t => t.startsWith('חַג הַמַּצּוֹת')) && !p1.some(t => t.startsWith('חַג הַסֻּכּוֹת')) && p1.some(t => /שֶׁהֶחֱיָנוּ/.test(t)));
  assert.ok(!(await k(new HDate(21, months.NISAN, 5787))).some(t => /שֶׁהֶחֱיָנוּ/.test(t)));
  // Hoshanot: Hoshana Rabba additions folded on another day, shown on Hoshana Rabba
  const h = async d => (await buildSiddurDoc('sukkot', 2, { smart: at(d, true, 'shacharit') })).blocks;
  assert.ok((await h(17)).some(b => b.fold && /תִּתְּנֵנוּ/.test(b.foldLabel)));
  assert.ok(!(await h(21)).some(b => b.fold));
});

test('1.0.244 review r3 regressions: Vihi Noam before Chol haMoed, Purim Meshulash Torah reading, seam choice keeps Musaf', async () => {
  const { prayerState } = await import('../site/js/tefila-state.js');
  const ms = dayState({ hd: new HDate(new Date(2026, 8, 27)), service: "maariv", il: true }); // Motzaei Shabbat 16 Tishrei 5787, Israel
  assert.equal(ms.motzaeiShabbat, true); assert.equal(ms.vayehiNoam, false);
  const doc = await buildSiddurDoc('maariv', 3, { smart: ms });
  assert.ok(doc.blocks.some(b => b.fold && b.type === 'p' && /וִיהִי נֹעַם/.test(b.text)));
  const fri = dayState({ hd: new HDate(14, months.ADAR_I, 5785), service: 'shacharit', il: true, jerusalem: true });
  assert.equal(fri.dow, 5);
  assert.equal(fri.torahWeekday, false); // 1.0.267: Friday – no Torah reading; in Purim Meshulash the Purim reading is on Shabbat 15 Adar
  const shab = dayState({ hd: new HDate(15, months.ADAR_I, 5785), service: 'shacharit', il: true, jerusalem: true });
  assert.equal(shab.dow, 6); assert.equal(shab.purim, true);
  // 15 Nisan, the reader picks Shacharit: Musaf still Musaf (tal), Shacharit gets geshem
  const now = new Date(2027, 3, 22, 9, 0);
  assert.equal(prayerState({ now, il: true, book: 'regalim', n: 7, override: { service: 'shacharit' } }).geshem, false);
  assert.equal(prayerState({ now, il: true, book: 'regalim', n: 5, override: { service: 'shacharit' } }).service, 'shacharit');
});
