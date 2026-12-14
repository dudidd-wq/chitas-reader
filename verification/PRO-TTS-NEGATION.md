# Pro negation policy and known limitation (round 9)

## Owner decision: unpointed "אל" disambiguation is OUT OF SCOPE

Disambiguation of **unpointed `אל`** (and **`ואל`**) between preposition `אֶל` ("to/toward"), Divine epithet `אֵל` ("God"), and jussive negation `אַל` ("do not") is an **explicitly out-of-scope, documented known limitation** by final owner decision (round 9).

### Evidence from rounds 6–8 (why hand-written rules were dropped)

Three consecutive rounds of hand-written disambiguation rules failed in opposite directions—every fix for one polarity broke the other or regressed previously passing corpora:

- **Round 6:** On out-of-sample Rabbinic corpora, Mishna had `0` drops / `0` insertions and Yerushalmi had `12` drops / `1` source-typo insertion, and the 8-directory prose scan had `0` unpointed / `0` vowelless entries. However, on unseen pasted modern Hebrew, the open-ended ת/י heuristic inserted `אַל` ("do not") on `20+` prepositional phrases (`אל` + unlisted ת/י nouns/names), while dropping `אל תפחית`, `לעולם אל יפתח`, `אל לו ל...`, `ואל לו ל...`, `אל תירא ואל תחת ...`, and `אל כליך`.
- **Round 7:** Adding `verbTY`/`nounTY` sets in `voclex.json`, `DERIVED_NAMES_TY`, `PREP_PREV`, and `isNounMorphology` reduced Yerushalmi drops to `8` and passed `bsay` (`15` drops / `1` real, `6` source-typo insertions), `bavli` (`8` drops / `1` real, `2` typo insertions), and `msay`/`ysay` (`0`/`0` real). Yet on an independent 160-phrase paste probe (`claude-r7-REVIEW.md`), while `107/107` negative commands kept `אַל` with `voclex.json`, **unseen prepositional phrases still suffered `22/53` (`41.5%`) `אַל` insertions with `voclex.json` and `25/53` (`47.2%`) without it**, and `-ית` morphology dropped `אל תפחית השכר`. On the sealed 248-passage Round-8 fixture (`124` prepositional, `112` negations, `12` epithets), Round 7 scored **`44` insertions / `22` drops** (`pack`) and **`53` insertions / `22` drops** (`nopack`).
- **Round 8 (discarded):** Replacing the ת/י default with a symmetric `evaluateAl` evidence scorer and silent `אֶל` fallback cut sealed insertions roughly 3× (`44 -> 14` `pack`, `53 -> 15` `nopack`), **but increased drops** (`22 -> 28` `pack`, `22 -> 29` `nopack`, plus `2` `pack` / `5` `nopack` epithet errors) and **regressed existing suites**: `pro-r6.test.mjs` failed (`אל תפרוש מן הציבור` without pack dropped to `אֶל`), `bsay` drops rose `15 -> 24` (+9 real Rabbinic drops), `bavli` drops rose `8 -> 11` (+3 real drops), and `yer` drops rose `8 -> 11`.

Because unpointed Hebrew `אל` cannot be reliably disambiguated by finite hand rules without breaking either prepositional phrases or imperfect/cohortative negations, all experimental unpointed-`אל` heuristics (`isJussiveNext`, `COMMAND_NEXT`, `DERIVED_NAMES_TY`, `NON_JUSSIVE_NEXT`, `DIVINE_EPITHETS`, `NOUN_NEXT`, `PREP_PREV`, `isNonVerbPointed`, `isNounMorphology`, `negR`/`negRV`/`verbTY`/`nounTY` tables, and `pro-r6`/`pro-r7` 알-rule fixtures) were removed in round 9.

---

## Current behaviour

- **Unpointed `אל` / `ואל`:** Receive whatever the `Phonikud` (optional on-device nakdan) or `voclex.json` (`uni`/`bi`/`tri` n-gram lexicon built from vocalised corpora) pipeline produces by itself, with **no hand-written `אל` disambiguation rules or context heuristics**.
- When `Phonikud` points `אל` as `אֶל` or `אַל` (via `SAFE_NEG_FORMS`), or `voclex` `bi`/`tri` points `אל` as `אֶל`, `אַל`, or `אֵל` (via `VOCLEX_NEG_FORMS`), that output is preserved (and similarly with `וְ` for `ואל`). When neither `Phonikud` nor `voclex` provides a reading, unpointed `אל` falls back to `אֶל` (and `ואל` to `וְאֶל`) so G2P never receives vowelless consonants (`ʔˈl` / `ˈl`).
- `voclex.json` contains only `{ version: 1, source, built, uni, bi, tri }` (3,967 `uni`, 3,799 `bi`, 2,882 `tri`, 400,458 bytes) built strictly from the non-held-out vocalised passages in `torah`, `nach`, `tehillim`, `siddur`, and `mitzvot-voc`.
- `isNegation` in `site/js/analyzer.js` remains conservatively broad for **chunk boundary protection only** (`boundaryOK` / `chooseCut`, preventing a synthesis chunk cut immediately after unpointed `אל`/`ואל` per `PLAN.md` §4.1.7); it is not a pronunciation classifier.

