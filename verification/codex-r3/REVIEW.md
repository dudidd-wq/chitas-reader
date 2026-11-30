# Independent review — chitas-reader 1.0.243, r3

**HOLD — overall 8.5/10; harmful_error_count: 2.**

The r2 overlap and truncation defects and the six named pre-r3 head restorations are repaired. Independent comparison nevertheless demonstrates two remaining head/body boundary defects. These are counted as two affected comments, once each despite affecting display and speech. No implementation or packet file was modified.

## Blocking findings

### 1. Exodus 24:1 c1 leaves a verse-head continuation in the commentary body

Location: `src/site/data/torah/Exodus/24.json:1`, `r[0][0]` and `rs[0][0]`.

The candidate begins:

> `<b>וְאֶל מֹשֶׁה אָמַר</b>. עֲלֵה פָּרָשָׁה זוֹ נֶאֶמְרָה קֹדֶם עֲשֶׂרֶת הַדִּבְּרוֹת.`

The 1.0.242 JSON removed in `sample-data.diff` begins:

> `<b>ואל משה אמר.</b> פָּרָשָׁה זוֹ נֶאֶמְרָה קֹדֶם עֲשֶׂרֶת הַדִּבְּרוֹת`

The verse itself reads `וְאֶל־מֹשֶׁה אָמַר עֲלֵה ...`. Thus the extra opening `עֲלֵה` is a continuation of the quoted verse, left after the head's closing tag and sentence stop, before the commentary's actual opening `פָּרָשָׁה זוֹ`. It now reads as the malformed commentary opening “עלה פרשה זו”. The legitimate later occurrence in `נֶאֶמְרָה לוֹ "עֲלֵה"` is separate and should remain.

The old concatenated head and orphan `ַר` are repaired; that does not resolve this additional whole-word boundary residue. The prior reviews accepted this start, but the baseline and verse provide direct contrary evidence. This finding is about placement and punctuation, not an objection to a longer verse quotation in a properly delimited head.

### 2. Numbers 3:32 c2 leaves הקדש and a closing quote after the head's sentence stop

Location: `src/site/data/torah/Numbers/3.json:1`, `r[31][1]` and `rs[31][1]`.

The entire candidate comment is:

> `<b>פְּקֻדַּת שֹׁמְרֵי מִשְׁמֶרֶת</b>. הַקֹּדֶשׁ", עַל יָדוֹ הִיא פְּקֻדַּת כֻּלָּם.`

The baseline is:

> `<b>פקדת שמרי משמרת</b> — עַל יָדוֹ הִיא פְּקֻדַּת כֻּלָּם:`

The supplied verse ends `פְּקֻדַּת שֹׁמְרֵי מִשְׁמֶרֶת הַקֹּדֶשׁ`. The candidate splits that quotation before its last word, puts a full stop there, then leaves `הַקֹּדֶשׁ"` as the start of the explanation. This is a stranded head continuation, not part of the baseline explanation `על ידו היא פקדת כלם`. It is not a missing optional citation or bracketed tail.

Both comments are marked `wikisource_extract`. Neither defect requires an inference about the builder: the stored boundaries, baseline openings, and verse words demonstrate them. Unlike the r1 character fragments, these residues are complete words; an orphan-niqqud check or a check for duplicated suffix characters will not catch them.

## Speech reproduction

I ran `fillUnvocalFromVerse` followed by `prepareForTTS` with `{stress:true, unit:'chumash', divineName:'hashem', cites:true}`. The resulting openings retain the defects:

```text
Exodus 24:1 c1:
וְאֶל מֹשֶׁה אָמַר. עֲלֵה פָּרָשָׁה זוֹ נֶאֶמְרָה קֹדֶם עֲשֶׂרֶת הַדִּבְּרוֹת.

Numbers 3:32 c2:
פְּקֻדַּת שֹׁמְרֵי מִשְׁמֶרֶת. הַקֹּדֶשׁ", עַל יָדוֹ הִיא פְּקֻדַּת כֻּלָּם.
```

## Requested repairs rechecked

| Location | Independent result |
|---|---|
| Exodus 15:16 c3 | Spaced `עַד יַעֲבֹר... עַד יַעֲבֹר`; body starts `כְּתַרְגּוּמוֹ`, no old `בֹר` residue. |
| Exodus 20:13 c1 | `לֹא תִנְאָף`; body starts `אֵין נֵאוּף`, no old final ף. |
| Exodus 24:1 c1 | Joined head and orphan mark repaired; separate remaining boundary finding above. |
| Exodus 24:11 c3 | `וַיֶּחֱזוּ אֶת הָאֱלֹהִים`; body starts `הָיוּ`, no old ים. |
| Exodus 24:16 c1 | Clean opening and complete ending `שֶׁמֵּרֹאשׁ חֹדֶשׁ עַד עֲצֶרֶת, יוֹם מַתַּן תּוֹרָה`, also in prepared speech. |
| Deuteronomy 10:8 c2 | Own head `בָּעֵת הַהִוא`; starts `בַּשָּׁנָה הָרִאשׁוֹנָה`; no repeated c1 explanation. |
| Leviticus 2:14 c5 | Own `גֶּרֶשׂ` head and explanation; no repeated `גְּרוּסָה בְּעוֹדָהּ לַחָה`. |
| Leviticus 7:30 c3 | Correct `אֶת הַחֵלֶב עַל הֶחָזֶה יְבִיאֶנּוּ` and `כְּשֶׁמְּבִיאוֹ`; preceding comment not repeated. |
| Numbers 3:6 c2 | Correct `וְשָׁמְרוּ אֶת מִשְׁמַרְתּוֹ`; no repeated `וּמַהוּ הַשֵּׁרוּת`. |
| Deuteronomy 28:22 c3 | `וּבַדַּלֶּקֶת`, with `חַמָּה יוֹתֵר מִקַּדַּחַת`; distinct from c2. |
| Genesis 43:14 c2 | `אֵל שַׁדַּי`, distinct from c1 `וְאֵל שַׁדַּי`. |
| Exodus 12:28 c1 | `וַיֵּלְכוּ וַיַּעֲשׂוּ בְּנֵי יִשְׂרָאֵל`, matching the baseline lemma. |
| Leviticus 15:23 c3/c4 | Short `בְּנָגְעוֹ בוֹ` followed by the distinct longer lemma ending `יִטְמָא`. |
| Numbers 6:23 c1/c2 | `אָמוֹר` followed by `אָמוֹר לָהֶם`, with distinct explanations. |
| Numbers 8:4 c3/c4 | `עַד יְרֵכָהּ` followed by `עַד יְרֵכָהּ עַד פִּרְחָהּ`, with distinct explanations. |

