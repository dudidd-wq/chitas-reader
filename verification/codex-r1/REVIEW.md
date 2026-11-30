# Independent review: chitas-reader 1.0.243

Verdict: **HOLD**. Overall: **7.0/10**. Demonstrated harmful errors: **5 affected comments**, grouped under one extraction-defect finding. No implementation files were changed.

## Blocking finding: corrupted extracted headwords and duplicated fragments

The supplied data contains five concrete corruptions, all marked `wikisource_extract`. Headword words have been concatenated, and a suffix of the headword is repeated as commentary text. The corruption exists in both display (`r`) and speech (`rs`), and survives `fillUnvocalFromVerse` followed by `prepareForTTS`. These are malformed displayed text and speech input, not speculative voice-quality concerns.

All chapter JSON files are single-line files. Array addresses below are zero-based; comment numbers are one-based.

| Location | JSON address | Actual display opening | Defect |
|---|---|---|---|
| `src/site/data/torah/Exodus/15.json:1`, 15:16, comment 3 | `r[15][2]`, `rs[15][2]` | `<b>עַדיַעֲבֹר...עַדיַעֲבֹר</b>. בֹר כְּתַרְגּוּמוֹ` | Joined עד/יעבר and duplicated `בֹר` before כתרגומו. |
| `src/site/data/torah/Exodus/20.json:1`, 20:13, comment 1 | `r[12][0]`, `rs[12][0]` | `<b>לֹאתִנְאָף</b>. ף אֵין נֵאוּף` | Joined לא/תנאף and stray final `ף` before אין. |
| `src/site/data/torah/Exodus/24.json:1`, 24:1, comment 1 | `r[0][0]`, `rs[0][0]` | `<b>וְאֶלמֹשֶׁהאָמַר</b>. ַר עֲלֵה פָּרָשָׁה זוֹ` | Joined ואל/משה/אמר and repeated `ַר`, beginning with an orphan vowel mark. |
| `src/site/data/torah/Exodus/24.json:1`, 24:11, comment 3 | `r[10][2]`, `rs[10][2]` | `<b>וַיֶּחֱזוּאֶתהָאֱלֹהִים</b>. ים הָיוּ` | Joined ויחזו/את/האלהים and spurious `ים` before היו. |
| `src/site/data/torah/Exodus/24.json:1`, 24:16, comment 1 | `r[15][0]`, `rs[15][0]` | `<b>וַיְכַסֵּהוּהֶעָנָן</b>. ן רַבּוֹתֵינוּ` | Joined ויכסהו/הענן and stray final `ן` before רבותינו. |

For example, the actual prepared speech for Exodus 20:13 starts `לֹאתִנְאָף. ף אֵין נֵאוּף אֶלָּא בְּאֵשֶׁת אִישׁ`. Exodus 24:11 starts `וַיֶּחֱזוּאֶתהָאֱלֹהִים. ים הָיוּ מִסְתַּכְּלִין`.

The repeated suffixes and missing word boundaries suggest an extraction-offset error. That is an inference; the extraction implementation is not in the reviewed packet. The damaged output itself is directly demonstrated. No claim is made that a different dibbur was substituted.

Reproduction from this review folder, using Node's module mode:

```js
import fs from 'node:fs';
import { prepareForTTS, fillUnvocalFromVerse } from './src/site/js/tts-prep.js';
for (const [chapter, verse, comment] of [[15,16,2],[20,13,0],[24,1,0],[24,11,2],[24,16,0]]) {
  const d = JSON.parse(fs.readFileSync(`src/site/data/torah/Exodus/${chapter}.json`));
  console.log(chapter, verse, comment + 1, d.r[verse - 1][comment]);
  console.log(prepareForTTS(
    fillUnvocalFromVerse(d.rs[verse - 1][comment], d.v[verse - 1], d.v),
    { stress: true, unit: 'chumash', divineName: 'hashem', cites: true }
  ));
}
```

Before shipping, these extracted comments need corrected word boundaries and body boundaries, with a check that detects duplicated headword suffixes. Display/speech consonant equality alone cannot detect this: both representations contain the same corruption. This review did not implement a fix.

## Scores

