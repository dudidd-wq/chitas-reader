# 1.0.244 – Smart Siddur (סידור חכם)

## What it does
- For the current Hebrew day (turns at tzeit, 6°) and the section's prayer, the siddur decides which passages are said.
  Passages not said today fold to a one-line expandable button ("▸ label · לא אומרים היום" / "· לפי הצורך") and are not
  read aloud; passages said because of today get a small "why" label; in-line alternatives "(בעשרת ימי תשובה …)" etc. are
  resolved in text and speech; short notes say what to add from outside the siddur.
- A status bar (#sid-smart) shows the day and prayer, with "שינוי": automatic / show everything / pick a date+prayer.
  Seam days (Shemini Atzeret, 15 Nisan) ask which prayer (clock-dependent sections only). Birkat haMazon after tzeit
  asks whether the meal began before tzeit (default: yes, up to 2 h after tzeit).
- Settings: "סידור חכם" on/off (default on) and Purim in Jerusalem (auto / no / yes; auto = zmanim city Jerusalem or
  device within ~6 km of the Old City). Israel/Diaspora from the existing setting.
- Birkat haMazon: always "מִגְדּוֹל" (Chabad), also with smart mode off (owner decision 8.12.2026).

## Code
- `site/js/tefila-state.js` – the day/prayer state (dayState, prayerDay, prayerState, describeDay, molad / Kiddush Levana).
- `site/js/siddur-conditions.js` – the per-section rule map (row ranges → expressions). Rules live in a JS module, not in the
  data JSON, so the siddur text files are unchanged.
- `site/js/siddur-smart.js` – plan per section, in-line resolution, dynamic notes.
- `texts.js` buildSiddurDoc({smart}), `app.js` bar / folds / settings, `store.js` prefs, `app.css`.

## Bugs fixed
- Mizmor Letoda shown on Erev Pesach and Chol haMoed Pesach – now folded (also Erev YK, Shabbat/YT).
- Tachanun shown at Friday Mincha – now folded (and at Mincha before any no-Tachanun day, with the Chabad exceptions).

## Tests
- `tests/smart-siddur-244.test.mjs` (13): date matrix 5785–5790 × Israel/Diaspora/Jerusalem, tal/geshem seams, molad vs
  @hebcal/core, tzeit turn, conditions compile against the rows, docs for every section, bugs, Birkat haMazon, AYT, speech
  alignment, regressions from review rounds 1–4.
- `tests/smart-siddur-ui-244.test.mjs` (4, Chrome, fixed clock).

## Independent review (agy, gemini-4-hydrogen-high, read-only)
| round | halacha | dates | text/speech | UX | code/tests | overall | harmful | verdict |
|---|---|---|---|---|---|---|---|---|
| r1 | – | – | – | – | – | 9.0 | 1 | HOLD |
| r2 | 7.5 | 9.5 | 9.4 | 8.6 | 9.0 | 8.4 | 2 | HOLD |
| r3 | 8.8 | 9.3 | 9.6 | 9.0 | 9.2 | 9.0 | 2 (1 disputed) | HOLD |
| r4 | 9.8 | 9.7 | 9.7 | 9.6 | 9.8 | 9.7 | 0 | SHIP |

## Uncertain minhagim (conservative choices – for the owner)
- 18 Elul / 5 Tevet / 3 Tammuz: Tachanun not omitted (not added as no-Tachanun days).
- רְעֵנוּ / the printed text kept as is.
- Hoshanot: the daily order (depends on the weekday) left as printed with a note.
- Chol haMoed Sukkot Musaf korbanot in the Diaspora: two doubtful days shown; Hoshana Rabba "וביום השביעי" given as a note.
- Haftarah blessing on Shabbat Chol haMoed Sukkot: printed "וישראל והזמנים" kept + a note that some luachot say only מקדש השבת.
- Lecha Dodi "בשמחה" on festive Shabbatot; "לְיוֹם שֶׁכֻּלּוֹ טוֹב" on every YT incl. RH; Magen Avot on 15 Nisan only.
- Meal default (began before tzeit) up to 2 h after tzeit; long Avinu Malkeinu on fast days as a note.
