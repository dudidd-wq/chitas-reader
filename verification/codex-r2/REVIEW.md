# Independent review — 1.0.243, round 2

**HOLD — overall 8.0/10; harmful_error_count: 2.**

The five r1 concatenated-head/leftover-suffix defects are repaired in the supplied candidate, and About now contains the requested explicit credit. Independent inspection nevertheless found two harmful data-alignment/extraction errors. These are two affected comments, counted once each despite appearing in both display and speech. No source files were modified.

## Blocking findings

### 1. Deuteronomy 10:8, comment 2 repeats comment 1 and uses its head

Location: `src/site/data/torah/Deuteronomy/10.json:1`, zero-based `r[7][1]` and `rs[7][1]`; source mark `wikisource`.

The baseline in `sample-data.diff` has a separate second comment:

> `<b>בעת ההוא</b>, בַּשָּׁנָה הָרִאשׁוֹנָה לְצֵאתְכֶם מִמִּצְרַיִם…`

The candidate instead starts:

> `<b>בָּעֵת הַהִוא הִבְדִּיל ה' וְגוֹמֵר</b>. מוּסָב לָעִנְיָן הָרִאשׁוֹן; בָּעֵת הַהִוא, בַּשָּׁנָה הָרִאשׁוֹנָה…`

The entire preceding comment, `r[7][0]`, remains separately present and is also the prefix of comment 2. Thus a merged source paragraph was retained alongside an extract of its opening. Comment 2 has comment 1's bold dibbur and repeats comment 1's explanation before reaching its own text. This is an observable duplication/alignment error, not a disagreement about niqqud or punctuation.

Prepared speech likewise repeats `בָּעֵת הַהִוא הִבְדִּיל הַשֵּׁם וְגוֹמֵר. מוּסָב לָעִנְיָן הָרִאשׁוֹן;` at the start of comment 2. Correct segmentation must avoid presenting/speaking the same source span twice while preserving the separate comment's intended dibbur.

### 2. Exodus 24:16, comment 1 is truncated inside the time reference

Location: `src/site/data/torah/Exodus/24.json:1`, zero-based `r[15][0]` and `rs[15][0]`; source mark `wikisource_extract`.

The old suffix defect at the start is fixed, but the **entire candidate comment ends**:

> `יֵשׁ מֵהֶם אוֹמְרִים: אֵלּוּ שִׁשָּׁה יָמִים שֶׁמֵּרֹאשׁ`

The baseline ends:

> `אֵלּוּ שִׁשָּׁה יָמִים שֶׁמֵּר"ח (עַד עֲצֶרֶת יוֹם מַתַּן תּוֹרָה):`

The candidate cuts the expanded ראש חודש reference after ראש and loses the remainder of the baseline time explanation. The next comment is `<b>וַיְכַסֵּהוּ הֶעָנָן</b>. לָהָר.`; it does not supply the missing continuation. The third comment starts ויקרא אל משה ביום השביעי and also does not restore it. Prepared speech ends at `שֶׁמֵּרֹאשׁ` too. This is a demonstrated incomplete extract, distinct from the repaired leading `ן`.

## r1 repair re-check

All five old corruptions are absent from stored display, stored speech, and prepared speech:

| Location | Corrected head and body start |
|---|---|
| Exodus 15:16 c3 | `עַד יַעֲבֹר... עַד יַעֲבֹר. כְּתַרְגּוּמוֹ` |
| Exodus 20:13 c1 | `לֹא תִנְאָף. אֵין נֵאוּף` |
| Exodus 24:1 c1 | `וְאֶל מֹשֶׁה אָמַר. עֲלֵה פָּרָשָׁה זוֹ` |
| Exodus 24:11 c3 | `וַיֶּחֱזוּ אֶת הָאֱלֹהִים. הָיוּ מִסְתַּכְּלִין` |
| Exodus 24:16 c1 | `וַיְכַסֵּהוּ הֶעָנָן. רַבּוֹתֵינוּ חוֹלְקִין` |

Inspected all 18 supplied extracts, including unbolded spans and single-word heads. Deuteronomy 10:8 c1 and 10:12 c2 have correctly separated וגומר and clean body openings. No remaining leading duplicated suffix or orphan niqqud was demonstrated in the supplied extracts. The two findings above concern overlap and truncation instead.

## Scores

