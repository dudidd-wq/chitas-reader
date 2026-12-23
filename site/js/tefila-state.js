// 1.0.244 "סידור חכם": the prayer state for one moment – which Hebrew day, which prayer, and every calendar fact the
// siddur's day-dependent passages depend on (Chabad custom). Pure and synchronous; works in Node for the tests.
// The rules and their sources: verification/SMART-SIDDUR-244.md (table rows 1–54 of the approved plan).
import { HDate, HebrewCalendar, flags, months } from './vendor/hebcal.js';
import { noTachanun, chanukahDay, omerDay } from './tefila.js';

const hol = (hd, il) => HebrewCalendar.getHolidaysOnDate(hd, il) || [];
const has = (hd, il, f) => hol(hd, il).some(e => e.getFlags() & f);
const descs = (hd, il) => hol(hd, il).map(e => e.getDesc());
const isoOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const civilHd = iso => { const [y, m, d] = iso.split('-').map(Number); return new HDate(new Date(y, m - 1, d)); };
const leapG = y => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);

/** Which prayer a siddur section belongs to: a fixed service, or 'time' (decided by the clock), 'eve' (said in the
 *  afternoon/evening for the coming Hebrew day: candles, Kabbalat Shabbat), 'meal' (Birkat haMazon). */
export function sectionService(book, n) {
  const fixed = {
    boker: 'shacharit', shacharit: 'shacharit', mincha: 'mincha', minchashabbat: 'mincha', maariv: 'maariv',
    shema: 'maariv', chatzot: 'maariv', omer: 'maariv', levana: 'maariv', chanukah: 'eve', brachot: 'meal',
  }[book];
  if (fixed) return book === 'brachot' && n !== 4 ? 'time' : fixed;
  if (book === 'kabbalat') return n === 1 ? 'mincha' : 'eve';
  if (book === 'shabbat') return n === 6 ? 'musaf' : 'shacharit';
  if (book === 'rc') return n === 1 ? 'time' : 'musaf';
  if (book === 'regalim') return [7, 8, 9, 10].includes(n) ? 'musaf' : n === 6 ? 'shacharit' : n === 1 || n === 4 ? 'eve' : 'time';
  if (book === 'shabbatbook') return n === 1 ? 'eve' : n === 2 || n === 3 ? 'eve' : n === 6 || n === 7 ? 'maariv' : 'time';
  if (book === 'sukkot') return n === 3 ? 'maariv' : n === 2 ? 'shacharit' : 'time';
  return 'time';
}
export const SERVICE_HE = { shacharit: 'שחרית', musaf: 'מוסף', mincha: 'מנחה', maariv: 'מעריב', meal: 'סעודה' };

/** The molad (mean conjunction) of Hebrew month `m` (hebcal numbering) of year `y`, as a Date. Arithmetic of the
 *  fixed calendar (29d 12h 793p per month from BaHaRaD), in Jerusalem mean time (UTC+2:20:56). Checked against
 *  @hebcal/core's Molad in tests/smart-siddur-state.test.mjs. */
export function moladDate(y, m) {
  const yy = y - 1, cyc = Math.floor(yy / 19), yr = yy % 19;
  let T = 235 * cyc + 12 * yr + Math.floor((7 * yr + 1) / 19);
  const inYear = HDate.isLeapYear(y) ? 13 : 12;
  T += m >= 7 ? m - 7 : inYear - 6 + (m - 1);
  const parts = 5 * 1080 + 204 + T * 765433;           // from Sunday 18:00 before BaHaRaD
  const days = Math.floor(parts / 25920), rem = parts - days * 25920;
  const base = new HDate(-1373428 + days).greg();       // R.D. of that Sunday + elapsed days (local midnight)
  const utc = Date.UTC(base.getFullYear(), base.getMonth(), base.getDate()) + 18 * 3600e3 + rem * (3600e3 / 1080) - (2 * 3600 + 20 * 60 + 56) * 1e3;
  return new Date(utc);
}
/** Chabad: from 7 full days (168 h) after the molad until half of the synodic month (14d 18h 22m 1⅔s). */
export function levanaWindow(hd) {
  const mol = moladDate(hd.getFullYear(), hd.getMonth());
  return { molad: mol, from: new Date(+mol + 168 * 3600e3), until: new Date(+mol + ((14 * 24 + 18) * 3600 + 22 * 60 + 1.666) * 1e3) };
}