## User mitigation

- **Pass pointed text:** When source text already includes niqqud (`אַל`, `אֶל`, `אֵל`, `וְאַל`, `וְאֶל`, `וְאֵל`), that niqqud is authoritative and protected.
- **Run Phonikud or edit in the paste dialog:** In `"נתח והקרא טקסט"`, users can run `"שפר ניקוד לפני הקראה"` (on-device Phonikud) or click any word in `#pa-out` to set its exact pointing before playback (`src === 'edit'`).

## What IS guaranteed

1. **Divine Name guards (`divineGuard`, `ipaGuard`, `gereshGuard`, `LOCKED`):**
   - `divineGuard` replaces any written Tetragrammaton (`יהוה` in any pointing) or Name abbreviation (`ה'`, `ה׳`, `יי`, `ייי`, `יְיָ`) with `הַשֵּׁם` (excluding bare `ה'` after citation/unit words or before Hebrew months/years).
   - `ipaGuard` rejects any chunk whose IPA or raw trace voices the Tetragrammaton as written.
   - `gereshGuard` prevents letters with a geresh from being read as bare vowelless consonants.
   - `LOCKED` Divine-Name substitutes (`השם`, `אלוקים`, `אלקים`, `אלוקינו`, `אלקינו`, `אדשם`) are immutable (`src: 'edit'`).
2. **Pointed-text and edit protection (`edit > source > Phonikud > voc-lex > rules`):**
   - Source pointing and explicit user edits always win (`analyze` + `mergeNiqqud` + `safeNegationNiqqud`).
   - Already-pointed `אַל`/`וְאַל`, `אֶל`/`וְאֶל`, and `אֵל`/`וְאֵל` are never flipped by `voclex`, `Phonikud`, or fallback rules.
3. **Unpointed `לא` and `לו` protection:**
   - `safeNegationNiqqud` restricts unpointed `לא` to `לֹא`/`לָא` (default `לֹא`) and `לו` to `לוֹ`/`לוּ` (default `לוֹ`), rejecting invalid Phonikud vowels.
4. **Finite Hebrew/Aramaic negation vocabulary (`NEGATION_NIQQUD` & `fixedNegation`):**
   - Unambiguous negations and bounded prefixes (`שלא`, `כשלא`, `ולא`, `בלא`, `דלא`, `הלא`, `הלוא`, `לוא`, `לאו`, `בלי`, `ובלי`, `מבלי`, `בלתי`, `לבלתי`, `בל`, `לבל`, `פן`, `ופן`, Aramaic `לית`/`ליתא`/`ליתיה`, `לאין` before `סוף`/`ערוך` -> `לְאֵין`, and hyphenated/definite `הא-ל`/`הא־ל`/`האל` -> `הָאֵל`) are pointed deterministically without stripping ambiguous roots (`כלא`, `שאל`, `מלא`, `הבל`, `בבל`).
   - The analyzer preserves explicit pointing and edits. The Bavli expression `אין הכי נמי`, the Arakhin 13b yes/no contrast, and standalone answers introduced by `אמר ליה:` receive affirmative hiriq before the speaker cuts the paragraph. An affirmative prediction survives unless the following syntax clearly signals Hebrew negation. When `אין` remains undecided next to distinctive Aramaic markers, the paste dialog requires a pointed reading and both pro synthesis queues refuse the chunk.
   - Verified across the 8-directory unpointed prose scan (`tools/pro-tts/scan-negation-r5.mjs`, 2,552 files / > 4.1M words): `0` unpointed and `0` vowelless unambiguous negations.
5. **Voc-lex integrity & non-leakage:**
   - `site/voice/pro/voclex.json` SHA-256, byte size, and URL match `site/js/pro-files.js` (`VOCLEX`), and the 3,000-passage holdout (`tools/pro-tts/voclex-holdout.json`) maintains precision `>= 0.90` and hit rate `>= 0.30`.

## Reproduction

- `node --test tests/pro-voice.test.mjs tests/pro-r4.test.mjs tests/pro-r5.test.mjs tests/pro-corpus-e2e.test.mjs`: core pro voice, Divine Name / geresh / IPA guards, pointed `אַל`/`אֶל`/`אֵל` preservation and no-heuristic `אל` check, `NEGATION_NIQQUD`, `לֹא` holdout/Tanakh checks, 8-directory prose `unpointed`/`vowelless` scan, `VOCLEX` metadata & holdout precision, and Playwright E2E.
- `npm test`: full suite (`0` failures).
