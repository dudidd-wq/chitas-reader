# Independent review — chitas-reader 1.0.243, r4

**SHIP — overall 9.7/10; harmful_error_count: 0.**

The seven reported verse-continuation repairs are present and correct in the supplied candidate. Independent scans of all supplied sample chapters found no further demonstrated harmful boundary defect. This verdict applies to the supplied packet; it does not assert independent verification of all 187 chapters or the complete build.

| Dimension | Score | Basis |
|---|---:|---|
| S1 | 9.8 | All seven boundaries verified in display, stored speech and prepared speech; sample scans find no remaining continuation, orphan mark, new full-comment overlap or display/speech letter mismatch. Earlier named repairs remain intact. |
| S2 | 9.8 | Executable abbreviation and quote regressions pass; plene נוֹתֵן survives; all 671 sample verse preparations match baseline. |
| S3 | 9.8 | Explicit Wikisource/Silberman/BY-SA 4.0 credit in requested source surfaces; formal CC-BY-SA metadata and Wikisource deed branch retained. |
| S4 | 9.7 | Narrow helper change, correct version and data version, matching sample hashes and engine pin; complete search rebuild and wider tests remain packet evidence. |
| S5 | 10.0 | No demonstrated harmful errors; permitted omissions, cosmetic punctuation and unavailable fixtures are not counted as harm. |

Overall is min(S1…S5) = 9.7, greater than 9.5, with zero demonstrated harmful errors.

## Seven repairs independently rechecked

Locations below refer to the complete, one-line chapter JSON under `src/site/data/torah/`; comments are numbered from 1. Each was compared with the removed 1.0.242 JSON in `sample-data.diff`, its verse, and both candidate representations.

| Location | Candidate head | Candidate body opening | Result |
|---|---|---|---|
| Exodus 24:1 c1 | וְאֶל מֹשֶׁה אָמַר עֲלֵה | פָּרָשָׁה זוֹ | עֲלֵה belongs to the head; later נֶאֶמְרָה לוֹ "עֲלֵה" remains. |
| Numbers 3:32 c2 | פְּקֻדַּת שֹׁמְרֵי מִשְׁמֶרֶת הַקֹּדֶשׁ | עַל יָדוֹ הִיא פְּקֻדַּת כֻּלָּם | No stranded הַקֹּדֶשׁ or closing quote in the body. |
| Genesis 32:19 c2 | וְהִנֵּה גַם הוּא אַחֲרֵינוּ | יַעֲקֹב | אַחֲרֵינוּ is included in the head; explanation matches baseline. |
| Numbers 24:10 c1 | וַיִּסְפֹּק | הִכָּה זוֹ עַל זוֹ | את כפיו is absent from both head and body, consistent with the stipulated bracketed-extra policy. |
| Exodus 22:6 c2 | אִם יִמָּצֵא הַגַּנָּב יְשַׁלֵּם | הַגַּנָּב שְׁנַיִם | Boundary agrees with baseline; ישלם is no longer in the body. |
| Exodus 28:20 c1 | מְשֻׁבָּצִים זָהָב יִהְיוּ | הַטּוּרִים | יהיו belongs to the head; the following במלואתם explanation remains complete. |
| Leviticus 4:20 c1 | וְעָשָׂה לַפָּר | זֶה, כַּאֲשֶׁר עָשָׂה | No leftover לפר before זה; baseline commentary is retained. |

I executed `fillUnvocalFromVerse` followed by `prepareForTTS`, with `{stress:true, unit:'chumash', divineName:'hashem', cites:true}`, on all seven. The prepared speech preserves these corrected boundaries. In particular:

```text
וְאֶל מֹשֶׁה אָמַר עֲלֵה. פָּרָשָׁה זוֹ נֶאֶמְרָה קֹדֶם עֲשֶׂרֶת הַדִּבְּרוֹת.
פְּקֻדַּת שֹׁמְרֵי מִשְׁמֶרֶת הַקֹּדֶשׁ. עַל יָדוֹ הִיא פְּקֻדַּת כֻּלָּם.
וַיִּסְפֹּק. הִכָּה זוֹ עַל זוֹ.
```

## Independent sample checks