/** Is Tachanun omitted on hd *as a weekday* (Shabbat itself not counted) – Av haRachamim / Tzidkatcha "because of a
 *  celebration or festival". */
function joyDay(hd, il) {
  if (hd.getDay() !== 6) return noTachanun(hd, il);
  // noTachanun() returns true for every Shabbat; test the same calendar facts on a weekday with this date
  const m = hd.getMonth(), d = hd.getDate();
  if (has(hd, il, flags.CHAG) || has(hd, il, flags.CHOL_HAMOED) || has(hd, il, flags.ROSH_CHODESH) || chanukahDay(hd)) return true;
  const leap = HDate.isLeapYear(hd.getFullYear()), adar = leap ? months.ADAR_II : months.ADAR_I;
  const L = { [months.NISAN]: true, [months.IYYAR]: d === 14 || d === 18, [months.SIVAN]: d <= 12, [months.TAMUZ]: d === 12 || d === 13,
    [months.AV]: d === 15, [months.TISHREI]: d >= 11, [months.KISLEV]: d === 10 || d === 19 || d === 20, [months.SHVAT]: d === 15 };
  if (L[m]) return true;
  return (m === adar || (leap && m === months.ADAR_I)) && (d === 14 || d === 15);
}
const noMinchaBefore = hd => { const m = hd.getMonth(), d = hd.getDate(); return (m === months.ELUL && d === 29) || (m === months.TISHREI && d === 9) || (m === months.IYYAR && d === 14); };

/**
 * The prayer state.
 * @param {object} o
 * @param {HDate} o.hd       the Hebrew day of the prayer (already decided – see prayerDay)
 * @param {string} o.service shacharit | musaf | mincha | maariv | meal
 * @param {boolean} o.il     Land of Israel calendar
 * @param {boolean} o.jerusalem walled city – Purim on 15 Adar
 */