| Dimension | Score | Basis |
|---|---:|---|
| S1 | 8.0 | Original boundary defects fixed, but one duplicated/misaligned comment and one truncated extract remain in display and speech. |
| S2 | 9.8 | Focused speech regressions pass; plene נוֹתֵן preserved; baseline/candidate verse preparation matches on all 160 sample verses. |
| S3 | 9.8 | Explicit Wikisource/Silberman/BY-SA 4.0 credit now appears in About as well as Sources and data documentation; footer uses updated Rashi metadata. |
| S4 | 9.7 | Narrow runtime helper change, correct versions and sampled hashes, tts-prep-only engine pin change. Full search rebuild and full-corpus repair remain packet claims. |
| S5 | 10.0 | Count includes only the two reproduced harmful comments; test-fixture omissions and reproducibility observations are not counted as harmful errors. |

Overall is `min(S1…S5) = 8.0`. Both the required score threshold and zero-harmful-error condition fail.

## Independent validation

- Ran `node --test src/tests/rashi-wikisource-243.test.mjs src/tests/rashi-speech-t376u.test.mjs`: **25 passed, 0 failed**. This covers contextual מ״א, chapter 41/Melachim distinctions, בי׳ as ten, quote-fill safeguards, expanded forms, r1 starts, and About credit.
- Ran `node --test src/tests/tts-prep.test.mjs`: **15 passed, 2 failed with ENOENT** for omitted Psalms 107 and Genesis 23 fixtures. These are packet limitations, not product failures. Separately executed the new plene נוֹתֵן assertion successfully.
- Compared all six candidate chapter objects with the added JSON in `sample-data.diff`: identical. Compared their verse arrays and per-verse comment counts with the removed baseline JSON: unchanged. Total: **160 verses, 287 comments**; source marks **264 wikisource, 18 wikisource_extract, 5 auto**.
- Independently checked all 287 comments for nonempty speech, equal display/speech Hebrew-letter sequences, URL absence, and orphan-mark body openings: passed. These checks cannot detect duplicated source spans or missing text shared by both representations.
- Loaded the baseline preparation module in memory with the supplied niqqud dependency; all 160 candidate verse preparations equal baseline preparations. No baseline file was changed.
- Exercised `fillUnvocalFromVerse` then `prepareForTTS` on all five r1 cases and the Deuteronomy cases. Both blocking defects survive this path. Options: `{stress:true, unit:'chumash', divineName:'hashem', cites:true}`.
- Inspected Genesis 37 expansions, supplied chapter alignment, and Exodus 20:5. The excluded 500-to-1 addition is absent. No wrong runtime abbreviation expansion was demonstrated.
- All six sample SHA-256 prefixes match their manifest entries. Manifest version and service worker DATA_VERSION are `6e9409770afc`; VERSION is `1.0.243`. The manifest contains 41 search entries; search contents were not supplied or rebuilt here.
- Candidate tts-prep SHA-256 is `da57337ed6e81c58697e5da2742571c38a7cc4d84a39f237b117c5de211ae4eb`; baseline is `c72903f31be53a391f9fcab81a66eef82833a5fb4c0294e159f4f8dd377eb9d4`. These match the pin diff, whose only changed entry is tts-prep.js.
- Inspected the helper diff, lex builder and lex data. All 119 candidate lex entries preserve Hebrew consonants. No supplied display path invokes the shin/vav lex, and no runtime expandRashiContext use was found in app.js or tts-prep.js.
- sources.json uses formal `CC-BY-SA`, names Wikisource/Silberman and explicitly states 4.0. About links directly to the 4.0 deed. The footer now uses this metadata without overriding the edition title; its unchanged license renderer includes the Wikisource 4.0 label/link branch. The imported WIKISOURCE_DEED definition is outside the supplied packet, so its actual target was not independently resolved. No Rashi Public Domain claim or invented GFDL field was introduced.

## Evidence limits and nonblocking observations

The full 187-chapter corpus, search shards, UI harness and speech-engine dependencies are outside this packet. Full-corpus totals, 188 repairs, 908-test run and lex rebuild synchronization were not independently reproduced. Their absence is not counted as harm.

The new regression tests pin starts and compare display/speech letters, but do not detect the Deuteronomy overlap or the Exodus ending truncation. The test named “verses are unchanged” itself checks dimensions; this review separately compared the actual baseline verse arrays in the diff.

The supplied repair script is not a complete reproduction of the documented final speech-generation procedure: it manually builds `new_rs` and writes it at line 341, without `to_speech_text` or `transfer_ole`. Its suffix removal also tries several nearby lengths heuristically. I did not execute this mutating repair tool. These observations limit reproducibility; they are not counted as additional shipped-text errors.

Review used only this packet and local execution. No external browsing, other models, paid APIs, additional Codex process, full checkout access, fixes, commits, pushes, deployments or version changes were performed. Only the requested review outputs were written.