## Independent validation and scope

- Parsed removed and added JSON from `sample-data.diff` and compared all 15 supplied chapter files: **505 verses, 746 comments**, comprising **706 wikisource, 30 wikisource_extract, 10 auto**. Candidate objects match the added JSON; verse arrays and per-verse comment counts match 1.0.242 exactly. All 15 file hashes match their manifest entries.
- Checked all supplied comments for nonempty speech, display/speech Hebrew-letter equality, leaked URLs, and orphan-mark body starts: no failures. Checked adjacent normalized full-comment prefixes against baseline: no new overlaps. Compared head differences and inspected all 30 extracts against baseline. The two whole-word boundary defects above evade those mechanical checks.
- Ran `node --test src/tests/rashi-wikisource-243.test.mjs src/tests/rashi-speech-t376u.test.mjs src/tests/tts-prep.test.mjs`: **47 tests, 45 passed, 2 failed solely with ENOENT** for omitted Psalms 107 and Genesis 23 fixtures. The first two suites account for 30 passing tests. The existing Exodus 24:1 regression explicitly accepts `עֲלֵה פָּרָשָׁה זוֹ`; passing it does not disprove the boundary finding.
- Independently loaded baseline tts-prep in memory with the supplied niqqud module. Candidate and baseline preparation outputs match on all **505 verses**. Directly verified that `vowelHeadword` preserves plene `נוֹתֵן` against defective verse `נֹתֵן`.
- Contextual מ״א, Melachim/chapter 41 distinctions, בי׳ as ten, quote-fill safeguards, and non-doubling of already-expanded text pass the executable tests. The helper diff only preserves already-vocalized headword tokens. No runtime `expandRashiContext` call was found in supplied app/preparation code.
- Exodus 20:5's excluded 500-to-1 addition is absent. I did not count omitted optional citations/Targum/bracketed tails or baseline trailing bold verse-words as harmful truncations.
- Settings/Sources, About itself, lesson-footer metadata selection, README, LICENSE-DATA and sources.json consistently credit Wikisource/Silberman and BY-SA 4.0. Formal key is `CC-BY-SA`; About and Sources explicitly link the 4.0 deed. The footer retains the Wikisource-specific 4.0 branch. Its imported `WIKISOURCE_DEED` definition is outside this packet, so that constant's target was not independently resolved. No new Rashi Public Domain claim or invented GFDL field.
- VERSION is **1.0.243**; DATA_VERSION and manifest version are **ff3d83a64066**. Manifest has 41 search entries. Full search-shard contents/rebuild are not supplied and were not independently reproduced.
- Candidate tts-prep SHA-256 is `da57337ed6e81c58697e5da2742571c38a7cc4d84a39f237b117c5de211ae4eb`; baseline is `c72903f31be53a391f9fcab81a66eef82833a5fb4c0294e159f4f8dd377eb9d4`. The engine-manifest diff changes only that entry. All **119** shin/vav lex mappings preserve Hebrew consonants; supplied app display code does not invoke the lexicon.

The full 187-chapter corpus, 7,816-comment scan, all 14 reported truncation flags, search shards, and wider test dependencies are not present. The reported 912-pass full test run and full-corpus pre-r3 results remain packet evidence, not this review's independently reproduced results. Missing fixtures are not counted as harmful errors.

The repair script was read, not executed. It still manually constructs speech and uses heuristic nearby suffix lengths; it does not implement the documented `to_speech_text` plus `transfer_ole` procedure. This is a reproducibility limitation, not another counted shipped-text defect.

## Scores

| Dimension | Score | Basis |
|---|---:|---|
| S1 | 8.5 | Named overlap/truncation/head repairs pass, but two extracted comments retain stranded verse-head continuations in their bodies and speech. |
| S2 | 9.8 | Executable speech regressions and direct plene preservation pass; all sample verse preparations equal baseline. |
| S3 | 9.8 | Explicit edition and BY-SA 4.0 credit across requested surfaces in supplied source. |
| S4 | 9.7 | Narrow runtime change, correct versions/hashes/pin, data and test repairs; complete rebuild verification limited to packet evidence. |
| S5 | 10.0 | Only the two demonstrated malformed boundaries are counted; cosmetic punctuation, permitted omissions, and missing fixtures are not additional harmful errors. |

Overall is `min(S1…S5) = 8.5`. The score threshold and zero-harmful-errors condition both fail.

Review used only the supplied packet and local execution. No browsing, other models, paid APIs, additional Codex process, full checkout access, fixes, commits, pushes, deployment, or version changes were performed. Only REVIEW.md, scores.json, and review-done.txt were written.