export function dayState({ hd, service = 'shacharit', il = true, jerusalem = false }) {
  const y = hd.getFullYear(), m = hd.getMonth(), d = hd.getDate(), dow = hd.getDay(), a = hd.abs();
  const leap = HDate.isLeapYear(y), adar = leap ? months.ADAR_II : months.ADAR_I;
  const ds = descs(hd, il);
  const chag = has(hd, il, flags.CHAG), cholHamoed = has(hd, il, flags.CHOL_HAMOED), rc = has(hd, il, flags.ROSH_CHODESH);
  const rh = m === months.TISHREI && (d === 1 || d === 2), yk = m === months.TISHREI && d === 10;
  const yt = chag && !rh && !yk;                                     // a festival day of the three Regalim
  const pesach = m === months.NISAN && d >= 15 && d <= (il ? 21 : 22);
  const sukkot = m === months.TISHREI && d >= 15 && d <= 21;
  const shavuot = m === months.SIVAN && (d === 6 || (!il && d === 7));
  const sheminiAtzeret = m === months.TISHREI && (d === 22 || (!il && d === 23));
  const simchatTorah = m === months.TISHREI && (il ? d === 22 : d === 23);
  const chmPesach = cholHamoed && m === months.NISAN, chmSukkot = cholHamoed && m === months.TISHREI;
  const hoshanaRabba = m === months.TISHREI && d === 21;
  const shabbat = dow === 6;
  const chanukah = chanukahDay(hd);
  const purim = m === adar && d === (jerusalem ? 15 : 14);
  const tishaBav = ds.some(x => /^Tish'a B'Av/.test(x));
  const fast = hol(hd, il).some(e => (e.getFlags() & (flags.MINOR_FAST | flags.MAJOR_FAST)) && !/Bechorot|Yom Kippur/.test(e.getDesc()));
  const ayt = m === months.TISHREI && d <= 10;
  const ytAny = chag || yk;                                          // Yom Tov incl. Rosh haShanah and Yom Kippur
  // seasons (rows 1–2)
  const nisan15 = new HDate(15, months.NISAN, y).abs(), shmini = new HDate(22, months.TISHREI, y).abs();
  const geshem = (a > shmini && a < nisan15) || (a === shmini && (service === 'musaf' || service === 'mincha'))
    || (a === nisan15 && (service === 'maariv' || service === 'shacharit'));
  let tal = false;
  if (a < nisan15) {
    if (il) tal = a >= new HDate(7, months.CHESHVAN, y).abs();
    else {
      const gy = new HDate(1, months.TISHREI, y).greg().getFullYear();
      // from Maariv of 4 Dec (5 Dec in the year before a civil leap year): the Hebrew day whose daytime is 5 (6) Dec
      tal = a >= new HDate(new Date(gy, 11, leapG(gy + 1) ? 6 : 5)).abs();
    }
  }
  const seam = a === shmini || a === nisan15;
  // Tachanun (row 17) – the day's own rule; at Mincha also the next day's (except Erev RH / Erev YK / Pesach Sheni)
  const next = hd.next(), prev = hd.prev();
  let tachanun = !noTachanun(hd, il);
  if (service === 'mincha' && tachanun && noTachanun(next, il) && !noMinchaBefore(next)) tachanun = false;
  const monThu = dow === 1 || dow === 4;
  // Motzaei Shabbat / Yom Tov (Maariv that begins hd)
  const prevYt = has(prev, il, flags.CHAG) || (prev.getMonth() === months.TISHREI && prev.getDate() === 10);
  const motzaeiShabbat = service === 'maariv' && prev.getDay() === 6;
  const havdalahAmidah = service === 'maariv' && (prev.getDay() === 6 || prevYt) && !shabbat && !ytAny;
  let ytInWeek = false;
  if (dow === 0) for (let k = 0, x = hd; k < 6; k++, x = x.next()) if (has(x, il, flags.CHAG | flags.CHOL_HAMOED) || (x.getMonth() === months.TISHREI && x.getDate() === 10)) ytInWeek = true;
  const vayehiNoam = motzaeiShabbat && !ytInWeek && !tishaBav && !purim;
  // Hallel (rows 29–30)
  const fullPesach = m === months.NISAN && (d === 15 || (!il && d === 16));
  const hallel = chanukah || fullPesach || shavuot || sukkot || sheminiAtzeret ? 'full' : (rc || pesach) ? 'half' : null;
  const pesachNight = service === 'maariv' && fullPesach;
  // Shabbat Mevarchim (rows 36–38): the Shabbat on 23–29 of a month, not before Tishrei
  const mevarchim = shabbat && d >= 23 && d <= 29 && m !== months.ELUL;
  let nextMonth = null;
  if (mevarchim) { let x = hd; for (let k = 0; k < 8 && x.getDate() !== 1; k++) x = x.next(); nextMonth = x; }
  const avHarachamim = shabbat && !(mevarchim && !(nextMonth && nextMonth.getMonth() === months.SIVAN)) && (m === months.ELUL || !joyDay(hd, il));
  const tzidkatcha = shabbat && service === 'mincha' && !joyDay(hd, il) && !(noTachanun(next, il) && !noMinchaBefore(next));
  // Ledavid (row 28): from 1 Rosh Chodesh Elul (30 Av) through Hoshana Rabba
  const ledavid = m === months.ELUL || (m === months.AV && d === 30) || (m === months.TISHREI && d <= 21);
  const omer = service === 'maariv' ? omerDay(hd) : 0;
  const erevPesach = m === months.NISAN && d === 14, erevYK = m === months.TISHREI && d === 9;
  const yaalehDay = rc ? 'rc' : chmPesach || pesach ? 'pesach' : chmSukkot || sukkot ? 'sukkot' : shavuot ? 'shavuot' : sheminiAtzeret ? 'shmini' : rh ? 'rh' : null;
  const s = {
    hd, iso: isoOf(hd.greg()), y, m, d, dow, service, il, jerusalem,
    regel: pesach || sukkot || shavuot || sheminiAtzeret,
    shabbat, rc, chag, yt, ytAny, rh, yk, cholHamoed, chmPesach, chmSukkot, pesach, sukkot, shavuot, sheminiAtzeret, simchatTorah, hoshanaRabba,
    chanukah, purim, alHanisim: !!chanukah || purim, tishaBav, fast, ayt, erevPesach, erevYK,
    geshem, tal, seam, tachanun, monThu, motzaeiShabbat, havdalahAmidah, vayehiNoam, ytInWeek,
    yaaleh: rc || cholHamoed || yt, yaalehDay, hallel, pesachNight, mevarchim, nextMonth, avHarachamim, tzidkatcha, ledavid, omer,
    mizmorLetoda: !(shabbat || ytAny || erevPesach || chmPesach || erevYK),
    shabbatFestive: shabbat && (yt || cholHamoed || rh || yk),
    // 1.0.268 (Sefer HaMinhagim pp. 26, 57): a Shabbat that is Motzaei Yom Tov / Motzaei Rosh haShanah (Friday was Yom Tov
    // or Rosh haShanah) also starts Kabbalat Shabbat at Mizmor leDavid. Friday = the previous Hebrew day of this Shabbat.
    kabbalatFromMizmor: shabbat && (yt || cholHamoed || rh || yk || has(prev, il, flags.CHAG)),
    // 1.0.268 (Sefer HaMinhagim p. 26): Lecha Dodi "בשמחה" only on a Shabbat of the Shalosh Regalim / Chol haMoed, not RH/YK
    shabbatRegel: shabbat && (yt || cholHamoed),
    // 1.0.268 (Sefer HaMinhagim p. 25): Erev Shabbat Mincha without Hodu (Psalm 107) when Friday is Yom Tov or Chol haMoed
    fridayFestive: dow === 5 && (chag || cholHamoed || yk),
    britOrChatan: false,                                             // 1.0.268: set by the reader's local "ברית / חתן" toggle
    ytWeekday: (yt || rh) && !shabbat,
    // 1.0.267: Purim Meshulash in Jerusalem – the Megillah is read on Friday 14 Adar, but the Torah reading (ויבא עמלק)
    // is on Shabbat 15 Adar; Friday 14 Adar is a regular Friday with no Torah reading.
    torahWeekday: monThu || rc || !!chanukah || fast || cholHamoed || purim,
    hoshanot: sukkot && !shabbat, hoshanaDay: sukkot ? d - 14 : 0,
    chanukahFirst: chanukah === 1,
  };
  s.dayHe = describeDay(s);
  return s;
}