| Dimension | Score | Basis |
|---|---:|---|
| S1 | 7.0 | Five demonstrated corruptions in extracted display and speech. Sample letter identity, URL absence and omission of the Ex 20:5 addition otherwise pass. |
| S2 | 9.8 | The 1.0.242 abbreviation and quote rules remain unchanged; focused regression tests pass. Directly reproduced preservation of plene נוֹתֵן. |
| S3 | 9.4 | Rashi metadata, Sources table, lesson-footer selection, README and LICENSE-DATA credit Wikisource/Silberman and BY-SA correctly. Literal About-page credit requested by S3 is absent: About links to Sources but does not itself name this Rashi edition or BY-SA 4.0. |
| S4 | 9.8 | Version, manifest, sampled file hashes and engine pin match; narrow runtime change. Full search rebuild is reported by the packet, not independently reproduced. |
| S5 | 10.0 | Harmful-error count includes only the five reproduced corrupted comments. Missing test dependencies, coverage limits and the About-page credit omission are not counted as harmful text errors. |

Overall is the minimum, **7.0**. Both the score threshold and zero-harmful-errors requirement fail.

## Independently verified

- Ran `node --test src/tests/rashi-wikisource-243.test.mjs src/tests/rashi-speech-t376u.test.mjs`: **22 passed, 0 failed**. This includes בי׳ as ten, contextual מ״א versus Melachim/chapter 41, expanded forms, and the fail-closed quote regressions.
- Ran the supplied `tts-prep.test.mjs` with an attempted name filter. It actually executed all 17 cases: **15 passed; 2 failed with ENOENT**, for omitted Psalms 107 and Genesis 23 fixtures. These are packet limitations, not demonstrated product failures. The new plene-headword assertion was separately reproduced directly and passed.
- Checked all five supplied chapters: **138 verses, 262 comments**, source marks **244 wikisource, 13 wikisource_extract, 5 auto**. Every comment has speech text with the same Hebrew-letter sequence as display; no `http(s)` leaks were found. Every sampled chapter's SHA-256 prefix matches its manifest entry.
- Compared candidate and baseline `prepareForTTS` output on all 138 supplied verses: identical. The baseline module was loaded in memory using the supplied candidate niqqud dependency; no baseline file was modified. This verifies preparation behavior on these verses, not historical verse-byte identity.
- Inspected Gen 37:1–11 headings and expanded forms, Gen 25:19, Ex 20:5, and the cleaned Ex 15:6 / 24:10 references. The excluded 500-to-1 addition is absent from Ex 20. The identified extraction defects are separate from those URL-cleanup locations.
- `VERSION` is `1.0.243`; `DATA_VERSION` and manifest version are `557970871249`. The manifest contains 41 search entries.
- Candidate `site/js/tts-prep.js` SHA-256 is `da57337ed6e81c58697e5da2742571c38a7cc4d84a39f237b117c5de211ae4eb`; baseline is `c72903f31be53a391f9fcab81a66eef82833a5fb4c0294e159f4f8dd377eb9d4`. These match the supplied pin change. The diff changes only that engine-manifest entry.
- The runtime helper diff is limited to preserving already-vocalized headword tokens. No runtime `expandRashiContext` call was found in the supplied app/preparation modules. App display modules do not invoke the shin/vav lexicon. The four supplied top-level JS copies match their corresponding `site/js/` files byte-for-byte.
- Formal Rashi license key is `CC-BY-SA`; its source is the encoded Wikisource page. Sources rendering retains the Wikisource 4.0 deed path, and the explicit disclaimer links to the 4.0 deed. No Rashi GFDL field or Rashi Public Domain claim was introduced. GFDL references for unrelated texts are not findings.
- No payment, API-key, echo-fix, deployment or version-bump work was performed or introduced by the reviewed code diff.

## Evidence boundaries and nonblocking observations

I reviewed only the requested packet. The full 187-chapter corpus, search shard contents, UI harness, text-building module and speech-engine dependencies are not supplied. The full-corpus verse hash, 7,816-comment contract, rebuilding of search, and broader UI/test success remain SUMMARY.md assertions. I did not demand those omitted files or count their absence as harm. `focused-pass.txt` is a scope list, not a passing-test transcript.

The test named “verses are unchanged and every comment still has speech text” checks array sizes, not baseline verse identity. The speech test comparing `P(v, H)` with another call to `P(v, H)` is also not a baseline comparison; the separate baseline comparison above addresses preparation on the sample. Neither test detects the five malformed extracts.

`renderSources()` at `src/site/js/app.js:994` still broadly says all texts came through Sefaria and the wording was not changed, despite the new, more precise Wikisource paragraph below it. `renderAbout()` at line 1086 contains no direct Rashi BY-SA/Silberman credit; its Sources link is not the explicit About credit described in SUMMARY.md. These are documentation completeness/consistency observations, not additional harmful-error counts.

No external browsing, other models, paid APIs, full checkout access, source edits, commits, pushes or deployments were used.