- Parsed baseline and candidate JSON from `sample-data.diff`, then compared candidate objects against the actual files: **20 chapters, 671 verses, 1,036 comments**. Sources: **981 wikisource, 40 wikisource_extract, 15 auto**. All candidate objects match the diff. Every verse array and per-verse comment count matches baseline. All 20 file SHA-256 prefixes match the manifest.
- Scanned every bold head that matches a contiguous verse-word span for a body starting with its next verse word when baseline does not. Hebrew marks were removed and maqaf treated as a separator. **Zero hits**. A second scan relaxing vav/yod spelling differences also returned zero hits. Inspected all 40 extract openings, including the five unbolded spans, and first-token quotation marks. Those quote hits are genuine quotations, abbreviations or loaz, not stranded closing quotes.
- No empty stored speech, display/speech Hebrew-letter mismatch, leaked URL or orphan mark at a body opening. No new containment of the previous full comment in a later adjacent comment relative to baseline.
- Earlier repairs remain: spaced heads at Exodus 15:16 c3, 20:13 c1 and 24:11 c3; complete Exodus 24:16 c1 ending through ראש חודש עד עצרת, יום מתן תורה; separate comments at Deuteronomy 10:8, Leviticus 2:14 and 7:30, Numbers 3:6. Deuteronomy 28:22 c3 is וּבַדַּלֶּקֶת, with its correct explanation. The distinct heads at Genesis 43:14, Exodus 12:28, Leviticus 15:23, Numbers 6:23 and 8:4 remain correct.
- The excluded Exodus 20:5 500-to-1 addition is absent. I did not demand optional Wikisource tails that baseline omitted or baseline trailing unvocalized bold verse-words. Genesis 25:3 c2 retains a cosmetic quotation mark inside its head; it is not a stranded body-start quote or demonstrated harmful word-boundary error.

## Speech, attribution and scope

The sole tts-prep code change preserves already-vocalized headword tokens instead of replacing their spelling with verse spelling. Direct execution preserves `<b>נוֹתֵן</b>` against verse `נֹתֵן`. Baseline tts-prep was loaded in memory using the supplied niqqud dependency; candidate and baseline `prepareForTTS` outputs agree on all **671** sample verses. No baseline file was changed.

Ran:

```text
node --test src/tests/rashi-wikisource-243.test.mjs src/tests/rashi-speech-t376u.test.mjs src/tests/tts-prep.test.mjs src/tests/pronunciation-stage1-178.test.mjs src/tests/licensing.test.mjs
```

Result: **50 reported tests, 46 passed, 4 failed**. Two suites cannot load because `tests/helpers.mjs` and `site/js/g2p.js` are omitted. Two tts-prep tests encounter ENOENT for Psalms 107 and Genesis 23. These are packet limitations, not demonstrated product failures. The 46 passes include the new boundary regression, contextual מ״א versus Melachim/chapter 41, בי׳ as ten, expanded forms without doubling, and quote-fill safeguards. The packet's 64-pass focused run and earlier full-suite result were not independently reproduced here.

Sources/settings rendering, About itself, lesson-footer metadata selection, README, LICENSE-DATA and sources.json name the Wikisource/Silberman edition and BY-SA terms. About directly names CC BY-SA 4.0 and links its deed. The formal key is `CC-BY-SA`. The footer uses updated Rashi metadata and the Wikisource 4.0 rendering branch; the imported `WIKISOURCE_DEED` definition is outside the packet, so its target was not independently resolved. No new Rashi Public Domain claim or invented GFDL field was found.

VERSION is **1.0.243**, and DATA_VERSION and manifest version are **fe9ae2282d19**. The manifest has **41 search entries**. Search shards are not supplied, so their content or rebuild cannot be independently confirmed here. Candidate tts-prep SHA-256 is **da57337ed6e81c58697e5da2742571c38a7cc4d84a39f237b117c5de211ae4eb**, matching the pin; the engine-manifest diff changes only its entry. All **119** shin/vav mappings preserve Hebrew consonants; no supplied display path invokes that lexicon. No runtime `expandRashiContext` use or unrelated echo-rule change appears in the reviewed app/preparation code.

The repair script was read, not executed. It manually constructs speech using heuristic suffix removal rather than implementing the documented `to_speech_text` plus `transfer_ole` procedure. It also does not reproduce the seven later repairs. This limits reproducibility of the repair history; it does not establish another defect in the delivered data.

The complete 187-chapter corpus, full-corpus scan claims, search build and wider engine/UI dependencies remain outside independent verification. This review used only the supplied packet and local execution: no external browsing, other models, paid APIs, additional Codex process, full checkout access, fixes, commits, pushes, deployment or version changes. Only REVIEW.md, scores.json and review-done.txt were written.