/** The Hebrew day and service for a moment. The day turns at tzeit hakochavim (6°, Alter Rebbe); a service said in
 *  the afternoon for the coming day (Maariv, candles, Kabbalat Shabbat) after midday belongs to the next day.
 *  `times`: { tzeit, chatzot, shkia, alot } Dates of the civil day of `now` (null → turn at 18:00 as a fallback). */
export function prayerDay(now, times = {}, kind = 'time') {
  const civ = new HDate(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
  const tz = times.tzeit || new Date(now.getFullYear(), now.getMonth(), now.getDate(), 18, 0);
  const ch = times.chatzot || new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0);
  const alot = times.alot || new Date(now.getFullYear(), now.getMonth(), now.getDate(), 4, 30);
  const afterTzeit = now >= tz;
  let hd = afterTzeit ? civ.next() : civ;
  let service = kind;
  if (kind === 'time' || kind === 'meal') {
    const svc = afterTzeit || now < alot ? 'maariv' : now < ch ? 'shacharit' : 'mincha';
    service = kind === 'meal' ? 'meal' : svc;
  } else if ((kind === 'maariv' || kind === 'eve') && !afterTzeit && now >= ch) hd = civ.next();
  if (kind === 'eve') service = 'maariv';
  return { hd, service, afterTzeit };
}

/** Short Hebrew description of the day for the status bar: "ראש חודש טבת · חנוכה (נר ו׳)". */
export function describeDay(s) {
  const parts = [];
  if (s.rh) parts.push('ראש השנה'); else if (s.yk) parts.push('יום הכיפורים');
  else if (s.pesach) parts.push(s.chmPesach ? 'חול המועד פסח' : 'פסח');
  else if (s.sukkot) parts.push(s.hoshanaRabba ? 'הושענא רבה' : s.chmSukkot ? 'חול המועד סוכות' : 'סוכות');
  else if (s.sheminiAtzeret) parts.push(s.simchatTorah ? (s.il ? 'שמיני עצרת – שמחת תורה' : 'שמחת תורה') : 'שמיני עצרת');
  else if (s.shavuot) parts.push('שבועות');
  if (s.rc) parts.push('ראש חודש');
  if (s.chanukah) parts.push(`חנוכה (${s.service === 'maariv' ? 'נר' : 'יום'} ${'אבגדהוזח'[s.chanukah - 1]}׳)`);
  if (s.purim) parts.push(s.jerusalem ? 'שושן פורים (ירושלים)' : 'פורים');
  if (s.tishaBav) parts.push('תשעה באב'); else if (s.fast) parts.push('תענית ציבור');
  if (s.ayt && !s.rh && !s.yk) parts.push('עשרת ימי תשובה');
  if (s.erevPesach) parts.push('ערב פסח');
  if (s.omer) parts.push(`${s.omer} לעומר`);
  parts.push(s.geshem ? 'חורף – משיב הרוח' : 'קיץ – מוריד הטל');
  return parts;
}

/** The whole state for a moment and a siddur section. `override`: { iso, service } from the reader's own choice. */
export function prayerState({ now = new Date(), times = {}, il = true, jerusalem = false, book = '', n = 0, override = null, mealPrev = null } = {}) {
  const kind = book ? sectionService(book, n) : 'time';
  let hd, service, auto = true, mealChoice = null;
  if (override?.iso) {
    hd = civilHd(override.iso); service = override.service || (kind === 'eve' ? 'maariv' : kind === 'time' ? 'shacharit' : kind); auto = false;
  } else {
    ({ hd, service } = prayerDay(now, times, kind));
    // the seam choice only re-times clock-dependent sections; Musaf/Mincha/Maariv sections keep their own service
    if (override?.service && kind === 'time') { service = override.service; auto = false; }
    // Birkat haMazon after tzeit: a meal that began before (Seudah Shlishit into Motzaei Shabbat) keeps that day's
    // additions (Retzei …). Default: began before, until two hours after tzeit; the reader can switch.
    if (kind === 'meal' && times.tzeit && now >= times.tzeit && now < (times.chatzotNight || new Date(+times.tzeit + 6 * 3600e3))) {
      const before = mealPrev ?? (now < new Date(+times.tzeit + 2 * 3600e3));
      mealChoice = before ? 'before' : 'after';
      if (before) hd = hd.prev();
    }
  }
  const s = dayState({ hd, service, il, jerusalem });
  s.auto = auto; s.kind = kind; s.mealChoice = mealChoice;
  s.levana = levanaWindow(hd);
  return s;
}
